import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  clearSavedLiveUiEdits,
  liveUiEditsFilePath,
  readSavedLiveUiEdits,
  type LiveDevFileRevision,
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
  temporaryOverride?: boolean;
  isTransparentShell?: boolean;
  props?: Record<string, unknown>;
  rect?: { x?: number; y?: number; w?: number; h?: number };
  source?: { file?: string; line?: number; projectFile?: string };
  children?: UiTreeNode[];
};

type SnapshotResponse = Partial<LiveUiSnapshotPayload> & {
  available?: boolean;
  tabs?: { tabId?: string; updatedAt?: string; viewport?: Record<string, unknown> | null }[];
  fileRevision?: LiveDevFileRevision;
};

function unavailableSnapshotMessage(snapshot: SnapshotResponse, tabId: string | undefined) {
  return !tabId && (snapshot.tabs?.length ?? 0) > 1
    ? 'Several Web tabs are online. Identify the user’s tab and pass --tab <id>.'
    : 'No fresh UI snapshot from the requested Web preview tab.';
}

function resolveTreeSources(project: string, root: UiTreeNode | null, nvgNodes: UiTreeNode[]) {
  const checked = new Map<string, string | undefined>();
  const visit = (node: UiTreeNode) => {
    const raw = node.uiJsonFile ?? node.source?.file;
    if (
      raw &&
      !path.isAbsolute(raw) &&
      !/[\\:\0]/.test(raw) &&
      raw.split('/').every((part) => part && part !== '.' && part !== '..')
    ) {
      if (!checked.has(raw)) {
        const candidates = raw.endsWith('.ui.json')
          ? [raw.startsWith('assets/') ? raw : 'assets/' + raw]
          : raw.endsWith('.lua')
            ? [raw.startsWith('scripts/') ? raw : 'scripts/' + raw]
            : ['scripts/' + raw + '.lua', 'scripts/' + raw.replace(/\./g, '/') + '.lua'];
        const existing = [...new Set(candidates)].filter((candidate) => {
          const absolute = path.join(project, candidate);
          try {
            return (
              path.relative(absolute, fs.realpathSync.native(absolute)) === '' &&
              fs.statSync(absolute).isFile()
            );
          } catch {
            return false;
          }
        });
        checked.set(raw, existing.length === 1 ? existing[0] : undefined);
      }
      const projectFile = checked.get(raw);
      if (projectFile) node.source = { ...node.source, projectFile };
    }
    if (Array.isArray(node.children)) node.children.forEach(visit);
  };
  if (root) visit(root);
  nvgNodes.forEach(visit);
}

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
      node.path,
      node.source?.file,
      node.source?.projectFile,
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
    if (opts.visibleOnly && (node.visible === false || node.tempHidden)) return false;
    if (matches(node)) return true;
    const kids = Array.isArray(node.children) ? node.children : [];
    return kids.some(hasMatch);
  };

  const visit = (node: UiTreeNode, depth: number): void => {
    if (opts.visibleOnly && (node.visible === false || node.tempHidden)) return;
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
      ? ` (${node.source?.projectFile ?? node.uiJsonFile})`
      : node.source?.file
        ? ` (${node.source.projectFile ?? node.source.file}${node.source.line ? ':' + node.source.line : ''})`
        : '';
    const flags = [
      node.isTransparentShell ? 'shell' : '',
      node.visible === false ? 'hidden' : '',
      node.tempHidden ? 'tempHidden' : '',
      node.temporaryOverride ? 'temporaryOverride' : '',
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
    const matchedNvg = nvgNodes.filter(
      (node) => (!opts.visibleOnly || (node.visible !== false && !node.tempHidden)) && matches(node)
    );
    if (matchedNvg.length) {
      lines.push(`NanoVG (${matchedNvg.length})`);
      for (const n of matchedNvg.slice(0, 60)) {
        const src = n.source?.file
          ? ` (${n.source.projectFile ?? n.source.file}${n.source.line ? ':' + n.source.line : ''})`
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
  options: Record<string, string | boolean>,
  signal?: AbortSignal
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
      prompt: saved?.prompt ?? '当前没有待应用的UI调整记录。',
    };
  }

  const previewUrl = await requireActiveWebPreviewUrl(project);
  const tabId = typeof options.tab === 'string' ? options.tab : undefined;
  if (options.tab !== undefined && (!tabId || !/^[a-f0-9-]{36}$/.test(tabId)))
    throw new Error('--tab requires the tab_id returned by preview ui tree.');
  const readSnapshot = async (
    selectedTab = tabId,
    afterFile?: string
  ): Promise<SnapshotResponse> => {
    const query = new URLSearchParams();
    if (selectedTab) query.set('tab', selectedTab);
    if (afterFile) query.set('afterFile', afterFile);
    const response = await requestLoopbackJson(previewUrl, '/ui-live/snapshot?' + query, 'GET');
    if (response.status !== 200)
      throw new Error(`Failed to fetch live UI snapshot (HTTP ${response.status}).`);
    return response.data;
  };

  if (subAction === 'tree') {
    const includeNvg = options.nvg === true;
    const visibleOnly = options.visible_only === true;
    const filter = typeof options.filter === 'string' ? options.filter : '';
    const afterFile = typeof options.after_file === 'string' ? options.after_file : '';
    const revision = typeof options.revision === 'string' ? options.revision : '';
    const verify = options.after_file !== undefined || options.revision !== undefined;
    if (
      verify &&
      (!tabId ||
        !/^[a-f0-9]{64}$/.test(revision) ||
        !/^(?:assets\/.+\.ui\.json|scripts\/.+\.lua)$/.test(afterFile) ||
        afterFile.includes('\\') ||
        afterFile.split('/').some((segment) => !segment || segment === '..' || segment === '.'))
    )
      throw new Error(
        'Reload verification requires --tab, --after-file <project-relative path>, and --revision <saved file SHA-256>.'
      );
    const verifiedFile = verify ? afterFile : undefined;
    let snap = await readSnapshot(tabId, verifiedFile);
    if (!snap.available) {
      return {
        ok: false,
        protocol_version: 1,
        action: 'ui.tree',
        preview_url: previewUrl,
        available: false,
        tabs: snap.tabs ?? [],
        error: unavailableSnapshotMessage(snap, tabId),
        ...(verify ? { hot_reload_status: 'unconfirmed' } : {}),
      };
    }
    const selectedTab = tabId ?? snap.tabId;
    const readSelectedSnapshot = () => readSnapshot(selectedTab, verifiedFile);
    const matchingReloadEvent = () => {
      const fileRevision = snap.fileRevision;
      if (!verify || !snap.available || snap.tabId !== tabId || fileRevision?.revision !== revision)
        return;
      return snap.hotReloadEvents
        ?.slice()
        .reverse()
        .find(
          (event) =>
            event.relPath === afterFile &&
            event.revision === revision &&
            event.seq === fileRevision.seq
        );
    };
    const reloadDeadline = Date.now() + 5000;
    while (verify && snap.available && !matchingReloadEvent() && Date.now() < reloadDeadline) {
      await delay(200, undefined, { signal });
      snap = await readSelectedSnapshot();
    }
    let nvgSampled = false;
    if (includeNvg && snap.available) {
      const request = await requestLoopbackJson(previewUrl, '/ui-live/cmd', 'POST', {
        type: 'nvg.sample',
        tabId: selectedTab,
      });
      const deadline = Date.now() + 2000;
      while (
        request.status === 200 &&
        typeof request.data.cmdSeq === 'number' &&
        Date.now() < deadline
      ) {
        await delay(200, undefined, { signal });
        snap = await readSelectedSnapshot();
        if (!snap.available) break;
        if (snap.nvgSampleCommand === request.data.cmdSeq) {
          nvgSampled = true;
          break;
        }
      }
    }
    const matchingEvent = matchingReloadEvent();
    const reloadStatus = !matchingEvent
      ? 'unconfirmed'
      : matchingEvent.mode === 'requires_restart'
        ? 'requires_restart'
        : matchingEvent.ok === true
          ? 'applied'
          : 'not_applied';
    const root = (snap.root as UiTreeNode | null) ?? null;
    const nvgNodes =
      nvgSampled && Array.isArray(snap.nvgNodes) ? (snap.nvgNodes as UiTreeNode[]) : [];
    resolveTreeSources(project, root, nvgNodes);
    const summary = summarizeTree(root, nvgNodes, snap.viewport ?? null, {
      visibleOnly,
      includeNvg,
      filter,
    });
    return {
      ok: snap.available === true,
      protocol_version: 1,
      action: 'ui.tree',
      preview_url: previewUrl,
      tab_id: selectedTab,
      available: snap.available === true,
      revision: snap.revision ?? 0,
      updated_at: snap.updatedAt ?? null,
      viewport: snap.viewport ?? null,
      nvg_viewport: snap.nvgViewport ?? null,
      ui_count: summary.uiCount,
      nvg_count: nvgNodes.length,
      ...(includeNvg ? { nvg_sampled: nvgSampled } : {}),
      issues: summary.issues,
      hot_reload_events: snap.hotReloadEvents ?? [],
      ...(verify
        ? {
            hot_reload_status: snap.available ? reloadStatus : 'unconfirmed',
            hot_reload_event: matchingEvent ?? null,
          }
        : {}),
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
  const snapshot = await readSnapshot();
  if (!snapshot.available) throw new Error(unavailableSnapshotMessage(snapshot, tabId));
  for (const cmd of commands) {
    const res = await requestLoopbackJson(previewUrl, '/ui-live/cmd', 'POST', {
      ...cmd,
      tabId: tabId ?? snapshot.tabId,
    });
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
    persistence: 'temporary',
    commands_sent: commands.length,
    results,
  };
}
