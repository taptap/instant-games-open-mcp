import fs from 'node:fs';
import path from 'node:path';
import { getMakerEnvironment } from '../config.js';

const STANDARD_PREVIEW_CONFIGS = ['project', 'resources', 'settings'] as const;

export type PreviewProjectKind = 'single_player' | 'network' | 'server' | 'new_project';
export type PreviewAuthMode = 'guest' | 'player';
export type PreviewTarget = 'desktop' | 'web';

// The desktop Runtime selects the public QR application by this production gateway alias.
export const PLAYER_PREVIEW_GATEWAY = 'e.production.spark.xd.com';
export const PLAYER_PREVIEW_TAG = 'debug';

export type PreviewProjectClassification = {
  kind: PreviewProjectKind;
  network_required: boolean;
  preparation_required: boolean;
  preparation_reason?: string;
  server_entry?: string;
};

export type PlayerPreviewSupport = {
  supported: boolean;
  reason?: string;
  project_id?: string;
  network_required?: boolean;
  gateway: string;
  save_tag: string;
};

export type WebPreviewSupport = {
  network_required?: boolean;
  guest: {
    supported: boolean;
    reason?: string;
  };
  player: PlayerPreviewSupport;
};

export function normalizePreviewAuthMode(value: unknown): PreviewAuthMode {
  if (value === undefined || value === '' || value === 'guest') return 'guest';
  if (value === 'player') return 'player';
  throw new Error('预览身份参数仅支持 guest（免登录）或 player（玩家登录）。');
}

export function normalizePreviewTarget(value: unknown): PreviewTarget {
  if (value === undefined || value === '' || value === 'desktop') return 'desktop';
  if (value === 'web') return 'web';
  throw new Error('预览运行方式仅支持 desktop（桌面窗口）或 web（浏览器 Web Runtime）。');
}

export function hasStandardPreviewConfiguration(project: string): boolean {
  return STANDARD_PREVIEW_CONFIGS.every((name) =>
    fs.existsSync(path.join(project, '.project', name + '.json'))
  );
}

/** The player service scopes cloud data and lobby match by the engine project ID. */
export function playerPreviewProjectId(
  project: string,
  _classification = classifyPreviewProject(project)
): string {
  if (getMakerEnvironment(undefined, project) !== 'production')
    throw new Error(
      '玩家登录预览仅支持国内生产账号的 debug 存档，请使用 production 环境下的项目。'
    );
  const id = readPreviewConfiguration(project, 'project')?.project_id;
  if (typeof id !== 'string' || !/^[pm]_[a-zA-Z0-9_-]+$/.test(id))
    throw new Error(
      '玩家登录预览需要 .project/project.json 中有效的引擎项目 ID（p_ 或 m_ 开头）。'
    );
  return id;
}

export function inspectPlayerPreviewSupport(project: string): PlayerPreviewSupport {
  let networkRequired = false;
  try {
    const classification = classifyPreviewProject(project);
    networkRequired = classification.network_required;
    const project_id = playerPreviewProjectId(project, classification);
    return {
      supported: true,
      project_id,
      network_required: networkRequired,
      gateway: PLAYER_PREVIEW_GATEWAY,
      save_tag: PLAYER_PREVIEW_TAG,
    };
  } catch (error) {
    return {
      supported: false,
      reason: error instanceof Error ? error.message : String(error),
      network_required: networkRequired,
      gateway: PLAYER_PREVIEW_GATEWAY,
      save_tag: PLAYER_PREVIEW_TAG,
    };
  }
}

export function requireWebPreviewProject(
  project: string,
  authMode: PreviewAuthMode,
  classification = classifyPreviewProject(project)
): string | undefined {
  if (authMode === 'player') {
    return playerPreviewProjectId(project, classification);
  }
  return undefined;
}

export function inspectWebPreviewSupport(project: string): WebPreviewSupport {
  let networkRequired = false;
  let guest: { supported: boolean; reason?: string };
  try {
    const classification = classifyPreviewProject(project);
    networkRequired = classification.network_required;
    requireWebPreviewProject(project, 'guest', classification);
    guest = { supported: true };
  } catch (error) {
    guest = {
      supported: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  let player: PlayerPreviewSupport;
  try {
    const classification = classifyPreviewProject(project);
    networkRequired = classification.network_required;
    const project_id = requireWebPreviewProject(project, 'player', classification);
    player = {
      supported: true,
      project_id,
      network_required: networkRequired,
      gateway: PLAYER_PREVIEW_GATEWAY,
      save_tag: PLAYER_PREVIEW_TAG,
    };
  } catch (error) {
    player = {
      supported: false,
      reason: error instanceof Error ? error.message : String(error),
      network_required: networkRequired,
      gateway: PLAYER_PREVIEW_GATEWAY,
      save_tag: PLAYER_PREVIEW_TAG,
    };
  }
  return { network_required: networkRequired, guest, player };
}

function configuredServerEntry(
  root: string,
  project: Record<string, any>,
  resources: Record<string, any>
): string | undefined {
  const entry = project['entry@server'] ?? resources['entry@server'];
  if (entry === undefined) return undefined;
  if (
    typeof entry !== 'string' ||
    !entry.trim() ||
    path.isAbsolute(entry) ||
    path.win32.isAbsolute(entry) ||
    /^[A-Za-z]:/.test(entry)
  )
    throw new Error('预览配置中的 entry@server 必须是相对路径。');
  const normalized = path.posix.normalize(entry.replaceAll('\\', '/'));
  if (normalized === '.' || normalized.startsWith('../') || normalized.includes('/../'))
    throw new Error('预览配置中的 entry@server 不能逃逸 scripts 目录。');
  const scripts = fs.realpathSync(path.join(root, 'scripts'));
  const candidate = path.join(scripts, normalized);
  const resolved = fs.realpathSync(candidate);
  const relative = path.relative(scripts, resolved);
  if (!fs.statSync(resolved).isFile() || relative.startsWith('..') || path.isAbsolute(relative))
    throw new Error(`预览配置中的 entry@server 不存在: ${entry}`);
  return normalized;
}

function detectedServerEntry(project: string): string | undefined {
  return ['server_main.lua', 'server.lua'].find((name) =>
    fs.existsSync(path.join(project, 'scripts', name))
  );
}

function networkEnabled(settings: Record<string, any>): boolean {
  const runtime = settings['@runtime'];
  if (!runtime || typeof runtime !== 'object') return false;
  const multiplayer = runtime.multiplayer;
  if (multiplayer && typeof multiplayer === 'object') {
    if (multiplayer.enabled !== undefined) return Boolean(multiplayer.enabled);
    if (multiplayer.max_players !== undefined) return Number(multiplayer.max_players) > 0;
    return Boolean(
      multiplayer.persistent_world &&
        typeof multiplayer.persistent_world === 'object' &&
        multiplayer.persistent_world.enabled
    );
  }
  return Number(runtime.max_players) > 0;
}

export function classifyPreviewProject(
  project: string,
  platform: NodeJS.Platform = process.platform
): PreviewProjectClassification {
  const standard = hasStandardPreviewConfiguration(project);
  // Read existing files even when another config is missing; never discard its semantics.
  const projectConfig = readPreviewConfiguration(project, 'project') || {};
  const resourcesConfig = readPreviewConfiguration(project, 'resources') || {};
  const settingsConfig = readPreviewConfiguration(project, 'settings') || {};
  const serverEntry = configuredServerEntry(project, projectConfig, resourcesConfig);
  if (serverEntry && settingsConfig['@runtime']?.multiplayer?.enabled === false)
    throw new Error(
      '项目配置了 entry@server，但 @runtime.multiplayer.enabled 为 false。请启用联机或移除服务端入口后重试。'
    );
  const detectedEntry = detectedServerEntry(project);
  const hasServer = Boolean(serverEntry) || Boolean(detectedEntry);
  const network = networkEnabled(settingsConfig);
  const reason = !standard
    ? 'missing_configuration'
    : network || hasServer
      ? 'network_or_server'
      : platform === 'win32' && fs.existsSync(path.join(project, 'dist/latest.json'))
        ? 'existing_windows_manifest'
        : needsResourceManifest(resourcesConfig, settingsConfig)
          ? 'resource_manifest'
          : undefined;

  return {
    kind: hasServer ? 'server' : network ? 'network' : !standard ? 'new_project' : 'single_player',
    network_required: network || hasServer,
    preparation_required: Boolean(reason),
    ...(reason ? { preparation_reason: reason } : {}),
    ...(serverEntry || detectedEntry ? { server_entry: serverEntry || detectedEntry } : {}),
  };
}

function needsResourceManifest(
  resources: Record<string, any>,
  settings: Record<string, any>
): boolean {
  const resourceRules = Object.entries(resources).some(([key, value]) => {
    if (['$schema', 'entry', 'entry@client', 'entry@server'].includes(key)) return false;
    if (key === 'preload_groups' && Array.isArray(value) && value.length === 0) return false;
    if (key === 'groups' && value && typeof value === 'object' && !Array.isArray(value)) {
      const groups = Object.entries(value);
      if (groups.length === 0) return false;
      if (
        groups.length === 1 &&
        groups[0][0] === 'default' &&
        Array.isArray(groups[0][1]) &&
        groups[0][1].length === 1 &&
        groups[0][1][0] === '**'
      )
        return false;
    }
    return true;
  });
  const settingsRules = Object.entries(settings).some(([key, value]) => {
    if (['$schema', '@runtime'].includes(key)) return false;
    if (key === 'build' && value && typeof value === 'object' && !Array.isArray(value))
      return Object.entries(value).some(([name, setting]) => {
        if (['output_dir', 'generate_fs_path'].includes(name)) return false;
        if (name === 'asset_ignores' && Array.isArray(setting) && setting.length === 0)
          return false;
        if (
          name === 'asset_dirs' &&
          Array.isArray(setting) &&
          setting.length === 2 &&
          setting.includes('../assets') &&
          setting.includes('../scripts')
        )
          return false;
        return true;
      });
    if (
      key === 'sources' &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0
    )
      return false;
    return true;
  });
  return resourceRules || settingsRules;
}

export function readPreviewConfiguration(
  project: string,
  name: 'project' | 'resources' | 'settings'
): Record<string, any> | undefined {
  const filename = path.join(project, '.project', name + '.json');
  if (!fs.existsSync(filename)) {
    if (
      [
        path.join(project, '.project', name + '.jsonc'),
        path.join(project, name + '.json'),
        path.join(project, name + '.jsonc'),
      ].some((file) => fs.existsSync(file))
    )
      throw new Error(
        `Local preview requires .project/${name}.json for existing configuration; JSONC-only and legacy root layouts are not supported.`
      );
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(fs.readFileSync(filename, 'utf8'));
  } catch {
    throw new Error(`无法读取预览配置 .project/${name}.json，请检查文件权限和 JSON 格式。`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`预览配置 .project/${name}.json 必须是 JSON 对象。`);
  return value as Record<string, any>;
}

export function previewEntryName(
  project: Record<string, any> = {},
  resources: Record<string, any> = {}
): unknown {
  for (const value of [
    project['entry@client'],
    project.entry,
    resources['entry@client'],
    resources.entry,
  ]) {
    if (value !== undefined) return value;
  }
  return 'main.lua';
}
