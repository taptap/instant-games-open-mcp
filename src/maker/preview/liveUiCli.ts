import http from 'node:http';
import {
  clearSavedLiveUiEdits,
  liveUiEditsFilePath,
  readSavedLiveUiEdits,
  type LiveUiSnapshotPayload,
} from './liveDevWatcher.js';
import { previewStatus } from './session.js';

type UiTreeNode = {
  id?: string;
  kind?: string;
  origin?: string;
  uiJsonFile?: string;
  type?: string;
  name?: string;
  path?: string;
  visible?: boolean;
  tempHidden?: boolean;
  isTransparentShell?: boolean;
  props?: Record<string, unknown>;
  rect?: { x?: number; y?: number; w?: number; h?: number };
  source?: { file?: string; line?: number };
  children?: UiTreeNode[];
};

function requestLoopbackJson(
  previewUrl: string,
  pathname: string,
  method: 'GET' | 'POST' | 'DELETE',
  bodyObj?: unknown
): Promise<{ status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(previewUrl);
    const body = bodyObj === undefined ? undefined : Buffer.from(JSON.stringify(bodyObj), 'utf8');
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(parsed.port),
        path: pathname,
        method,
        headers: {
          Host: parsed.host,
          ...(body
            ? {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': String(body.length),
              }
            : {}),
        },
        timeout: 8000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
            resolve({ status: res.statusCode ?? 0, data });
          } catch {
            resolve({ status: res.statusCode ?? 0, data: { raw: text } });
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Request to Web preview timed out.'));
    });
    if (body) req.write(body);
    req.end();
  });
}

async function requireActiveWebPreviewUrl(project: string): Promise<string> {
  const status = await previewStatus(project);
  if (
    status.process_alive !== true ||
    status.target !== 'web' ||
    typeof status.preview_url !== 'string' ||
    !status.preview_url
  ) {
    throw new Error(
      'No active Web preview for this project. Start one first (preview start --target web).'
    );
  }
  return status.preview_url;
}

function parseOptionalNumber(raw: string | boolean | undefined, flag: string): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !raw.trim())
    throw new Error(`--${flag} requires a numeric value.`);
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`--${flag} must be a valid number.`);
  return n;
}

function parseOptionalBool(raw: string | boolean | undefined, flag: string): boolean | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === 'boolean') return raw;
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === 'on' || v === '1') return true;
  if (v === 'false' || v === 'off' || v === '0') return false;
  throw new Error(`--${flag} must be true/false or on/off.`);
}

function formatRectSummary(
  rect: { x?: number; y?: number; w?: number; h?: number } | undefined
): string {
  if (!rect || typeof rect.w !== 'number' || typeof rect.h !== 'number') return '';
  return `[${Math.round(rect.x ?? 0)},${Math.round(rect.y ?? 0)} ${Math.round(rect.w)}x${Math.round(rect.h)}]`;
}

function summarizeTree(
  root: UiTreeNode | null,
  nvgNodes: UiTreeNode[],
  viewport: Record<string, unknown> | null,
  opts: { visibleOnly: boolean; includeNvg: boolean; filter: string }
): { uiCount: number; lines: string[]; issues: string[] } {
  const lines: string[] = [];
  const issues: string[] = [];
  let uiCount = 0;
  const q = opts.filter.trim().toLowerCase();
  const vpW = typeof viewport?.width === 'number' ? viewport.width : 0;
  const vpH = typeof viewport?.height === 'number' ? viewport.height : 0;

  const matches = (node: UiTreeNode): boolean => {
    if (!q) return true;
    const props = node.props ?? {};
    const hay = [
      node.id,
      node.name,
      node.type,
      node.uiJsonFile,
      node.source?.file,
      typeof props.id === 'string' ? props.id : '',
      typeof props.text === 'string' ? props.text : '',
      typeof props.title === 'string' ? props.title : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  };

  const hasMatch = (node: UiTreeNode): boolean => {
    if (opts.visibleOnly && node.visible === false) return false;
    if (matches(node)) return true;
    const kids = Array.isArray(node.children) ? node.children : [];
    return kids.some(hasMatch);
  };

  const visit = (node: UiTreeNode, depth: number): void => {
    if (opts.visibleOnly && node.visible === false) return;
    if (q && !hasMatch(node)) return;
    uiCount += 1;
    const props = node.props ?? {};
    const screen =
      (props.$screen as { x?: number; y?: number; w?: number; h?: number } | undefined) ??
      (props.$layout as { x?: number; y?: number; w?: number; h?: number } | undefined);
    const idTag = typeof props.id === 'string' && props.id ? ` #${props.id}` : '';
    const txt =
      typeof props.text === 'string' && props.text
        ? ` "${props.text.slice(0, 24)}"`
        : typeof props.title === 'string' && props.title
          ? ` "${props.title.slice(0, 24)}"`
          : '';
    const originTag = node.uiJsonFile
      ? ` (${node.uiJsonFile})`
      : node.source?.file
        ? ` (${node.source.file}${node.source.line ? ':' + node.source.line : ''})`
        : '';
    const flags = [
      node.isTransparentShell ? 'shell' : '',
      node.visible === false ? 'hidden' : '',
      node.tempHidden ? 'tempHidden' : '',
    ]
      .filter(Boolean)
      .join(',');
    const flagStr = flags ? ` <${flags}>` : '';
    lines.push(
      `${'  '.repeat(depth)}${node.type ?? 'Widget'}${idTag}${txt} ${formatRectSummary(screen)}${flagStr}${originTag}`
    );

    if (
      vpW > 0 &&
      vpH > 0 &&
      node.visible !== false &&
      !node.isTransparentShell &&
      screen &&
      typeof screen.w === 'number' &&
      typeof screen.h === 'number' &&
      screen.w > 0 &&
      screen.h > 0 &&
      issues.length < 20
    ) {
      const x = screen.x ?? 0;
      const y = screen.y ?? 0;
      if (x < -4 || y < -4 || x + screen.w > vpW + 4 || y + screen.h > vpH + 4) {
        issues.push(
          `out_of_bounds: ${node.type ?? 'Widget'}${idTag || (node.name ? ' ' + node.name : '')} ${formatRectSummary(screen)} exceeds viewport ${vpW}x${vpH}`
        );
      }
    }
    const kids = Array.isArray(node.children) ? node.children : [];
    for (const child of kids) {
      visit(child, depth + 1);
    }
  };

  if (root) visit(root, 0);

  if (opts.includeNvg && nvgNodes.length) {
    const matchedNvg = nvgNodes.filter(matches);
    if (matchedNvg.length) {
      lines.push(`NanoVG (${matchedNvg.length})`);
      for (const n of matchedNvg.slice(0, 60)) {
        const src = n.source?.file
          ? ` (${n.source.file}${n.source.line ? ':' + n.source.line : ''})`
          : '';
        lines.push(
          `  ${n.type ?? 'NanoVG'} ${n.name ?? n.id ?? ''} ${formatRectSummary(n.rect)}${src}`
        );
      }
      if (matchedNvg.length > 60) {
        lines.push(`  ... (+${matchedNvg.length - 60} more NanoVG nodes)`);
      }
    }
  }

  return { uiCount, lines, issues };
}

export async function handlePreviewUiCommand(
  project: string,
  subAction: string | undefined,
  options: Record<string, string | boolean>
): Promise<Record<string, unknown>> {
  if (!subAction || !['edits', 'tree', 'apply'].includes(subAction)) {
    throw new Error('Use preview ui edits|tree|apply.');
  }

  if (subAction === 'edits') {
    if (options.clear === true) {
      const cleared = clearSavedLiveUiEdits(project);
      return {
        ...cleared,
        protocol_version: 1,
        action: 'ui.edits',
      };
    }
    const saved = readSavedLiveUiEdits(project);
    const file = liveUiEditsFilePath(project);
    const edits = saved?.edits ?? [];
    return {
      ok: true,
      protocol_version: 1,
      action: 'ui.edits',
      file,
      saved_at: saved?.savedAt ?? null,
      count: edits.length,
      edits,
      prompt: saved?.prompt ?? '当前没有待应用的 UI 精调修改。',
    };
  }

  const previewUrl = await requireActiveWebPreviewUrl(project);

  if (subAction === 'tree') {
    const includeNvg = options.nvg === true;
    const visibleOnly = options.visible_only === true;
    const filter = typeof options.filter === 'string' ? options.filter : '';
    let snapRes = await requestLoopbackJson(previewUrl, '/ui-live/snapshot', 'GET');
    if (snapRes.status !== 200) {
      throw new Error(`Failed to fetch live UI snapshot (HTTP ${snapRes.status}).`);
    }
    let snap = snapRes.data as Partial<LiveUiSnapshotPayload> & { available?: boolean };
    if (includeNvg && snap.available && (!Array.isArray(snap.nvgNodes) || !snap.nvgNodes.length)) {
      await requestLoopbackJson(previewUrl, '/ui-live/cmd', 'POST', { type: 'nvg.sample' });
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await new Promise((r) => setTimeout(r, 200));
        snapRes = await requestLoopbackJson(previewUrl, '/ui-live/snapshot', 'GET');
        snap = snapRes.data as Partial<LiveUiSnapshotPayload> & { available?: boolean };
        if (Array.isArray(snap.nvgNodes) && snap.nvgNodes.length > 0) break;
      }
    }
    if (!snap.available) {
      return {
        ok: false,
        protocol_version: 1,
        action: 'ui.tree',
        preview_url: previewUrl,
        available: false,
        error:
          'Web preview server is running, but no browser tab has reported a UI snapshot yet. Open the preview URL in a browser first.',
      };
    }
    const root = (snap.root as UiTreeNode | null) ?? null;
    const nvgNodes = Array.isArray(snap.nvgNodes) ? (snap.nvgNodes as UiTreeNode[]) : [];
    const summary = summarizeTree(root, nvgNodes, snap.viewport ?? null, {
      visibleOnly,
      includeNvg,
      filter,
    });
    return {
      ok: true,
      protocol_version: 1,
      action: 'ui.tree',
      preview_url: previewUrl,
      revision: snap.revision ?? 0,
      updated_at: snap.updatedAt ?? null,
      viewport: snap.viewport ?? null,
      nvg_viewport: snap.nvgViewport ?? null,
      ui_count: summary.uiCount,
      nvg_count: nvgNodes.length,
      issues: summary.issues,
      hot_reload_events: snap.hotReloadEvents ?? [],
      tree_text: summary.lines.join('\n'),
      ...(options.json ? { root, ...(includeNvg ? { nvg_nodes: nvgNodes } : {}) } : {}),
    };
  }

  // subAction === 'apply'
  const commands: Record<string, unknown>[] = [];
  if (options.reset === true) {
    commands.push({ type: 'ui.revert_all' });
  }
  if (typeof options.viewport === 'string' || typeof options.orientation === 'string') {
    commands.push({
      type: 'viewport.set',
      ...(typeof options.viewport === 'string' ? { preset: options.viewport } : {}),
      ...(typeof options.orientation === 'string' ? { orientation: options.orientation } : {}),
    });
  }
  const editMode = parseOptionalBool(options.edit_mode, 'edit-mode');
  if (editMode !== undefined) {
    commands.push({ type: 'ui.external_mode', enabled: editMode });
  }
  const nodeId = typeof options.node === 'string' ? options.node.trim() : '';
  const visible = parseOptionalBool(options.visible, 'visible');
  if (visible !== undefined) {
    if (!nodeId) throw new Error('--visible requires --node <id>.');
    commands.push({ type: 'ui.temp_hide', nodeId, hidden: !visible });
  }
  const patchProps: Record<string, unknown> = {};
  for (const [optKey, propKey] of [
    ['left', 'left'],
    ['top', 'top'],
    ['width', 'width'],
    ['height', 'height'],
    ['x', 'left'],
    ['y', 'top'],
    ['opacity', 'opacity'],
  ] as const) {
    const val = parseOptionalNumber(options[optKey], optKey);
    if (val !== undefined) patchProps[propKey] = val;
  }
  if (typeof options.text === 'string') patchProps.text = options.text;
  if (Object.keys(patchProps).length > 0) {
    if (!nodeId) throw new Error('Coordinate/size/text flags require --node <id>.');
    commands.push({ type: 'ui.patch', nodeId, props: patchProps });
  }

  if (!commands.length) {
    throw new Error(
      'Specify at least one action: --node <id> (--left/--top/--width/--height/--text/--visible), --viewport <preset>, --orientation portrait|landscape, --edit-mode on|off, or --reset.'
    );
  }

  const results: unknown[] = [];
  for (const cmd of commands) {
    const res = await requestLoopbackJson(previewUrl, '/ui-live/cmd', 'POST', cmd);
    if (res.status !== 200 || !res.data.ok) {
      throw new Error(
        `Failed to queue live UI command ${String(cmd.type)}: ${String(res.data.error ?? `HTTP ${res.status}`)}`
      );
    }
    results.push(res.data);
  }
  return {
    ok: true,
    protocol_version: 1,
    action: 'ui.apply',
    preview_url: previewUrl,
    commands_sent: commands.length,
    results,
  };
}
