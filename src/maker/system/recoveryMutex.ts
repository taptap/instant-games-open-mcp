import { createHash } from 'node:crypto';
import { createServer } from 'node:net';

const EPHEMERAL_PORT_BASE = 49152;
const EPHEMERAL_PORT_COUNT = 16384;
const MUTEX_PORT_ATTEMPTS = 16;
const LEGACY_PORT_ATTEMPTS = 8;
// After the legacy candidates, jump past a 100-port Windows exclusion block.
const MUTEX_PORT_STRIDE = 137;

/**
 * 锁恢复互斥口：由锁路径哈希落到 49152–65535。
 * 前 8 个候选与旧版相同，后续候选采用跨段步进。
 * 仅在 EACCES 时改试下一候选口；EADDRINUSE 视为互斥占用，fail closed。
 * 不探测、不关闭占用该口的其它进程。
 */
export function recoveryMutexPort(filename: string, offset = 0): number {
  const preferred =
    EPHEMERAL_PORT_BASE +
    (createHash('sha256').update(filename).digest().readUInt16BE(0) % EPHEMERAL_PORT_COUNT);
  const shift = ((offset % EPHEMERAL_PORT_COUNT) + EPHEMERAL_PORT_COUNT) % EPHEMERAL_PORT_COUNT;
  const distance =
    offset < 0 || shift < LEGACY_PORT_ATTEMPTS
      ? shift
      : (shift - LEGACY_PORT_ATTEMPTS + 1) * MUTEX_PORT_STRIDE;
  return (
    EPHEMERAL_PORT_BASE + ((preferred - EPHEMERAL_PORT_BASE + distance) % EPHEMERAL_PORT_COUNT)
  );
}

/** 由 OS 自动释放的互斥锁；发生碰撞时 fail closed，不探测或停止占用方。 */
export function claimRecoveryMutex(
  filename: string,
  busyError: (port: number) => Error
): Promise<() => Promise<void>> {
  const tryPort = (offset: number): Promise<() => Promise<void>> => {
    const port = recoveryMutexPort(filename, offset);
    const server = createServer((socket) => socket.destroy());
    return new Promise((resolve, reject) => {
      server.once('error', (error: NodeJS.ErrnoException) => {
        server.close();
        if (error.code === 'EACCES' && offset + 1 < MUTEX_PORT_ATTEMPTS) {
          resolve(tryPort(offset + 1));
          return;
        }
        // Exhausted permission failures are not evidence of another lock owner.
        reject(error.code === 'EADDRINUSE' ? busyError(recoveryMutexPort(filename)) : error);
      });
      server.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
        resolve(
          () =>
            new Promise<void>((done, fail) => {
              server.close((error) => (error ? fail(error) : done()));
            })
        );
      });
    });
  };
  return tryPort(0);
}
