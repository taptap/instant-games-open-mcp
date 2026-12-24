import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { runInNewContext } from 'node:vm';
import { buildFixBuildFailurePayload } from '../agentBridge.js';
import { startConsoleServer } from '../server.js';
import { ConsoleProjects } from '../projects.js';
import { consoleScript } from '../webScript.js';
import type { ConsoleExecutor } from '../types.js';

interface IpcClient {
  socket: net.Socket;
  send: (msg: Record<string, unknown>) => void;
  nextMessage: (
    predicate?: (msg: Record<string, unknown>) => boolean,
    timeoutMs?: number
  ) => Promise<Record<string, unknown>>;
  close: () => Promise<void>;
}

async function connectIpc(ipcPath: string): Promise<IpcClient> {
  const socket = await new Promise<net.Socket>((resolve, reject) => {
    const s = net.createConnection({ path: ipcPath });
    s.once('connect', () => resolve(s));
    s.once('error', reject);
  });
  const inbox: Array<Record<string, unknown>> = [];
  const waiters: Array<{
    predicate: (msg: Record<string, unknown>) => boolean;
    resolve: (msg: Record<string, unknown>) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  const rl = readline.createInterface({ input: socket, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line) as Record<string, unknown>;
    const idx = waiters.findIndex((w) => w.predicate(msg));
    if (idx >= 0) {
      const [w] = waiters.splice(idx, 1);
      clearTimeout(w.timer);
      w.resolve(msg);
    } else {
      inbox.push(msg);
    }
  });

  const nextMessage = (
    predicate: (msg: Record<string, unknown>) => boolean = () => true,
    timeoutMs = 3000
  ): Promise<Record<string, unknown>> => {
    const idx = inbox.findIndex(predicate);
    if (idx >= 0) {
      return Promise.resolve(inbox.splice(idx, 1)[0]);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = waiters.findIndex((w) => w.resolve === resolve);
        if (i >= 0) waiters.splice(i, 1);
        reject(new Error('Timed out waiting for IPC message.'));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  };

  return {
    socket,
    send: (msg) => {
      socket.write(`${JSON.stringify(msg)}\n`);
    },
    nextMessage,
    close: async () => {
      rl.close();
      await new Promise<void>((resolve) => {
        if (socket.destroyed) return resolve();
        socket.once('close', () => resolve());
        socket.destroy();
      });
    },
  };
}

function makeFakeMakerProject(root: string, name: string, projectId: string): string {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, '.maker-mcp'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, '.maker-mcp', 'config.json'),
    JSON.stringify({ project_id: projectId, app_id: projectId }),
    'utf8'
  );
  return fs.realpathSync.native(dir);
}

async function waitForTaskSettled(
  origin: string,
  taskId: string
): Promise<Record<string, unknown>> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const res = await fetch(`${origin}/api/state`);
    const body = (await res.json()) as { tasks: Array<Record<string, unknown>> };
    const found = body.tasks.find((item) => item.id === taskId);
    if (found && found.status !== 'running') return found;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Task ${taskId} did not settle in time.`);
}

async function waitForBridgeSession(
  origin: string,
  projectKey: string,
  expectedSessionId: string | null
): Promise<void> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const res = await fetch(`${origin}/api/state?project=${encodeURIComponent(projectKey)}`);
    const body = (await res.json()) as {
      agentBridge?: { projectKey: string; session: { sessionId: string } | null };
    };
    const actual = body.agentBridge?.session?.sessionId ?? null;
    if (actual === expectedSessionId) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Bridge session for ${projectKey} did not reach ${String(expectedSessionId)}.`);
}

async function waitWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

describe('ConsoleAgentBridge (1-project-1-session Cindy IPC & 2h idle reclaim)', () => {
  const tempRoots: string[] = [];

  afterEach(() => {
    for (const root of tempRoots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  function createTempRoot(): string {
    // Use short /tmp path on Unix to stay well below macOS sun_path (104 bytes) limit in tests.
    const base = process.platform === 'win32' ? os.tmpdir() : '/tmp';
    const root = fs.mkdtempSync(path.join(base, 'tm-ab-'));
    tempRoots.push(root);
    return root;
  }

  test('consoleScript compiles cleanly with slim Cindy button and heartbeat lease', () => {
    expect(() => new Function(consoleScript)).not.toThrow();
    expect(consoleScript).toContain('/api/agent-bridge/dispatch');
    expect(consoleScript).toContain('appendBuildErrorAiControls');
    expect(consoleScript).toContain("sendActivity(true, false, 'heartbeat')");
  });

  test('frontend dispatch button locks as uncertain on transport error and only retries on explicit rejected', async () => {
    interface MockEl {
      tagName: string;
      textContent: string;
      className: string;
      hidden: boolean;
      disabled: boolean;
      dataset: Record<string, string>;
      children: MockEl[];
      listeners: Record<string, Array<() => Promise<void> | void>>;
      classList: { add: (cls: string) => void; remove: (cls: string) => void };
      append: (...items: MockEl[]) => void;
      prepend: (...items: MockEl[]) => void;
      replaceChildren: (...items: MockEl[]) => void;
      setAttribute: () => void;
      addEventListener: (event: string, fn: () => Promise<void> | void) => void;
      querySelectorAll: () => MockEl[];
    }
    const makeEl = (tag: string): MockEl => {
      const el: MockEl = {
        tagName: tag,
        textContent: '',
        className: '',
        hidden: false,
        disabled: false,
        dataset: {},
        children: [],
        listeners: {},
        classList: {
          add: (cls: string) => {
            el.className = `${el.className} ${cls}`.trim();
          },
          remove: () => {},
        },
        append: (...items: MockEl[]) => {
          el.children.push(...items);
        },
        prepend: (...items: MockEl[]) => {
          el.children.unshift(...items);
        },
        replaceChildren: (...items: MockEl[]) => {
          el.children = [...items];
        },
        setAttribute: () => {},
        addEventListener: (event, fn) => {
          (el.listeners[event] ||= []).push(fn);
        },
        querySelectorAll: () => [],
      };
      return el;
    };

    const runScenario = (
      fetchImpl: (url: string, init?: { method?: string; body?: string }) => Promise<unknown>
    ) => {
      const fetchMock = jest.fn(fetchImpl);
      const notifyMock = jest.fn();
      const exposed = consoleScript.replace(
        /\}\)\(\);\s*$/,
        `return {
          appendBuildErrorAiControls,
          setBridgeState: (projectKey, session) => {
            state = {
              projects: [{ key: projectKey, name: 'TestGame', valid: true }],
              tasks: [],
              agentBridge: { projectKey, session },
            };
            notify = __notify;
          },
        };})();`
      );
      const win: Record<string, unknown> = {
        setTimeout,
        clearTimeout,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      };
      win.parent = win;
      const api = runInNewContext(exposed, {
        Date,
        URL,
        URLSearchParams,
        TextDecoder,
        Event,
        AbortController,
        matchMedia: jest.fn(() => ({ matches: false, addEventListener: jest.fn() })),
        requestAnimationFrame: jest.fn(() => 0),
        cancelAnimationFrame: jest.fn(),
        setTimeout,
        clearTimeout,
        setInterval: jest.fn(() => 1),
        clearInterval: jest.fn(),
        console,
        fetch: fetchMock,
        __notify: notifyMock,
        location: { hash: '', search: '', href: 'http://127.0.0.1:1234/' },
        history: { replaceState: jest.fn() },
        sessionStorage: { getItem: () => null, setItem: () => {} },
        localStorage: { getItem: () => null, setItem: () => {} },
        document: {
          hidden: false,
          documentElement: { dataset: { theme: 'dark' } },
          addEventListener: jest.fn(),
          createElement: makeEl,
          createElementNS: (_ns: string, tag: string) => makeEl(tag),
          createTextNode: (v: string) => ({ textContent: v }),
          createDocumentFragment: () => makeEl('fragment'),
          getElementById: () => makeEl('div'),
          querySelectorAll: () => [],
        },
        window: win,
      }) as {
        appendBuildErrorAiControls: (
          container: MockEl,
          task: Record<string, unknown>,
          opts?: Record<string, unknown>
        ) => void;
        setBridgeState: (
          projectKey: string,
          session: { sessionId: string; label: string; hostKind: string }
        ) => void;
      };
      api.setBridgeState('proj-1', { sessionId: 'sess-1', label: '主对话', hostKind: 'cindy' });
      const container = makeEl('div');
      api.appendBuildErrorAiControls(
        container,
        { id: 'task-1', projectKey: 'proj-1', action: 'build', status: 'failed', error: 'err' },
        { dialogMode: true }
      );
      const actions = container.children[0];
      const statusEl = container.children[1];
      const sendBtn = actions.children[0];
      return { api, fetchMock, notifyMock, sendBtn, statusEl };
    };

    // Case 1: Server may have dispatched, but fetch/response throws -> must lock as uncertain and never send a 2nd request
    const s1 = runScenario(async () => {
      throw new Error('network reset');
    });
    await s1.sendBtn.listeners.click[0]();
    expect(s1.fetchMock).toHaveBeenCalledTimes(1);
    expect(s1.sendBtn.disabled).toBe(true);
    expect(s1.sendBtn.textContent).toContain('未确认');
    expect(s1.statusEl.className).toContain('is-warn');
    await s1.sendBtn.listeners.click[0]();
    expect(s1.fetchMock).toHaveBeenCalledTimes(1);

    // Case 2: Explicit rejected (e.g. SESSION_SUPERSEDED) -> re-enables button, refreshes state, and retry uses latest sessionId
    const dispatchBodies: Array<Record<string, unknown>> = [];
    let statePolls = 0;
    const s2 = runScenario(async (url, init) => {
      if (url === '/api/state') {
        statePolls++;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            projects: [{ key: 'proj-1', name: 'TestGame', valid: true }],
            tasks: [],
            agentBridge: {
              projectKey: 'proj-1',
              session: { sessionId: 'sess-2', label: '新对话', hostKind: 'cindy' },
            },
          }),
        };
      }
      if (url !== '/api/agent-bridge/dispatch') {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      const parsed = JSON.parse(init?.body || '{}') as Record<string, unknown>;
      dispatchBodies.push(parsed);
      return {
        ok: true,
        status: 200,
        json: async () =>
          dispatchBodies.length === 1
            ? {
                ok: false,
                status: 'rejected',
                code: 'SESSION_SUPERSEDED',
                message: '会话已变更，请重试',
              }
            : { ok: true, status: 'accepted', message: '已投递' },
      };
    });
    await s2.sendBtn.listeners.click[0]();
    expect(dispatchBodies).toHaveLength(1);
    expect(dispatchBodies[0].sessionId).toBe('sess-1');
    expect(statePolls).toBeGreaterThanOrEqual(1);
    expect(s2.sendBtn.disabled).toBe(false);
    expect(s2.statusEl.className).toContain('is-err');

    // Simulate refreshed session state before manual retry -> retry uses new sess-2
    s2.api.setBridgeState('proj-1', { sessionId: 'sess-2', label: '新对话', hostKind: 'cindy' });
    await s2.sendBtn.listeners.click[0]();
    expect(dispatchBodies).toHaveLength(2);
    expect(dispatchBodies[1].sessionId).toBe('sess-2');
    expect(s2.sendBtn.disabled).toBe(true);
    expect(s2.statusEl.className).toContain('is-ok');

    // After accepted, clicking again must not send a 3rd request
    await s2.sendBtn.listeners.click[0]();
    expect(dispatchBodies).toHaveLength(2);
  });

  test('enforces 1-project-1-session takeover, multi-project isolation, dedup, and origin checks', async () => {
    const root = createTempRoot();
    const projectADir = makeFakeMakerProject(root, 'game-a', 'proj_a');
    const projectBDir = makeFakeMakerProject(root, 'game-b', 'proj_b');
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const projectA = registry.add(projectADir);
    const projectB = registry.add(projectBDir);

    const execute: ConsoleExecutor = async ({ action }) => {
      if (action === 'build') {
        throw new Error('Lua syntax error in scripts/main.lua:42 near token "end"');
      }
      return { ok: true };
    };

    const server = await startConsoleServer({
      registry,
      execute,
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-test-1',
      agentBridgeDir: path.join(root, 'bridge'),
      agentBridgeAckTimeoutMs: 1500,
    });

    try {
      expect(server.agentBridge.ipcPath).toBeTruthy();

      const health = (await (await fetch(`${server.origin}/api/health`)).json()) as {
        bridgeIpcPath?: string;
      };
      expect(health.bridgeIpcPath).toBe(server.agentBridge.ipcPath);

      const startBuild = async (projectKey: string) => {
        const resp = await fetch(`${server.origin}/api/tasks`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({ projectKey, action: 'build' }),
        });
        expect(resp.status).toBe(202);
        const created = (await resp.json()) as { id: string };
        const settled = await waitForTaskSettled(server.origin, created.id);
        expect(settled.status).toBe('failed');
        return created.id;
      };
      const buildTaskA = await startBuild(projectA.key);
      const buildTaskB = await startBuild(projectB.key);

      const client1 = await connectIpc(server.agentBridge.ipcPath!);
      const client2 = await connectIpc(server.agentBridge.ipcPath!);
      try {
        const hello = await client1.nextMessage((m) => m.type === 'hello');
        expect(hello.instanceId).toBe('inst-test-1');
        await client2.nextMessage((m) => m.type === 'hello');

        // Register S1 on Project A and SB on Project B on client1
        client1.send({
          type: 'register',
          sessionId: 'sess-a-1',
          projectPath: projectADir,
          label: '项目 A 对话 1',
          hostKind: 'cindy',
        });
        const regA1 = await client1.nextMessage(
          (m) => m.type === 'registered' && m.sessionId === 'sess-a-1'
        );
        expect(regA1.ok).toBe(true);
        expect(regA1.projectKey).toBe(projectA.key);

        client1.send({
          type: 'register',
          sessionId: 'sess-b-1',
          projectKey: projectB.key,
          label: '项目 B 对话',
          hostKind: 'cindy',
        });
        const regB1 = await client1.nextMessage(
          (m) => m.type === 'registered' && m.sessionId === 'sess-b-1'
        );
        expect(regB1.ok).toBe(true);

        // /api/state without project header/query omits agentBridge
        const stateNoProj = (await (await fetch(`${server.origin}/api/state`)).json()) as {
          agentBridge?: unknown;
        };
        expect(stateNoProj.agentBridge).toBeUndefined();

        // /api/state with X-Maker-Project-Key returns ONLY that single project's session, no paths
        const stateA = (await (
          await fetch(`${server.origin}/api/state`, {
            headers: { 'X-Maker-Project-Key': projectA.key },
          })
        ).json()) as {
          agentBridge?: {
            projectKey: string;
            session: { sessionId: string; label: string; hostKind: string } | null;
          };
        };
        expect(stateA.agentBridge).toEqual({
          projectKey: projectA.key,
          session: {
            sessionId: 'sess-a-1',
            label: '项目 A 对话 1',
            hostKind: 'cindy',
            hostName: 'Cindy',
          },
        });
        expect(JSON.stringify(stateA.agentBridge)).not.toContain(projectADir);

        // Same-project conflict: client2 registers sess-a-2 on Project A -> takes over & notifies client1
        client2.send({
          type: 'register',
          sessionId: 'sess-a-2',
          projectKey: projectA.key,
          label: '项目 A 新对话 2',
          hostKind: 'cindy',
        });
        const [regA2, superseded] = await Promise.all([
          client2.nextMessage((m) => m.type === 'registered' && m.sessionId === 'sess-a-2'),
          client1.nextMessage((m) => m.type === 'superseded' && m.sessionId === 'sess-a-1'),
        ]);
        expect(regA2.ok).toBe(true);
        expect(regA2.replacedSessionId).toBe('sess-a-1');
        expect(superseded.projectKey).toBe(projectA.key);
        expect(superseded.replacedBySessionId).toBe('sess-a-2');

        // Project A now points exclusively to sess-a-2; Project B is unaffected
        await waitForBridgeSession(server.origin, projectA.key, 'sess-a-2');
        await waitForBridgeSession(server.origin, projectB.key, 'sess-b-1');

        // Stale dispatch for superseded sess-a-1 is rejected
        const staleRes = await fetch(`${server.origin}/api/agent-bridge/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({
            projectKey: projectA.key,
            sessionId: 'sess-a-1',
            requestKey: 'req-stale-1',
            action: 'fix_build_failure',
            taskId: buildTaskA,
          }),
        });
        expect(staleRes.status).toBe(200);
        const staleBody = (await staleRes.json()) as {
          ok: boolean;
          status: string;
          code?: string;
        };
        expect(staleBody.ok).toBe(false);
        expect(staleBody.status).toBe('rejected');
        expect(staleBody.code).toBe('SESSION_SUPERSEDED');

        // Cross-origin write is rejected with 403
        const crossOrigin = await fetch(`${server.origin}/api/agent-bridge/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
          body: JSON.stringify({
            projectKey: projectA.key,
            sessionId: 'sess-a-2',
            requestKey: 'req-evil-1',
            action: 'fix_build_failure',
            taskId: buildTaskA,
          }),
        });
        expect(crossOrigin.status).toBe(403);

        // Cross-project taskId is rejected with 400
        const crossProj = await fetch(`${server.origin}/api/agent-bridge/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({
            projectKey: projectA.key,
            sessionId: 'sess-a-2',
            requestKey: 'req-cross-proj',
            action: 'fix_build_failure',
            taskId: buildTaskB,
          }),
        });
        expect(crossProj.status).toBe(400);

        // Valid dispatch reaches client2 and returns accepted after ACK
        const dispatchPromise = fetch(`${server.origin}/api/agent-bridge/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({
            projectKey: projectA.key,
            sessionId: 'sess-a-2',
            requestKey: 'req-valid-1',
            action: 'fix_build_failure',
            taskId: buildTaskA,
          }),
        });
        const frame = await client2.nextMessage((m) => m.type === 'dispatch');
        expect(frame.sessionId).toBe('sess-a-2');
        expect(frame.projectKey).toBe(projectA.key);
        expect(frame.requestKey).toBe('req-valid-1');
        expect(frame.action).toBe('fix_build_failure');
        expect(typeof frame.text).toBe('string');
        expect(typeof frame.context).toBe('string');
        expect(String(frame.context)).toContain('scripts/main.lua:42');

        client2.send({
          type: 'ack',
          requestKey: 'req-valid-1',
          status: 'accepted',
          message: '已投递到 Cindy 对话。',
        });

        const dispatchResp = await dispatchPromise;
        expect(dispatchResp.status).toBe(200);
        const dispatchBody = (await dispatchResp.json()) as {
          ok: boolean;
          status: string;
          sessionId?: string;
        };
        expect(dispatchBody.ok).toBe(true);
        expect(dispatchBody.status).toBe('accepted');
        expect(dispatchBody.sessionId).toBe('sess-a-2');

        // Replaying the same requestKey returns cached result without resending to client2
        const replayResp = await fetch(`${server.origin}/api/agent-bridge/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({
            projectKey: projectA.key,
            sessionId: 'sess-a-2',
            requestKey: 'req-valid-1',
            action: 'fix_build_failure',
            taskId: buildTaskA,
          }),
        });
        expect(replayResp.status).toBe(200);
        const replayBody = (await replayResp.json()) as { ok: boolean; status: string };
        expect(replayBody.ok).toBe(true);
        expect(replayBody.status).toBe('accepted');
      } finally {
        await client1.close();
        await client2.close();
      }

      // Disconnecting clears Project A & B bindings cleanly
      await waitForBridgeSession(server.origin, projectA.key, null);
      await waitForBridgeSession(server.origin, projectB.key, null);
    } finally {
      await server.close();
    }
  });

  test('isolates concurrent dispatches with the same requestKey across separate IPC connections', async () => {
    const root = createTempRoot();
    const projectADir = makeFakeMakerProject(root, 'game-a', 'proj_a');
    const projectBDir = makeFakeMakerProject(root, 'game-b', 'proj_b');
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const projectA = registry.add(projectADir);
    const projectB = registry.add(projectBDir);

    const server = await startConsoleServer({
      registry,
      execute: async () => {
        throw new Error('Compile failed');
      },
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-concurrent-1',
      agentBridgeDir: path.join(root, 'bridge'),
      agentBridgeAckTimeoutMs: 2000,
    });

    try {
      const startBuild = async (projectKey: string) => {
        const resp = await fetch(`${server.origin}/api/tasks`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({ projectKey, action: 'build' }),
        });
        const created = (await resp.json()) as { id: string };
        await waitForTaskSettled(server.origin, created.id);
        return created.id;
      };
      const taskA = await startBuild(projectA.key);
      const taskB = await startBuild(projectB.key);

      const clientA = await connectIpc(server.agentBridge.ipcPath!);
      const clientB = await connectIpc(server.agentBridge.ipcPath!);
      try {
        await Promise.all([
          clientA.nextMessage((m) => m.type === 'hello'),
          clientB.nextMessage((m) => m.type === 'hello'),
        ]);
        clientA.send({
          type: 'register',
          sessionId: 'sess-a',
          projectKey: projectA.key,
          label: 'A',
          hostKind: 'cindy',
        });
        clientB.send({
          type: 'register',
          sessionId: 'sess-b',
          projectKey: projectB.key,
          label: 'B',
          hostKind: 'cindy',
        });
        await Promise.all([
          clientA.nextMessage((m) => m.type === 'registered'),
          clientB.nextMessage((m) => m.type === 'registered'),
        ]);

        const sharedKey = 'req-shared-same-key';
        const reqA = fetch(`${server.origin}/api/agent-bridge/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({
            projectKey: projectA.key,
            sessionId: 'sess-a',
            requestKey: sharedKey,
            action: 'fix_build_failure',
            taskId: taskA,
          }),
        });
        const reqB = fetch(`${server.origin}/api/agent-bridge/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({
            projectKey: projectB.key,
            sessionId: 'sess-b',
            requestKey: sharedKey,
            action: 'fix_build_failure',
            taskId: taskB,
          }),
        });

        await Promise.all([
          clientA.nextMessage((m) => m.type === 'dispatch'),
          clientB.nextMessage((m) => m.type === 'dispatch'),
        ]);

        clientB.send({ type: 'ack', requestKey: sharedKey, status: 'accepted', message: 'B ok' });
        clientA.send({ type: 'ack', requestKey: sharedKey, status: 'accepted', message: 'A ok' });

        const [resA, resB] = await Promise.all([reqA, reqB]);
        const bodyA = (await resA.json()) as { ok: boolean; status: string; message: string };
        const bodyB = (await resB.json()) as { ok: boolean; status: string; message: string };
        expect(bodyA).toMatchObject({ ok: true, status: 'accepted', message: 'A ok' });
        expect(bodyB).toMatchObject({ ok: true, status: 'accepted', message: 'B ok' });
      } finally {
        await clientA.close();
        await clientB.close();
      }
    } finally {
      await server.close();
    }
  });

  test('returns uncertain on ACK timeout and on mid-flight IPC disconnect', async () => {
    const root = createTempRoot();
    const projectDir = makeFakeMakerProject(root, 'game-u', 'proj_u');
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const project = registry.add(projectDir);

    const server = await startConsoleServer({
      registry,
      execute: async () => {
        throw new Error('Build failed');
      },
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-uncertain-1',
      agentBridgeDir: path.join(root, 'bridge'),
      agentBridgeAckTimeoutMs: 120,
    });

    try {
      const taskResp = await fetch(`${server.origin}/api/tasks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({ projectKey: project.key, action: 'build' }),
      });
      const created = (await taskResp.json()) as { id: string };
      await waitForTaskSettled(server.origin, created.id);

      // Case 1: ACK timeout -> uncertain
      const client1 = await connectIpc(server.agentBridge.ipcPath!);
      try {
        await client1.nextMessage((m) => m.type === 'hello');
        client1.send({
          type: 'register',
          sessionId: 'sess-timeout',
          projectKey: project.key,
          label: '超时测试',
          hostKind: 'cindy',
        });
        await client1.nextMessage((m) => m.type === 'registered');

        const res = await fetch(`${server.origin}/api/agent-bridge/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({
            projectKey: project.key,
            sessionId: 'sess-timeout',
            requestKey: 'req-timeout-1',
            action: 'fix_build_failure',
            taskId: created.id,
          }),
        });
        const body = (await res.json()) as { ok: boolean; status: string; code?: string };
        expect(body.ok).toBe(false);
        expect(body.status).toBe('uncertain');
        expect(body.code).toBe('ACK_TIMEOUT');
      } finally {
        await client1.close();
      }

      // Case 2: Mid-flight disconnect -> uncertain
      const client2 = await connectIpc(server.agentBridge.ipcPath!);
      await client2.nextMessage((m) => m.type === 'hello');
      client2.send({
        type: 'register',
        sessionId: 'sess-drop',
        projectKey: project.key,
        label: '断连测试',
        hostKind: 'cindy',
      });
      await client2.nextMessage((m) => m.type === 'registered');

      const inflight = fetch(`${server.origin}/api/agent-bridge/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          projectKey: project.key,
          sessionId: 'sess-drop',
          requestKey: 'req-drop-1',
          action: 'fix_build_failure',
          taskId: created.id,
        }),
      });
      await client2.nextMessage((m) => m.type === 'dispatch');
      await client2.close();

      const dropBody = (await (await inflight).json()) as {
        ok: boolean;
        status: string;
        code?: string;
      };
      expect(dropBody.ok).toBe(false);
      expect(dropBody.status).toBe('uncertain');
      expect(dropBody.code).toBe('HOST_DISCONNECTED');
    } finally {
      await server.close();
    }
  });

  test('sanitizes dense control-char build error payload and enforces 96 KiB UTF-8 frame cap', () => {
    const denseControl = '\u0007\u0001\u0002'.repeat(14_000);
    const tailMarker = 'FINAL_LUA_ERROR_AT_scripts/boss.lua:999';
    const payload = buildFixBuildFailurePayload(
      {
        id: 'task-huge',
        projectKey: 'proj-huge',
        projectName: '巨大报错项目',
        action: 'build',
        status: 'failed',
        startedAt: new Date().toISOString(),
        error: `${'A'.repeat(2000)}\n${denseControl}\n${tailMarker}`,
      },
      '巨大报错项目'
    );
    expect(payload.context.length).toBeLessThanOrEqual(32_000);
    expect(payload.text.length + payload.context.length).toBeLessThanOrEqual(60_000);
    expect(payload.context).toContain(tailMarker);
    const encodedFrameBytes = Buffer.byteLength(
      JSON.stringify({
        type: 'dispatch',
        requestKey: 'req-huge',
        projectKey: 'proj-huge',
        sessionId: 'sess-huge',
        action: 'fix_build_failure',
        text: payload.text,
        context: payload.context,
      }) + '\n',
      'utf8'
    );
    expect(encodedFrameBytes).toBeLessThanOrEqual(96 * 1024);
  });

  test('degrades gracefully when bridgeDir is an unsafe symlink on Unix', async () => {
    if (process.platform === 'win32') return;
    const root = createTempRoot();
    const realTarget = path.join(root, 'real-dir');
    fs.mkdirSync(realTarget, { recursive: true });
    const symlinkBridgeDir = path.join(root, 'link-bridge');
    fs.symlinkSync(realTarget, symlinkBridgeDir);

    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const server = await startConsoleServer({
      registry,
      execute: async () => ({ ok: true }),
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-symlink-1',
      agentBridgeDir: symlinkBridgeDir,
    });
    try {
      expect(server.agentBridge.ipcPath).toBeUndefined();
      const health = (await (await fetch(`${server.origin}/api/health`)).json()) as {
        bridgeIpcPath?: string;
      };
      expect(health.bridgeIpcPath).toBeUndefined();
    } finally {
      await server.close();
    }
  });

  test('reclaims console process after maxInactiveMs despite background heartbeats and IPC ping', async () => {
    const root = createTempRoot();
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    let clock = 1_000_000;

    const server = await startConsoleServer({
      registry,
      execute: async () => ({ ok: true }),
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-reclaim-1',
      agentBridgeDir: path.join(root, 'bridge'),
      now: () => clock,
      idleMs: 250,
      maxInactiveMs: 600,
    });

    let settled = false;
    void server.closed.then(() => {
      settled = true;
    });

    const client = await connectIpc(server.agentBridge.ipcPath!);
    try {
      await client.nextMessage((m) => m.type === 'hello');

      // Send background heartbeats and IPC pings while advancing clock to 500ms (< maxInactiveMs)
      for (const delta of [150, 150, 150]) {
        clock += delta;
        const res = await fetch(`${server.origin}/api/activity`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: server.origin },
          body: JSON.stringify({
            tabId: 'tab-idle-1',
            page: 'overview',
            visible: true,
            kind: 'heartbeat',
          }),
        });
        expect(res.status).toBe(200);
        client.send({ type: 'ping' });
        await client.nextMessage((m) => m.type === 'pong');
      }
      await new Promise((r) => setTimeout(r, 80));
      expect(settled).toBe(false);

      // Advance past maxInactiveMs (600ms) with another background heartbeat -> should auto-reclaim
      clock += 200;
      await fetch(`${server.origin}/api/activity`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          tabId: 'tab-idle-1',
          page: 'overview',
          visible: true,
          kind: 'heartbeat',
        }),
      });

      await waitWithTimeout(
        server.closed,
        2000,
        'Expected server to auto-reclaim after maxInactiveMs'
      );
      expect(settled).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  test('resets maxInactiveMs on real user activity or bridge traffic and never reclaims during active task', async () => {
    const root = createTempRoot();
    const projectDir = makeFakeMakerProject(root, 'game-keep', 'proj_keep');
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const project = registry.add(projectDir);
    let clock = 2_000_000;
    let releaseTask!: () => void;
    const taskBlocker = new Promise<void>((resolve) => {
      releaseTask = resolve;
    });

    const server = await startConsoleServer({
      registry,
      execute: async () => {
        await taskBlocker;
        return { ok: true };
      },
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-reclaim-2',
      agentBridgeDir: path.join(root, 'bridge'),
      now: () => clock,
      idleMs: 400,
      maxInactiveMs: 800,
    });

    let settled = false;
    void server.closed.then(() => {
      settled = true;
    });

    const client = await connectIpc(server.agentBridge.ipcPath!);
    try {
      await client.nextMessage((m) => m.type === 'hello');

      // Heartbeat at +250ms, then real user activity at +500ms resets maxInactiveMs window
      clock += 250;
      await fetch(`${server.origin}/api/activity`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          tabId: 'tab-live-2',
          page: 'build',
          visible: true,
          kind: 'heartbeat',
        }),
      });
      clock += 250;
      const userAct = await fetch(`${server.origin}/api/activity`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          tabId: 'tab-live-2',
          projectKey: project.key,
          page: 'build',
          visible: true,
          kind: 'user',
        }),
      });
      expect(userAct.status).toBe(200);

      // Advance to +950ms total (+450ms since user activity, with heartbeat at +750ms): must stay alive
      clock += 250;
      await fetch(`${server.origin}/api/activity`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          tabId: 'tab-live-2',
          page: 'build',
          visible: true,
          kind: 'heartbeat',
        }),
      });
      clock += 200;
      await new Promise((r) => setTimeout(r, 80));
      expect(settled).toBe(false);

      // Bridge register resets meaningful activity again
      clock += 150; // +600ms since user activity
      client.send({
        type: 'register',
        sessionId: 'sess-keep',
        projectKey: project.key,
        label: '活跃对话',
        hostKind: 'cindy',
      });
      await client.nextMessage((m) => m.type === 'registered');

      // Advance +250ms (+850ms since user activity, only +250ms since bridge register): still alive
      clock += 250;
      await new Promise((r) => setTimeout(r, 80));
      expect(settled).toBe(false);

      // Start an active task and jump far past maxInactiveMs: active task blocks reclaim
      const taskResp = await fetch(`${server.origin}/api/tasks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({ projectKey: project.key, action: 'build' }),
      });
      expect(taskResp.status).toBe(202);
      clock += 5000;
      await new Promise((r) => setTimeout(r, 120));
      expect(settled).toBe(false);

      // Release task -> after task finishes and clock exceeds maxInactiveMs again, server reclaims
      releaseTask();
      await waitForTaskSettled(server.origin, ((await taskResp.json()) as { id: string }).id);
      clock += 900;
      await waitWithTimeout(
        server.closed,
        2000,
        'Expected server to reclaim after active task settled'
      );
      expect(settled).toBe(true);
    } finally {
      releaseTask();
      await client.close();
      await server.close();
    }
  });

  test('shares uncertain and accepted dispatch locks across dialog, inline card, and re-renders', async () => {
    interface MockEl {
      tagName: string;
      textContent: string;
      className: string;
      hidden: boolean;
      disabled: boolean;
      dataset: Record<string, string>;
      children: MockEl[];
      listeners: Record<string, Array<() => Promise<void> | void>>;
      classList: { add: (cls: string) => void; remove: (cls: string) => void };
      append: (...items: MockEl[]) => void;
      prepend: (...items: MockEl[]) => void;
      replaceChildren: (...items: MockEl[]) => void;
      setAttribute: () => void;
      addEventListener: (event: string, fn: () => Promise<void> | void) => void;
      querySelectorAll: () => MockEl[];
    }
    const makeEl = (tag: string): MockEl => {
      const el: MockEl = {
        tagName: tag,
        textContent: '',
        className: '',
        hidden: false,
        disabled: false,
        dataset: {},
        children: [],
        listeners: {},
        classList: {
          add: (cls: string) => {
            el.className = `${el.className} ${cls}`.trim();
          },
          remove: () => {},
        },
        append: (...items: MockEl[]) => {
          el.children.push(...items);
        },
        prepend: (...items: MockEl[]) => {
          el.children.unshift(...items);
        },
        replaceChildren: (...items: MockEl[]) => {
          el.children = [...items];
        },
        setAttribute: () => {},
        addEventListener: (event, fn) => {
          (el.listeners[event] ||= []).push(fn);
        },
        querySelectorAll: () => [],
      };
      return el;
    };

    const fetchMock = jest.fn(async (url: string) => {
      if (url === '/api/agent-bridge/dispatch') {
        throw new Error('response dropped after dispatch');
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });
    const exposed = consoleScript.replace(
      /\}\)\(\);\s*$/,
      `return {
        appendBuildErrorAiControls,
        setBridgeState: (projectKey, session) => {
          state = {
            projects: [{ key: projectKey, name: 'TestGame', valid: true }],
            tasks: [],
            agentBridge: { projectKey, session },
          };
          notify = () => {};
        },
      };})();`
    );
    const win: Record<string, unknown> = {
      setTimeout,
      clearTimeout,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    };
    win.parent = win;
    const api = runInNewContext(exposed, {
      Date,
      URL,
      URLSearchParams,
      TextDecoder,
      Event,
      AbortController,
      matchMedia: jest.fn(() => ({ matches: false, addEventListener: jest.fn() })),
      requestAnimationFrame: jest.fn(() => 0),
      cancelAnimationFrame: jest.fn(),
      setTimeout,
      clearTimeout,
      setInterval: jest.fn(() => 1),
      clearInterval: jest.fn(),
      console,
      fetch: fetchMock,
      location: { hash: '', search: '', href: 'http://127.0.0.1:1234/' },
      history: { replaceState: jest.fn() },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      document: {
        hidden: false,
        documentElement: { dataset: { theme: 'dark' } },
        addEventListener: jest.fn(),
        createElement: makeEl,
        createElementNS: (_ns: string, tag: string) => makeEl(tag),
        createTextNode: (v: string) => ({ textContent: v }),
        createDocumentFragment: () => makeEl('fragment'),
        getElementById: () => makeEl('div'),
        querySelectorAll: () => [],
      },
      window: win,
    }) as {
      appendBuildErrorAiControls: (
        container: MockEl,
        task: Record<string, unknown>,
        opts?: Record<string, unknown>
      ) => void;
      setBridgeState: (
        projectKey: string,
        session: { sessionId: string; label: string; hostKind: string }
      ) => void;
    };

    api.setBridgeState('proj-shared', { sessionId: 'sess-1', label: '主对话', hostKind: 'cindy' });
    const task = {
      id: 'task-shared-1',
      projectKey: 'proj-shared',
      action: 'build',
      status: 'failed',
      error: 'err',
    };

    // 1. Dialog button triggers dispatch and hits uncertain transport failure
    const dialogBody = makeEl('div');
    api.appendBuildErrorAiControls(dialogBody, task, { dialogMode: true });
    const dialogSendBtn = dialogBody.children[0].children[0];
    await dialogSendBtn.listeners.click[0]();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(dialogSendBtn.disabled).toBe(true);

    // 2. Inline build card rendered/rebuilt later for the SAME task inherits the uncertain lock
    const inlineRow = makeEl('div');
    const inlineHost = makeEl('div');
    api.appendBuildErrorAiControls(inlineRow, task, { dialogMode: false, statusHost: inlineHost });
    const inlineSendBtn = inlineRow.children[0];
    expect(inlineSendBtn.disabled).toBe(true);
    expect(inlineSendBtn.textContent).toContain('未确认');
    await inlineSendBtn.listeners.click[0]();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('reclaims after maxInactiveMs despite repeated SVG editor GET /canvases polling', async () => {
    const root = createTempRoot();
    const projectDir = makeFakeMakerProject(root, 'game-svg-idle', 'proj_svg_idle');
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const project = registry.add(projectDir);
    let clock = 3_000_000;

    const server = await startConsoleServer({
      registry,
      execute: async () => ({ ok: true }),
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-svg-idle-1',
      agentBridgeDir: path.join(root, 'bridge'),
      now: () => clock,
      idleMs: 250,
      maxInactiveMs: 600,
    });

    try {
      for (const delta of [150, 150, 150, 200]) {
        clock += delta;
        const projRes = await fetch(
          `${server.origin}/api/projects/${project.key}/svg-editor/canvases`
        );
        expect(projRes.status).toBe(200);
      }
      await waitWithTimeout(
        server.closed,
        2000,
        'Expected server to reclaim despite SVG editor GET polling'
      );
    } finally {
      await server.close();
    }
  });

  test('disconnects immediately on oversized unterminated IPC input without waiting for newline', async () => {
    const root = createTempRoot();
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const server = await startConsoleServer({
      registry,
      execute: async () => ({ ok: true }),
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-oversize-1',
      agentBridgeDir: path.join(root, 'bridge'),
    });

    try {
      const rawSocket = await new Promise<net.Socket>((resolve, reject) => {
        const s = net.createConnection({ path: server.agentBridge.ipcPath! });
        s.once('connect', () => resolve(s));
        s.once('error', reject);
      });
      const received: string[] = [];
      rawSocket.on('data', (chunk) => {
        received.push(chunk.toString('utf8'));
      });
      const closedPromise = new Promise<void>((resolve) => {
        rawSocket.once('close', () => resolve());
      });

      // Wait briefly for hello, then send > 256 KiB WITHOUT any newline
      await new Promise((r) => setTimeout(r, 30));
      rawSocket.write('a'.repeat(300 * 1024));

      await waitWithTimeout(
        closedPromise,
        2000,
        'Expected server to disconnect oversized unterminated IPC frame'
      );
      expect(received.join('')).toContain('FRAME_TOO_LARGE');

      // Console bridge remains healthy for normal clients afterward
      const goodClient = await connectIpc(server.agentBridge.ipcPath!);
      try {
        const hello = await goodClient.nextMessage((m) => m.type === 'hello');
        expect(hello.instanceId).toBe('inst-oversize-1');
      } finally {
        await goodClient.close();
      }
    } finally {
      await server.close();
    }
  });

  test('updates rebuilt send button when an inflight dispatch settles and forwards embedded iframe activity', async () => {
    interface MockEl {
      tagName: string;
      textContent: string;
      className: string;
      hidden: boolean;
      disabled: boolean;
      isConnected?: boolean;
      dataset: Record<string, string>;
      children: MockEl[];
      listeners: Record<string, Array<(ev?: unknown) => Promise<void> | void>>;
      contentDocument?: {
        __makerActivityBound?: boolean;
        listeners: Record<string, Array<(ev?: unknown) => void>>;
        addEventListener: (event: string, fn: (ev?: unknown) => void) => void;
      };
      classList: { add: (cls: string) => void; remove: (cls: string) => void };
      append: (...items: MockEl[]) => void;
      prepend: (...items: MockEl[]) => void;
      replaceChildren: (...items: MockEl[]) => void;
      setAttribute: () => void;
      addEventListener: (event: string, fn: (ev?: unknown) => Promise<void> | void) => void;
      querySelectorAll: () => MockEl[];
    }
    const makeEl = (tag: string): MockEl => {
      const el: MockEl = {
        tagName: tag,
        textContent: '',
        className: '',
        hidden: false,
        disabled: false,
        isConnected: true,
        dataset: {},
        children: [],
        listeners: {},
        classList: {
          add: (cls: string) => {
            el.className = `${el.className} ${cls}`.trim();
          },
          remove: () => {},
        },
        append: (...items: MockEl[]) => {
          el.children.push(...items);
        },
        prepend: (...items: MockEl[]) => {
          el.children.unshift(...items);
        },
        replaceChildren: (...items: MockEl[]) => {
          el.children = [...items];
        },
        setAttribute: () => {},
        addEventListener: (event, fn) => {
          (el.listeners[event] ||= []).push(fn);
        },
        querySelectorAll: () => [],
      };
      return el;
    };

    let releaseFirstDispatch!: (value: unknown) => void;
    let dispatchCount = 0;
    const activityBodies: Array<Record<string, unknown>> = [];
    const fetchMock = jest.fn(async (url: string, init?: { body?: string }) => {
      if (url === '/api/activity') {
        activityBodies.push(JSON.parse(init?.body || '{}') as Record<string, unknown>);
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (url === '/api/agent-bridge/dispatch') {
        dispatchCount++;
        if (dispatchCount === 1) {
          return await new Promise((resolve) => {
            releaseFirstDispatch = resolve;
          });
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, status: 'accepted', message: '重试成功' }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ projects: [], tasks: [] }) };
    });

    const exposed = consoleScript.replace(
      /\}\)\(\);\s*$/,
      `return {
        appendBuildErrorAiControls,
        bindEmbeddedFrameActivity,
        setBridgeState: (projectKey, session) => {
          state = {
            projects: [{ key: projectKey, name: 'TestGame', valid: true }],
            tasks: [],
            agentBridge: { projectKey, session },
          };
          notify = () => {};
        },
      };})();`
    );
    const win: Record<string, unknown> = {
      setTimeout,
      clearTimeout,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    };
    win.parent = win;
    const api = runInNewContext(exposed, {
      Date,
      URL,
      URLSearchParams,
      TextDecoder,
      Event,
      AbortController,
      matchMedia: jest.fn(() => ({ matches: false, addEventListener: jest.fn() })),
      requestAnimationFrame: jest.fn(() => 0),
      cancelAnimationFrame: jest.fn(),
      setTimeout,
      clearTimeout,
      setInterval: jest.fn(() => 1),
      clearInterval: jest.fn(),
      console,
      fetch: fetchMock,
      location: { hash: '', search: '', href: 'http://127.0.0.1:1234/' },
      history: { replaceState: jest.fn() },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      document: {
        hidden: false,
        documentElement: { dataset: { theme: 'dark' } },
        addEventListener: jest.fn(),
        createElement: makeEl,
        createElementNS: (_ns: string, tag: string) => makeEl(tag),
        createTextNode: (v: string) => ({ textContent: v }),
        createDocumentFragment: () => makeEl('fragment'),
        getElementById: () => makeEl('div'),
        querySelectorAll: () => [],
      },
      window: win,
    }) as {
      appendBuildErrorAiControls: (
        container: MockEl,
        task: Record<string, unknown>,
        opts?: Record<string, unknown>
      ) => void;
      bindEmbeddedFrameActivity: (frame: MockEl) => void;
      setBridgeState: (
        projectKey: string,
        session: { sessionId: string; label: string; hostKind: string }
      ) => void;
    };

    api.setBridgeState('proj-rebuild', { sessionId: 'sess-1', label: '主对话', hostKind: 'cindy' });
    const task = {
      id: 'task-rebuild-1',
      projectKey: 'proj-rebuild',
      action: 'build',
      status: 'failed',
      error: 'err',
    };

    // 1. Start dispatch on button 1 (inflight)
    const firstRow = makeEl('div');
    api.appendBuildErrorAiControls(firstRow, task, { dialogMode: false });
    const firstBtn = firstRow.children[0];
    const inflightClick = firstBtn.listeners.click[0]();
    expect(firstBtn.disabled).toBe(true);

    // 2. Detach button 1 and rebuild button 2 while inflight -> button 2 starts in sending state
    firstBtn.isConnected = false;
    const secondRow = makeEl('div');
    api.appendBuildErrorAiControls(secondRow, task, { dialogMode: false });
    const secondBtn = secondRow.children[0];
    expect(secondBtn.disabled).toBe(true);
    expect(secondBtn.textContent).toContain('正在发送');

    // 3. Inflight request resolves rejected -> rebuilt button 2 automatically unlocks for retry
    releaseFirstDispatch({
      ok: true,
      status: 200,
      json: async () => ({ ok: false, status: 'rejected', message: '会话已变更，请重试' }),
    });
    await inflightClick;
    expect(secondBtn.disabled).toBe(false);

    // 4. Retrying on rebuilt button 2 succeeds and locks as sent
    await secondBtn.listeners.click[0]();
    expect(dispatchCount).toBe(2);
    expect(secondBtn.disabled).toBe(true);
    expect(secondBtn.textContent).toContain('已发送');

    // 5. Trusted input inside embedded editor iframe forwards kind='user' activity
    const iframe = makeEl('iframe');
    const frameDoc = {
      listeners: {} as Record<string, Array<(ev?: unknown) => void>>,
      addEventListener(event: string, fn: (ev?: unknown) => void) {
        (this.listeners[event] ||= []).push(fn);
      },
    };
    iframe.contentDocument = frameDoc;
    api.bindEmbeddedFrameActivity(iframe);
    frameDoc.listeners.pointerdown[0]({ isTrusted: true });
    await Promise.resolve();
    expect(activityBodies).toHaveLength(1);
    expect(activityBodies[0].kind).toBe('user');
  });

  test('dispatches project_check and git_prompt actions through IPC with server-side validation', async () => {
    const root = createTempRoot();
    const projectDir = makeFakeMakerProject(root, 'game-prompts', 'proj_prompts');
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const project = registry.add(projectDir);

    const server = await startConsoleServer({
      registry,
      execute: async () => ({ ok: true }),
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-prompts-1',
      agentBridgeDir: path.join(root, 'bridge'),
    });

    const client = await connectIpc(server.agentBridge.ipcPath!);
    try {
      await client.nextMessage((m) => m.type === 'hello');
      client.send({
        type: 'register',
        sessionId: 'sess-prompts',
        projectKey: project.key,
        label: '检查对话',
        hostKind: 'cindy',
      });
      await client.nextMessage((m) => m.type === 'registered');

      // 1. project_check builds prompt on the server using verified project path
      const checkDispatch = fetch(`${server.origin}/api/agent-bridge/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          projectKey: project.key,
          sessionId: 'sess-prompts',
          requestKey: 'req-check-1',
          action: 'project_check',
          mode: 'update',
        }),
      });
      const checkMsg = await client.nextMessage((m) => m.type === 'dispatch');
      expect(checkMsg.action).toBe('project_check');
      expect(String(checkMsg.text)).toContain('maker-project-check');
      expect(String(checkMsg.context)).toContain(project.path);
      client.send({ type: 'ack', requestKey: 'req-check-1', status: 'accepted' });
      const checkRes = (await (await checkDispatch).json()) as { ok: boolean; status: string };
      expect(checkRes.ok).toBe(true);
      expect(checkRes.status).toBe('accepted');

      // 2. git_prompt delivers sanitized prompt and rejects empty prompt
      const badGitRes = await fetch(`${server.origin}/api/agent-bridge/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          projectKey: project.key,
          sessionId: 'sess-prompts',
          requestKey: 'req-git-bad',
          action: 'git_prompt',
          prompt: '   ',
        }),
      });
      expect(badGitRes.status).toBe(400);

      const gitDispatch = fetch(`${server.origin}/api/agent-bridge/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          projectKey: project.key,
          sessionId: 'sess-prompts',
          requestKey: 'req-git-1',
          action: 'git_prompt',
          title: 'Git 冲突处理',
          prompt: '请帮我合并 scripts/main.lua 的冲突。',
        }),
      });
      const gitMsg = await client.nextMessage((m) => m.type === 'dispatch');
      expect(gitMsg.action).toBe('git_prompt');
      expect(String(gitMsg.text)).toContain('Git 冲突处理');
      expect(String(gitMsg.context)).toContain('scripts/main.lua');
      expect(String(gitMsg.context)).toContain(project.path);
      client.send({ type: 'ack', requestKey: 'req-git-1', status: 'accepted' });
      const gitRes = (await (await gitDispatch).json()) as { ok: boolean; status: string };
      expect(gitRes.ok).toBe(true);
      expect(gitRes.status).toBe('accepted');
    } finally {
      await client.close();
      await server.close();
    }
  });

  test('renders top-right connection badge with host name and green/yellow/red tones and wires project check prompt', async () => {
    interface MockEl {
      tagName: string;
      textContent: string;
      className: string;
      title: string;
      hidden: boolean;
      disabled: boolean;
      open: boolean;
      value: string;
      rows: number;
      isConnected: boolean;
      attrs: Record<string, string>;
      dataset: Record<string, string>;
      children: MockEl[];
      listeners: Record<string, Array<() => Promise<void> | void>>;
      classList: { add: (cls: string) => void; remove: (cls: string) => void };
      append: (...items: MockEl[]) => void;
      prepend: (...items: MockEl[]) => void;
      replaceChildren: (...items: MockEl[]) => void;
      setAttribute: (k: string, v: string) => void;
      addEventListener: (event: string, fn: () => Promise<void> | void) => void;
      querySelectorAll: () => MockEl[];
    }
    const makeEl = (tag: string): MockEl => {
      const el: MockEl = {
        tagName: tag,
        textContent: '',
        className: '',
        title: '',
        hidden: false,
        disabled: false,
        open: false,
        value: '',
        rows: 0,
        isConnected: true,
        attrs: {},
        dataset: {},
        children: [],
        listeners: {},
        classList: {
          add: (cls: string) => {
            el.className = `${el.className} ${cls}`.trim();
          },
          remove: () => {},
        },
        append: (...items: MockEl[]) => {
          el.children.push(...items);
        },
        prepend: (...items: MockEl[]) => {
          el.children.unshift(...items);
        },
        replaceChildren: (...items: MockEl[]) => {
          el.children = [...items];
        },
        setAttribute: (k: string, v: string) => {
          el.attrs[k] = v;
        },
        addEventListener: (event, fn) => {
          (el.listeners[event] ||= []).push(fn);
        },
        querySelectorAll: () => [],
      };
      return el;
    };

    const connectionEl = makeEl('span');
    const agentConnectionEl = makeEl('span');
    const dispatchedBodies: Array<Record<string, unknown>> = [];
    let releaseProjectCheckDispatch!: (resp: {
      ok: boolean;
      status: number;
      json: () => Promise<Record<string, unknown>>;
    }) => void;
    const fetchMock = jest.fn(async (url: string, init?: { body?: string }) => {
      if (url === '/api/agent-bridge/dispatch') {
        dispatchedBodies.push(JSON.parse(String(init?.body || '{}')));
        return await new Promise((resolve) => {
          releaseProjectCheckDispatch = resolve;
        });
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });

    const exposed = consoleScript.replace(
      /\}\)\(\);\s*$/,
      `return {
        renderConnectionBadge,
        renderProjectCheck,
        projectCheckPrompt,
        setEnv: (opts) => {
          selected = opts.selected ?? selected;
          connectionState = opts.connectionState ?? connectionState;
          connectionLastAt = opts.connectionLastAt ?? connectionLastAt;
          bridgeSyncingProject = opts.bridgeSyncingProject ?? bridgeSyncingProject;
          offline = opts.offline ?? offline;
          if ('requestedAgentHost' in opts) requestedAgentHost = sanitizeAgentHostName(opts.requestedAgentHost);
          if ('requestedAgentSupport' in opts) requestedAgentSupport = String(opts.requestedAgentSupport || '').toLowerCase();
          if (opts.clearKnownHosts) knownAgentHosts.clear();
          if ('assetCheckRevision' in opts) {
            assetChecks.set(selected || 'proj-ui', {
              result: opts.assetCheckRevision ? { resultRevision: opts.assetCheckRevision } : null,
              error: '',
            });
          }
          state = {
            projects: [{ key: 'proj-ui', name: 'UI测试项目', path: '/tmp/ui-test', valid: true }],
            tasks: [],
            agentBridge: opts.agentBridge ?? null,
          };
          notify = () => {};
        },
      };})();`
    );

    const win: Record<string, unknown> = {
      setTimeout,
      clearTimeout,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    };
    win.parent = win;

    const api = runInNewContext(exposed, {
      Date,
      URL,
      URLSearchParams,
      TextDecoder,
      Event,
      AbortController,
      matchMedia: jest.fn(() => ({ matches: false, addEventListener: jest.fn() })),
      requestAnimationFrame: jest.fn(() => 0),
      cancelAnimationFrame: jest.fn(),
      setTimeout,
      clearTimeout,
      setInterval: jest.fn(() => 1),
      clearInterval: jest.fn(),
      console,
      fetch: fetchMock,
      location: {
        hash: '',
        search: '?agent_host=Cindy',
        href: 'http://127.0.0.1:1234/?agent_host=Cindy',
      },
      history: { replaceState: jest.fn() },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      document: {
        hidden: false,
        documentElement: { dataset: { theme: 'dark' } },
        addEventListener: jest.fn(),
        createElement: makeEl,
        createElementNS: (_ns: string, tag: string) => makeEl(tag),
        createTextNode: (v: string) => ({ textContent: v }),
        createDocumentFragment: () => makeEl('fragment'),
        getElementById: (id: string) =>
          id === 'connection'
            ? connectionEl
            : id === 'agent-connection'
              ? agentConnectionEl
              : makeEl('div'),
        querySelectorAll: () => [],
      },
      window: win,
    }) as {
      renderConnectionBadge: () => void;
      renderProjectCheck: () => void;
      projectCheckPrompt: (hasResult: boolean) => MockEl;
      setEnv: (opts: Record<string, unknown>) => void;
    };
    expect(typeof api.renderProjectCheck).toBe('function');
    expect(consoleScript).not.toContain('renderAssetCheck(');

    // 1. Connecting -> both Maker工作台 and parameterized Cindy show yellow pending
    api.setEnv({ selected: 'proj-ui', connectionState: 'pending', agentBridge: null });
    api.renderConnectionBadge();
    expect(connectionEl.textContent).toBe('Maker工作台');
    expect(connectionEl.className).toBe('pending');
    expect(agentConnectionEl.textContent).toBe('Cindy');
    expect(agentConnectionEl.className).toBe('pending');

    // 2. Maker工作台 connected, Cindy param not connected -> Maker工作台 green, Cindy red
    api.setEnv({
      selected: 'proj-ui',
      connectionState: 'good',
      connectionLastAt: '15:40:00',
      agentBridge: null,
    });
    api.renderConnectionBadge();
    expect(connectionEl.textContent).toBe('Maker工作台');
    expect(connectionEl.className).toBe('good');
    expect(agentConnectionEl.textContent).toBe('Cindy');
    expect(agentConnectionEl.className).toBe('bad');

    // 2b. Unsupported third-party client via agent_host param -> gray unsupported
    api.setEnv({
      selected: 'proj-ui',
      connectionState: 'good',
      requestedAgentHost: 'WorkBuddy',
      agentBridge: null,
      clearKnownHosts: true,
    });
    api.renderConnectionBadge();
    expect(connectionEl.textContent).toBe('Maker工作台');
    expect(connectionEl.className).toBe('good');
    expect(agentConnectionEl.textContent).toBe('WorkBuddy');
    expect(agentConnectionEl.className).toBe('unsupported');
    expect(agentConnectionEl.title).toContain('暂未支持');

    // 2c. No agent_host param and no session -> red 未连接AI
    api.setEnv({
      selected: 'proj-ui',
      connectionState: 'good',
      requestedAgentHost: '',
      agentBridge: null,
      clearKnownHosts: true,
    });
    api.renderConnectionBadge();
    expect(agentConnectionEl.textContent).toBe('未连接AI');
    expect(agentConnectionEl.className).toBe('bad');

    // Project check without Cindy renders copy button only
    const offlineGuide = api.projectCheckPrompt(true);
    const offlineActions = offlineGuide.children.find((c) => c.className === 'actions')!;
    expect(offlineActions.children).toHaveLength(1);
    expect(offlineActions.children[0].textContent).toContain('复制给 AI');

    // 3. Cindy connected -> both Maker工作台 and Cindy are green
    api.setEnv({
      selected: 'proj-ui',
      connectionState: 'good',
      requestedAgentHost: 'Cindy',
      assetCheckRevision: 'rev-1',
      agentBridge: {
        projectKey: 'proj-ui',
        session: {
          sessionId: 'sess-cindy',
          label: '铁壁要塞开发',
          hostKind: 'cindy',
          hostName: 'Cindy',
        },
      },
    });
    api.renderConnectionBadge();
    expect(connectionEl.textContent).toBe('Maker工作台');
    expect(connectionEl.className).toBe('good');
    expect(agentConnectionEl.textContent).toBe('Cindy');
    expect(agentConnectionEl.className).toBe('good');
    expect(agentConnectionEl.title).toContain('铁壁要塞开发');

    // Project check with Cindy renders Send to Cindy + Copy, and re-rendering while inflight shares the sending lock
    const onlineGuide = api.projectCheckPrompt(true);
    const onlineActions = onlineGuide.children.find((c) => c.className === 'actions')!;
    expect(onlineActions.children).toHaveLength(2);
    expect(onlineActions.children[0].textContent).toContain('发送到 Cindy');
    expect(onlineActions.children[1].textContent).toContain('复制给 AI');
    const inflightSend = onlineActions.children[0].listeners.click[0]();
    expect(dispatchedBodies).toHaveLength(1);
    expect(dispatchedBodies[0].action).toBe('project_check');
    expect(dispatchedBodies[0].mode).toBe('update');
    expect(onlineActions.children[0].disabled).toBe(true);

    // Re-open / re-render project check prompt while first dispatch is still inflight -> must inherit lock and not re-dispatch
    const rerenderedGuide = api.projectCheckPrompt(true);
    const rerenderedActions = rerenderedGuide.children.find((c) => c.className === 'actions')!;
    const rerenderedSendBtn = rerenderedActions.children[0];
    expect(rerenderedSendBtn.disabled).toBe(true);
    expect(rerenderedSendBtn.textContent).toContain('正在发送');
    await rerenderedSendBtn.listeners.click[0]();
    expect(dispatchedBodies).toHaveLength(1);

    // Settling the inflight dispatch updates the re-rendered button to sent and keeps it locked for the same resultRevision
    releaseProjectCheckDispatch({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, status: 'accepted', message: '已发送到 Cindy 对话' }),
    });
    await inflightSend;
    expect(rerenderedSendBtn.disabled).toBe(true);
    expect(rerenderedSendBtn.textContent).toContain('已发送到 Cindy');
    await rerenderedSendBtn.listeners.click[0]();
    expect(dispatchedBodies).toHaveLength(1);

    // Once AI publishes a newer project-check resultRevision, reopening the prompt unlocks a fresh dispatch
    api.setEnv({
      selected: 'proj-ui',
      connectionState: 'good',
      requestedAgentHost: 'Cindy',
      assetCheckRevision: 'rev-2',
      agentBridge: {
        projectKey: 'proj-ui',
        session: {
          sessionId: 'sess-cindy',
          label: '铁壁要塞开发',
          hostKind: 'cindy',
          hostName: 'Cindy',
        },
      },
    });
    const nextRevisionGuide = api.projectCheckPrompt(true);
    const nextRevisionActions = nextRevisionGuide.children.find((c) => c.className === 'actions')!;
    const nextRevisionSendBtn = nextRevisionActions.children[0];
    expect(nextRevisionSendBtn.disabled).toBe(false);
    expect(nextRevisionSendBtn.textContent).toContain('发送到 Cindy');
    const secondSend = nextRevisionSendBtn.listeners.click[0]();
    expect(dispatchedBodies).toHaveLength(2);
    releaseProjectCheckDispatch({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, status: 'accepted', message: '已发送到 Cindy 对话' }),
    });
    await secondSend;

    // 4. Cindy disconnected after previously connected -> Maker工作台 green, Cindy red
    api.setEnv({
      selected: 'proj-ui',
      connectionState: 'good',
      agentBridge: { projectKey: 'proj-ui', session: null },
    });
    api.renderConnectionBadge();
    expect(connectionEl.textContent).toBe('Maker工作台');
    expect(connectionEl.className).toBe('good');
    expect(agentConnectionEl.textContent).toBe('Cindy');
    expect(agentConnectionEl.className).toBe('bad');

    // 5. Maker工作台 failed -> both Maker工作台 and Cindy turn red
    api.setEnv({ selected: 'proj-ui', connectionState: 'bad', agentBridge: null });
    api.renderConnectionBadge();
    expect(connectionEl.textContent).toBe('Maker工作台');
    expect(connectionEl.className).toBe('bad');
    expect(agentConnectionEl.textContent).toBe('Cindy');
    expect(agentConnectionEl.className).toBe('bad');
  });

  test('dispatches failed lua-lsp.check diagnostics and opens Lua error dialog only for real code errors', async () => {
    const root = createTempRoot();
    const projectDir = makeFakeMakerProject(root, 'game-lua', 'proj_lua');
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const project = registry.add(projectDir);

    let mode: 'code_error' | 'not_ready' = 'code_error';
    const server = await startConsoleServer({
      registry,
      execute: async ({ action }) => {
        if (action === 'lua-lsp.check' && mode === 'code_error') {
          return {
            ok: false,
            error: 'Lua 检查发现 1 个错误',
            result: {
              ready: true,
              errorCount: 1,
              summary: 'Lua 检查发现 1 个错误',
              issues: ['scripts/main.lua:12: unexpected symbol near "="'],
            },
          };
        }
        return {
          ok: false,
          error: '未检测到 maker-lua-lsp',
          result: { ready: false, status: 'missing' },
        };
      },
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      instanceId: 'inst-lua-1',
      agentBridgeDir: path.join(root, 'bridge'),
    });

    const client = await connectIpc(server.agentBridge.ipcPath!);
    try {
      await client.nextMessage((m) => m.type === 'hello');
      client.send({
        type: 'register',
        sessionId: 'sess-lua',
        projectKey: project.key,
        label: 'Lua 修复对话',
        hostKind: 'cindy',
        hostName: 'Cindy',
      });
      await client.nextMessage((m) => m.type === 'registered');

      // 1. Real Lua diagnostic failure -> allowed and carries issues in context
      const taskRes = await fetch(`${server.origin}/api/tasks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({ projectKey: project.key, action: 'lua-lsp.check' }),
      });
      const luaTask = (await taskRes.json()) as { id: string };
      await waitForTaskSettled(server.origin, luaTask.id);

      const dispatchPromise = fetch(`${server.origin}/api/agent-bridge/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          projectKey: project.key,
          sessionId: 'sess-lua',
          requestKey: 'req-lua-1',
          action: 'fix_build_failure',
          taskId: luaTask.id,
        }),
      });
      const ipcMsg = await client.nextMessage((m) => m.type === 'dispatch');
      expect(String(ipcMsg.text)).toContain('Lua 检查未通过');
      expect(String(ipcMsg.context)).toContain('scripts/main.lua:12: unexpected symbol near "="');
      client.send({ type: 'ack', requestKey: 'req-lua-1', status: 'accepted' });
      const resBody = (await (await dispatchPromise).json()) as { ok: boolean; status: string };
      expect(resBody.ok).toBe(true);
      expect(resBody.status).toBe('accepted');

      // 2. ready === false (LSP missing) -> rejected with 400
      mode = 'not_ready';
      const missingRes = await fetch(`${server.origin}/api/tasks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({ projectKey: project.key, action: 'lua-lsp.check' }),
      });
      const missingTask = (await missingRes.json()) as { id: string };
      await waitForTaskSettled(server.origin, missingTask.id);
      const badDispatch = await fetch(`${server.origin}/api/agent-bridge/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({
          projectKey: project.key,
          sessionId: 'sess-lua',
          requestKey: 'req-lua-missing',
          action: 'fix_build_failure',
          taskId: missingTask.id,
        }),
      });
      expect(badDispatch.status).toBe(400);
    } finally {
      await client.close();
      await server.close();
    }

    // 3. Frontend rememberTask opens dialog for real Lua failure and skips ready=false
    const dialogs: Array<Record<string, unknown>> = [];
    const makeEl = (tag: string): Record<string, unknown> => {
      const el: Record<string, unknown> = {
        tagName: tag,
        textContent: '',
        className: '',
        hidden: false,
        disabled: false,
        open: false,
        dataset: {},
        children: [] as unknown[],
        classList: { add: () => {}, remove: () => {} },
        append: (...items: unknown[]) => {
          (el.children as unknown[]).push(...items);
        },
        prepend: (...items: unknown[]) => {
          (el.children as unknown[]).unshift(...items);
        },
        replaceChildren: (...items: unknown[]) => {
          el.children = [...items];
        },
        setAttribute: () => {},
        addEventListener: () => {},
        querySelectorAll: () => [],
      };
      return el;
    };
    const exposed = consoleScript.replace(
      /\}\)\(\);\s*$/,
      `return {
        rememberTask,
        setup: () => {
          selected = 'proj-lua-ui';
          state = {
            projects: [{ key: 'proj-lua-ui', name: 'Lua项目', valid: true }],
            tasks: [],
            agentBridge: {
              projectKey: 'proj-lua-ui',
              session: { sessionId: 'sess-lua', label: '主对话', hostKind: 'cindy', hostName: 'Cindy' },
            },
          };
          notify = () => {};
          openConsoleDialog = (opts) => { dialogs.push(opts); return Promise.resolve(true); };
        },
      };})();`
    );
    const win: Record<string, unknown> = {
      setTimeout,
      clearTimeout,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    };
    win.parent = win;
    const vmApi = runInNewContext(exposed, {
      Date,
      URL,
      URLSearchParams,
      TextDecoder,
      Event,
      AbortController,
      dialogs,
      matchMedia: jest.fn(() => ({ matches: false, addEventListener: jest.fn() })),
      requestAnimationFrame: jest.fn(() => 0),
      cancelAnimationFrame: jest.fn(),
      setTimeout,
      clearTimeout,
      setInterval: jest.fn(() => 1),
      clearInterval: jest.fn(),
      console,
      fetch: jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })),
      location: { hash: '', search: '', href: 'http://127.0.0.1:1234/' },
      history: { replaceState: jest.fn() },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      document: {
        hidden: false,
        documentElement: { dataset: { theme: 'dark' } },
        addEventListener: jest.fn(),
        createElement: makeEl,
        createElementNS: (_ns: string, tag: string) => makeEl(tag),
        createTextNode: (v: string) => ({ textContent: v }),
        createDocumentFragment: () => makeEl('fragment'),
        getElementById: () => makeEl('dialog'),
        querySelectorAll: () => [],
      },
      window: win,
    }) as { setup: () => void; rememberTask: (task: Record<string, unknown>) => void };

    vmApi.setup();
    vmApi.rememberTask({
      id: 'lua-not-ready',
      projectKey: 'proj-lua-ui',
      action: 'lua-lsp.check',
      status: 'failed',
      startedAt: '2026-12-24T08:00:00Z',
      error: '未检测到 maker-lua-lsp',
      result: { ready: false, status: 'missing' },
    });
    expect(dialogs).toHaveLength(0);

    vmApi.rememberTask({
      id: 'lua-real-err',
      projectKey: 'proj-lua-ui',
      action: 'lua-lsp.check',
      status: 'failed',
      startedAt: '2026-12-24T08:00:01Z',
      error: 'Lua 检查发现 1 个错误',
      result: {
        ready: true,
        errorCount: 1,
        summary: 'Lua 检查发现 1 个错误',
        issues: ['scripts/main.lua:12: unexpected symbol near "="'],
      },
    });
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].title).toBe('Lua 检查未通过');
  });

  test('exposes read-only /api/console-logs with strict project isolation and without resetting idle reclaim timer', async () => {
    const root = createTempRoot();
    const projectADir = makeFakeMakerProject(root, 'game-logs-a', 'proj_logs_a');
    const projectBDir = makeFakeMakerProject(root, 'game-logs-b', 'proj_logs_b');
    const registry = new ConsoleProjects(path.join(root, 'projects.json'));
    const projectA = registry.add(projectADir);
    const projectB = registry.add(projectBDir);
    let clock = 5_000_000;

    const server = await startConsoleServer({
      registry,
      execute: async () => ({ ok: true }),
      html: '<!doctype html><html><body>ok</body></html>',
      version: '0.0.48-test',
      distribution: 'cindy_plugin',
      instanceId: 'inst-logs-1',
      agentBridgeDir: path.join(root, 'bridge'),
      now: () => clock,
      idleMs: 250,
      maxInactiveMs: 600,
    });

    const client = await connectIpc(server.agentBridge.ipcPath!);
    try {
      await client.nextMessage((m) => m.type === 'hello');
      client.send({
        type: 'register',
        sessionId: 'sess-logs-a',
        projectKey: projectA.key,
        label: '日志核查对话A',
        hostKind: 'cindy',
        hostName: 'Cindy',
      });
      await client.nextMessage((m) => m.type === 'registered');
      client.send({
        type: 'register',
        sessionId: 'sess-logs-b',
        projectKey: projectB.key,
        label: '机密项目对话B',
        hostKind: 'cindy',
        hostName: 'Cindy',
      });
      await client.nextMessage((m) => m.type === 'registered');

      // Project A sees global logs + Project A events, never Project B's session label
      const resA = await fetch(
        `${server.origin}/api/console-logs?project=${encodeURIComponent(projectA.key)}`
      );
      expect(resA.status).toBe(200);
      const bodyA = (await resA.json()) as { ok: boolean; text: string; lines: string[] };
      expect(bodyA.ok).toBe(true);
      expect(bodyA.text).toContain('Maker工作台已启动');
      expect(bodyA.text).toContain('IPC 管道');
      expect(bodyA.text).toContain('当前项目绑定：Cindy（日志核查对话A）');
      expect(bodyA.text).toContain('已绑定当前项目 → Cindy（日志核查对话A）');
      expect(bodyA.text).not.toContain('机密项目对话B');

      // Request without project param returns global logs only, no per-project labels
      const resGlobal = await fetch(`${server.origin}/api/console-logs`);
      expect(resGlobal.status).toBe(200);
      const bodyGlobal = (await resGlobal.json()) as { ok: boolean; text: string };
      expect(bodyGlobal.text).toContain('Maker工作台已启动');
      expect(bodyGlobal.text).not.toContain('日志核查对话A');
      expect(bodyGlobal.text).not.toContain('机密项目对话B');

      // Repeated read-only /api/console-logs polling must not prevent idle reclaim
      for (const delta of [150, 150, 150, 200]) {
        clock += delta;
        const pollRes = await fetch(
          `${server.origin}/api/console-logs?project=${encodeURIComponent(projectA.key)}`
        );
        expect(pollRes.status).toBe(200);
      }
      await waitWithTimeout(
        server.closed,
        2000,
        'Expected server to reclaim despite /api/console-logs polling'
      );
    } finally {
      await client.close();
      await server.close();
    }
  });
});
