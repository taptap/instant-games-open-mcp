import { execFile } from 'node:child_process';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { SvgStoreError } from './model.js';

const runFile = promisify(execFile);
const windowsClipboardScript = [
  '$ErrorActionPreference = "Stop"',
  'Add-Type -AssemblyName System.Windows.Forms',
  '$paths = New-Object System.Collections.Specialized.StringCollection',
  '[void]$paths.Add($env:MAKER_CLIPBOARD_SVG_FILE)',
  '$data = New-Object System.Windows.Forms.DataObject',
  '$data.SetFileDropList($paths)',
  '[System.Windows.Forms.Clipboard]::SetDataObject($data, $true, 10, 100)',
].join('\n');

export async function writeSvgToFileClipboard(title: string, svg: Buffer) {
  if (process.platform !== 'win32') {
    throw new SvgStoreError(
      '复制 SVG 文件目前支持 Windows。可使用「下载 SVG」。',
      501,
      'UNSUPPORTED_PLATFORM'
    );
  }
  const name = title
    .replace(/\.svg$/i, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/g, '');
  const basename = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(name)
    ? '_' + name
    : name || 'untitled';
  const folder = await mkdtemp(path.join(tmpdir(), 'maker-svg-clipboard-'));
  const file = path.join(folder, basename + '.svg');
  try {
    await writeFile(file, svg, { flag: 'wx' });
    const powershell = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    );
    await runFile(
      powershell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-STA',
        '-EncodedCommand',
        Buffer.from(windowsClipboardScript, 'utf16le').toString('base64'),
      ],
      {
        env: { ...process.env, MAKER_CLIPBOARD_SVG_FILE: file },
        windowsHide: true,
        timeout: 8000,
      }
    );
    // The clipboard holds a file path. Keep this snapshot available for paste.
  } catch {
    await unlink(file).catch(() => {});
    await rmdir(folder).catch(() => {});
    throw new SvgStoreError(
      '无法复制 SVG 文件到 Windows 剪贴板。请重试或使用「下载 SVG」。',
      422,
      'CLIPBOARD_WRITE_FAILED'
    );
  }
}
