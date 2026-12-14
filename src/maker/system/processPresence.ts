import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

export type ProcessPresence = 'alive' | 'missing' | 'unknown';

export function processPresence(pid: number): ProcessPresence {
  if (!Number.isInteger(pid) || pid <= 0) return 'unknown';
  try {
    process.kill(pid, 0);
    return 'alive';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH' ? 'missing' : 'unknown';
  }
}

// Only probe a contested PID. Never infer ownership from a process name or port.
async function processStartTimeMs(pid: number): Promise<number | undefined> {
  const options = { timeout: 2000, windowsHide: true, maxBuffer: 4096 };
  try {
    if (process.platform === 'win32') {
      const root = process.env.SystemRoot;
      if (!root || !path.win32.isAbsolute(root)) return undefined;
      const { stdout } = await promisify(execFile)(
        path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `[System.Diagnostics.Process]::GetProcessById(${pid}).StartTime.ToUniversalTime().ToString('o')`,
        ],
        options
      );
      const value = stdout.trim();
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/.test(value)
        ? Date.parse(value)
        : undefined;
    }
    if (process.platform === 'darwin' || process.platform === 'linux') {
      const { stdout } = await promisify(execFile)(
        '/bin/ps',
        ['-p', String(pid), '-o', 'lstart='],
        {
          ...options,
          env: { LC_ALL: 'C', TZ: 'UTC0' },
        }
      );
      const value = stdout.trim();
      if (/^[A-Z][a-z]{2} [A-Z][a-z]{2} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4}$/.test(value))
        return Date.parse(value + ' UTC');
    }
  } catch {
    // Missing tools, timeouts and denied access cannot prove PID reuse.
  }
  return undefined;
}

/** A record predating the current process proves that its original owner exited. */
export async function hasProcessOwnerExited(pid: number, recordedAtMs: number): Promise<boolean> {
  const presence = processPresence(pid);
  if (presence !== 'alive') return presence === 'missing';
  if (!Number.isFinite(recordedAtMs) || recordedAtMs <= 0) return false;
  const started = await processStartTimeMs(pid);
  // Allow for coarse filesystem timestamps and ps reporting only whole seconds.
  return started !== undefined && started <= Date.now() && started > recordedAtMs + 2000;
}
