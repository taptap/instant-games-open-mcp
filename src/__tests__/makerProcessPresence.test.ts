import childProcess from 'node:child_process';
import { promisify } from 'node:util';
import { hasProcessOwnerExited } from '../maker/system/processPresence';

describe('Windows process owner checks', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const root = process.env.SystemRoot;
  const probe = jest.fn();
  const started = Date.parse('2025-05-08T12:30:00.000Z');

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
    process.env.SystemRoot = 'C:\\Windows';
    jest.spyOn(process, 'kill').mockReturnValue(true);
    const exec = jest.spyOn(childProcess, 'execFile');
    Object.assign(exec, { [promisify.custom]: probe });
    probe.mockReset().mockResolvedValue({ stdout: '2025-05-08T12:30:00.0000000Z\r\n' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(process, 'platform', platform);
    if (root === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = root;
  });

  test('only a clearly later process proves reuse of a live PID', async () => {
    expect(await hasProcessOwnerExited(17860, started - 60_000)).toBe(true);
    expect(probe).toHaveBeenCalledWith(
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        expect.stringContaining('GetProcessById(17860).StartTime'),
      ],
      expect.objectContaining({ timeout: 2000, windowsHide: true })
    );
    expect(await hasProcessOwnerExited(17860, started - 2000)).toBe(false);
    expect(await hasProcessOwnerExited(17860, started + 60_000)).toBe(false);
    for (const args of jest.mocked(process.kill).mock.calls) expect(args).toEqual([17860, 0]);
  });

  test('unknown, malformed or timed-out creation time preserves ownership', async () => {
    probe
      .mockRejectedValueOnce(new Error('Access denied'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ stdout: 'invalid' });
    for (let i = 0; i < 3; i++)
      expect(await hasProcessOwnerExited(17860, started - 60_000)).toBe(false);
    expect(probe).toHaveBeenCalledTimes(3);
  });

  test.each(['EPERM', 'ESRCH'])('does not probe after %s', async (code) => {
    jest.mocked(process.kill).mockImplementation(() => {
      throw Object.assign(new Error(code), { code });
    });
    expect(await hasProcessOwnerExited(17860, started - 60_000)).toBe(code === 'ESRCH');
    expect(probe).not.toHaveBeenCalled();
  });
});
