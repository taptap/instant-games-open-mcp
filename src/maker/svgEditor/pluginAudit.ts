export interface SvgPluginAudit {
  totalBytes: number;
  files: Array<{ path: string; bytes: number }>;
  warnings: Array<{ code: string; message: string; path?: string }>;
}

export const MAX_PLUGIN_AUDIT_WARNINGS = 32;

/** Scan each tag once. Byte offsets let nested spans share the same scan. */
function scanInlineSvg(content: Buffer, visit: (bytes: number, shapes: number) => void) {
  const stack: Array<{ start: number; shapes: number }> = [];
  let cursor = 0;
  let shapes = 0;
  const space = (byte: number) => byte === 32 || (byte >= 9 && byte <= 13);
  for (;;) {
    const start = content.indexOf(60, cursor); // <
    if (start < 0) break;
    cursor = start + 1;
    if (content[cursor] === 47) {
      // /
      if (content.toString('ascii', cursor + 1, cursor + 4).toLowerCase() !== 'svg') continue;
      let end = cursor + 4;
      while (space(content[end])) end++;
      if (content[end] !== 62) continue;
      cursor = end + 1;
      const opening = stack.pop();
      if (opening) visit(cursor - opening.start, shapes - opening.shapes);
      continue;
    }
    const prefix = content.toString('ascii', cursor, cursor + 10);
    if (/^(?:path|g|rect|circle|polyline)(?=[\s/>])/i.test(prefix)) shapes++;
    if (!/^svg(?=[\s/>])/i.test(prefix)) continue;
    let quote = 0;
    let end = cursor + 3;
    for (; end < content.length; end++) {
      const byte = content[end];
      if (byte === 60 || (!quote && byte === 62)) break;
      if (byte === quote) quote = 0;
      else if (!quote && (byte === 34 || byte === 39)) quote = byte;
    }
    cursor = end;
    if (content[end] !== 62) continue;
    cursor++;
    if (content[end - 1] !== 47) stack.push({ start, shapes });
  }
}

/** Advisory check for bundled artwork and large plugin files. */
export function auditSvgPlugin(files: Record<string, string>, manifestBytes = 0): SvgPluginAudit {
  const report: SvgPluginAudit = { totalBytes: manifestBytes, files: [], warnings: [] };
  let complexInline = 0;
  const fileWarning = (warning: SvgPluginAudit['warnings'][number]) => {
    // Reserve slots for the bundle-level summaries.
    if (report.warnings.length < MAX_PLUGIN_AUDIT_WARNINGS - 2) report.warnings.push(warning);
  };
  for (const [path, content] of Object.entries(files)) {
    const bytes = Buffer.byteLength(content);
    report.files.push({ path, bytes });
    report.totalBytes += bytes;
    if (bytes > 512 * 1024)
      fileWarning({ code: 'PLUGIN_LARGE_FILE', path, message: '单文件超过 512 KiB。' });
    if (!/\.(?:html?|m?js|svg)$/i.test(path)) continue;
    scanInlineSvg(Buffer.from(content), (size, shapes) => {
      if (size > 4096)
        fileWarning({
          code: 'PLUGIN_INLINE_ARTWORK',
          path,
          message: '检测到超过 4 KiB 的 SVG。请核对美术是否直接来自已绑定画板。',
        });
      if (size > 1024 && shapes >= 8) complexInline++;
    });
  }
  if (complexInline >= 3)
    report.warnings.push({
      code: 'PLUGIN_POSSIBLE_SVG_COPIES',
      message: '检测到多处复杂 SVG。请检查是否包含画板内容副本。',
    });
  if (report.totalBytes > 1024 * 1024)
    report.warnings.push({ code: 'PLUGIN_LARGE_BUNDLE', message: '插件包超过 1 MiB。' });
  return report;
}
