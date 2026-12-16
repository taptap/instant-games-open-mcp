import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startPreviewAssetServer } from '../maker/preview/assets.js';

let root: string;
let server: Awaited<ReturnType<typeof startPreviewAssetServer>> | undefined;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-preview-assets-')));
  fs.mkdirSync(path.join(root, 'dist', '1'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist', 'assets'));
  fs.writeFileSync(path.join(root, 'dist', 'latest.json'), '{"version":"1","client":"abcd"}');
  fs.writeFileSync(
    path.join(root, 'dist', '1', 'manifest-abcd.json'),
    JSON.stringify({
      target: 'client',
      files: [{ uuid: 'script', hash: '1234', ext: '.lua' }],
    })
  );
  fs.writeFileSync(path.join(root, 'dist', 'assets', 'script-1234.lua'), 'ROUND_ONE');
  fs.writeFileSync(path.join(root, 'dist', 'project.json'), '{}');
  fs.writeFileSync(path.join(root, 'dist', '1', 'manifest-server.json'), 'PRIVATE_SERVER');
  fs.writeFileSync(path.join(root, 'private.json'), 'PRIVATE');
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

function request(url: string, headers: Record<string, string> = {}, method = 'GET') {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = http.request(url, { headers, method }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode!, body }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

test('serves only the current client build through an ephemeral loopback URL', async () => {
  server = await startPreviewAssetServer(root);
  expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{64}\/$/);
  expect(await request(server.url + 'latest.json?_t=123')).toMatchObject({ status: 200 });
  expect(await request(server.url + '1/manifest-abcd.json')).toMatchObject({ status: 200 });
  expect(await request(server.url + 'assets/script-1234.lua')).toEqual({
    status: 200,
    body: 'ROUND_ONE',
  });
  expect(await request(server.url + 'project.json')).toMatchObject({ status: 200 });
  expect(await request(server.url + '1/manifest-server.json')).toMatchObject({ status: 404 });
  expect(await request(server.url + 'private.json')).toMatchObject({ status: 404 });
});

test('rejects unauthenticated, browser-origin, rebound-host and mutation requests', async () => {
  server = await startPreviewAssetServer(root);
  expect(await request(new URL('/latest.json', server.url).href)).toMatchObject({ status: 404 });
  expect(
    await request(server.url + 'latest.json', { Origin: 'https://example.test' })
  ).toMatchObject({
    status: 403,
  });
  expect(await request(server.url + 'latest.json', { Host: 'attacker.test' })).toMatchObject({
    status: 403,
  });
  expect(await request(server.url + 'latest.json', {}, 'POST')).toMatchObject({ status: 405 });
  expect(await request(server.url + '%2e%2e%2fprivate.json')).toMatchObject({ status: 404 });
});

test('supports head and byte ranges without buffering assets', async () => {
  server = await startPreviewAssetServer(root);
  expect(await request(server.url + 'assets/script-1234.lua', {}, 'HEAD')).toEqual({
    status: 200,
    body: '',
  });
  expect(await request(server.url + 'assets/script-1234.lua', { Range: 'bytes=0-4' })).toEqual({
    status: 206,
    body: 'ROUND',
  });
  expect(
    await request(server.url + 'assets/script-1234.lua', { Range: 'bytes=999-' })
  ).toMatchObject({
    status: 416,
  });
});

test('rejects an allowed file replaced with an external symlink', async () => {
  server = await startPreviewAssetServer(root);
  const asset = path.join(root, 'dist', 'assets', 'script-1234.lua');
  fs.unlinkSync(asset);
  fs.symlinkSync(path.join(root, 'private.json'), asset);
  expect(await request(server.url + 'assets/script-1234.lua')).toMatchObject({ status: 404 });
});

test('close is idempotent and releases the listening port', async () => {
  server = await startPreviewAssetServer(root);
  await Promise.all([server.close(), server.close()]);
  await expect(request(server.url + 'latest.json')).rejects.toThrow();
});

test('an already aborted launch does not open a server', async () => {
  const abort = new AbortController();
  abort.abort();
  await expect(startPreviewAssetServer(root, abort.signal)).rejects.toThrow('CANCELLED');
});

test('abort closes a running asset endpoint', async () => {
  const abort = new AbortController();
  server = await startPreviewAssetServer(root, abort.signal);
  abort.abort();
  await server.close();
  await expect(request(server.url + 'latest.json')).rejects.toThrow();
});

test('each launch has a new access path and cannot read another project', async () => {
  server = await startPreviewAssetServer(root);
  const second = await startPreviewAssetServer(root);
  try {
    const wrong = new URL(server.url);
    wrong.pathname = new URL(second.url).pathname + 'latest.json';
    expect(await request(wrong.href)).toMatchObject({ status: 404 });
  } finally {
    await second.close();
  }
});

test('web player mode serves fixed production debug query and enforces allowlist & origin checks', async () => {
  fs.writeFileSync(
    path.join(root, 'dist/latest.json'),
    JSON.stringify({ version: '1', client: 'abcd', engine: 'cafe' })
  );
  for (const name of ['version', 'project', 'engine-cafe'])
    fs.writeFileSync(path.join(root, 'dist/1', name + '.json'), '{}');
  server = await startPreviewAssetServer(root, undefined, {
    hostname: '127.0.0.1',
    port: 0,
    playerHtml: '<title>Player</title>',
    authMode: 'player',
    game: 'p_test',
  });
  const origin = new URL(server.url).origin;
  const page = await fetch(origin, { redirect: 'manual' });
  const playerUrl = new URL(page.headers.get('location')!, origin);
  expect(page.status).toBe(302);
  expect(Object.fromEntries(playerUrl.searchParams)).toEqual({
    game_url: server.url,
    game: 'p_test',
    tag: 'debug',
    production: '',
    server: 'e.production.spark.xd.com',
    useSSL: '1',
  });
  expect(await request(playerUrl.href, { 'Sec-Fetch-Site': 'none' })).toEqual({
    status: 200,
    body: '<title>Player</title>',
  });
  expect((await request(playerUrl.href + '&skip_login=1')).status).toBe(400);
  const headers = { Origin: origin, 'Sec-Fetch-Site': 'same-origin' };
  expect((await request(origin + '/env.json', headers)).body).toBe('{"env":"production"}');
  expect((await request(server.url + '1/engine-cafe.json', headers)).status).toBe(200);
  expect((await request(server.url + 'assets/script-1234.lua', headers)).body).toBe('ROUND_ONE');
  expect((await request(server.url + '1/manifest-server.json', headers)).status).toBe(404);
  expect(
    (await request(server.url + 'project.json', { Origin: 'https://unrelated.test' })).status
  ).toBe(403);
  expect((await request(origin, { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
  // Top-level browser navigation from the local console (127.0.0.1 -> maker-*.localhost) sends
  // Sec-Fetch-Site: cross-site with Sec-Fetch-Mode: navigate and Sec-Fetch-Dest: document.
  const navHeaders = {
    'Sec-Fetch-Site': 'cross-site',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Dest': 'document',
  };
  expect((await request(origin, navHeaders)).status).toBe(302);
  expect((await request(playerUrl.href, navHeaders)).status).toBe(200);
  // Subresource / iframe requests from cross-site remain blocked even with navigation headers.
  expect((await request(server.url + 'latest.json', navHeaders)).status).toBe(403);
  expect(
    (
      await request(playerUrl.href, {
        'Sec-Fetch-Site': 'cross-site',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': 'iframe',
      })
    ).status
  ).toBe(403);
});

test('web guest mode serves only game_url without login gateway parameters', async () => {
  fs.writeFileSync(
    path.join(root, 'dist/latest.json'),
    JSON.stringify({ version: '1', client: 'abcd', engine: 'cafe' })
  );
  for (const name of ['version', 'project', 'engine-cafe'])
    fs.writeFileSync(path.join(root, 'dist/1', name + '.json'), '{}');
  server = await startPreviewAssetServer(root, undefined, {
    hostname: '127.0.0.1',
    port: 0,
    playerHtml: '<head><script>skip</script></head>',
    authMode: 'guest',
  });
  const origin = new URL(server.url).origin;
  const page = await fetch(origin, { redirect: 'manual' });
  const playerUrl = new URL(page.headers.get('location')!, origin);
  expect(page.status).toBe(302);
  expect(Object.fromEntries(playerUrl.searchParams)).toEqual({
    game_url: server.url,
  });
  expect(await request(playerUrl.href, { 'Sec-Fetch-Site': 'none' })).toEqual({
    status: 200,
    body: '<head><script>skip</script></head>',
  });
  expect((await request(playerUrl.href + '&game=p_test')).status).toBe(400);
});

test('web guest multiplayer mode forwards directConnectParams with useSSL=1 for ws-gate routing', async () => {
  fs.writeFileSync(
    path.join(root, 'dist/latest.json'),
    JSON.stringify({ version: '1', client: 'abcd', engine: 'cafe' })
  );
  for (const name of ['version', 'project', 'engine-cafe'])
    fs.writeFileSync(path.join(root, 'dist/1', name + '.json'), '{}');
  const directConnectParams = Buffer.from(
    JSON.stringify({
      userId: 10001,
      connectInfo: { pod_ip: '127.0.0.1', server_port: 0, ws_port: 8888 },
    })
  ).toString('base64');
  server = await startPreviewAssetServer(root, undefined, {
    hostname: '127.0.0.1',
    port: 0,
    playerHtml: '<head><script>skip</script></head>',
    authMode: 'guest',
    directConnectParams,
  });
  const origin = new URL(server.url).origin;
  const page = await fetch(origin, { redirect: 'manual' });
  const playerUrl = new URL(page.headers.get('location')!, origin);
  expect(page.status).toBe(302);
  expect(Object.fromEntries(playerUrl.searchParams)).toEqual({
    game_url: server.url,
    production: '',
    server: 'entrance-new-pd.spark.xd.com',
    tag: 'debug',
    useSSL: '1',
    directConnectParams,
  });
  expect(await request(playerUrl.href, { 'Sec-Fetch-Site': 'none' })).toEqual({
    status: 200,
    body: '<head><script>skip</script></head>',
  });
});

test('serves zero-copy assets mapped via asset-map.json directly from original project and blocks traversal', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-asset-map-project-'));
  try {
    const projectReal = fs.realpathSync(project);
    fs.mkdirSync(path.join(projectReal, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(projectReal, 'scripts/main.lua'), 'ZERO_COPY_LUA');
    fs.rmSync(path.join(root, 'dist/assets/script-1234.lua'));
    fs.writeFileSync(
      path.join(root, 'dist/asset-map.json'),
      JSON.stringify({ schema: 1, files: { 'script-1234.lua': 'scripts/main.lua' } })
    );
    server = await startPreviewAssetServer(root, undefined, undefined, projectReal);
    expect(await request(server.url + 'assets/script-1234.lua')).toEqual({
      status: 200,
      body: 'ZERO_COPY_LUA',
    });
    await server.close();
    server = undefined;

    // Path traversal in asset-map.json must be rejected
    fs.writeFileSync(
      path.join(root, 'dist/asset-map.json'),
      JSON.stringify({ schema: 1, files: { 'script-1234.lua': '../outside.lua' } })
    );
    await expect(startPreviewAssetServer(root, undefined, undefined, projectReal)).rejects.toThrow(
      'Invalid local preview asset'
    );
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('web preview auto-stop callback fires after last tab leaves unless reloaded within grace period', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-asset-leave-project-'));
  try {
    const projectReal = fs.realpathSync(project);
    fs.writeFileSync(
      path.join(root, 'dist/latest.json'),
      JSON.stringify({ version: '1', client: 'abcd', engine: 'cafe' })
    );
    for (const name of ['version', 'project', 'engine-cafe'])
      fs.writeFileSync(path.join(root, 'dist/1', name + '.json'), '{}');

    let closedCount = 0;
    server = await startPreviewAssetServer(root, undefined, {
      hostname: '127.0.0.1',
      port: 0,
      playerHtml: '<head></head>',
      authMode: 'guest',
      projectRoot: projectReal,
      enableLiveDev: true,
      clientCloseGraceMs: 80,
      onAllClientsClosed: () => {
        closedCount += 1;
      },
    });
    const origin = new URL(server.url).origin;

    // Two tabs connect; closing only tab1 must NOT trigger auto-stop
    expect((await fetch(origin + '/ui-live/events?since=0&tabId=tab1')).status).toBe(200);
    expect((await fetch(origin + '/ui-live/events?since=0&tabId=tab2')).status).toBe(200);
    expect((await fetch(origin + '/ui-live/leave?tabId=tab1', { method: 'POST' })).status).toBe(
      204
    );
    await new Promise((resolve) => setTimeout(resolve, 130));
    expect(closedCount).toBe(0);

    // Tab2 leaves, then page immediately reloads GET / -> cancels grace timer
    expect((await fetch(origin + '/ui-live/leave?tabId=tab2', { method: 'POST' })).status).toBe(
      204
    );
    expect((await fetch(origin + '/', { redirect: 'manual' })).status).toBe(302);
    await new Promise((resolve) => setTimeout(resolve, 130));
    expect(closedCount).toBe(0);

    // Reloaded tab3 connects and then closes without reload -> triggers auto-stop
    expect((await fetch(origin + '/ui-live/events?since=0&tabId=tab3')).status).toBe(200);
    expect((await fetch(origin + '/ui-live/leave?tabId=tab3', { method: 'POST' })).status).toBe(
      204
    );
    await new Promise((resolve) => setTimeout(resolve, 130));
    expect(closedCount).toBe(1);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});
