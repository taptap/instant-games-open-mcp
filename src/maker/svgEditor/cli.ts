import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { getMakerHome } from '../storage.js';
import { identifyMakerProject } from '../server/identify.js';
import { openSvgEditorConsole, svgEditorContext } from '../console/cli.js';
import { validateSvgAssetSpec, type SvgAssetSpec } from './controls.js';
import { SvgCanvasFiles } from './files.js';
import { getDesignSystemManifest } from '../designSystem/index.js';
import { pendingImageJobs, summarizeActiveAgents } from './imageMedia.js';
import { downloadRemoteVideo } from './videoMedia.js';
import type { SvgVideoMode, SvgVideoProviderKind } from './videoContract.js';
import { SVG_PARTICLE_RUNTIME_PATH } from './particleContract.js';
import { exportArtboardParticlePackage } from './urhoxParticleExport.js';
import type { BakeSvgOptions, ReparentLayerRequest, SetPivotEdit } from './tracksContract.js';
import { TIMELINE_TRACKS_CAPABILITY, TRACK_LIMITS } from './tracksContract.js';
import { branchReviewLabel, pendingReviewSummaries, reviewText } from './reviews.js';
import {
  buildArtboardWorkflowHint,
  svgCompletionGuidance,
  svgQualityChecklist,
  SVG_BOARD_CONTRACT_PRESETS,
  SVG_BOARD_CONTRACT_GUIDANCE,
  SVG_BOARD_SOURCE_RULES,
} from './workflowGuidance.js';
import {
  SvgStoreError,
  SVG_EDGE_SIDES,
  SVG_ASSET_KINDS,
  SVG_VALIDATION_PROFILES,
  SVG_REPAIR_PHASES,
  type SvgArtboardNode,
  type SvgCanvasDocument,
  type SvgCanvasEdge,
  type SvgCanvasItem,
  type SvgDeliveryReadiness,
  type SvgValidationProfile,
  type SvgWorldRect,
  type SvgLinkedAnnotation,
  type SvgPenItem,
  type SvgSandboxItem,
  type SvgVideoItem,
} from './model.js';
import {
  getCanvasGuideDocById,
  getCanvasGuideDocs,
  getCanvasGuideDocsByCategory,
  getCanvasGuideSummaries,
  isCanvasGuideCategory,
} from './pluginSdkDocs.js';
import {
  MAKER_SVG_HOST_CAPABILITIES,
  MAKER_SVG_PLUGIN_PROTOCOL,
  MAX_SVG_CANVAS_PLUGIN_BYTES,
  validatePluginRelPath,
} from './pluginProtocol.js';
import { renderSvgSnapshot, verifySvgMotion, type SvgRenderOptions } from './render.js';
import { normalizeSandboxSpec } from './sandbox.js';
import { scaffoldSvgPlugin } from './pluginScaffold.js';
import {
  inspectSvgContent,
  inspectSvgGeometryAnchors,
  MAX_SVG_BYTES,
  svgDeliveryReadiness,
  svgProfileIssues,
  type ParsedSvgInfo,
} from './svgInfo.js';

const scope = '(--target-dir PATH | --standalone)';
const canvas = scope + ' --canvas-id ID';
const node = canvas + ' --node-id ID';
const revision = ' [--expected-revision N]';
const specFlag = ' [--spec JSON_PATH_OR_OBJECT]';
const profiles = {
  static: { description: '有效 viewBox，且 QA 无错误。', codes: ['PROFILE_REQUIRES_VIEWBOX'] },
  layered: { description: '至少两个图层。', codes: ['PROFILE_REQUIRES_LAYERS'] },
  rigged: { description: '至少一个控件或有效枢轴。', codes: ['PROFILE_REQUIRES_RIG_CONTROLS'] },
  animated: {
    description: '有动画及时间轴片段或控件，且浏览器实测像素变化比例至少为 0.0005。',
    codes: ['PROFILE_REQUIRES_ANIMATION', 'DEAD_ANIMATION_ZERO_MOTION'],
  },
};
const profileFlag = ' [--profile static|layered|rigged|animated]';
const readCanvas = scope + ' [--canvas-id ID]';
const placement = ' [--title TEXT] [--x N --y N] [--width N --height N]';
const mediaSlot = ' [--item-id ID] [--attempt-id ID]';
const mediaTarget = canvas + ' --item-id ID [--attempt-id ID]' + revision;
const mediaPayload = ' (--file PATH | --data-base64 DATA) [--mime-type TYPE]';
const mediaPlacement =
  ' [--name TEXT] [--prompt TEXT] [--provider ID] [--reference-item-ids ID,ID] [--x N --y N] [--width N --height N]';
const imagePlacement =
  mediaPlacement +
  ' [--title TEXT] [--negative-prompt TEXT] [--model ID] [--aspect-ratio W:H] [--operation ID] [--source-item-id ID] [--agent-id ID] [--mask-bbox JSON] [--link-from ID_OR_JSON] [--link-refs=true|false] [--quality ID] [--target-size SIZE] [--transparent]';
const videoPlacement = mediaPlacement + ' [--external-source ID] [--duration-sec N]';
const commands = {
  help: '',
  capabilities: '',
  guides: '[--id GUIDE_ID] [--category tech|production|integration]',
  list: scope,
  context: scope,
  open: canvas + ' [--no-open]',
  create: scope + ' [--title TEXT]' + revision,
  inspect:
    readCanvas +
    ' (--node-id ID [--geometry=true | --include-geometry=true] [--include-svg=true] [--layer-ids ID,ID] [--neighbors=true] [--max-depth N] | [--frame-id ID] [--region X,Y,W,H] [--selected-only=true] [--limit N] [--cursor CURSOR]) [--raw-items]',
  selection: readCanvas,
  link:
    canvas +
    ' --from ID --to ID [--from-side left|right|top|bottom] [--to-side left|right|top|bottom] [--label TEXT]' +
    revision,
  unlink: canvas + ' (--edge-id ID | --from ID --to ID)' + revision,
  lock: node + ' [--unlock]' + revision,
  'patch-layer':
    readCanvas +
    ' --node-id ID --layer-id LAYER_ID [--label TEXT] [--summary TEXT] [--pivot X,Y | --clear-pivot] [--transform STR] [--display none|inline|clear] [--replace-file PATH | --replace-xml XML] [--locked=false] [--force]' +
    ' [--base-content-hash HASH] [--geometry=true]' +
    revision,
  'set-pivots': node + ' --edits JSON_PATH [--base-content-hash HASH]' + revision,
  'reparent-layer':
    node + ' --request JSON_PATH [--preview=true] [--base-content-hash HASH]' + revision,
  validate: '--file PATH' + specFlag + profileFlag,
  push:
    scope +
    ' (--canvas-id ID | --create-canvas) (--placeholder | --empty | (--file PATH | --svg-content SVG) [--source import])' +
    specFlag +
    placement +
    ' [--group-id ID] [--link-from ID_OR_JSON] [--review-id ID] [--asset-kind KIND] [--agent-id ID]' +
    profileFlag +
    revision,
  update:
    node +
    ' [--file PATH | --svg-content SVG] [--title TEXT] [--locked=true|false] [--spec JSON_PATH_OR_OBJECT | --clear-spec] [--force]' +
    ' [--complete-placeholder | --cancel-placeholder]' +
    ' [--freeze-base=true | --unfreeze-base=true] [--allow-frozen-base-overwrite=true]' +
    ' [--repair begin|complete|cancel|fail] [--base-content-hash HASH] [--task-id ID] [--review-id ID] [--summary TEXT]' +
    profileFlag +
    revision,
  delete: node + ' [--force]' + revision,
  duplicate: node + ' [--title TEXT] [--x N --y N] [--group-id ID]' + revision,
  compose: canvas + ' --parts JSON_PATH [--node-id ID]' + placement + specFlag + revision,
  stage:
    canvas + ' [--stage-id ID] [--config JSON_PATH | --export JSON_PATH]' + placement + revision,
  'plugin list': canvas,
  'plugin init': '--dir PATH [--plugin-id ID] [--name NAME] [--force]',
  'plugin push':
    canvas +
    ' --dir FOLDER [--plugin-id ID] [--name TEXT] [--entry index.html] [--bind-stage [--stage-id ID] [--stage-title TEXT]]' +
    revision,
  'plugin watch':
    canvas +
    ' --dir FOLDER [--plugin-id ID] [--name TEXT] [--entry index.html] [--bind-stage [--stage-id ID] [--stage-title TEXT]]',
  'plugin remove': canvas + ' --plugin-id ID' + revision,
  'image list': canvas,
  'image add': canvas + ' --file IMAGE_PATH [--name TEXT] [--x N --y N]' + revision,
  'image reserve': canvas + imagePlacement + revision,
  'image push': canvas + mediaSlot + mediaPayload + imagePlacement + revision,
  'image fail': mediaTarget + ' --error TEXT',
  'image cancel': mediaTarget,
  'video reserve':
    canvas +
    videoPlacement +
    ' [--mode ID] [--model ID] [--aspect-ratio W:H] [--resolution SIZE]' +
    revision,
  'video push':
    canvas +
    mediaSlot +
    ' (--file PATH | --source-url HTTPS_URL | --data-base64 DATA) [--mime-type TYPE]' +
    videoPlacement +
    revision,
  'video fail': mediaTarget + ' --error TEXT',
  'video cancel': mediaTarget,
  group: canvas + ' --ids ID,ID [--name TEXT]' + revision,
  ungroup: canvas + ' --group-id ID' + revision,
  deliver:
    '--target-dir PATH --canvas-id ID --node-id ID [--to assets/svg/name.svg] [--overwrite] [--profile raw|web-css|urhox-svg] [--segment-id ID]' +
    revision,
  bake:
    node +
    ' [--profile web-css|urhox-svg] [--segment-id ID] [--control-values JSON] [--include-metadata=false]',
  'export-urhox-sprite':
    '--target-dir PATH --canvas-id ID --node-id ID --to assets/sprites/name [--segment-ids ID,ID] [--fps N] [--width N] [--height N] [--padding N] [--pivot X,Y] [--write-meta=false] [--overwrite]' +
    revision,
  'export-particle':
    '--target-dir PATH --canvas-id ID --node-id ID --out assets/particles/name [--effect-ids ID,ID] [--overwrite] [--no-meta=true] [--include-shaders=false] [--shader-dir PATH]' +
    revision,
  'snapshot-diff':
    node +
    ' [--compare-node-id ID] [--times-ms JSON_OR_MS,MS] [--crop JSON] [--width N] [--output-path PNG_PATH] [--push-as-image-card=true]',
  render:
    '(--file PATH' +
    specFlag +
    ' | ' +
    node +
    ') --out PNG_PATH [--zoom 0.25..8] [--width N --height N] [--set JSON_OR_KEY_VALUES] [--time-ms N] [--background transparent|dark|light|checker] [--strip N [--duration-ms N]] [--transparent] [--overwrite]',
};

const commandContracts = Object.fromEntries(
  Object.entries(commands).map(([name, args]) => [
    name,
    {
      usage: ['taptap-maker svg', name, args, '[--json]'].filter(Boolean).join(' '),
      flags: [...(args + ' [--json]').matchAll(/(--[a-z0-9-]+)(?: ([A-Za-z0-9_.|,]+))?/g)].map(
        ([, flag, argument]) => ({ flag, ...(argument ? { argument } : {}) })
      ),
    },
  ])
);

const templates = {
  layeredStatic: [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">',
    '  <g id="body" data-label="主体">',
    '    <rect x="24" y="24" width="48" height="48" rx="6" fill="#526bee"/>',
    '  </g>',
    '  <g id="arm" data-pivot="48,48">',
    '    <path d="M48 48h28" fill="none" stroke="white" stroke-width="4"/>',
    '  </g>',
    '  <g id="highlight" display="none">',
    '    <circle cx="48" cy="48" r="10" fill="#fff"/>',
    '  </g></svg>',
  ].join('\n'),
  segmentedAnimation: [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">',
    '  <metadata id="maker-spec">{"schema":1,"timeline":{"fps":30,"durationMs":1000,',
    '    "segments":[{"id":"rise","label":"升起","startMs":0,"endMs":500},',
    '                {"id":"fall","label":"下降","startMs":500,"endMs":1000}],"defaultSegmentId":"rise"},',
    '    "controls":[{"id":"play-rise","type":"action","label":"播放升起","targetSegmentId":"rise"}]}</metadata>',
    '  <style>@keyframes move{50%{transform:translateY(-24px)}} #orb{animation:move 1s linear infinite}</style>',
    '  <g id="orb">',
    '    <circle cx="48" cy="60" r="14" fill="#526bee"/>',
    '  </g>',
    '</svg>',
  ].join('\n'),
};

const capabilities = {
  particleRuntimeUrl: SVG_PARTICLE_RUNTIME_PATH,
  urhoxParticleExport: true,
  boardContracts: {
    presets: SVG_BOARD_CONTRACT_PRESETS,
    guidance: SVG_BOARD_CONTRACT_GUIDANCE,
    sourceRules: SVG_BOARD_SOURCE_RULES,
  },
  svgBakeProfiles: ['web-css', 'urhox-svg'],
  urhoxSpriteExport: true,
  [TIMELINE_TRACKS_CAPABILITY]: true,
  trackLimits: TRACK_LIMITS,
  recommendedTrackProperties: ['transform.pose', 'appearance.visibility', 'appearance.opacity'],
  commandContracts,
  profiles,
  aiWorkflow: {
    review:
      'Context and inspect expose pendingReviews. Start with --review-id and its nextAction. Branch reservations create a link; completion marks revised for human approval.',
    assetKinds: SVG_ASSET_KINDS,
    qualityReceipts: ['qualityChecklist', 'qualityHints', 'verifyAction'],
    frozenBaseProtection: {
      error: 'BASE_FROZEN',
      freeze: '--freeze-base=true',
      unfreeze: '--unfreeze-base=true',
      override: '--allow-frozen-base-overwrite=true',
    },
    workflowHint: true,
    newSvg: 'Reserve with svg push --placeholder or receive PLACEHOLDER_REQUIRED.',
    existingSvgImport:
      'Use svg push --file PATH --source import, or an existing project assets/ path.',
    replaceSvg:
      'Use svg update --repair begin before replacing SVG, or receive REPAIR_BEGIN_REQUIRED.',
    repairSummaryMaxLength: 80,
    workflowReceipts: ['nextAction', 'failAction', 'cancelAction'],
  },
  SvgAssetSpec: {
    schema: 1,
    review:
      '单画板显隐、表情预设、轻摆、眼球位置、眨眼和短片段用同一画板的 SvgAssetSpec 与右侧验收。可声明式组合的多部件用 svg compose；明确要求或存在持续输入、实时求解、独立状态等缺口时使用 iframe。',
    sourceOrder: [
      'explicit --spec',
      'sibling <stem>.spec.json',
      'inline SVG metadata',
      'automatic structure',
    ],
    inline: [
      '<metadata id="maker-spec">JSON</metadata>',
      '<metadata type="application/maker-svg-spec+json">JSON</metadata>',
    ],
    fields: {
      title: 'string?',
      controls: 'SvgControlSpec[]',
      timeline: 'SvgTimelineSpec?',
      viewPresets: 'SvgViewPreset[]?',
    },
    timeline: {
      fps: 'number?',
      durationMs: 'positive number?',
      defaultSegmentId: 'segment id?',
      segments: [
        {
          id: 'string',
          label: 'string',
          startMs: 'non-negative number',
          endMs: 'number > startMs',
          loop: 'boolean?',
          nextSegmentId: 'segment id?',
        },
      ],
    },
    controls: {
      common: { id: 'string', label: 'string', group: 'string?' },
      select: {
        defaultValue: 'string',
        options: [
          {
            value: 'string',
            label: 'string',
            showIds: 'string[]?',
            hideIds: 'string[]?',
            clipOpenness: 'number?',
            clipClosed: 'boolean?',
          },
        ],
        managedIds: 'string[]?',
      },
      toggle: { defaultValue: 'boolean', bindings: 'SvgControlBinding[]' },
      slider: {
        min: 'number',
        max: 'number',
        defaultValue: 'number',
        step: 'number?',
        unit: 'string?',
        presets: 'number[]?',
        bindings: 'SvgControlBinding[]',
      },
      action: {
        targetSegmentId: 'segment id?',
        pulseMs: 'positive number?',
        bindings: 'SvgControlBinding[]?',
      },
    },
    bindings: {
      visibility: { targetIds: 'string[]', mode: 'show|hide?' },
      transform: {
        targetIds: 'string[]',
        translateX: '[min,max]?',
        translateY: '[min,max]?',
        rotate: '[min,max]?',
        scaleX: '[min,max]?',
        scaleY: '[min,max]?',
        opacity: '[min,max]?',
        pivot: '[x,y]?',
      },
      'affine-clip': {
        targetSelector: 'CSS selector?',
        crossfadeTargetGroup: 'SVG id?',
        crossfadeSuffix: 'string?',
        crossfadeStart: 'number?',
        crossfadeEnd: 'number?',
        linkedSelectId: 'select id?',
      },
      'pivot-sway': { targetSelector: 'CSS selector?', amplitude: 'number?', speed: 'number?' },
      'auto-pulse': { targetControlId: 'control id', intervalSec: 'number?', pulseSec: 'number?' },
    },
    viewPresets: [
      {
        id: 'string',
        label: 'string',
        zoom: 'number?',
        hideLayerIds: 'string[]?',
        showOnlyLayerIds: 'string[]?',
      },
    ],
  },
  attributes: {
    'data-anchor-<name>':
      '图层局部 x,y 坐标，name 为小写 ASCII 字母开头，后续允许字母、数字和连字符。',
    'data-pivot': 'x,y，单位为 SVG 用户坐标；提供稳定 id 以生成旋转滑块。',
    'data-seal': 'leftY,rightY，用于 path[data-seal] 的仿射裁剪封线。',
  },
  iframe: {
    protocol: MAKER_SVG_PLUGIN_PROTOCOL,
    hostCapabilities: MAKER_SVG_HOST_CAPABILITIES,
    artboardFields: [
      'assetKind',
      'tags',
      'mutationRevision',
      'contentHash',
      'hasTimeline',
      'animationIds',
      'reviewState',
    ],
    svgResponseFields: ['svg', 'spec', 'mutationRevision', 'contentHash', 'reviewState'],
    envelope: ['protocol', 'type', 'stageId'],
    hostToPlugin: [
      'maker:init',
      'maker:canvas-updated',
      'maker:lifecycle',
      'maker:svg-response',
      'maker:prepare-reload',
      'maker:node-updated',
      'maker:theme-changed',
      'maker:writeback-result',
    ],
    pluginToHost: [
      'maker:ready',
      'maker:save-spec',
      'maker:request-svg',
      'maker:state-snapshot',
      'maker:pin-feedback',
      'maker:knobs-commit',
      'maker:commit-board-anchors',
      'maker:patch-board-meta',
      'maker:open-modal',
      'maker:toast',
    ],
    saveSpecPatch: ['pluginState'],
    runtime: {
      url: '/api/maker/svg/runtime/svg-board-runtime.js',
      globalName: 'MakerSvgBoardRuntime',
      requestFormat: 'runtime',
      visibleContainerRequired: true,
      methods: [
        'mountBoard',
        'play',
        'pause',
        'seek',
        'advance',
        'selectAnimation',
        'selectSegment',
        'setControls',
        'dispose',
      ],
      lifecycleNote:
        'maker:lifecycle.active reflects foreground visibility; spec.autoPlay only sets initial play state.',
    },
    nodeUpdated: {
      fields: ['nodeId', 'mutationRevision', 'contentHash', 'changed', 'artboard'],
      changed: ['svg', 'spec', 'review', 'meta'],
    },
    reviewState: ['latestStatus', 'openCount', 'revisedCount', 'approvedCount', 'latestStamp'],
    writeback: {
      anchors: [
        'requestId',
        'nodeId',
        'expectedMutationRevision',
        'expectedContentHash?',
        'anchors',
        'note?',
      ],
      meta: [
        'requestId',
        'nodeId',
        'expectedMutationRevision',
        'expectedContentHash?',
        'patch',
        'note?',
      ],
      metaPatch: ['tags', 'assetKind', 'controlDefaults'],
      result: ['requestId', 'nodeId', 'ok', 'cancelled', 'mutationRevision', 'error'],
      baselineRule:
        'expectedMutationRevision (and optional expectedContentHash) must come from a successful maker:svg-response read in the active modal; re-read on conflict.',
    },
    bindingRule: ['mode', 'assetKinds', 'tags', 'includeNodeIds', 'excludeNodeIds'],
  },
  qaRules: {
    MISSING_VIEWBOX: 'warn',
    UNSAFE_MARKUP: 'warn',
    DOUBLE_DASH_ID: 'error',
    INVALID_PIVOT: 'warn',
    DISLOCATED_PIVOT: 'warn',
    PROFILE_REQUIRES_VIEWBOX: 'error',
    PROFILE_REQUIRES_LAYERS: 'error',
    PROFILE_REQUIRES_RIG_CONTROLS: 'error',
    PROFILE_REQUIRES_ANIMATION: 'error',
    DEAD_ANIMATION_ZERO_MOTION: 'error',
    INVALID_SEAL: 'warn',
    EMBEDDED_RASTER: 'error',
    MAIN_THREAD_CSS_ANIMATION: 'warn',
    HEAVY_SVG_EFFECT: 'warn',
    SVG_HEAVY_BYTES: 'warn',
    SVG_HEAVY_DOM: 'warn',
    SVG_DUPLICATED_FRAME_ANTIPATTERN: 'warn',
    SVG_EXCESSIVE_KEYFRAMES: 'warn',
    TIMELINE_DEGENERATE_BEZIER: 'warn',
    SUSPECTED_AUTO_TRACE: 'warn',
    UNREACHABLE_HIDDEN_LAYER: 'warn',
    ANIMATED_SVG_NO_TIMELINE: 'warn',
  },
  templates,
};

function createStore(
  targetDir?: string,
  standalone = false,
  requireBoundProject = false
): SvgCanvasFiles {
  if (targetDir && standalone) {
    throw new SvgStoreError(
      '请只选一个存储范围，例如 svg list --target-dir PATH 或 svg list --standalone。',
      400,
      'CONFLICTING_SCOPE'
    );
  }
  if (targetDir) {
    const store = new SvgCanvasFiles({ mode: 'project', projectRoot: path.resolve(targetDir) });
    if (
      requireBoundProject &&
      identifyMakerProject({ cwd: store.projectRoot }).projectRoot !== store.projectRoot
    )
      throw new SvgStoreError(
        '--target-dir 必须是已绑定 Maker 项目的根目录。',
        400,
        'PROJECT_NOT_BOUND'
      );
    return store;
  }
  if (!standalone) {
    throw new SvgStoreError(
      '请显式选择范围，例如 svg list --target-dir PATH 或 svg list --standalone。',
      400,
      'MISSING_SCOPE'
    );
  }
  return new SvgCanvasFiles({
    mode: 'standalone',
    baseDir: path.join(getMakerHome(), 'svg-canvases'),
  });
}

function readText(filename: string, maxBytes: number, regularOnly = false): string {
  const full = path.resolve(filename);
  const stat = regularOnly
    ? fs.lstatSync(full, { throwIfNoEntry: false })
    : fs.statSync(full, { throwIfNoEntry: false });
  if (regularOnly && !stat?.isFile())
    throw new SvgStoreError('SVG 文件不存在或不受信任：' + filename, 404, 'FILE_NOT_FOUND');
  if (!stat) throw new SvgStoreError('文件不存在：' + filename, 404, 'NOT_FOUND');
  if (!stat.isFile()) throw new SvgStoreError('路径不是文件：' + filename, 400, 'INVALID_PATH');
  if (stat.size > maxBytes)
    throw new SvgStoreError('文件超过限制：' + filename, 413, 'STORAGE_LIMIT');
  return fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
}

function parseJson(text: string, label: string, code: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new SvgStoreError('JSON 格式无效：' + label, 400, code);
  }
}

function readSpec(arg?: string, svgFile?: string): SvgAssetSpec | undefined {
  const companion = svgFile
    ? path.resolve(path.dirname(svgFile), path.parse(svgFile).name + '.spec.json')
    : undefined;
  const file =
    arg ??
    (companion && companion !== path.resolve(svgFile!) && fs.existsSync(companion)
      ? companion
      : undefined);
  if (!file) return undefined;
  const value = parseJson(
    file.startsWith('{') ? file : readText(file, 256 * 1024),
    arg?.startsWith('{') ? '--spec' : file,
    'INVALID_SPEC'
  );
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? { ...value, source: 'explicit' }
      : value;
  return validateSvgAssetSpec(raw);
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new SvgStoreError('配置必须是 JSON 对象。', 400, 'INVALID_ARGS');
  }
  return value as Record<string, unknown>;
}

async function missingCanvas(
  store: SvgCanvasFiles,
  existing?: Awaited<ReturnType<SvgCanvasFiles['list']>>
): Promise<never> {
  const canvases = existing ?? (await store.list());
  throw new SvgStoreError(
    '请用 --canvas-id ID 指定画布。空存储可先执行 svg create，或在 svg push 添加 --create-canvas。',
    400,
    'MISSING_CANVAS_ID',
    { canvases, activeCanvasId: store.activeCanvasId() ?? null }
  );
}

function feedback(
  node: Partial<
    Pick<
      SvgArtboardNode,
      'id' | 'capabilities' | 'spec' | 'qa' | 'generationPending' | 'workStatus' | 'repairTask'
    >
  >,
  doc?: SvgCanvasDocument,
  cliScope = scope
) {
  const origin = node.capabilities?.specOrigin ?? 'none';
  const count = node.spec?.controls.length ?? 0;
  const issues =
    node.qa?.issues.filter(
      ({ code }) => code === 'ANIMATED_SVG_NO_TIMELINE' || code === 'UNREACHABLE_HIDDEN_LAYER'
    ) ?? [];
  const nextSteps: string[] = issues.map(({ code }) =>
    code === 'ANIMATED_SVG_NO_TIMELINE'
      ? '添加 timeline.segments 后运行 taptap-maker svg validate --file PATH --json。'
      : '为隐藏层添加 visibility 或 select 控件后运行 taptap-maker svg validate --file PATH --json。'
  );
  if (node.generationPending && doc && node.id) {
    const command = `taptap-maker svg update ${cliScope} --canvas-id ${doc.id} --node-id ${node.id}`;
    nextSteps.push(
      `完成 SVG 后执行 ${command} --complete-placeholder --file PATH --json。`,
      `生成失败或取消时执行 ${command} --cancel-placeholder --json。`
    );
  }
  if (node.workStatus === 'repairing' && doc && node.id && node.repairTask) {
    const command = `taptap-maker svg update ${cliScope} --canvas-id ${doc.id} --node-id ${node.id}`;
    const hash = node.repairTask.requiresBaseConfirmation
      ? ' --base-content-hash ' + node.repairTask.baseContentHash
      : '';
    nextSteps.push(
      ...(hash ? ['返修期间图层已更新，请重读 SVG 并合并最新修改再提交。'] : []),
      `完成返修后执行 ${command} --repair complete --task-id ${node.repairTask.id}${hash} --file PATH --json。`,
      `返修失败或取消时执行 ${command} --repair fail 或 --repair cancel，并传入 --task-id ${node.repairTask.id} --json。`
    );
  }
  if (doc?.nodes.some((entry) => entry.assembly)) {
    nextSteps.push(
      '更新组合装配可用 taptap-maker svg compose ' +
        cliScope +
        ' --canvas-id ' +
        doc.id +
        ' --node-id ID --parts PATH。'
    );
  }
  if (
    doc?.items?.some(
      (entry) => entry.type === 'sandbox' && entry.spec.sceneType === 'plugin-iframe'
    )
  ) {
    nextSteps.push(
      '查看舞台插件可用 taptap-maker svg plugin list ' +
        cliScope +
        ' --canvas-id ' +
        doc.id +
        ' --json。'
    );
  }
  return {
    specSummary: {
      origin,
      hasTimeline: Boolean(node.spec?.timeline),
      segmentCount: node.spec?.timeline?.segments?.length ?? 0,
      explicitControlCount: origin === 'explicit' || origin === 'inline' ? count : 0,
      autoControlCount: origin === 'auto' ? count : 0,
    },
    uncontrolledWarnings: issues.map(({ message }) => message),
    nextSteps,
  };
}

function penSummary(item: SvgPenItem) {
  const xs = item.points.map(([x]) => item.x + x);
  const ys = item.points.map(([, y]) => item.y + y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    pointCount: item.points.length,
    bounds: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y },
  };
}

function linkedAnnotations(doc: SvgCanvasDocument): SvgLinkedAnnotation[] {
  const linked: SvgLinkedAnnotation[] = [];
  for (const item of doc.items ?? []) {
    if (
      item.type === 'frame' ||
      item.type === 'image' ||
      item.type === 'video' ||
      item.type === 'sandbox'
    )
      continue;
    const box =
      item.type === 'arrow'
        ? { x: item.x + item.to[0], y: item.y + item.to[1], width: 0, height: 0 }
        : item.type === 'pen'
          ? penSummary(item).bounds
          : item;
    let targetNodeId: string | undefined;
    let distancePx = Infinity;
    for (const artboard of doc.nodes) {
      const x = Math.max(0, artboard.x - box.x - box.width, box.x - artboard.x - artboard.width);
      const y = Math.max(0, artboard.y - box.y - box.height, box.y - artboard.y - artboard.height);
      const distance = Math.hypot(x, y);
      if (distance < distancePx) {
        distancePx = distance;
        targetNodeId = artboard.id;
      }
    }
    if (!targetNodeId || distancePx > 260) continue;
    const summary =
      item.type === 'note' || item.type === 'text'
        ? item.text
        : item.type === 'arrow'
          ? (item.label ?? '箭头')
          : item.type === 'stamp'
            ? item.label
            : item.type === 'pen'
              ? '画笔（' + item.points.length + ' 点）'
              : '矩形批注';
    linked.push({
      itemId: item.id,
      itemType: item.type,
      targetNodeId,
      distancePx: Math.round(distancePx * 100) / 100,
      summary: summary.slice(0, 300),
    });
  }
  return linked;
}

function serializeItem(store: SvgCanvasFiles, canvasId: string, item: SvgCanvasItem, raw: boolean) {
  if (item.type === 'image') return store.canvasImageInfo(canvasId, item);
  if (item.type !== 'pen' || raw) return item;
  const { points: _points, ...fields } = item;
  return { ...fields, ...penSummary(item) };
}

function readPluginFolder(
  dir: string,
  onDirectory?: (directory: string) => void
): Record<string, string> {
  const root = path.resolve(dir);
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    throw new SvgStoreError('本地插件目录不存在。', 404, 'NOT_FOUND');
  }
  const files: Record<string, string> = Object.create(null);
  let size = 0;
  let count = 0;
  const visit = (directory: string, prefix: string, depth: number) => {
    if (depth > 16) return;
    onDirectory?.(directory);
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const file = path.join(directory, entry.name);
      const relative = prefix + entry.name;
      if (entry.isDirectory()) visit(file, relative + '/', depth + 1);
      if (!entry.isFile() || !validatePluginRelPath(relative)) continue;
      size += fs.statSync(file).size;
      if (++count > 256 || size > MAX_SVG_CANVAS_PLUGIN_BYTES) {
        throw new SvgStoreError('插件文件数超过 256 或总大小超过 2 MiB。', 413, 'STORAGE_LIMIT');
      }
      files[relative] = fs.readFileSync(file, 'utf8');
    }
  };
  visit(root, '', 0);
  return files;
}

async function watchPluginFolder(
  directory: string,
  push: (files: Record<string, string>) => Promise<object>,
  print: (value: unknown) => void
) {
  const watchers = new Map<string, { watcher: fs.FSWatcher; dev: number; ino: number }>();
  if (!fs.statSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new SvgStoreError('本地插件目录不存在。', 404, 'NOT_FOUND');
  }
  directory = fs.realpathSync.native(directory);
  const parent = path.dirname(directory);
  const basename = path.basename(directory);
  // Windows directory handles prevent renaming descendants when each one is watched directly.
  const recursiveParent = process.platform === 'win32' && parent !== directory;
  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<void> | undefined;
  let fingerprint: string | undefined;
  let stopped = false;
  let changed = false;
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const reportError = (error: unknown) =>
    print({
      event: 'error',
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      ...(error instanceof SvgStoreError ? { code: error.code } : {}),
    });
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    parentWatcher?.close();
    for (const { watcher } of watchers.values()) watcher.close();
    finish();
  };
  const schedule = () => {
    if (stopped) return;
    changed = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      run();
    }, 80);
  };
  const ignoredName = (name: string) =>
    name.startsWith('.') ||
    name === 'node_modules' ||
    /(?:~|\.(?:tmp|temp|swp|swx|bak))$/i.test(name);
  const flush = async () => {
    if (!fs.statSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
      for (const { watcher } of watchers.values()) watcher.close();
      watchers.clear();
      return;
    }
    const directories = new Set<string>();
    const files = readPluginFolder(
      directory,
      recursiveParent
        ? undefined
        : (folder) => {
            directories.add(folder);
            const { dev, ino } = fs.statSync(folder);
            const prior = watchers.get(folder);
            if (prior?.dev === dev && prior.ino === ino) return;
            prior?.watcher.close();
            watchers.delete(folder);
            const watcher = fs.watch(folder, (_event, filename) => {
              if (filename && ignoredName(filename)) return;
              schedule();
            });
            watcher.on('error', (error) => {
              if (watchers.get(folder)?.watcher !== watcher) return;
              watcher.close();
              watchers.delete(folder);
              reportError(error);
              schedule();
            });
            watchers.set(folder, { watcher, dev, ino });
          }
    );
    for (const [folder, { watcher }] of watchers) {
      if (directories.has(folder)) continue;
      watcher.close();
      watchers.delete(folder);
    }
    const next = createHash('sha256')
      .update(
        JSON.stringify(
          Object.keys(files)
            .sort()
            .map((name) => [name, files[name]])
        )
      )
      .digest('hex');
    if (fingerprint === next) return;
    print({ event: 'pushed', ...(await push(files)) });
    fingerprint = next;
  };
  const run = () => {
    if (stopped || pending || !changed) return;
    changed = false;
    pending = flush()
      .catch((error) => {
        reportError(error);
        if (!parentWatcher && !watchers.has(directory)) stop();
      })
      .finally(() => {
        pending = undefined;
        if (!timer && changed) run();
      });
  };
  const parentWatcher =
    parent === directory
      ? undefined
      : fs.watch(parent, { recursive: recursiveParent }, (_event, filename) => {
          if (!filename) return schedule();
          const [root, ...children] = filename.split(/[\\/]/);
          if (root === basename && children.every((name) => !ignoredName(name))) schedule();
        });
  parentWatcher?.on('error', (error) => {
    reportError(error);
    stop();
  });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  print({ event: 'watching', ok: true, directory: path.resolve(directory) });
  changed = true;
  run();
  try {
    await done;
    await pending;
    print({ event: 'stopped', ok: true });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

function validationProfile(raw?: string): SvgValidationProfile | undefined {
  if (!raw) return undefined;
  const profile = SVG_VALIDATION_PROFILES.find((entry) => entry === raw);
  if (!profile)
    throw new SvgStoreError(
      '--profile 必须为 static、layered、rigged 或 animated。',
      400,
      'INVALID_ARGS'
    );
  return profile;
}

async function checkProfile(content: string, info: ParsedSvgInfo, profile: SvgValidationProfile) {
  const deliveryReadiness = svgDeliveryReadiness(info, false);
  const extra = svgProfileIssues(info, profile, deliveryReadiness);
  if (profile === 'animated' && !extra.length && info.qa.errorCount === 0) {
    const motionPixelDiffRatio = await verifySvgMotion(content, info);
    deliveryReadiness.motionPixelDiffRatio = motionPixelDiffRatio;
    deliveryReadiness.motionVerified = motionPixelDiffRatio >= 0.0005;
    if (!deliveryReadiness.motionVerified) {
      extra.push({
        level: 'error',
        code: 'DEAD_ANIMATION_ZERO_MOTION',
        message: '动画采样帧的像素变化不足，请检查动画选择器、时间轴或实际运动范围。',
      });
    }
  }
  const errors = info.qa.errorCount + extra.length;
  const qa = {
    ...info.qa,
    status: errors ? ('fail' as const) : info.qa.status,
    errorCount: errors,
    issues: [...info.qa.issues, ...extra],
  };
  return {
    deliveryReadiness,
    qa,
    code: extra[0]?.code ?? info.qa.issues.find((issue) => issue.level === 'error')?.code,
  };
}

function parseRegion(raw?: string): SvgWorldRect | undefined {
  if (!raw) return undefined;
  const fields = raw.split(',').map((entry) => entry.trim());
  const [x, y, width, height] = fields.map(Number);
  if (
    fields.length !== 4 ||
    fields.some((entry) => !entry) ||
    ![x, y, width, height, x + width, y + height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new SvgStoreError(
      '--region 需要有限的 x,y,width,height，宽高必须大于零。',
      400,
      'INVALID_ARGS'
    );
  }
  return { x, y, width, height };
}

function intersects(a: SvgWorldRect, b: SvgWorldRect): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

function inspectPage(
  doc: SvgCanvasDocument,
  frameId?: string,
  region?: SvgWorldRect,
  limit = 100,
  cursor?: string,
  rawItems = false,
  selection?: { selectedNodeIds?: string[]; selectedItemIds?: string[] }
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new SvgStoreError('--limit 必须为 1 至 100 的整数。', 400, 'INVALID_ARGS');
  }
  const filterSig = createHash('sha256')
    .update(JSON.stringify({ canvasId: doc.id, frameId, region, limit, rawItems, selection }))
    .digest('base64url');
  let offset = 0;
  if (cursor) {
    const invalid = () =>
      new SvgStoreError('--cursor 无效，请从下一页游标继续。', 400, 'INVALID_CURSOR');
    if (cursor.length > 1024 || !/^[a-zA-Z0-9_-]+$/.test(cursor)) throw invalid();
    const decoded = Buffer.from(cursor, 'base64url');
    if (decoded.toString('base64url') !== cursor) throw invalid();
    let data: Record<string, unknown>;
    try {
      data = record(JSON.parse(decoded.toString('utf8')));
    } catch {
      throw invalid();
    }
    if (
      !Number.isSafeInteger(data.offset) ||
      (data.offset as number) < 0 ||
      !Number.isSafeInteger(data.revision) ||
      typeof data.filterSig !== 'string'
    )
      throw invalid();
    if (data.revision !== doc.revision || data.filterSig !== filterSig) {
      throw new SvgStoreError(
        '画布版本或过滤条件已变更，请从第一页重新检查。',
        409,
        'STALE_CURSOR',
        { currentRevision: doc.revision }
      );
    }
    offset = data.offset as number;
  }
  const frame = frameId
    ? doc.items?.find((item) => item.type === 'frame' && item.id === frameId)
    : undefined;
  if (frameId && !frame) throw new SvgStoreError('指定分区不存在。', 404, 'FRAME_NOT_FOUND');
  const match = (item: SvgWorldRect & { id: string }) =>
    (!frame || (item.id !== frame.id && intersects(item, frame))) &&
    (!region || intersects(item, region));
  const selectedNodes = new Set(selection?.selectedNodeIds);
  const selectedItems = new Set(selection?.selectedItemIds);
  const nodes = doc.nodes.filter(
    (node) => match(node) && (!selection || selectedNodes.has(node.id))
  );
  const items = (doc.items ?? []).filter(
    (item) => match(item) && (!selection || selectedItems.has(item.id))
  );
  const size = nodes.length + items.length;
  if (offset > size) throw new SvgStoreError('--cursor 的偏移量无效。', 400, 'INVALID_CURSOR');
  const end = offset + limit;
  const truncated = end < size;
  return {
    nodes: nodes.slice(offset, end),
    items: items.slice(Math.max(0, offset - nodes.length), Math.max(0, end - nodes.length)),
    truncated,
    nextCursor: truncated
      ? Buffer.from(JSON.stringify({ offset: end, revision: doc.revision, filterSig })).toString(
          'base64url'
        )
      : null,
  };
}

function endpointSummary(item: SvgArtboardNode | SvgCanvasItem) {
  const title =
    'title' in item
      ? item.title
      : item.type === 'image'
        ? item.name
        : item.type === 'sandbox'
          ? item.spec.title
          : 'text' in item
            ? item.text
            : 'label' in item
              ? item.label
              : undefined;
  return { id: item.id, kind: item.type, title: title?.slice(0, 120) || item.id };
}

function inspectNodeEdges(doc: SvgCanvasDocument, nodeId: string) {
  const peers = new Map(
    [...doc.nodes, ...(doc.items ?? [])].map((item) => [item.id, endpointSummary(item)])
  );
  const edges = doc.edges ?? [];
  return {
    upstreamEdges: edges
      .filter((edge) => edge.toId === nodeId)
      .map((edge) => ({ ...edge, peer: peers.get(edge.fromId) })),
    downstreamEdges: edges
      .filter((edge) => edge.fromId === nodeId)
      .map((edge) => ({ ...edge, peer: peers.get(edge.toId) })),
  };
}

function mediaCollaboration(doc: SvgCanvasDocument) {
  const pendingVideoJobs = (doc.items ?? [])
    .filter((item): item is SvgVideoItem => item.type === 'video' && item.status === 'generating')
    .map(({ id, name, generation, durationSec }) => ({
      itemId: id,
      name,
      provider: generation?.provider ?? 'mcp',
      mode: generation?.mode,
      model: generation?.model,
      durationSec: generation?.durationSec ?? durationSec,
      ratio: generation?.ratio,
      resolution: generation?.resolution,
      prompt: generation?.prompt,
      attemptId: generation?.attemptId,
      taskId: generation?.taskId,
      externalSource: generation?.externalSource,
      refs: generation?.refs,
    }));
  return {
    activeAgents: summarizeActiveAgents(doc),
    pendingImageJobs: pendingImageJobs(doc),
    pendingVideoJobs,
    pluginVersions: doc.pluginVersions ?? {},
  };
}

export async function runSvgCli(
  action: string | undefined,
  options: Record<string, string | boolean>,
  positionals: string[] = []
): Promise<void> {
  const print = (value: unknown) =>
    process.stdout.write(JSON.stringify(value, null, options.json ? undefined : 2) + '\n');
  const str = (key: string) => {
    const value = options[key];
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  };
  const raw = (key: string) => {
    const value = options[key];
    return typeof value === 'string' && value.trim() ? value : undefined;
  };
  const requireOption = (key: string) => {
    const value = str(key);
    if (!value)
      throw new SvgStoreError('缺少 --' + key.replace(/_/g, '-') + ' 参数。', 400, 'INVALID_ARGS');
    return value;
  };
  const bool = (key: string) => {
    const value = options[key];
    if (value === undefined) return undefined;
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    throw new SvgStoreError(
      '--' + key.replace(/_/g, '-') + ' 只接受 true 或 false。',
      400,
      'INVALID_ARGS'
    );
  };
  const json = (key: string) =>
    options[key] === undefined ? undefined : parseJson(requireOption(key), key, 'INVALID_ARGS');
  const stringList = (key: string) => {
    if (options[key] === undefined) return undefined;
    const raw = requireOption(key);
    const values = raw.startsWith('[') ? json(key) : raw.split(',').map((id) => id.trim());
    if (!Array.isArray(values) || values.some((id) => typeof id !== 'string' || !id.trim()))
      throw new SvgStoreError(
        '--' + key.replace(/_/g, '-') + ' 需要 ID 列表。',
        400,
        'INVALID_ARGS'
      );
    return values as string[];
  };
  const num = (key: string) => {
    const raw = str(key);
    if (raw === undefined) return undefined;
    const value = Number(raw);
    if (!Number.isFinite(value))
      throw new SvgStoreError(
        '--' + key.replace(/_/g, '-') + ' 必须为有效数字。',
        400,
        'INVALID_ARGS'
      );
    return value;
  };
  const targetDir = str('target_dir');
  const standalone = options.standalone === true;
  const cliScope = targetDir ? '--target-dir ' + JSON.stringify(targetDir) : '--standalone';
  const requestedId = str('canvas_id');

  try {
    const operation = positionals[0];
    const name = operation ? action + ' ' + operation : (action ?? 'help');
    if (
      positionals.length &&
      (!['plugin', 'image', 'video'].includes(action ?? '') || positionals.length > 1)
    ) {
      throw new SvgStoreError(
        'svg 命令使用命名参数，例如 --target-dir、--file。',
        400,
        'INVALID_ARGS'
      );
    }
    if (name === 'help' || name === 'capabilities' || options.help === true) {
      const base = {
        ok: true,
        commands: Object.keys(commands),
        usage: Object.values(commandContracts).map(({ usage }) => usage),
      };
      print(
        name === 'capabilities'
          ? { ...base, ...capabilities, designSystem: getDesignSystemManifest() }
          : { ...base, guides: getCanvasGuideSummaries() }
      );
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(commands, name)) {
      throw new SvgStoreError(
        '未知 svg 子命令：' + name + '。请查看 svg capabilities。',
        400,
        'UNKNOWN_ACTION'
      );
    }
    if (name === 'plugin init') {
      print({
        ok: true,
        ...scaffoldSvgPlugin(requireOption('dir'), {
          pluginId: str('plugin_id'),
          name: str('name'),
          force: options.force === true,
        }),
      });
      return;
    }
    if (action === 'guides') {
      const id = str('id');
      const category = options.category === undefined ? undefined : requireOption('category');
      if (category !== undefined && !isCanvasGuideCategory(category)) {
        throw new SvgStoreError(
          `无效的指南分类：${category}。可选值：tech、production、integration。`,
          400,
          'INVALID_ARGS'
        );
      }
      const guide = id ? getCanvasGuideDocById(id) : undefined;
      if (id && !guide) throw new SvgStoreError('未找到内置指南：' + id, 404, 'NOT_FOUND');
      if (guide && category && guide.category !== category) {
        throw new SvgStoreError(`内置指南 ${id} 不属于分类 ${category}。`, 404, 'NOT_FOUND');
      }
      print(
        guide
          ? { ok: true, guide }
          : {
              ok: true,
              guides: category ? getCanvasGuideDocsByCategory(category) : getCanvasGuideDocs(),
            }
      );
      return;
    }
    if (action === 'validate') {
      const file = requireOption('file');
      const content = readText(file, MAX_SVG_BYTES);
      const info = inspectSvgContent(content, readSpec(str('spec'), file));
      const profile = validationProfile(str('profile'));
      const checked = profile ? await checkProfile(content, info, profile) : undefined;
      const qa = checked?.qa ?? info.qa;
      const deliveryReadiness = checked?.deliveryReadiness ?? svgDeliveryReadiness(info, false);
      const {
        inferredSpec: _inferred,
        displayWidth: _width,
        displayHeight: _height,
        ...result
      } = info;
      print({
        ok: qa.status !== 'fail',
        file: path.basename(file),
        ...result,
        qa,
        deliveryReadiness,
        ...(profile ? { profile } : {}),
        ...(checked?.code ? { code: checked.code } : {}),
        layerCount: info.layers.length,
        ...feedback(info),
        linkedAnnotations: [],
      });
      if (qa.status === 'fail') process.exitCode = 1;
      return;
    }

    const renderFile = action === 'render' ? str('file') : undefined;
    if (renderFile && (targetDir || standalone || requestedId || str('node_id'))) {
      throw new SvgStoreError(
        'render 只接受 --file 或画布节点其中一种来源。',
        400,
        'CONFLICTING_SCOPE'
      );
    }
    if (action === 'render') {
      const out = requireOption('out');
      let content: string;
      let spec: SvgAssetSpec | undefined;
      if (renderFile) {
        if (path.resolve(renderFile) === path.resolve(out)) {
          throw new SvgStoreError('PNG 输出路径必须与源 SVG 路径不同。', 400, 'INVALID_ARGS');
        }
        content = readText(renderFile, MAX_SVG_BYTES);
        spec = readSpec(str('spec'), renderFile);
      } else {
        if (options.spec)
          throw new SvgStoreError('画布节点使用已保存的控件配置。', 400, 'INVALID_ARGS');
        const store = createStore(targetDir, standalone);
        const id = requestedId ?? (await missingCanvas(store));
        const nodeId = requireOption('node_id');
        const snapshot = await store.inspectNodeSnapshot(id, nodeId);
        spec = snapshot.node.spec;
        content = snapshot.content.toString('utf8');
      }
      print(
        await renderSvgSnapshot(content, {
          out,
          overwrite: options.overwrite === true,
          spec,
          zoom: num('zoom'),
          width: num('width'),
          height: num('height'),
          set: str('set'),
          timeMs: num('time_ms'),
          strip: num('strip'),
          durationMs: num('duration_ms'),
          transparent: options.transparent === true,
          background: str('background') as SvgRenderOptions['background'],
        })
      );
      return;
    }

    const store = createStore(
      targetDir,
      standalone,
      action === 'video' || (action === 'image' && operation !== 'add' && operation !== 'list')
    );
    const workflowHint = (node: SvgArtboardNode, canvasId: string) =>
      buildArtboardWorkflowHint(node, { canvasId, targetDir: store.projectRoot });
    const scopeArgs = store.projectRoot ? ['--target-dir', store.projectRoot] : ['--standalone'];
    const receipt = (command: keyof typeof commands, flags: string[], requires?: string) => {
      const args = ['svg', ...command.split(' '), ...scopeArgs, ...flags, '--json'];
      const quote = (arg: string) => {
        if (/^[\w./:-]+$/.test(arg)) return arg;
        if (process.platform === 'win32') return "'" + arg.replace(/'/g, "''") + "'";
        return "'" + arg.replace(/'/g, "'\"'\"'") + "'";
      };
      return {
        command: ['taptap-maker', ...args.map(quote)].join(' '),
        args,
        ...(requires ? { requires } : {}),
      };
    };
    const reviews = (
      doc: SvgCanvasDocument,
      options?: { targetIds?: ReadonlySet<string>; includeAnnotations?: boolean }
    ) =>
      pendingReviewSummaries(
        doc,
        (review, node) => {
          const flags = ['--canvas-id', doc.id, '--review-id', review.reviewId];
          const summary = reviewText(review.comment, 80);
          if (review.timelineTarget) {
            return receipt(
              'update',
              [
                ...flags,
                '--node-id',
                node.id,
                '--expected-revision',
                String(doc.revision),
                '--spec',
                'SPEC.json',
                '--summary=简述轨道调整',
              ],
              '先 inspect --geometry=true。将 SPEC.json 替换为只修改 timeline.tracks 的完整 Spec，填写反馈并省略 --file。'
            );
          }
          return review.mode === 'branch'
            ? receipt('push', [
                ...flags,
                '--placeholder',
                '--link-from',
                node.id,
                '--title=' + node.title + ' · ' + branchReviewLabel(review.round),
                ...(node.assetKind ? ['--asset-kind', node.assetKind] : []),
              ])
            : receipt('update', [
                ...flags,
                '--node-id',
                node.id,
                '--repair',
                'begin',
                '--base-content-hash',
                node.contentHash,
                ...(summary ? ['--summary=' + summary] : []),
              ]);
        },
        options
      );
    const expectedRevision = num('expected_revision');
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
    ) {
      throw new SvgStoreError('--expected-revision 必须为正整数。', 400, 'INVALID_ARGS');
    }
    const requireNewRevision = () => {
      if (expectedRevision !== undefined && expectedRevision !== 1) {
        throw new SvgStoreError('新画布的初始版本为 1。', 409, 'REVISION_CONFLICT');
      }
    };
    const storage = store.storageHint();
    const mode = store.mode;
    if (action === 'list') {
      print({
        ok: true,
        mode,
        storage,
        canvases: await store.list(),
        activeCanvasId: store.activeCanvasId() ?? null,
      });
      return;
    }
    if (action === 'context') {
      const context: Record<string, unknown> = await svgEditorContext(store.projectRoot);
      const active =
        context.status === 'active' && typeof context.canvasId === 'string'
          ? await store.get(context.canvasId, { refreshSvgMeta: false })
          : undefined;
      print({
        ok: true,
        mode,
        storage,
        ...context,
        ...(active
          ? {
              recommendedScope: [...scopeArgs, '--canvas-id', active.id],
              ...reviews(active),
              ...mediaCollaboration(active),
            }
          : {}),
      });
      return;
    }
    if (action === 'open') {
      if (!requestedId) return await missingCanvas(store);
      const doc = await store.get(requestedId);
      print({
        ok: true,
        canvasId: doc.id,
        ...(await openSvgEditorConsole(
          doc.id,
          targetDir ? path.resolve(targetDir) : undefined,
          options.no_open === true
        )),
      });
      return;
    }
    if (action === 'create') {
      requireNewRevision();
      print({ ok: true, mode, storage, canvas: await store.create(str('title')) });
      return;
    }
    const resolveReadCanvas = async () => {
      if (requestedId) return requestedId;
      const candidates = await store.list();
      if (candidates.length === 0 && action === 'inspect') return undefined;
      if (candidates.length === 1) return candidates[0].id;
      return missingCanvas(store, candidates);
    };
    if (action === 'selection') {
      const id = (await resolveReadCanvas())!;
      const { document: doc, selection } = await store.inspectSelectionSnapshot(id);
      const selectedNodes = doc.nodes.filter((entry) =>
        selection?.selectedNodeIds.includes(entry.id)
      );
      const selectedItems = (doc.items ?? [])
        .filter((entry) => selection?.selectedItemIds.includes(entry.id))
        .map((entry) => serializeItem(store, id, entry, false));
      const selectedFrame =
        doc.items?.find(
          (entry) => entry.type === 'frame' && entry.id === selection?.selectedFrameId
        ) ?? null;
      print({
        ok: true,
        canvasId: id,
        revision: doc.revision,
        selection,
        selectedNodes,
        selectedItems,
        selectedFrame,
      });
      return;
    }
    if (action === 'inspect') {
      const id = await resolveReadCanvas();
      if (!id) {
        print({
          ok: true,
          mode,
          storage,
          canvas: null,
          ...feedback({}),
          linkedAnnotations: [],
          truncated: false,
          nextCursor: null,
        });
        return;
      }
      const idFilter = str('node_id')?.toLowerCase();
      const includeSvg = bool('include_svg');
      const selectedOnly = bool('selected_only');
      if ((includeSvg && !idFilter) || (selectedOnly && idFilter))
        throw new SvgStoreError(
          '--include-svg 需要 --node-id，--selected-only 不与 --node-id 一起使用。',
          400,
          'INVALID_ARGS'
        );
      const layerIds = str('layer_ids')
        ?.split(',')
        .map((value) => value.trim());
      const neighbors = options.neighbors === true || options.neighbors === 'true';
      const maxDepth = num('max_depth');
      const includeGeometry =
        options.geometry === true ||
        options.geometry === 'true' ||
        options.include_geometry === true ||
        options.include_geometry === 'true' ||
        layerIds !== undefined ||
        neighbors ||
        maxDepth !== undefined;
      if (includeGeometry && !idFilter)
        throw new SvgStoreError('几何查询需要 --node-id。', 400, 'INVALID_ARGS');
      const inspected =
        includeGeometry && idFilter && !includeSvg
          ? await store.inspectArtboardGeometry(id, idFilter, { layerIds, neighbors, maxDepth })
          : undefined;
      const source =
        includeSvg && idFilter ? await store.inspectNodeSnapshot(id, idFilter) : undefined;
      const selection = selectedOnly ? await store.inspectSelectionSnapshot(id) : undefined;
      const doc =
        source?.document ?? inspected?.document ?? selection?.document ?? (await store.get(id));
      const svg = source?.content.toString('utf8');
      const geometry =
        inspected?.geometry ??
        (includeGeometry && svg !== undefined
          ? inspectSvgGeometryAnchors(svg, { layerIds, neighbors, maxDepth })
          : undefined);
      const filtered = doc.nodes.find((entry) => entry.id === idFilter);
      if (idFilter && !filtered) throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
      const rawItems = options.raw_items === true || options.raw_items === 'true';
      if (
        idFilter &&
        ['frame_id', 'region', 'limit', 'cursor'].some((key) => options[key] !== undefined)
      ) {
        throw new SvgStoreError('--node-id 不与区域过滤或分页参数一起使用。', 400, 'INVALID_ARGS');
      }
      const page = filtered
        ? { nodes: [filtered], items: doc.items ?? [], truncated: false, nextCursor: null }
        : inspectPage(
            doc,
            str('frame_id'),
            parseRegion(str('region')),
            num('limit'),
            str('cursor'),
            rawItems,
            selection?.selection ?? (selectedOnly ? {} : undefined)
          );
      const selected = filtered ?? (page.nodes.length === 1 ? page.nodes[0] : undefined);
      const nodes = page.nodes.map((entry) => ({
        ...entry,
        ...feedback(entry, doc, cliScope),
        deliveryReadiness: svgDeliveryReadiness(entry, true),
      }));
      const summary = feedback(selected ?? {}, doc, cliScope);
      if (!selected) {
        summary.uncontrolledWarnings = [
          ...new Set(nodes.flatMap((entry) => entry.uncontrolledWarnings)),
        ];
        summary.nextSteps = [
          ...new Set([...summary.nextSteps, ...nodes.flatMap((entry) => entry.nextSteps)]),
        ];
      }
      const ids = new Set([...page.nodes, ...page.items].map((entry) => entry.id));
      print({
        ok: true,
        mode,
        storage,
        canvasId: id,
        revision: doc.revision,
        guides: getCanvasGuideSummaries(),
        canvas: {
          ...doc,
          nodes,
          ...(doc.items
            ? { items: page.items.map((entry) => serializeItem(store, id, entry, rawItems)) }
            : {}),
          ...(doc.edges
            ? { edges: doc.edges.filter((edge) => ids.has(edge.fromId) || ids.has(edge.toId)) }
            : {}),
        },
        ...summary,
        ...(selected
          ? {
              deliveryReadiness: svgDeliveryReadiness(selected, true),
              workflowHint: workflowHint(selected, doc.id),
            }
          : {}),
        ...(filtered ? inspectNodeEdges(doc, filtered.id) : {}),
        ...(filtered ? { node: nodes[0] } : {}),
        ...(geometry ? { geometry } : {}),
        ...(svg === undefined ? {} : { svg }),
        ...mediaCollaboration(doc),
        truncated: page.truncated,
        nextCursor: page.nextCursor,
        linkedAnnotations: linkedAnnotations(doc).filter((entry) => ids.has(entry.targetNodeId)),
        ...reviews(doc, {
          targetIds: new Set(page.nodes.map(({ id }) => id)),
          includeAnnotations: true,
        }),
      });
      return;
    }

    const linkFrom = (defaultLabel?: string) => {
      if (options.link_from === undefined) return undefined;
      const raw = requireOption('link_from');
      if (!raw.startsWith('{')) return { fromId: raw, label: defaultLabel };
      const link = record(json('link_from'));
      if (
        Object.keys(link).some(
          (key) => !['from_id', 'from_side', 'to_side', 'label'].includes(key)
        ) ||
        typeof link.from_id !== 'string' ||
        !link.from_id.trim() ||
        (link.label !== undefined && typeof link.label !== 'string') ||
        [link.from_side, link.to_side].some(
          (side) => side !== undefined && !SVG_EDGE_SIDES.some((entry) => entry === side)
        )
      )
        throw new SvgStoreError(
          '--link-from 需要 ID 或有效的 from_id、from_side、to_side、label 对象。',
          400,
          'INVALID_ARGS'
        );
      return {
        fromId: link.from_id.trim(),
        fromSide: SVG_EDGE_SIDES.find((side) => side === link.from_side),
        toSide: SVG_EDGE_SIDES.find((side) => side === link.to_side),
        label: typeof link.label === 'string' ? link.label : defaultLabel,
      };
    };
    const position = () => ({ x: num('x'), y: num('y') });
    const size = () => ({ width: num('width'), height: num('height') });
    const profile =
      action === 'bake' || action === 'deliver' ? undefined : validationProfile(str('profile'));
    let readiness: SvgDeliveryReadiness | undefined;
    let checkedHash: string | undefined;
    let checkedSpec: string | undefined;
    const preflight = profile
      ? async (content: string, info: ParsedSvgInfo) => {
          const spec = JSON.stringify(info.spec);
          if (info.contentHash === checkedHash && spec === checkedSpec) return;
          const checked = await checkProfile(content, info, profile);
          if (checked.qa.status === 'fail') {
            throw new SvgStoreError(
              'SVG 未通过 ' + profile + ' 档位检查。',
              400,
              checked.code ?? 'PROFILE_VALIDATION_FAILED',
              { profile, qa: checked.qa, deliveryReadiness: checked.deliveryReadiness }
            );
          }
          readiness = checked.deliveryReadiness;
          checkedHash = info.contentHash;
          checkedSpec = spec;
        }
      : undefined;
    const printNode = (
      {
        document,
        node,
        edge,
        mergedFromRevision,
      }: {
        document: SvgCanvasDocument;
        node: SvgArtboardNode;
        edge?: SvgCanvasEdge;
        mergedFromRevision?: number;
      },
      phase?: 'reserve' | 'begin' | 'complete'
    ) => {
      const flags = ['--canvas-id', document.id, '--node-id', node.id];
      const task = node.repairTask;
      const requires = 'Replace PATH with the SVG file to submit.';
      const actions =
        phase === 'reserve'
          ? {
              qualityChecklist: svgQualityChecklist(node.assetKind),
              nextAction: receipt(
                'update',
                [...flags, '--complete-placeholder', '--file', 'PATH'],
                requires
              ),
              cancelAction: receipt('update', [...flags, '--cancel-placeholder']),
            }
          : phase === 'begin' && task
            ? {
                nextAction: receipt(
                  'update',
                  [...flags, '--repair', 'complete', '--task-id', task.id, '--file', 'PATH'],
                  requires
                ),
                failAction: receipt('update', [...flags, '--repair', 'fail', '--task-id', task.id]),
                cancelAction: receipt('update', [
                  ...flags,
                  '--repair',
                  'cancel',
                  '--task-id',
                  task.id,
                ]),
              }
            : {};
      print({
        ok: true,
        mode,
        canvasId: document.id,
        revision: document.revision,
        node,
        workflowHint: workflowHint(node, document.id),
        ...(mergedFromRevision !== undefined ? { mergedFromRevision } : {}),
        ...(edge ? { edge } : {}),
        ...actions,
        ...(phase === 'complete'
          ? svgCompletionGuidance(node, (timeMs) =>
              receipt(
                'render',
                [...flags, '--out', 'PATH', '--time-ms', String(timeMs)],
                'Replace PATH with a new PNG output path.'
              )
            )
          : {}),
        ...feedback(node, document, cliScope),
        deliveryReadiness: readiness
          ? { ...readiness, mountedOnCanvas: true }
          : svgDeliveryReadiness(node, true),
        ...(profile ? { profile } : {}),
        linkedAnnotations: linkedAnnotations(document).filter(
          (entry) => entry.targetNodeId === node.id
        ),
      });
    };

    if (action === 'push') {
      if (
        options.locked !== undefined ||
        options.force !== undefined ||
        options.freeze_base !== undefined ||
        options.allow_frozen_base_overwrite !== undefined
      )
        throw new SvgStoreError('新画板创建后才可锁定或冻结。', 400, 'INVALID_ARGS');
      const source = str('source');
      const reviewId = options.review_id === undefined ? undefined : requireOption('review_id');
      const assetKind = SVG_ASSET_KINDS.find((kind) => kind === str('asset_kind'));
      if (
        ((reviewId !== undefined || options.asset_kind !== undefined) &&
          options.placeholder !== true) ||
        (options.asset_kind !== undefined && !assetKind)
      ) {
        throw new SvgStoreError(
          '--review-id 和 --asset-kind 用于 --placeholder，资产类别见 svg capabilities。',
          400,
          'INVALID_ARGS'
        );
      }
      const flag = options.create_canvas === true;
      const importFlag =
        source === 'import' || options.import === 'true' || options.import === true;
      if (
        (options.source !== undefined && source !== 'import') ||
        (options.import !== undefined && options.import !== 'true' && options.import !== true)
      ) {
        throw new SvgStoreError('已有 SVG 请使用 --source import。', 400, 'INVALID_ARGS');
      }
      if (requestedId && flag)
        throw new SvgStoreError('--canvas-id 和 --create-canvas 只能选一个。', 400, 'INVALID_ARGS');
      const placeholder = options.placeholder === true;
      const empty = options.empty === true;
      if (placeholder || empty) {
        if (
          (placeholder && empty) ||
          options.file !== undefined ||
          options.svg_content !== undefined ||
          (placeholder && options.spec !== undefined) ||
          importFlag ||
          preflight
        ) {
          throw new SvgStoreError(
            '占位与空白画板互斥，均不接受 SVG、导入声明或验收 profile。占位不接受 Spec。',
            400,
            'INVALID_ARGS'
          );
        }
        let id = requestedId;
        if (!id) {
          const candidates = await store.list();
          if (candidates.length || !flag || options.link_from !== undefined || reviewId)
            await missingCanvas(store, candidates);
          requireNewRevision();
          try {
            id = (await store.create(undefined, true)).id;
          } catch (error) {
            if (error instanceof SvgStoreError && error.code === 'MISSING_CANVAS_ID')
              await missingCanvas(store);
            throw error;
          }
        }
        printNode(
          await store.createSvgArtboard(id!, {
            ...position(),
            ...size(),
            groupId: str('group_id'),
            title: str('title'),
            expectedRevision,
            ...(placeholder ? { generationPending: true } : { spec: readSpec(str('spec')) }),
            reviewId,
            assetKind,
            agentId: str('agent_id'),
            linkFrom: linkFrom(placeholder && !reviewId ? '衍生' : undefined),
          }),
          placeholder ? 'reserve' : undefined
        );
        return;
      }
      const file = str('file');
      const inline = raw('svg_content');
      if (Boolean(file) === Boolean(inline))
        throw new SvgStoreError('请提供 --file 或 --svg-content 其中之一。', 400, 'INVALID_ARGS');
      if (!requestedId) {
        const candidates = await store.list();
        if (candidates.length || !flag) await missingCanvas(store, candidates);
        requireNewRevision();
      }
      const assetPath = file ? store.projectSvgAssetPath(file) : undefined;
      if (!importFlag && !assetPath) {
        const placementFlags = [
          'title',
          'x',
          'y',
          'width',
          'height',
          'group_id',
          'link_from',
          'agent_id',
          'expected_revision',
        ];
        throw new SvgStoreError(
          '新生成的 SVG 请先占位，再用回执填入成稿。已有文件请使用 --source import。',
          409,
          'PLACEHOLDER_REQUIRED',
          {
            nextAction: receipt('push', [
              ...(requestedId ? ['--canvas-id', requestedId] : ['--create-canvas']),
              '--placeholder',
              ...placementFlags.flatMap((key) => {
                const value = str(key);
                if (value === undefined) return [];
                const flag = '--' + key.replace(/_/g, '-');
                return value.startsWith('-') && !/^-\d/.test(value)
                  ? [flag + '=' + value]
                  : [flag, value];
              }),
            ]),
          }
        );
      }
      const spec = readSpec(str('spec'), assetPath ? undefined : file);
      const readContent = () => (file ? readText(file, MAX_SVG_BYTES, true) : inline!);
      if (!requestedId) {
        const source = assetPath
          ? store.readProjectSvgForImport(assetPath, spec)
          : { content: readContent(), spec };
        const raw = source.spec as SvgAssetSpec | undefined;
        const info = inspectSvgContent(source.content, raw);
        await preflight?.(source.content, info);
      }
      const placement = {
        ...position(),
        ...size(),
        groupId: str('group_id'),
        title: str('title'),
        agentId: str('agent_id'),
        linkFrom: linkFrom(),
        spec,
        expectedRevision,
        preflight,
      };
      let id = requestedId;
      if (!id) {
        try {
          id = (await store.create(undefined, true)).id;
        } catch (error) {
          if (error instanceof SvgStoreError && error.code === 'MISSING_CANVAS_ID')
            await missingCanvas(store);
          throw error;
        }
      }
      printNode(
        assetPath
          ? await store.importProjectSvg(id, { ...placement, assetPath })
          : await store.importSvgContent(id, {
              ...placement,
              filename: file ? path.basename(file) : undefined,
              content: readContent(),
            })
      );
      return;
    }

    const id =
      requestedId ??
      (action === 'patch-layer'
        ? ((await resolveReadCanvas()) ?? (await missingCanvas(store)))
        : await missingCanvas(store));
    if (action === 'snapshot-diff') {
      const times = str('times_ms');
      const crop = str('crop');
      const pushCard = options.push_as_image_card;
      if (pushCard !== undefined && ![true, false, 'true', 'false'].includes(pushCard)) {
        throw new SvgStoreError('--push-as-image-card 只接受 true 或 false。', 400, 'INVALID_ARGS');
      }
      const result = await store.snapshotDiff(id, requireOption('node_id'), {
        compareNodeId: str('compare_node_id'),
        timesMs:
          times === undefined
            ? undefined
            : times.startsWith('[')
              ? parseJson(times, '--times-ms', 'INVALID_ARGS')
              : times.split(',').map((time) => (time.trim() ? Number(time) : NaN)),
        crop: crop === undefined ? undefined : parseJson(crop, '--crop', 'INVALID_ARGS'),
        width: num('width'),
        outputPath: str('output_path'),
        pushAsImageCard: pushCard === true || pushCard === 'true',
      });
      print({ ok: true, ...result });
      return;
    }
    if (action === 'link' || action === 'unlink') {
      const edgeId = str('edge_id');
      const fromId = str('from');
      const toId = str('to');
      const side = (value?: string) => {
        const found = SVG_EDGE_SIDES.find((entry) => entry === value);
        if (value && !found)
          throw new SvgStoreError(
            '连线方向必须为 left、right、top 或 bottom。',
            400,
            'INVALID_EDGE'
          );
        return found;
      };
      if (action === 'unlink' && edgeId && (fromId || toId)) {
        throw new SvgStoreError('--edge-id 和 --from/--to 只能选一组。', 400, 'INVALID_ARGS');
      }
      const result =
        action === 'link'
          ? await store.link(
              id,
              {
                fromId: requireOption('from'),
                toId: requireOption('to'),
                fromSide: side(str('from_side')),
                toSide: side(str('to_side')),
                label: str('label'),
              },
              expectedRevision
            )
          : await store.unlink(
              id,
              edgeId ? { edgeId } : { fromId: requireOption('from'), toId: requireOption('to') },
              expectedRevision
            );
      print({ ok: true, canvasId: id, revision: result.document.revision, edge: result.edge });
      return;
    }
    if (action === 'lock') {
      printNode(
        await store.updateArtboardSvg(id, requireOption('node_id'), {
          locked: options.unlock !== true,
          expectedRevision,
          force: options.force === true,
        })
      );
      return;
    }
    if (action === 'patch-layer') {
      const pivotRaw = str('pivot');
      const pivot = pivotRaw
        ?.trim()
        .split(/[\s,]+/)
        .map(Number) as [number, number] | undefined;
      const replacement = str('replace_file');
      const replaceXml = raw('replace_xml');
      const locked = bool('locked');
      if ((replacement && replaceXml) || locked === true)
        throw new SvgStoreError(
          '替换内容只接受一种来源，--locked 仅接受 false。',
          400,
          'INVALID_ARGS'
        );
      const label = typeof options.label === 'string' ? options.label : undefined;
      const transform = typeof options.transform === 'string' ? options.transform : undefined;
      const display = str('display') as 'none' | 'inline' | 'clear' | undefined;
      const clearPivot = options.clear_pivot === true;
      if (
        label === undefined &&
        transform === undefined &&
        !display &&
        !replacement &&
        !replaceXml &&
        locked === undefined &&
        !clearPivot &&
        !pivot
      ) {
        throw new SvgStoreError('请指定要修改的图层属性或替换文件。', 400, 'INVALID_ARGS');
      }
      const result = await store.patchArtboardLayer(id, requireOption('node_id'), {
        layerId: requireOption('layer_id'),
        summary: str('summary'),
        label,
        transform,
        display,
        clearPivot,
        pivot,
        replaceXml: replacement ? readText(replacement, MAX_SVG_BYTES) : replaceXml,
        locked,
        force: options.force === true,
        expectedRevision,
        baseContentHash: str('base_content_hash'),
        geometry: options.geometry === true || options.geometry === 'true',
      });
      print({
        ok: true,
        canvasId: id,
        revision: result.document.revision,
        node: result.node,
        baseFrozenDrift: result.baseFrozenDrift,
        workflowHint: workflowHint(result.node, result.document.id),
        deliveryReadiness: svgDeliveryReadiness(result.node, true),
        undoPath: result.undoPath,
        undoRecordPath: result.undoRecordPath,
        ...(result.geometry ? { geometry: result.geometry } : {}),
      });
      return;
    }
    if (action === 'set-pivots' || action === 'reparent-layer') {
      const nodeId = requireOption('node_id');
      const baseContentHash = str('base_content_hash');
      const readRequest = (key: string) => {
        const file = requireOption(key);
        return parseJson(readText(file, 1024 * 1024), file, 'INVALID_ARGS');
      };
      const result =
        action === 'set-pivots'
          ? await store.setArtboardPivots(id, nodeId, {
              edits: readRequest('edits') as SetPivotEdit[],
              expectedRevision,
              baseContentHash,
            })
          : await store.reparentArtboardLayer(
              id,
              nodeId,
              (() => {
                const request = record(readRequest('request')) as unknown as ReparentLayerRequest;
                return {
                  ...request,
                  expectedRevision: expectedRevision ?? request.expectedRevision,
                  baseContentHash: baseContentHash ?? request.baseContentHash,
                  ...(options.preview === true || options.preview === 'true'
                    ? { dryRun: true }
                    : {}),
                };
              })()
            );
      const { document, ...receipt } = result;
      print({
        ok: true,
        canvasId: document.id,
        revision: document.revision,
        ...receipt,
        workflowHint: workflowHint(receipt.node, document.id),
      });
      return;
    }
    if (action === 'update') {
      const nodeId = requireOption('node_id');
      const file = str('file');
      const inline = raw('svg_content');
      if (file && inline)
        throw new SvgStoreError('--file 与 --svg-content 只能提供其一。', 400, 'INVALID_ARGS');
      const locked = bool('locked');
      const specPath = str('spec');
      const title = str('title');
      const clearSpec = options.clear_spec === true;
      const complete = options.complete_placeholder === true;
      const cancel = options.cancel_placeholder === true;
      const repairPhase = SVG_REPAIR_PHASES.find((phase) => phase === str('repair'));
      const summary = str('summary');
      const reviewId = options.review_id === undefined ? undefined : requireOption('review_id');
      const taskId = str('task_id');
      const specReview = Boolean(
        reviewId && specPath && !file && !inline && !complete && !cancel && !repairPhase
      );
      const freeze = bool('freeze_base');
      const unfreeze = bool('unfreeze_base');
      if (freeze !== undefined && unfreeze !== undefined)
        throw new SvgStoreError(
          '--freeze-base 与 --unfreeze-base 只能选一个。',
          400,
          'INVALID_ARGS'
        );
      const freezeBase = unfreeze ? false : freeze;
      const allowFrozenBaseOverwrite = bool('allow_frozen_base_overwrite');
      if (
        (options.repair !== undefined && !repairPhase) ||
        (!repairPhase &&
          (options.task_id !== undefined || options.base_content_hash !== undefined)) ||
        (repairPhase && repairPhase !== 'complete' && preflight) ||
        ((options.summary !== undefined || reviewId !== undefined) &&
          !complete &&
          repairPhase !== 'begin' &&
          repairPhase !== 'complete' &&
          !specReview)
      ) {
        throw new SvgStoreError(
          '请指定有效的 --repair 阶段。只有完成返修时可执行 SVG 验收。',
          400,
          'INVALID_ARGS'
        );
      }
      if ((complete && cancel) || (cancel && preflight)) {
        throw new SvgStoreError(
          '完成占位与取消占位互斥，取消不执行 SVG 验收。',
          400,
          'INVALID_ARGS'
        );
      }
      if (specPath && clearSpec)
        throw new SvgStoreError('--spec 与 --clear-spec 只能选一个。', 400, 'INVALID_ARGS');
      if (
        !file &&
        !inline &&
        locked === undefined &&
        !specPath &&
        !title &&
        !clearSpec &&
        !cancel &&
        !complete &&
        !repairPhase &&
        freezeBase === undefined
      )
        throw new SvgStoreError(
          'update 需要内容、Spec、标题、任务阶段或冻结状态参数。',
          400,
          'INVALID_ARGS'
        );
      const spec = clearSpec ? null : readSpec(specPath, file);
      printNode(
        await store.updateArtboardSvg(id, nodeId, {
          title,
          content: file ? readText(file, MAX_SVG_BYTES, true) : inline,
          locked,
          spec,
          companionSpec: Boolean(spec && !specPath),
          expectedRevision,
          force: options.force === true,
          freezeBase,
          allowFrozenBaseOverwrite,
          repairRequiredDetails: (node) => ({
            nextAction: receipt('update', [
              '--canvas-id',
              id,
              '--node-id',
              node.id,
              '--repair',
              'begin',
              '--base-content-hash',
              node.contentHash,
              ...(expectedRevision === undefined
                ? []
                : ['--expected-revision', String(expectedRevision)]),
            ]),
          }),
          preflight,
          ...(complete || cancel ? { generation: complete ? 'complete' : 'cancel' } : {}),
          ...(complete || specReview ? { reviewId, summary } : {}),
          ...(repairPhase
            ? {
                repair: {
                  phase: repairPhase,
                  baseContentHash:
                    options.base_content_hash === undefined
                      ? undefined
                      : requireOption('base_content_hash'),
                  taskId,
                  summary,
                  reviewId,
                },
              }
            : {}),
        }),
        repairPhase === 'begin'
          ? 'begin'
          : complete || repairPhase === 'complete'
            ? 'complete'
            : undefined
      );
      return;
    }

    if (action === 'delete') {
      const nodeId = requireOption('node_id');
      const doc = await store.deleteArtboard(id, nodeId, expectedRevision, options.force === true);
      print({ ok: true, canvasId: id, nodeId, revision: doc.revision });
      return;
    }
    if (action === 'duplicate') {
      printNode(
        await store.duplicateArtboard(id, requireOption('node_id'), {
          ...position(),
          title: str('title'),
          groupId: str('group_id'),
          expectedRevision,
        })
      );
      return;
    }
    if (action === 'compose') {
      const partsFile = requireOption('parts');
      const raw = parseJson(readText(partsFile, 2 * 1024 * 1024), partsFile, 'INVALID_ASSEMBLY');
      const fields = Array.isArray(raw) ? { parts: raw } : record(raw);
      const config = {
        width: num('width') ?? (typeof fields.width === 'number' ? fields.width : undefined),
        height: num('height') ?? (typeof fields.height === 'number' ? fields.height : undefined),
        title: str('title') ?? (typeof fields.title === 'string' ? fields.title : undefined),
        parts: fields.parts,
        groups: fields.groups,
        spec: readSpec(str('spec')),
        expectedRevision,
        force: options.force === true,
      };
      const idOfNode = str('node_id');
      printNode(
        idOfNode
          ? await store.updateAssemblyArtboard(id, idOfNode, config)
          : await store.createAssemblyArtboard(id, { ...config, ...position() })
      );
      return;
    }
    if (action === 'bake') {
      const controlValues = str('control_values');
      const result = await store.bakeArtboard(id, requireOption('node_id'), {
        profile: (str('profile') ?? 'web-css') as BakeSvgOptions['profile'],
        segmentId: str('segment_id'),
        includeMetadata: options.include_metadata !== false && options.include_metadata !== 'false',
        ...(controlValues
          ? {
              controlValues: record(
                parseJson(controlValues, '--control-values', 'INVALID_ARGS')
              ) as BakeSvgOptions['controlValues'],
            }
          : {}),
      });
      print({ ok: !result.diagnostics.some(({ severity }) => severity === 'error'), ...result });
      if (result.diagnostics.some(({ severity }) => severity === 'error')) process.exitCode = 1;
      return;
    }
    if (action === 'export-urhox-sprite') {
      const rawPivot = str('pivot');
      const point = rawPivot?.split(',').map(Number);
      if (point && point.length !== 2)
        throw new SvgStoreError('--pivot 需要 X,Y。', 400, 'INVALID_ARGS');
      const result = await store.exportArtboardUrhoXSprite(id, requireOption('node_id'), {
        targetDir: requireOption('to'),
        overwrite: options.overwrite === true,
        expectedRevision,
        fps: num('fps'),
        width: num('width'),
        height: num('height'),
        padding: num('padding'),
        segmentIds: str('segment_ids')
          ?.split(',')
          .map((value) => value.trim()),
        ...(point ? { pivot: { x: point[0], y: point[1] } } : {}),
        writeMeta: options.write_meta !== false && options.write_meta !== 'false',
      });
      print({ ok: true, ...result });
      return;
    }
    if (action === 'export-particle') {
      const noMeta = options.no_meta;
      if (noMeta !== undefined && ![true, false, 'true', 'false'].includes(noMeta)) {
        throw new SvgStoreError('--no-meta 只接受 true 或 false。', 400, 'INVALID_ARGS');
      }
      const includeShaders = options.include_shaders;
      if (
        includeShaders !== undefined &&
        ![true, false, 'true', 'false'].includes(includeShaders)
      ) {
        throw new SvgStoreError('--include-shaders 只接受 true 或 false。', 400, 'INVALID_ARGS');
      }
      const result = await exportArtboardParticlePackage(store, id, requireOption('node_id'), {
        targetDir: requireOption('out'),
        shaderDir: str('shader_dir'),
        overwrite: options.overwrite === true,
        writeMeta: noMeta !== true && noMeta !== 'true',
        includeShaders: includeShaders !== false && includeShaders !== 'false',
        effectIds: str('effect_ids')
          ?.split(',')
          .map((value) => value.trim()),
        expectedRevision,
      });
      print({ ok: true, ...result });
      return;
    }
    if (action === 'deliver') {
      const result = await store.deliverArtboard(id, requireOption('node_id'), {
        targetPath: str('to'),
        overwrite: options.overwrite === true,
        expectedRevision,
        profile: str('profile') as 'raw' | BakeSvgOptions['profile'] | undefined,
        segmentId: str('segment_id'),
      });
      print({
        ok: true,
        canvasId: id,
        revision: result.document.revision,
        assetPath: result.assetPath,
        node: result.node,
        ...(result.diagnostics ? { diagnostics: result.diagnostics } : {}),
      });
      return;
    }
    if (action === 'plugin') {
      if (operation === 'list') {
        print({ ok: true, canvasId: id, plugins: await store.listPlugins(id) });
        return;
      }
      if (operation === 'remove') {
        const pluginId = requireOption('plugin_id');
        await store.deletePlugin(id, pluginId, expectedRevision);
        print({ ok: true, canvasId: id, pluginId, revision: (await store.get(id)).revision });
        return;
      }
      const directory = requireOption('dir');
      const fallback = path.basename(path.resolve(directory));
      const pluginId =
        str('plugin_id') ??
        (fallback
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^[^a-z0-9]+|[-_]+$/g, '')
          .slice(0, 48) ||
          'canvas-plugin');
      const bindStage =
        options.bind_stage === true
          ? { id: str('stage_id'), title: str('stage_title') }
          : undefined;
      const push = async (files: Record<string, string>, expectedRevision?: number) => {
        const plugin = await store.savePlugin(
          id,
          {
            id: pluginId,
            name: str('name') ?? fallback,
            entry: str('entry') ?? 'index.html',
            files,
          },
          { expectedRevision, bindStage }
        );
        const doc = await store.get(id);
        const stage = bindStage
          ? doc.items?.find(
              (item) =>
                item.type === 'sandbox' &&
                (bindStage.id ? item.id === bindStage.id : item.spec.pluginId === pluginId)
            )
          : undefined;
        return {
          ok: true,
          canvasId: id,
          revision: doc.revision,
          plugin,
          bundleVersion: doc.pluginVersions?.[pluginId],
          audit: plugin.audit,
          ...(stage ? { stage } : {}),
        };
      };
      if (operation === 'watch') {
        await watchPluginFolder(
          directory,
          async (files) => {
            for (let attempt = 0; ; attempt++) {
              const doc = await store.get(id, { refreshSvgMeta: false });
              try {
                return await push(files, doc.revision);
              } catch (error) {
                if (
                  !(error instanceof SvgStoreError) ||
                  error.code !== 'REVISION_CONFLICT' ||
                  attempt >= 2
                )
                  throw error;
              }
            }
          },
          (value) => process.stdout.write(JSON.stringify(value) + '\n')
        );
      } else {
        print(await push(readPluginFolder(directory), expectedRevision));
      }
      return;
    }
    if (name === 'image list') {
      const doc = await store.get(id);
      const images = (doc.items ?? []).flatMap((item) =>
        item.type === 'image' ? [store.canvasImageInfo(id, item)] : []
      );
      print({ ok: true, canvasId: id, revision: doc.revision, images });
      return;
    }
    if (name === 'image add') {
      const result = await store.addCanvasImage(id, path.resolve(requireOption('file')), {
        ...position(),
        name: str('name'),
        expectedRevision,
      });
      print({ ok: true, canvasId: id, revision: result.document.revision, image: result.image });
      return;
    }
    if (action === 'image' || action === 'video') {
      const flags = new Set(
        commandContracts[name].flags.map(({ flag }) => flag.slice(2).replace(/-/g, '_'))
      );
      const unknown = Object.keys(options).find((key) => !flags.has(key));
      if (unknown)
        throw new SvgStoreError(
          '此子命令不支持 --' + unknown.replace(/_/g, '-') + '。',
          400,
          'INVALID_ARGS'
        );
      const guards = { expectedRevision, attemptId: str('attempt_id') };
      const printResult = <T extends { document: SvgCanvasDocument }>(
        { document, ...result }: T,
        actions?: Record<string, unknown>
      ) =>
        print({
          ok: true,
          mode,
          storage,
          canvasId: document.id,
          revision: document.revision,
          ...result,
          ...actions,
        });
      if (operation === 'fail' || operation === 'cancel') {
        const itemId = requireOption('item_id');
        const result =
          operation === 'fail'
            ? action === 'image'
              ? await store.failImage(id, itemId, requireOption('error'), guards)
              : await store.failVideo(id, itemId, requireOption('error'), guards)
            : action === 'image'
              ? await store.cancelImage(id, itemId, guards)
              : await store.cancelVideo(id, itemId, guards);
        printResult(result);
        return;
      }
      const placement = {
        expectedRevision,
        ...position(),
        ...size(),
        name: str('name'),
        prompt: str('prompt'),
        referenceItemIds: stringList('reference_item_ids'),
      };
      const payload = {
        ...guards,
        itemId: str('item_id'),
        filePath: str('file'),
        dataBase64: str('data_base64'),
        mimeType: str('mime_type'),
      };
      const sourceUrl = str('source_url');
      if (
        operation === 'push' &&
        [payload.filePath, payload.dataBase64, sourceUrl].filter(Boolean).length !== 1
      )
        throw new SvgStoreError(
          '请提供一种媒体来源：--file、--data-base64 或视频 --source-url。',
          400,
          'INVALID_ARGS'
        );
      const reserveActions = (
        document: SvgCanvasDocument,
        item: { id: string; generation?: { attemptId?: string } }
      ) => {
        const target = ['--canvas-id', document.id, '--item-id', item.id];
        if (item.generation?.attemptId) target.push('--attempt-id', item.generation.attemptId);
        const guarded = [...target, '--expected-revision', String(document.revision)];
        return {
          nextAction: receipt(
            action === 'image' ? 'image push' : 'video push',
            [...guarded, '--file', 'PATH'],
            action === 'image'
              ? 'Replace PATH with the result file or supply --data-base64 and --mime-type.'
              : 'Replace PATH with the result file or supply --source-url (HTTPS) or --data-base64.'
          ),
          failAction: receipt(
            action === 'image' ? 'image fail' : 'video fail',
            [...guarded, '--error', 'MESSAGE'],
            'Replace MESSAGE with the provider error.'
          ),
          cancelAction: receipt(action === 'image' ? 'image cancel' : 'video cancel', guarded),
        };
      };
      if (action === 'image') {
        const image = {
          ...placement,
          title: str('title'),
          linkFrom: linkFrom(),
          negativePrompt: str('negative_prompt'),
          provider: str('provider'),
          model: str('model'),
          aspectRatio: str('aspect_ratio'),
          operation: str('operation'),
          sourceItemId: str('source_item_id'),
          agentId: str('agent_id'),
          maskBbox: json('mask_bbox'),
          linkRefs: bool('link_refs'),
          quality: str('quality'),
          targetSize: str('target_size'),
          transparent: bool('transparent'),
        };
        if (operation === 'reserve') {
          const result = await store.reserveImage(id, {
            ...image,
            provider: image.provider ?? 'mcp',
          });
          printResult(result, reserveActions(result.document, result.item));
        } else {
          printResult(await store.pushImage(id, { ...image, ...payload }));
        }
        return;
      }
      const video = {
        ...placement,
        durationSec: num('duration_sec'),
        provider: (str('provider') ?? 'mcp') as SvgVideoProviderKind,
        externalSource: str('external_source') ?? 'mcp',
      };
      if (operation === 'reserve') {
        const result = await store.reserveVideo(id, {
          ...video,
          mode: str('mode') as SvgVideoMode | undefined,
          model: str('model'),
          ratio: str('aspect_ratio'),
          resolution: str('resolution'),
        });
        printResult(result, reserveActions(result.document, result.item));
      } else {
        const uploadRevision =
          expectedRevision ??
          (payload.itemId ? (await store.get(id, { refreshSvgMeta: false })).revision : undefined);
        const downloaded = sourceUrl ? await downloadRemoteVideo(sourceUrl) : undefined;
        printResult(
          await store.pushVideo(id, {
            ...video,
            ...payload,
            manualUpload: true,
            expectedRevision: uploadRevision,
            bytes: downloaded?.bytes,
            mimeType: downloaded?.mimeType ?? payload.mimeType,
          })
        );
      }
      return;
    }

    const doc = await store.get(id);
    if (expectedRevision !== undefined && expectedRevision !== doc.revision) {
      throw new SvgStoreError('画布版本已变化，请刷新后再保存。', 409, 'REVISION_CONFLICT', {
        canvasId: id,
        revision: doc.revision,
        expectedRevision,
      });
    }
    const save = (patch: Pick<SvgCanvasDocument, 'nodes' | 'items' | 'groups'>) =>
      store.save(id, { revision: doc.revision, ...patch });
    if (action === 'stage') {
      const stageId = str('stage_id');
      const exportPath = str('export');
      const config = str('config');
      if (config && exportPath)
        throw new SvgStoreError('--config 与 --export 只能选一个。', 400, 'INVALID_ARGS');
      const stages = (doc.items ?? []).filter(
        (item): item is SvgSandboxItem => item.type === 'sandbox'
      );
      const stage = stageId ? stages.find((item) => item.id === stageId) : undefined;
      if (exportPath) {
        const selected = stage ?? (!stageId && stages.length === 1 ? stages[0] : undefined);
        if (!selected)
          throw new SvgStoreError('请用 --stage-id 指定要导出的舞台。', 400, 'INVALID_ARGS', {
            stages: stages.map(({ id, spec }) => ({ id, title: spec.title })),
          });
        const out = path.resolve(exportPath);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, JSON.stringify(selected.spec, null, 2) + '\n', 'utf8');
        print({
          ok: true,
          canvasId: id,
          stageId: selected.id,
          exportedTo: out,
          spec: selected.spec,
        });
        return;
      }
      if (
        stageId &&
        (!/^[a-zA-Z0-9_-]{4,64}$/.test(stageId) ||
          (!stage && doc.items?.some((item) => item.id === stageId)))
      ) {
        throw new SvgStoreError('舞台 ID 无效或已被使用。', 400, 'INVALID_ID');
      }
      const input = config
        ? record(parseJson(readText(config, 256 * 1024), config, 'INVALID_SANDBOX'))
        : {};
      const next: SvgSandboxItem = {
        id: stageId ?? randomUUID(),
        type: 'sandbox',
        x:
          num('x') ??
          stage?.x ??
          Math.max(0, ...doc.nodes.map((entry) => entry.x + entry.width)) + 80,
        y: num('y') ?? stage?.y ?? 60,
        width: num('width') ?? stage?.width ?? 620,
        height: num('height') ?? stage?.height ?? 420,
        ...(stage?.groupId ? { groupId: stage.groupId } : {}),
        spec: normalizeSandboxSpec({
          ...stage?.spec,
          ...input,
          ...(str('title') ? { title: str('title') } : {}),
        }),
      };
      const items = stage
        ? doc.items!.map((item) => (item.id === stage.id ? next : item))
        : [...(doc.items ?? []), next];
      const updated = await save({ nodes: doc.nodes, items, groups: doc.groups });
      print({
        ok: true,
        canvasId: id,
        revision: updated.revision,
        stage: updated.items?.find((item) => item.id === next.id),
      });
      return;
    }
    if (action === 'group') {
      const ids = new Set(
        requireOption('ids')
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
      );
      const available = new Set([...doc.nodes, ...(doc.items ?? [])].map((item) => item.id));
      if (ids.size < 2 || [...ids].some((item) => !available.has(item))) {
        throw new SvgStoreError('打组需要当前画布中至少两个有效的对象 ID。', 400, 'INVALID_ARGS');
      }
      const group = {
        id: randomUUID(),
        name: str('name') ?? '分组 ' + ((doc.groups?.length ?? 0) + 1),
      };
      const attach = <T extends { id: string }>(item: T) =>
        ids.has(item.id) ? { ...item, groupId: group.id } : item;
      const updated = await save({
        nodes: doc.nodes.map(attach),
        items: doc.items?.map(attach),
        groups: [...(doc.groups ?? []), group],
      });
      print({
        ok: true,
        canvasId: id,
        revision: updated.revision,
        group: { ...group, memberCount: ids.size },
      });
      return;
    }
    if (action === 'ungroup') {
      const groupId = requireOption('group_id');
      const groups = (doc.groups ?? []).filter((group) => group.id !== groupId);
      const updated = await save({ nodes: doc.nodes, items: doc.items, groups });
      print({ ok: true, canvasId: id, revision: updated.revision, removedGroupId: groupId });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = error instanceof SvgStoreError ? error.code : 'ERROR';
    print({
      ok: false,
      code,
      error: message,
      ...(error instanceof SvgStoreError ? error.details : {}),
    });
    process.exitCode = 1;
  }
}
