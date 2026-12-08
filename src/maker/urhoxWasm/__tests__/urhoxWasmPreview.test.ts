import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { sanitizeCdnRelPath } from '../cdnProxy.js';
import { computeCrc32Hex, UrhoXWasmSessionManager } from '../virtualPackage.js';
import { handleUrhoXWasmRoute, URHOX_WASM_PLAYER_PATH, URHOX_WASM_SESSIONS_PREFIX } from '../routes.js';

describe('UrhoX WASM CDN proxy & dynamic virtual manifest', () => {
  test('sanitizes CDN relative paths and blocks traversal', () => {
    expect(sanitizeCdnRelPath('web/src/index.min.js')).toBe('web/src/index.min.js');
    expect(sanitizeCdnRelPath('/engine/stable.json')).toBe('engine/stable.json');
    expect(sanitizeCdnRelPath('../secret.json')).toBeNull();
    expect(sanitizeCdnRelPath('web/../../etc/passwd')).toBeNull();
    expect(sanitizeCdnRelPath('https://evil.example/a.js')).toBeNull();
  });

  test('computes standard IEEE CRC32 hex', () => {
    expect(computeCrc32Hex(Buffer.from('123456789', 'utf8'))).toBe('cbf43926');
  });

  test('builds a dynamic virtual manifest from project effects and serves all UrhoX boot endpoints', async () => {
    const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-wasm-proj-'));
    const sessions = new UrhoXWasmSessionManager();
    const server = http.createServer(async (req, res) => {
      const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const url = new URL(req.url || '/', origin);
      const handled = await handleUrhoXWasmRoute(req, res, url.pathname, url, {
        origin,
        sessions,
        resolveProjectRoot: (key) => (key === 'proj1' ? tmpProject : undefined),
      });
      if (!handled) res.writeHead(404).end();
    });

    try {
      const fxDir = path.join(tmpProject, 'assets', 'Effects', 'Demo');
      const shDir = path.join(tmpProject, 'assets', 'Shaders', 'BLGL');
      fs.mkdirSync(fxDir, { recursive: true });
      fs.mkdirSync(shDir, { recursive: true });
      fs.writeFileSync(
        path.join(fxDir, 'Spark.effect'),
        '<?xml version="1.0"?><ParticleSystem version="2"><Emitter emitterName="S"><Required material="Effects/Demo/Spark.material" emitterDuration="1" emitterLoops="0"/><Spawn><Rate type="Constant" constant="10"/></Spawn><Modules/></Emitter></ParticleSystem>'
      );
      fs.writeFileSync(
        path.join(fxDir, 'Spark.effect.meta'),
        JSON.stringify({ uuid: 'CustomEffectUuid12345678' })
      );
      fs.writeFileSync(
        path.join(fxDir, 'Spark.material'),
        '<material><surfaceshader name="Shaders/BLGL/ParticleAdd.shader"/></material>'
      );
      fs.writeFileSync(
        path.join(shDir, 'ParticleAdd.shader'),
        'shader_type spatial;\nrender_mode shading_model_particle_unlit, blend_add;\n'
      );

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as { port: number };
      const origin = `http://127.0.0.1:${port}`;

      const createdRes = await fetch(`${origin}${URHOX_WASM_SESSIONS_PREFIX}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'project-effects',
          projectKey: 'proj1',
          effectDirs: ['assets/Effects/Demo'],
          title: 'Demo FX',
        }),
      });
      expect(createdRes.status).toBe(200);
      const created = (await createdRes.json()) as {
        ok: boolean;
        sessionId: string;
        gameUrl: string;
        playerUrl: string;
        embedPlayerUrl: string;
        effects: Array<{ id: string; path: string }>;
      };
      expect(created.ok).toBe(true);
      expect(created.effects).toEqual([{ id: 'Spark', label: 'Spark', path: 'Effects/Demo/Spark.effect' }]);

      // Verify latest.json -> engine-*.json -> manifest-*.json -> asset bytes
      const latest = (await (await fetch(created.gameUrl + 'latest.json')).json()) as {
        version: string;
        client: string;
        engine: string;
      };
      const engine = (await (
        await fetch(`${created.gameUrl}${latest.version}/engine-${latest.engine}.json`)
      ).json()) as { tag: string; base_url: string };
      expect(engine.base_url).toBe(`${origin}/api/urhox-wasm/cdn/engine/`);

      const manifest = (await (
        await fetch(`${created.gameUrl}${latest.version}/manifest-${latest.client}.json`)
      ).json()) as {
        entry: string;
        files: Array<{ uuid: string; ext: string; hash: string; fs_path: string }>;
      };
      expect(manifest.entry).toBe('MakerParticleStage.lua');
      const effectEntry = manifest.files.find((f) => f.fs_path === 'Effects/Demo/Spark.effect');
      expect(effectEntry?.uuid).toBe('CustomEffectUuid12345678');

      const assetRes = await fetch(
        `${created.gameUrl}assets/${effectEntry!.uuid}-${effectEntry!.hash}${effectEntry!.ext}`
      );
      expect(assetRes.status).toBe(200);
      expect(await assetRes.text()).toContain('<ParticleSystem version="2">');

      // Verify both top-level and embedded player set COOP/COEP (credentialless) for
      // multithreaded official UrhoX WASM (SharedArrayBuffer) and keep CSP.
      const topPlayer = await fetch(created.playerUrl);
      expect(topPlayer.status).toBe(200);
      expect(topPlayer.headers.get('cross-origin-opener-policy')).toBe('same-origin');
      expect(topPlayer.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
      const topHtml = await topPlayer.text();
      expect(topHtml).toContain('/api/urhox-wasm/cdn/web/src/index.min.js');

      const embedPlayer = await fetch(created.embedPlayerUrl);
      expect(embedPlayer.status).toBe(200);
      expect(embedPlayer.headers.get('cross-origin-opener-policy')).toBe('same-origin');
      expect(embedPlayer.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
      expect(embedPlayer.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    } finally {
      sessions.disposeAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpProject, { recursive: true, force: true });
    }
  });
});
