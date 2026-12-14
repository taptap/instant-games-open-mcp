import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getDefaultMakerHome } from '../../storage.js';
import { consoleSessionStatusOptions } from '../cli.js';
import { ConsoleProjects } from '../projects.js';
import { consoleSessionIdentity, startConsoleServer } from '../server.js';

test('the primary console must match the registered loopback origin, instance and PID', () => {
  const origin = 'http://127.0.0.1:59100';
  const primary = { origin, instanceId: 'primary', pid: 100 };
  expect(consoleSessionIdentity(origin, 'primary', 100, primary)).toMatchObject({
    isPrimarySession: true,
    port: 59100,
    primaryOrigin: origin,
  });
  expect(consoleSessionIdentity(origin, 'stale', 100, primary).isPrimarySession).toBe(false);
  expect(consoleSessionIdentity(origin, 'primary', 101, primary).isPrimarySession).toBe(false);
  expect(
    consoleSessionIdentity('http://127.0.0.1:59101', 'primary', 100, primary).isPrimarySession
  ).toBe(false);
  expect(consoleSessionIdentity(origin, 'primary', 100)).toMatchObject({
    isPrimarySession: false,
    primaryOrigin: null,
  });
});

test('status reports the registered default console from both Home directories', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-console-sessions-'));
  const previousHome = process.env.TAPTAP_MAKER_HOME;
  const mockHome = jest.spyOn(os, 'homedir').mockReturnValue(temp);
  const formal = getDefaultMakerHome();
  const isolated = path.join(temp, 'isolated');
  const servers: Array<Awaited<ReturnType<typeof startConsoleServer>>> = [];
  const file = (home: string) => path.join(home, 'console', 'session.json');
  const start = async (home: string, register = true) => {
    const instanceId = randomUUID();
    process.env.TAPTAP_MAKER_HOME = home;
    fs.mkdirSync(path.dirname(file(home)), { recursive: true });
    const server = await startConsoleServer({
      registry: new ConsoleProjects(path.join(home, 'registry.json')),
      execute: async () => ({ ok: true }),
      html: '',
      version: 'test',
      instanceId,
      ...consoleSessionStatusOptions(),
    });
    servers.push(server);
    if (register)
      fs.writeFileSync(
        file(home),
        JSON.stringify({
          schema: 1,
          origin: server.origin,
          pid: process.pid,
          instanceId,
          launcher: 'test',
        })
      );
    return server.origin;
  };
  const status = async (origin: string) => {
    const response = await fetch(origin + '/api/maker/console/status');
    expect(response.status).toBe(200);
    return response.json();
  };
  try {
    const primaryOrigin = await start(formal);
    const isolatedOrigin = await start(isolated);
    const temporaryOrigin = await start(formal, false);
    expect(await status(primaryOrigin)).toMatchObject({
      isPrimarySession: true,
      isIsolatedHome: false,
      primaryOrigin,
    });
    expect(await status(isolatedOrigin)).toMatchObject({
      isPrimarySession: false,
      isIsolatedHome: true,
      primaryOrigin,
      origin: isolatedOrigin,
    });
    expect(await status(temporaryOrigin)).toMatchObject({
      isPrimarySession: false,
      isIsolatedHome: false,
      primaryOrigin,
      origin: temporaryOrigin,
    });
    fs.writeFileSync(file(formal), '{invalid');
    expect(await status(isolatedOrigin)).toMatchObject({
      isPrimarySession: false,
      isIsolatedHome: true,
      primaryOrigin: null,
    });
    expect(await status(primaryOrigin)).toMatchObject({
      isPrimarySession: false,
      primaryOrigin: null,
    });
  } finally {
    await Promise.all(servers.map((server) => server.close()));
    if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = previousHome;
    mockHome.mockRestore();
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
