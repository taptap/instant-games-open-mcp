import { runMakerCli } from '../cli/commands.js';

export async function runSvgCliForTest(args: string[]) {
  const exitCode = process.exitCode;
  const stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    await runMakerCli(args);
    return JSON.parse(stdout.mock.calls.map(([value]) => String(value)).join(''));
  } finally {
    stdout.mockRestore();
    process.exitCode = exitCode;
  }
}
