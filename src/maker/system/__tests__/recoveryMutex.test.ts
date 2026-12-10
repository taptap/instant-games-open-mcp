import { EventEmitter } from 'node:events';
import { createServer, type ListenOptions, type Server } from 'node:net';
import { claimRecoveryMutex, recoveryMutexPort } from '../recoveryMutex.js';

jest.mock('node:net', () => ({ createServer: jest.fn() }));

const filename = '/tmp/maker-lock';
const preferred = 64481;
const busyError = (port: number) => new Error('busy ' + port);

function simulateBind(bindError: (port: number) => NodeJS.ErrnoException | undefined) {
  const attempted: number[] = [];
  const listening = new Set<number>();
  jest.mocked(createServer).mockImplementation(() => {
    const server = new EventEmitter();
    let boundPort: number | undefined;
    return Object.assign(server, {
      listen({ port, host, exclusive }: ListenOptions, onListening: () => void) {
        expect(host).toBe('127.0.0.1');
        expect(exclusive).toBe(true);
        if (port === undefined) throw new Error('Expected a deterministic port');
        attempted.push(port);
        const error = listening.has(port) ? errno('EADDRINUSE') : bindError(port);
        queueMicrotask(() => {
          if (error) {
            server.emit('error', error);
          } else {
            boundPort = port;
            listening.add(port);
            onListening();
          }
        });
      },
      close(callback?: () => void) {
        if (boundPort !== undefined) listening.delete(boundPort);
        callback?.();
      },
    }) as unknown as Server;
  });
  return { attempted, listening };
}

function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

test('preserves the preferred port and steps across the dynamic port range', () => {
  expect(recoveryMutexPort(filename)).toBe(preferred);
  expect(recoveryMutexPort(filename, 1)).toBe(preferred + 1);
  expect(recoveryMutexPort(filename, 8)).toBe(preferred + 137);
  expect(recoveryMutexPort(filename, 15)).toBe(49152 + (preferred + 8 * 137 - 65536));
  expect(recoveryMutexPort(filename, 16384)).toBe(preferred);
  expect(recoveryMutexPort(filename, -1)).toBe(preferred - 1);
});

test('skips a Windows exclusion block and competing claims stop at the same occupied port', async () => {
  const { attempted, listening } = simulateBind((port) =>
    port >= 64480 && port < 64580 ? errno('EACCES') : undefined
  );
  const candidates = Array.from({ length: 9 }, (_, offset) => recoveryMutexPort(filename, offset));
  const fallback = candidates[8];
  const release = await claimRecoveryMutex(filename, busyError);
  try {
    expect(listening).toEqual(new Set([fallback]));
    await expect(claimRecoveryMutex(filename, busyError)).rejects.toThrow('busy ' + preferred);
    expect(attempted).toEqual([...candidates, ...candidates]);
    expect(listening).toEqual(new Set([fallback]));
  } finally {
    await release();
  }
  expect(listening.size).toBe(0);
});

test('does not bypass an old version holding the first available adjacent port', async () => {
  const legacyPort = preferred + 1;
  const { attempted } = simulateBind((port) => {
    if (port === preferred) return errno('EACCES');
    if (port === legacyPort) return errno('EADDRINUSE');
    return undefined;
  });
  await expect(claimRecoveryMutex(filename, busyError)).rejects.toThrow('busy ' + preferred);
  expect(attempted).toEqual([preferred, legacyPort]);
});

test('fails closed at the preferred port when it is occupied', async () => {
  const { attempted } = simulateBind(() => errno('EADDRINUSE'));
  await expect(claimRecoveryMutex(filename, busyError)).rejects.toThrow('busy ' + preferred);
  expect(attempted).toEqual([preferred]);
});

test('returns the last permission error after sixteen distinct attempts', async () => {
  const errors: NodeJS.ErrnoException[] = [];
  const { attempted } = simulateBind(() => {
    const error = errno('EACCES');
    errors.push(error);
    return error;
  });
  const claim = claimRecoveryMutex(filename, busyError);
  await expect(claim).rejects.toMatchObject({ code: 'EACCES' });
  await expect(claim).rejects.toBe(errors[15]);
  expect(attempted).toEqual(
    Array.from({ length: 16 }, (_, offset) => recoveryMutexPort(filename, offset))
  );
  expect(new Set(attempted).size).toBe(16);
});
