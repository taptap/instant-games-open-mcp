import http from 'node:http';
import { handleParticles } from '../particles.js';
import { ConsoleError } from '../types.js';
import { createCanvasZip } from '../../canvas/zipArchive.js';
import { getManualMakerPat } from '../../auth/pat.js';

jest.mock('../../auth/pat.js', () => ({ getManualMakerPat: jest.fn() }));
jest.mock('../../auth/jwt.js', () => ({ getManualMakerJwt: () => null }));
jest.mock('../../storage.js', () => ({ loadPat: () => null, loadJwt: () => null }));
const id = '01a2a4dc-a17d-7470-a1d9-a8d46f71ed3e';
const shell =
  'engineReady loadBundle liveControl warmupReady startPlayback liveState hostOrigin + "/api/v1/particles/live-host/"';
function route(suffix: string) {
  const response = new http.ServerResponse(
    new http.IncomingMessage({} as import('node:net').Socket)
  );
  const write = jest.spyOn(response, 'writeHead').mockReturnValue(response);
  const end = jest.spyOn(response, 'end').mockReturnValue(response);
  const input = {
    method: 'GET',
    suffix: 'particles/' + suffix,
    params: new URLSearchParams({ id }),
    resolveRoot: jest.fn(() => '/project'),
    response,
    json: jest.fn(),
    readBody: async () => ({ id, slug: 'flash' }),
  };
  return {
    input,
    write,
    html: () => String(end.mock.calls[0]?.[0]),
    run: () => handleParticles(input),
  };
}
const env = process.env;
beforeEach(() => {
  process.env = {
    ...env,
    TAPTAP_MCP_ENV: 'production',
    TAPTAP_MAKER_WEB_URL: 'https://invalid.example',
  };
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('unexpected request'));
  jest
    .mocked(getManualMakerPat)
    .mockReturnValue({ token: 'fixture' } as NonNullable<ReturnType<typeof getManualMakerPat>>);
});
afterEach(() => {
  process.env = env;
  jest.restoreAllMocks();
});

test.each([
  ['production', 'https://maker.taptap.cn'],
  ['rnd', 'https://fuping.agnt.xd.com'],
])('viewer is sandboxed on the official %s origin', async (environment, origin) => {
  process.env.TAPTAP_MCP_ENV = environment;
  jest.mocked(fetch).mockResolvedValueOnce(
    new Response(shell + ' <!-- compatible change -->', {
      headers: { 'Content-Type': 'text/html' },
    })
  );
  const r = route('viewer');
  await r.run();
  expect(fetch).toHaveBeenCalledWith(
    origin + '/particle-viewer/live-embed.html',
    expect.objectContaining({ redirect: 'error', headers: {} })
  );
  expect(r.html()).toContain(origin + '/api/v1/particles/live-host/');
  expect(r.write).toHaveBeenCalledWith(
    200,
    expect.objectContaining({
      'Cross-Origin-Embedder-Policy': 'credentialless',
      'Content-Security-Policy': expect.stringContaining('sandbox allow-scripts'),
    })
  );
});
test.each([
  '<meta name="maker-particle-viewer-protocol" content="2">' + shell,
  shell.replace('hostOrigin', 'other'),
  '<html>login</html>',
])('incompatible viewer reports liveError immediately', async (html) => {
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(new Response(html, { headers: { 'Content-Type': 'text/html' } }));
  const r = route('viewer');
  await r.run();
  expect(r.html()).toContain('liveError');
});
test('viewer reports a project resolution failure without inserting HTML', async () => {
  const r = route('viewer');
  r.input.resolveRoot.mockImplementation(() => {
    throw new ConsoleError('</script><img>');
  });
  await r.run();
  expect(r.html()).toContain('liveError');
  expect(r.html()).not.toContain('<img>');
  expect(fetch).not.toHaveBeenCalled();
});
test('invalid id and missing credentials are rejected locally', async () => {
  const r = route('preview');
  r.input.params.set('id', '-'.repeat(36));
  await expect(r.run()).rejects.toMatchObject({ status: 400 });
  jest.mocked(getManualMakerPat).mockReturnValue(null);
  await expect(route('list').run()).rejects.toMatchObject({ status: 401 });
  expect(fetch).not.toHaveBeenCalled();
});
test.each([401, 403])('preserves HTTP %i', async (status) => {
  jest.mocked(fetch).mockResolvedValueOnce(new Response('', { status }));
  await expect(route('list').run()).rejects.toMatchObject({ status });
});
test.each([
  ['list', 'not json'],
  ['list', '{"particles":[null],"pagination":{"total":1,"hasMore":false}}'],
  ['thumbnail', 'html'],
  ['preview', 'bad zip'],
])('invalid %s response is a gateway error', async (suffix, value) => {
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(
      new Response(value, { headers: { 'X-Particle-Entry': '%bad', 'Content-Type': 'text/html' } })
    );
  await expect(route(suffix).run()).rejects.toMatchObject({ status: 502 });
});
test('a changed binding blocks import after download', async () => {
  const zip = await createCanvasZip([{ name: 'flash.effect', blob: new Blob(['<effect/>']) }]);
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(
      new Response(await zip.arrayBuffer(), { headers: { 'X-Particle-Entry': 'flash.effect' } })
    );
  const r = route('import');
  r.input.method = 'POST';
  r.input.resolveRoot.mockReturnValueOnce('/other');
  await expect(r.run()).rejects.toMatchObject({ status: 409 });
});
test('client disconnect aborts the download', async () => {
  const r = route('list');
  jest.mocked(fetch).mockImplementationOnce(async (_, init) => {
    r.input.response.emit('close');
    expect(init?.signal?.aborted).toBe(true);
    return new Response('');
  });
  await expect(r.run()).rejects.toMatchObject({ status: 502 });
  expect(jest.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
});
