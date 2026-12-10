import dns from 'node:dns/promises';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type { RequestOptions } from 'node:https';
// @ts-expect-error pngjs has no bundled declarations.
import pngjs from 'pngjs';
import { readImageBufferDimensions } from '../canvas/imageDimensions.js';
import {
  generateCustomImage,
  ImageApiArtifactError,
  ImageApiResponseError,
} from '../console/customImageApi.js';
import { canvasImageModels, canvasImageProviderIdentity } from '../console/canvasImageModels.js';
import { generationProvider } from '../console/visionSettings.js';
import type { callRemoteProxyTool } from '../server/mcp.js';
import { sanitizeRemoteDiagnosticValue } from '../server/diagnosticRedaction.js';
import { getRemoteProxyExecutionState, RemoteProxyToolCallError } from '../server/proxyAssets.js';
import type { MakerRemoteProxyManager } from '../server/remoteProxyManager.js';
import type { SvgCanvasFiles } from './files.js';
import {
  SVG_IMAGE_OPERATIONS,
  type ImageCapabilitiesResponse,
  type ImageJobArtifactRef,
  type ImageJobRecord,
  type ImageOperationCapability,
  type ImageProviderCapabilities,
  type SvgImageOperation,
  type SvgImageOutpaintPads,
  type SvgImageRegionMask,
} from './imageContract.js';
import {
  IMAGE_RESULT_LIMIT,
  ImageJobLedger,
  imageJobReceipt,
  publicImageJob,
  readImageResultFile,
  type StoredImageJob,
} from './imageJobLedger.js';
import {
  normalizeImageGeneration,
  normalizeImageOutpaint,
  normalizeImageRegionMask,
} from './imageMedia.js';
import { SvgStoreError, type SvgEdgeSide, type SvgImageItem } from './model.js';

const restricted = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.31.196.0', 24],
  ['192.52.193.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['192.175.48.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  restricted.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['2620:4f:8000::', 48],
  ['3fff::', 20],
] as const)
  restricted.addSubnet(network, prefix, 'ipv6');
const globalIpv6 = new BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');

function isPublicIp(ip: string, family: number): boolean {
  if (family !== isIP(ip)) return false;
  if (family === 4) return !restricted.check(ip);
  return family === 6 && globalIpv6.check(ip, 'ipv6') && !restricted.check(ip, 'ipv6');
}

function remoteImageUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('渠道返回的图片地址无效。');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('仅允许从无内联凭证的 HTTPS 地址下载结果图片。');
  }
  return parsed;
}

interface ImageDownloadDependencies {
  lookup?: (host: string) => Promise<Array<{ address: string; family: number }>>;
  request?: (
    options: RequestOptions,
    callback: (response: IncomingMessage) => void
  ) => ClientRequest;
}

export async function downloadSvgImage(
  raw: string,
  deps: ImageDownloadDependencies = {}
): Promise<Buffer> {
  const parsed = remoteImageUrl(raw);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (/^(?:.*\.)?(?:localhost|local)\.?$/i.test(hostname))
    throw new Error('拒绝从本机或内网地址下载图片。');
  const signal = AbortSignal.timeout(30_000);
  const family = isIP(hostname);
  const addresses = family
    ? [{ address: hostname, family }]
    : await new Promise<Array<{ address: string; family: number }>>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        const lookup = deps.lookup ?? ((host: string) => dns.lookup(host, { all: true }));
        Promise.resolve()
          .then(() => lookup(hostname))
          .then(resolve, reject)
          .finally(() => signal.removeEventListener('abort', abort));
      });
  if (!addresses.length || addresses.some((entry) => !isPublicIp(entry.address, entry.family)))
    throw new Error('图片下载地址解析到本机、私网或保留目标，已拦截。');
  const pinned = addresses[0];
  return new Promise<Buffer>((resolve, reject) => {
    const request = (deps.request ?? https.request)(
      {
        hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        servername: family ? undefined : hostname,
        rejectUnauthorized: true,
        agent: false,
        family: pinned.family,
        signal,
        lookup: (_hostname, _options, callback) => callback(null, pinned.address, pinned.family),
      },
      (response) => {
        if (
          response.statusCode !== 200 ||
          Number(response.headers['content-length']) > IMAGE_RESULT_LIMIT
        ) {
          response.destroy();
          reject(new Error('原图片下载失败、返回重定向或超过 12 MiB。'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > IMAGE_RESULT_LIMIT) response.destroy(new Error('原图片超过 12 MiB。'));
          else chunks.push(chunk);
        });
        response.on('end', () => resolve(Buffer.concat(chunks, size)));
        response.on('error', reject);
        response.on('aborted', () => reject(new Error('原图片下载中断。')));
      }
    );
    request.on('error', reject);
    request.end();
  });
}

type ImagePlacement = NonNullable<Parameters<SvgCanvasFiles['reserveImage']>[1]>;
type Provider = 'maker' | 'custom';
type TrackOperation = <T>(pending: Promise<T>) => Promise<T>;
type Profile = NonNullable<ReturnType<typeof generationProvider>['profile']>;
type ImageSource = { content: Buffer; mimeType: string; filePath: string };
type RawResult = Awaited<ReturnType<typeof callRemoteProxyTool>>;
type ProviderResult = { bytes?: Buffer; artifact?: ImageJobArtifactRef };
type PreparedImage = {
  placement: ImagePlacement;
  provider: Provider;
  providerFingerprint: string;
  operation: SvgImageOperation;
  model: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  targetSize: string;
  quality?: string;
  transparent?: boolean;
  references: Awaited<ReturnType<SvgCanvasFiles['snapshotImageReferences']>>;
  referenceItemIds: string[];
  images: ImageSource[];
  regionMask?: SvgImageRegionMask;
  mask?: ImageSource;
  outpaint?: SvgImageOutpaintPads;
  profile?: Profile;
  tool: 'generate_image' | 'edit_image';
  forwardAspectRatio: boolean;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function invalid(message: string): never {
  throw new SvgStoreError(message, 400, 'INVALID_ARGS');
}

function clientImageGeneration(value: unknown) {
  const generation = normalizeImageGeneration(value);
  if (!generation) return;
  for (const key of [
    'jobId',
    'requestId',
    'attemptId',
    'batchId',
    'batchIndex',
    'batchSize',
    'executionState',
    'deliveryState',
    'recoverable',
    'stopWaiting',
    'error',
    'startedAt',
    'updatedAt',
  ] as const) {
    delete generation[key];
  }
  return generation;
}

export function imagePlacement(body: Record<string, unknown>): ImagePlacement {
  const string = (key: string) =>
    typeof body[key] === 'string' ? (body[key] as string) : undefined;
  const number = (key: string) =>
    typeof body[key] === 'number' ? (body[key] as number) : undefined;
  const link = record(body.linkFrom);
  if (body.linkFrom !== undefined && (typeof link.fromId !== 'string' || !link.fromId.trim()))
    invalid('图片连线需要起点 ID。');
  const referenceItemIds = body.referenceItemIds;
  if (
    referenceItemIds !== undefined &&
    (!Array.isArray(referenceItemIds) || referenceItemIds.some((id) => typeof id !== 'string'))
  )
    invalid('参考图片需要有效的 ID 列表。');
  return {
    ...clientImageGeneration(body),
    generation: clientImageGeneration(body.generation),
    name: string('name'),
    title: string('title'),
    x: number('x'),
    y: number('y'),
    width: number('width'),
    height: number('height'),
    expectedRevision: number('expectedRevision'),
    slotDraft: body.slotDraft,
    ...(Array.isArray(referenceItemIds) && { referenceItemIds }),
    ...(typeof body.linkRefs === 'boolean' && { linkRefs: body.linkRefs }),
    ...(typeof link.fromId === 'string' && {
      linkFrom: {
        fromId: link.fromId.trim(),
        fromSide: link.fromSide as SvgEdgeSide | undefined,
        toSide: link.toSide as SvgEdgeSide | undefined,
        label: typeof link.label === 'string' ? link.label : undefined,
      },
    }),
  };
}

const makerSettings = { source: 'maker' as const, profile: undefined };
const standardSizes = ['1024x1024', '1536x1024', '1024x1536'];
const customQuality = ['auto', 'low', 'medium', 'high'];
const customRatios = ['1:1', '3:2', '2:3'];
const PNG = pngjs.PNG as {
  sync: {
    read(bytes: Buffer): { width: number; height: number; data: Buffer };
    write(image: { width: number; height: number; data: Buffer }): Buffer;
  };
};
const unsupportedOperation = (reason: string): ImageOperationCapability => ({
  available: false,
  reason,
  models: [],
  maxReferenceImages: 0,
  maskSupport: 'none',
  supportsOutpaint: false,
  supportsUpscale: false,
  supportsBatch: false,
  maxBatchCount: 0,
});

async function providerCapabilities(
  provider: Provider,
  store: SvgCanvasFiles,
  manager: MakerRemoteProxyManager | undefined,
  configured: ReturnType<typeof generationProvider>,
  operation?: SvgImageOperation
): Promise<ImageProviderCapabilities> {
  const fingerprint = canvasImageProviderIdentity(
    provider === 'maker' ? makerSettings : configured
  );
  const operationCapability = async (
    tool: 'generate_image' | 'edit_image'
  ): Promise<ImageOperationCapability> => {
    const edit = tool === 'edit_image';
    if (provider === 'custom') {
      const profile = configured.source === 'custom' ? configured.profile : undefined;
      if (!profile) return unsupportedOperation('尚未配置自定义图片接口。');
      const cap = {
        maxReferenceImages: 16,
        supportsTransparent: true,
        supportsNativeMask: edit,
        supportsOutpaint: edit,
        supportsUpscale: false,
      };
      return {
        available: true,
        tool,
        providerFingerprint: fingerprint,
        defaultModel: profile.model,
        models: [{ id: profile.model, label: profile.model, ...cap }],
        aspectRatio: { values: customRatios },
        quality: customQuality,
        targetSizes: standardSizes,
        ...cap,
        supportsMultiReference: true,
        maskSupport: edit ? 'native' : 'none',
        supportsBatch: true,
        maxBatchCount: 4,
      };
    }
    if (!store.projectRoot || !manager) return unsupportedOperation('Maker 生图需要绑定项目。');
    try {
      const discovery = await canvasImageModels(store.projectRoot, manager, tool, makerSettings);
      const models = discovery.models.map((model) => ({
        ...model,
        maxReferenceImages: model.maxReferenceImages ?? (model.id === 'image3' ? 3 : 14),
        supportsTransparent: true,
        supportsNativeMask: false,
        supportsOutpaint: edit,
        supportsUpscale: false,
      }));
      const maxReferenceImages = Math.max(0, ...models.map((model) => model.maxReferenceImages));
      return {
        available: true,
        tool,
        providerFingerprint: fingerprint,
        models,
        defaultModel: discovery.defaultModel ?? (models.length === 1 ? models[0].id : undefined),
        aspectRatio: discovery.aspectRatio,
        quality: discovery.quality,
        targetSizes: standardSizes,
        supportsTransparent: true,
        maxReferenceImages,
        supportsMultiReference: maxReferenceImages > 1,
        maskSupport: edit ? 'region-annotated' : 'none',
        supportsOutpaint: edit,
        supportsUpscale: false,
        supportsBatch: true,
        maxBatchCount: 4,
      };
    } catch {
      return unsupportedOperation('Maker MCP 未公布此操作的模型，请检查项目连接。');
    }
  };
  const [generate, edit] = await Promise.all([
    !operation || operation === 'generate' ? operationCapability('generate_image') : undefined,
    !operation || ['edit', 'variant', 'inpaint', 'outpaint'].includes(operation)
      ? operationCapability('edit_image')
      : undefined,
  ]);
  const operations = {
    generate,
    edit,
    variant: edit,
    inpaint: edit,
    outpaint: edit,
    upscale: unsupportedOperation('此渠道没有原生超分接口。'),
    cutout: unsupportedOperation('抠图由本地图片处理完成。'),
  };
  return {
    available: !!(generate?.available || edit?.available),
    label: provider === 'maker' ? 'Maker MCP' : '自定义图片 API',
    providerFingerprint: fingerprint,
    models: generate?.available ? generate.models : (edit?.models ?? []),
    error: generate?.available || edit?.available ? undefined : (generate?.reason ?? edit?.reason),
    operations,
  };
}

export async function svgImageProviders(
  store: SvgCanvasFiles,
  manager?: MakerRemoteProxyManager
): Promise<ImageCapabilitiesResponse> {
  const configured = generationProvider();
  const [maker, custom] = await Promise.all([
    providerCapabilities('maker', store, manager, configured),
    providerCapabilities('custom', store, manager, configured),
  ]);
  return {
    configuredSource: configured.source,
    configuredFingerprint: canvasImageProviderIdentity(configured),
    maker,
    custom,
    mcp: { available: true, label: '外部 MCP' },
  };
}

function optionalText(value: unknown, label: string, max: number): string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    invalid(label + '无效。');
  return value.trim();
}

const ratioPattern = /^(?:[1-9]\d?):(?:[1-9]\d?)$/;

function sizeFor(cap: ImageOperationCapability, raw: unknown, ratio: string | undefined) {
  const specified = optionalText(raw, '图片尺寸', 16);
  const [w, h] = (ratio ?? '1:1').split(':').map(Number);
  const scale = 1024 / Math.max(w, h);
  const size =
    specified ??
    cap.targetSizes?.find((entry) => {
      const [width, height] = entry.split('x').map(Number);
      return width * h === height * w;
    }) ??
    Math.max(1, Math.round(w * scale)) + 'x' + Math.max(1, Math.round(h * scale));
  // Maker scales the returned pixels, while compatible custom APIs consume the requested size.
  const match = /^(\d{1,4})x(\d{1,4})$/.exec(size);
  if (!match || match.slice(1).some((part) => Number(part) < 16 || Number(part) > 4096))
    invalid('图片尺寸应为 16 到 4096 像素的 widthxheight。');
  return size;
}

function decodeOutpaintImage(raw: unknown): ImageSource {
  const encoded = optionalText(raw, '扩图底图', Math.ceil(IMAGE_RESULT_LIMIT / 3) * 4 + 32)!;
  const base64 = encoded.replace(/^data:image\/png;base64,/i, '');
  const content = Buffer.from(base64, 'base64');
  if (
    !content.length ||
    content.length > IMAGE_RESULT_LIMIT ||
    content.toString('base64').replace(/=+$/, '') !== base64.replace(/=+$/, '') ||
    !content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    invalid('扩图底图必须是有效的 PNG。');
  return { content, mimeType: 'image/png', filePath: 'outpaint.png' };
}

function verifyDimensions(
  image: ImageSource,
  width: number,
  height: number,
  label: string,
  scaled = false
) {
  let dimensions;
  try {
    dimensions = readImageBufferDimensions(image.content);
  } catch {
    // An invalid image is rejected before provider dispatch.
  }
  const scale =
    dimensions && scaled
      ? Math.min(1, Math.max(dimensions.width, dimensions.height) / Math.max(width, height))
      : 1;
  if (
    !dimensions ||
    dimensions.width !== Math.max(1, Math.round(width * scale)) ||
    dimensions.height !== Math.max(1, Math.round(height * scale))
  )
    invalid(label + '尺寸与源图片或扩图边距不匹配。');
  return dimensions;
}

function pngMask(
  width: number,
  height: number,
  alpha: (x: number, y: number) => number
): ImageSource {
  if (width > 4096 || height > 4096) invalid('原生遮罩尺寸不能超过 4096 像素。');
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = alpha(x, y);
  return {
    content: PNG.sync.write({ width, height, data }),
    mimeType: 'image/png',
    filePath: 'mask.png',
  };
}

function nativeApiMask(image: ImageSource, width: number, height: number): ImageSource {
  if (image.mimeType !== 'image/png') invalid('原生遮罩必须是 PNG。');
  const preview = verifyDimensions(image, width, height, '原生遮罩', true);
  if (preview.width > 4096 || preview.height > 4096) invalid('原生遮罩尺寸不能超过 4096 像素。');
  let decoded;
  try {
    decoded = PNG.sync.read(image.content);
  } catch {
    invalid('原生遮罩 PNG 无法解码。');
  }
  const { data, width: maskWidth, height: maskHeight } = decoded;
  return pngMask(width, height, (x, y) => {
    const sx = Math.floor((x * maskWidth) / width);
    const sy = Math.floor((y * maskHeight) / height);
    // Canvas strokes are opaque where editable. The OpenAI mask protocol uses transparency.
    return 255 - data[(sy * maskWidth + sx) * 4 + 3];
  });
}

async function prepareImage(
  store: SvgCanvasFiles,
  canvasId: string,
  body: Record<string, unknown>,
  manager: MakerRemoteProxyManager | undefined,
  count: number
): Promise<PreparedImage> {
  const raw = { ...record(body.generation), ...body };
  const placement = imagePlacement(body);
  const prompt = optionalText(raw.prompt, '提示词', 4000);
  const provider = raw.provider;
  const operation = SVG_IMAGE_OPERATIONS.find((entry) => entry === (raw.operation ?? 'generate'));
  if (!prompt || (provider !== 'maker' && provider !== 'custom') || !operation)
    invalid('需要选择 Maker 或自定义渠道、有效提示词和图片操作。');
  const configured = generationProvider();
  const capabilities = await providerCapabilities(provider, store, manager, configured, operation);
  const fingerprint = optionalText(raw.providerFingerprint, '渠道指纹', 256);
  if (fingerprint && fingerprint !== capabilities.providerFingerprint)
    throw new SvgStoreError('图片渠道已变化，请刷新渠道后重新确认。', 409, 'PROVIDER_CHANGED');
  const cap = capabilities.operations[operation];
  if (operation === 'upscale' || operation === 'cutout')
    throw new SvgStoreError(
      cap?.reason ?? '此渠道不支持该操作。',
      400,
      'IMAGE_OPERATION_UNSUPPORTED'
    );
  if (!cap?.available)
    throw new SvgStoreError(
      cap?.reason ?? '选定的图片渠道未配置。',
      503,
      'IMAGE_PROVIDER_UNAVAILABLE'
    );
  if (count > (cap.maxBatchCount ?? 1)) invalid('提交张数超过渠道限制。');
  const modelId = optionalText(raw.model, '图片模型', 120) ?? cap.defaultModel;
  const model = cap.models.find(({ id }) => id === modelId);
  if (!model) {
    if (provider === 'custom')
      throw new SvgStoreError('自定义图片模型已变化，请重新确认。', 409, 'IMAGE_PROVIDER_CHANGED');
    invalid('请选择当前操作公布的模型。');
  }
  const rawOutpaint = raw.outpaint;
  const outpaint = normalizeImageOutpaint(rawOutpaint);
  if (rawOutpaint !== undefined && !outpaint) invalid('扩图边距无效。');
  if (
    operation === 'outpaint' &&
    (!outpaint ||
      !cap.supportsOutpaint ||
      ![outpaint.top, outpaint.right, outpaint.bottom, outpaint.left].some(Boolean))
  )
    invalid('扩图需要至少一个大于零的边距。');
  const outpaintRatio = record(rawOutpaint).targetAspectRatio;
  if (outpaintRatio !== undefined && !outpaint?.targetAspectRatio) invalid('扩图比例无效。');
  const aspectRatio = optionalText(raw.aspectRatio ?? outpaintRatio, '图片比例', 8);
  if (cap.aspectRatio?.required && !aspectRatio) invalid('所选模型需要明确的图片比例。');
  if (
    aspectRatio &&
    (!ratioPattern.test(aspectRatio) ||
      (cap.aspectRatio?.values && !cap.aspectRatio.values.includes(aspectRatio)))
  )
    invalid('所选模型不支持该图片比例。');
  const quality = optionalText(raw.quality, '图片质量', 32);
  if (quality && !cap.quality?.includes(quality)) invalid('所选模型不支持该图片质量。');
  const transparent = raw.transparent;
  if (
    transparent !== undefined &&
    (typeof transparent !== 'boolean' || (transparent && !cap.supportsTransparent))
  )
    invalid('所选模型不支持该透明背景参数。');
  const targetSize = sizeFor(cap, raw.targetSize, aspectRatio);
  const sourceItemId = optionalText(raw.sourceItemId, '源图片 ID', 128);
  const requestedReferences = raw.referenceItemIds ?? (sourceItemId ? [sourceItemId] : []);
  if (
    !Array.isArray(requestedReferences) ||
    requestedReferences.some((id) => typeof id !== 'string' || !id) ||
    new Set(requestedReferences).size !== requestedReferences.length
  )
    invalid('参考图片需要有效且不重复的 ID 列表。');
  const referenceItemIds = requestedReferences as string[];
  const edit = operation !== 'generate';
  if (referenceItemIds.length > (model.maxReferenceImages ?? 0))
    invalid('参考图片数量超过模型限制。');
  if (edit && !referenceItemIds.length) invalid('改图需要同一画布上的源图片。');
  const references = referenceItemIds.length
    ? await store.snapshotImageReferences(canvasId, referenceItemIds)
    : [];
  if (edit) references[0].snapshot.role = 'source';
  const images: ImageSource[] = [...references];
  let mask: ImageSource | undefined;
  let regionMask: SvgImageRegionMask | undefined;
  if (operation === 'inpaint') {
    const rawMask = record(raw.regionMask);
    const maskId = raw.maskArtifactId ?? rawMask.maskArtifactId;
    const annotatedId = raw.annotatedArtifactId ?? rawMask.annotatedArtifactId;
    regionMask = normalizeImageRegionMask({
      ...rawMask,
      bbox: rawMask.bbox ?? raw.maskBbox,
      maskArtifactId: maskId,
      annotatedArtifactId: annotatedId,
    });
    if (
      !regionMask ||
      (maskId !== undefined && typeof maskId !== 'string') ||
      (annotatedId !== undefined && typeof annotatedId !== 'string') ||
      (maskId !== undefined && regionMask.maskArtifactId !== maskId) ||
      (annotatedId !== undefined && regionMask.annotatedArtifactId !== annotatedId)
    )
      invalid('区域编辑需要有效的区域和图片素材 ID。');
    const { naturalWidth, naturalHeight } = references[0].snapshot;
    if (
      !naturalWidth ||
      !naturalHeight ||
      (regionMask.sourceWidth && regionMask.sourceWidth !== naturalWidth) ||
      (regionMask.sourceHeight && regionMask.sourceHeight !== naturalHeight) ||
      regionMask.bbox.x + regionMask.bbox.width > naturalWidth ||
      regionMask.bbox.y + regionMask.bbox.height > naturalHeight
    )
      invalid('选区超出源图片范围。');
    const readArtifact = async (id: string, kind: string) => {
      if (!id.startsWith(kind + '_')) invalid('区域编辑素材类型与用途不符。');
      const image = await store.readImageArtifact(canvasId, id);
      verifyDimensions(image, naturalWidth, naturalHeight, '区域编辑素材', true);
      return image;
    };
    const [nativeMask, annotated] = await Promise.all([
      regionMask.maskArtifactId ? readArtifact(regionMask.maskArtifactId, 'mask') : undefined,
      regionMask.annotatedArtifactId
        ? readArtifact(regionMask.annotatedArtifactId, 'annotated')
        : undefined,
    ]);
    if (nativeMask && cap.maskSupport === 'native') {
      mask = nativeApiMask(nativeMask, naturalWidth, naturalHeight);
      regionMask.mode = 'native-mask';
    } else if (annotated) {
      images[0] = annotated;
      regionMask.mode = 'region-annotated';
    } else {
      if (nativeMask || regionMask.mode === 'native-mask' || regionMask.mode === 'region-annotated')
        invalid('此渠道需要区域标注图，或可直接使用矩形选区提示。');
      regionMask.mode = 'bbox-prompt';
    }
  }
  if (operation === 'outpaint' && outpaint) {
    const artifactId = optionalText(raw.outpaintBaseArtifactId, '扩图底图 ID', 128);
    if (
      artifactId &&
      (raw.outpaintBaseDataBase64 !== undefined || !artifactId.startsWith('outpaint_'))
    )
      invalid('扩图需要一个有效的底图来源。');
    const padded = artifactId
      ? await store.readImageArtifact(canvasId, artifactId)
      : raw.outpaintBaseDataBase64 !== undefined
        ? decodeOutpaintImage(raw.outpaintBaseDataBase64)
        : undefined;
    if (!padded || padded.mimeType !== 'image/png') invalid('扩图需要带透明边距的 PNG 底图。');
    const source = references[0].snapshot;
    const rawWidth = source.naturalWidth! + outpaint.left + outpaint.right;
    const rawHeight = source.naturalHeight! + outpaint.top + outpaint.bottom;
    const { width, height } = verifyDimensions(padded, rawWidth, rawHeight, '扩图底图', true);
    images[0] = padded;
    if (cap.maskSupport === 'native') {
      const scale = Math.max(width, height) / Math.max(rawWidth, rawHeight);
      const left = Math.round(outpaint.left * scale);
      const top = Math.round(outpaint.top * scale);
      const right = left + Math.max(1, Math.round(source.naturalWidth! * scale));
      const bottom = top + Math.max(1, Math.round(source.naturalHeight! * scale));
      mask = pngMask(width, height, (x, y) =>
        x >= left && x < right && y >= top && y < bottom ? 255 : 0
      );
    }
  }
  const perImageLimit = provider === 'maker' ? 10 * 1024 * 1024 : IMAGE_RESULT_LIMIT;
  if (
    images.some(({ content }) => content.length > perImageLimit) ||
    (provider === 'custom' &&
      images.reduce((total, { content }) => total + content.length, mask?.content.length ?? 0) >
        50 * 1024 * 1024)
  )
    throw new SvgStoreError('参考图片大小超过渠道限制。', 413, 'STORAGE_LIMIT');
  return {
    placement,
    provider,
    providerFingerprint: capabilities.providerFingerprint!,
    operation,
    model: model.id,
    prompt,
    negativePrompt: optionalText(
      typeof raw.negativePrompt === 'string' && !raw.negativePrompt.trim()
        ? undefined
        : raw.negativePrompt,
      '负面提示词',
      2000
    ),
    aspectRatio,
    quality,
    targetSize,
    transparent,
    references,
    referenceItemIds,
    images,
    regionMask,
    mask,
    outpaint,
    profile: provider === 'custom' ? configured.profile : undefined,
    tool: edit ? 'edit_image' : 'generate_image',
    forwardAspectRatio: !!cap.aspectRatio,
  };
}

function resultPayload(value: RawResult): Record<string, unknown> {
  const structured = record(value.structuredContent);
  if (Object.keys(structured).length) return structured;
  for (const block of Array.isArray(value.content) ? value.content : []) {
    if (block.type !== 'text') continue;
    try {
      const candidate = record(JSON.parse(block.text));
      if (Object.keys(candidate).length) return candidate;
    } catch {
      // Remaining content blocks may still contain the structured tool result.
    }
  }
  return {};
}

class RawImageResult extends Error {
  constructor(readonly result: RawResult) {
    super('SVG image result received before proxy asset materialization.');
  }
}

function imagePrompt(input: PreparedImage) {
  const parts = [input.prompt];
  if (input.negativePrompt) parts.push('Avoid: ' + input.negativePrompt);
  if (input.regionMask) {
    const { x, y, width, height } = input.regionMask.bbox;
    parts.push(
      input.regionMask.mode === 'region-annotated'
        ? '仅修改参考图中标注的区域，移除标注痕迹，保留其他区域。'
        : input.regionMask.mode === 'bbox-prompt'
          ? `仅修改像素矩形 (x=${x}, y=${y}, 宽=${width}, 高=${height}) 内的区域，保留其余部分。`
          : '仅修改遮罩指定区域，保留其他区域。'
    );
  }
  if (input.outpaint) {
    const { top, right, bottom, left } = input.outpaint;
    parts.push(
      `保留原始图像，连续扩展透明边缘。上 ${top}px、右 ${right}px、下 ${bottom}px、左 ${left}px。`
    );
  }
  return parts.join('\n');
}

async function invokeProvider(
  input: PreparedImage,
  store: SvgCanvasFiles,
  item: SvgImageItem,
  manager?: MakerRemoteProxyManager
): Promise<ProviderResult> {
  const prompt = imagePrompt(input);
  if (input.profile) {
    const result = await generateCustomImage(input.profile, {
      prompt,
      targetSize: input.targetSize,
      exactTargetSize: true,
      transparent: input.transparent,
      quality: input.quality,
      references: input.images.map((_, index) => 'reference-' + index),
      files: {
        readMedia(key) {
          const image = input.images[Number(key.slice('reference-'.length))];
          return { file: image.filePath, type: image.mimeType, bytes: image.content };
        },
      },
      mask: input.mask && { bytes: input.mask.content, type: input.mask.mimeType },
    }).catch((error): Awaited<ReturnType<typeof generateCustomImage>> => {
      if (error instanceof ImageApiArtifactError) return {};
      throw error;
    });
    return {
      bytes: result.bytes,
      artifact: result.url ? { kind: 'remote-url', url: result.url } : undefined,
    };
  }
  const { callRemoteProxyTool } = await import('../server/mcp.js');
  const dataUrls = input.images.map(
    ({ mimeType, content }) => 'data:' + mimeType + ';base64,' + content.toString('base64')
  );
  const extraImages = input.tool === 'edit_image' ? dataUrls.slice(1) : dataUrls;
  let result: RawResult;
  try {
    result = await callRemoteProxyTool({
      targetDir: store.projectRoot!,
      name: input.tool,
      manager,
      retryExpiredAuth: false,
      // The generic proxy downloads previewUrl after this hook. SVG must stage it via the pinned downloader.
      onRawResult(raw) {
        throw new RawImageResult(raw);
      },
      args: {
        prompt,
        name: item.name,
        target_size: input.targetSize,
        model: input.model,
        ...(input.aspectRatio && input.forwardAspectRatio && { aspect_ratio: input.aspectRatio }),
        ...(input.transparent !== undefined && { transparent: input.transparent }),
        ...(input.quality && { quality: input.quality }),
        ...(input.tool === 'edit_image' && { image: dataUrls[0] }),
        ...(extraImages.length && { reference_images: extraImages }),
      },
    });
  } catch (error) {
    if (!(error instanceof RawImageResult)) throw error;
    result = error.result;
  }
  const payload = resultPayload(result);
  const executionState = getRemoteProxyExecutionState(result);
  const url = payload.previewUrl ?? payload.imageUrl ?? payload.url;
  const localPath = payload.localPath;
  const imageBlock = (Array.isArray(result.content) ? result.content : []).find(
    (block) => block.type === 'image'
  );
  const bytes = payload.dataBase64 ?? payload.b64_json ?? imageBlock?.data;
  if (
    executionState ||
    payload.success === false ||
    (payload.success !== true &&
      typeof localPath !== 'string' &&
      typeof url !== 'string' &&
      typeof bytes !== 'string')
  ) {
    throw new RemoteProxyToolCallError(
      input.tool,
      executionState ?? 'unknown',
      typeof payload.error === 'string'
        ? new Error(payload.error)
        : new Error('Maker 未返回成功的图片结果。')
    );
  }
  let safeUrl: string | undefined;
  if (typeof url === 'string') {
    try {
      safeUrl = remoteImageUrl(url).href;
    } catch {
      // A malformed remote URL cannot be recovered, but the upstream success remains recorded.
    }
  }
  const artifact: ImageJobArtifactRef | undefined =
    typeof localPath === 'string' &&
    /^assets\/image\/[a-zA-Z0-9_.-]+\.(?:png|jpe?g|webp|gif)$/i.test(localPath)
      ? { kind: 'local-file', localPath, url: safeUrl }
      : safeUrl
        ? { kind: 'remote-url', url: safeUrl }
        : undefined;
  return {
    artifact,
    bytes:
      typeof bytes === 'string' &&
      bytes.length <= Math.ceil(IMAGE_RESULT_LIMIT / 3) * 4 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(bytes)
        ? Buffer.from(bytes, 'base64')
        : undefined,
  };
}

function findJob(jobs: StoredImageJob[], jobId: string): StoredImageJob {
  const job = jobs.find((entry) => entry.jobId === jobId);
  if (!job) throw new SvgStoreError('图片任务不存在。', 404, 'IMAGE_JOB_NOT_FOUND');
  return job;
}

function findItem(document: Awaited<ReturnType<SvgCanvasFiles['get']>>, itemId: string) {
  const item = document.items?.find((entry) => entry.id === itemId);
  return item?.type === 'image' ? item : undefined;
}

function ledgerFor(store: SvgCanvasFiles, canvasId: string) {
  return new ImageJobLedger(store.getCanvasDataDir(canvasId));
}

function updateJob(job: StoredImageJob, patch: Partial<StoredImageJob>) {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
}

function errorDetails(job: StoredImageJob) {
  const publicJob = publicImageJob(job);
  return { job: publicJob, receipt: imageJobReceipt(publicJob), remoteStatus: job.executionState };
}

function isMissingOrChangedSlot(error: unknown) {
  return error instanceof SvgStoreError && [404, 409].includes(error.status);
}

async function reflectFailure(store: SvgCanvasFiles, canvasId: string, job: StoredImageJob) {
  if (job.stopWaiting) return;
  try {
    await store.failImage(canvasId, job.itemId, job.error!, {
      allowLocked: true,
      attemptId: job.attemptId,
      executionState: job.executionState,
      deliveryState: job.deliveryState,
      recoverable: job.recoverable,
    });
  } catch (error) {
    if (!isMissingOrChangedSlot(error)) throw error;
  }
}

async function stageOriginal(
  store: SvgCanvasFiles,
  canvasId: string,
  ledger: ImageJobLedger,
  job: StoredImageJob,
  bytes?: Buffer
) {
  const artifact = job.artifact;
  if (artifact?.kind === 'staged-bytes') {
    bytes = ledger.readStaged(job.jobId, artifact);
    if (!artifact.stagedFile?.startsWith('.image-result-')) return bytes;
  }
  if (!bytes && artifact?.kind === 'local-file' && artifact.localPath) {
    try {
      bytes = readImageResultFile(store.resolveGeneratedProjectImage(artifact.localPath));
    } catch (error) {
      if (!artifact.url) throw error;
    }
  }
  if (!bytes && artifact?.url) bytes = await downloadSvgImage(artifact.url);
  if (!bytes) throw new Error('图片渠道没有提供可恢复的原结果。');
  const result = bytes;
  // A transient download never holds the ledger lock or blocks "stop waiting".
  await ledger.transaction((jobs, save) => {
    const current = findJob(jobs, job.jobId);
    if (
      current.artifact?.kind !== 'staged-bytes' ||
      current.artifact.stagedFile?.startsWith('.image-result-')
    ) {
      const previous = current.artifact;
      updateJob(current, { artifact: ledger.stage(current.jobId, result), recoverable: true });
      save();
      if (previous) ledger.clearSpool(previous);
    }
  });
  return result;
}

async function deliverOriginal(
  store: SvgCanvasFiles,
  canvasId: string,
  ledger: ImageJobLedger,
  jobId: string,
  bytes: Buffer,
  recovering: boolean,
  expectedRevision?: number
) {
  return ledger.transaction(async (jobs, save) => {
    const job = findJob(jobs, jobId);
    const document = await store.get(canvasId, { refreshSvgMeta: false });
    const original = findItem(document, job.itemId);
    // If an earlier delivery committed the canvas before the ledger write failed, reconcile it.
    const delivered = document.items?.find(
      (item): item is SvgImageItem =>
        item.type === 'image' &&
        item.status === 'ready' &&
        item.generation?.jobId === jobId &&
        (job.deliveryState === 'delivered' || item.assetHash === job.artifact?.sha256)
    );
    if (delivered) {
      updateJob(job, {
        itemId: delivered.id,
        attemptId: delivered.generation?.attemptId ?? job.attemptId,
        deliveryState: 'delivered',
        recoverable: false,
        stopWaiting: undefined,
        error: undefined,
        errorCode: undefined,
      });
      save();
      return { document, item: delivered, ...errorDetails(job) };
    }
    if (!recovering && job.stopWaiting) {
      updateJob(job, {
        deliveryState: 'failed',
        recoverable: !!job.artifact,
        error: '已停止本地等待，可以取回原结果。',
        errorCode: 'IMAGE_WAIT_STOPPED',
      });
      save();
      return { document, item: original, ...errorDetails(job) };
    }
    // A deliberate recovery may recreate only a missing original slot.
    if (!original && !recovering)
      throw new SvgStoreError('原图片卡已移除，可以取回原结果。', 404, 'IMAGE_SLOT_UNAVAILABLE');
    const result = await store.pushImage(canvasId, {
      itemId: original?.id,
      attemptId: original ? job.attemptId : undefined,
      allowLocked: true,
      dataBase64: bytes.toString('base64'),
      recoverStopped: recovering,
      mimeType: job.artifact?.mimeType,
      expectedRevision,
      jobId: job.jobId,
      requestId: job.requestId,
      generation: {
        ...job,
        refs: job.references,
        artifact: undefined,
        error: undefined,
        stopWaiting: undefined,
      },
      executionState: 'succeeded',
      deliveryState: 'delivered',
    });
    updateJob(job, {
      itemId: result.item.id,
      attemptId: result.item.generation?.attemptId ?? job.attemptId,
      deliveryState: 'delivered',
      recoverable: false,
      stopWaiting: undefined,
      error: undefined,
      errorCode: undefined,
    });
    save();
    return { ...result, ...errorDetails(job) };
  });
}

function providerFailure(error: unknown): Partial<StoredImageJob> {
  const knownFailure =
    (error instanceof RemoteProxyToolCallError && error.executionState === 'not_executed') ||
    (error instanceof ImageApiResponseError && error.status < 500 && error.status !== 408);
  const detail =
    error instanceof ImageApiResponseError
      ? error.message
      : error instanceof RemoteProxyToolCallError
        ? String(
            sanitizeRemoteDiagnosticValue(
              error.originalError instanceof Error ? error.originalError.message : ''
            )
          )
            .replace(/https?:\/\/[^\s"'<>]+/gi, '[图片渠道地址]')
            .slice(0, 300)
        : '';
  return knownFailure
    ? {
        executionState: 'failed',
        deliveryState: 'failed',
        errorCode: 'IMAGE_PROVIDER_FAILED',
        error: detail || '图片请求未完成，请核对渠道参数与权限。',
      }
    : {
        executionState: 'unknown',
        deliveryState: 'failed',
        errorCode: 'IMAGE_RESULT_UNKNOWN',
        error: '渠道结果未知。请核实原请求，避免重复扣费。' + (detail ? ' ' + detail : ''),
      };
}

let executing = 0;
const waiters: Array<() => void> = [];
async function runWithCapacity(task: () => Promise<void>) {
  if (executing < 2) executing++;
  else await new Promise<void>((resolve) => waiters.push(resolve));
  try {
    await task();
  } finally {
    const next = waiters.shift();
    if (next) next();
    else executing--;
  }
}

async function execution(
  store: SvgCanvasFiles,
  canvasId: string,
  ledger: ImageJobLedger,
  jobId: string,
  input: PreparedImage,
  item: SvgImageItem,
  manager?: MakerRemoteProxyManager
) {
  const running = await ledger.transaction((jobs, save) => {
    const job = findJob(jobs, jobId);
    if (job.executionState !== 'queued' || job.stopWaiting) return false;
    updateJob(job, { executionState: 'running' });
    save();
    return true;
  });
  if (!running) return;
  let output: ProviderResult;
  try {
    output = await invokeProvider(input, store, item, manager);
  } catch (error) {
    const job = await ledger.transaction((jobs, save) => {
      const current = findJob(jobs, jobId);
      updateJob(current, providerFailure(error));
      save();
      return current;
    });
    await reflectFailure(store, canvasId, job);
    return;
  }
  const job = await ledger.transaction((jobs, save) => {
    const current = findJob(jobs, jobId);
    let artifact = output.artifact;
    if (output.bytes) {
      try {
        artifact = ledger.stage(current.jobId, output.bytes);
      } catch {
        // Keep a durable result locator if the provider also supplied one.
        artifact ??= ledger.spool(current.jobId, output.bytes);
      }
    }
    updateJob(current, { executionState: 'succeeded', artifact, recoverable: !!artifact });
    save();
    return current;
  });
  try {
    const bytes = await stageOriginal(store, canvasId, ledger, job, output.bytes);
    await deliverOriginal(store, canvasId, ledger, jobId, bytes, false);
  } catch {
    await recordDeliveryFailure(store, canvasId, ledger, jobId);
  }
}

async function recordDeliveryFailure(
  store: SvgCanvasFiles,
  canvasId: string,
  ledger: ImageJobLedger,
  jobId: string
) {
  const job = await ledger.transaction((jobs, save) => {
    const current = findJob(jobs, jobId);
    if (current.deliveryState !== 'delivered') {
      updateJob(current, {
        deliveryState: 'failed',
        recoverable: !!current.artifact,
        errorCode: 'IMAGE_DELIVERY_FAILED',
        error: current.artifact
          ? '图片已生成，但本地落盘未完成。请取回原结果。'
          : '渠道报告已生成，请向渠道核实并获取原结果。',
      });
      save();
    }
    return current;
  });
  if (job.deliveryState !== 'delivered') await reflectFailure(store, canvasId, job);
  return job;
}

function matchedRequest(jobs: StoredImageJob[], requestId: string) {
  const initial = jobs.find(
    (job) =>
      job.requestId === requestId || (job.batchIndex === 0 && job.requestId === requestId + ':0')
  );
  if (!initial) return [];
  return initial.batchId
    ? jobs
        .filter((job) => job.batchId === initial.batchId)
        .sort((a, b) => a.batchIndex! - b.batchIndex!)
    : [initial];
}

async function readSubmission(
  store: SvgCanvasFiles,
  canvasId: string,
  records: StoredImageJob[],
  deduplicated: boolean,
  runningResponse = false,
  reserved?: { document: Awaited<ReturnType<SvgCanvasFiles['get']>>; items: SvgImageItem[] }
) {
  const document = reserved?.document ?? (await store.get(canvasId, { refreshSvgMeta: false }));
  const jobs = records.map(publicImageJob);
  const items = reserved?.items ?? jobs.flatMap((job) => findItem(document, job.itemId) ?? []);
  const receipts = jobs.map((job) => imageJobReceipt(job, deduplicated));
  if (runningResponse)
    for (const receipt of receipts)
      if (receipt.executionState === 'queued' || receipt.executionState === 'running')
        receipt.remoteStatus = 'running';
  const [job] = jobs;
  const [receipt] = receipts;
  return {
    document,
    item: findItem(document, job.itemId),
    job,
    receipt,
    remoteStatus: receipt.remoteStatus,
    ...(job.batchId && { batchId: job.batchId, items, jobs, receipts }),
  };
}

export async function generateSvgCanvasImage(
  store: SvgCanvasFiles,
  canvasId: string,
  body: Record<string, unknown>,
  manager?: MakerRemoteProxyManager,
  trackOperation?: TrackOperation
) {
  if (body.confirmed !== true)
    throw new SvgStoreError('请先确认图片生成可能产生扣费。', 400, 'CONFIRMATION_REQUIRED');
  const requestId = body.requestId ?? randomUUID();
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_.-]{1,126}(?::[0-3])?$/.test(requestId))
    invalid('图片请求 ID 无效。');
  const ledger = ledgerFor(store, canvasId);
  const existing = matchedRequest(ledger.list(), requestId);
  const background = body.async === true;
  if (existing.length) return readSubmission(store, canvasId, existing, true, background);
  if (requestId.includes(':')) invalid('派生图片请求 ID 必须属于已有批次。');
  const count = body.count ?? 1;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 4)
    invalid('图片张数必须是 1 到 4 的整数。');
  const input = await prepareImage(store, canvasId, body, manager, count);
  const reservation = await ledger.transaction(async (jobs, save) => {
    const existing = matchedRequest(jobs, requestId);
    if (existing.length) return { records: existing };
    const items: SvgImageItem[] = [];
    const records: StoredImageJob[] = [];
    let document = await store.get(canvasId, { refreshSvgMeta: false });
    const canonicalId = document.id;
    const batchId = count > 1 ? randomUUID() : undefined;
    const now = new Date().toISOString();
    try {
      for (let index = 0; index < count; index++) {
        const jobId = randomUUID();
        const id = batchId ? requestId + ':' + index : requestId;
        const batch = batchId ? { batchId, batchIndex: index, batchSize: count } : {};
        const refs = input.references.map(({ snapshot }) => snapshot);
        const meta = {
          jobId,
          requestId: id,
          ...batch,
          refs,
          provider: input.provider,
          providerFingerprint: input.providerFingerprint,
          operation: input.operation,
          model: input.model,
          prompt: input.prompt,
          negativePrompt: input.negativePrompt,
          aspectRatio: input.aspectRatio,
          quality: input.quality,
          targetSize: input.targetSize,
          transparent: input.transparent,
          regionMask: input.regionMask,
          outpaint: input.outpaint,
          executionState: 'queued' as const,
          deliveryState: 'pending' as const,
          recoverable: false,
        };
        const reserved = await store.reserveImage(canvasId, {
          ...input.placement,
          ...meta,
          ...(index > 0 && { expectedRevision: undefined, x: undefined, y: undefined }),
          linkRefs: body.linkRefs === true,
          linkFrom:
            input.placement.linkFrom ??
            (input.operation !== 'generate' && input.referenceItemIds[0] && body.linkRefs !== false
              ? { fromId: input.referenceItemIds[0] }
              : undefined),
        });
        document = reserved.document;
        items.push(reserved.item);
        const { refs: snapshots, ...fields } = meta;
        const job: StoredImageJob = {
          ...fields,
          canvasId: canonicalId,
          itemId: reserved.item.id,
          attemptId: reserved.item.generation!.attemptId!,
          references: snapshots,
          createdAt: now,
          updatedAt: now,
        };
        ledger.startTracking(job);
        records.push(job);
      }
      jobs.push(...records);
      save();
      return { records, reserved: { document, items } };
    } catch (error) {
      await Promise.allSettled(
        records.map(async (job) => {
          ledger.endTracking(job);
          await store.cancelImage(canvasId, job.itemId, {
            allowLocked: true,
            preserveSlot: true,
            attemptId: job.attemptId,
          });
        })
      );
      throw error;
    }
  });
  if (!reservation.reserved)
    return readSubmission(store, canvasId, reservation.records, true, background);
  const { records } = reservation;
  const { reserved } = reservation;
  const complete = Promise.allSettled(
    records.map((job, index) =>
      runWithCapacity(() =>
        execution(store, canvasId, ledger, job.jobId, input, reserved.items[index], manager)
      ).finally(() => ledger.endTracking(job))
    )
  ).then((results) => {
    const failed = results.find((result) => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
  });
  const tracked = trackOperation ? trackOperation(complete) : complete;
  if (background) {
    void tracked.catch(() => {
      // On the next read an interrupted in-flight job becomes unknown, unless staged bytes prove success.
    });
    return readSubmission(store, canvasId, records, false, true, reserved);
  }
  await tracked;
  const settled = ledger.list();
  return readSubmission(
    store,
    canvasId,
    records.map(({ jobId }) => findJob(settled, jobId)),
    false
  );
}

export function listSvgCanvasImageJobs(
  store: SvgCanvasFiles,
  canvasId: string,
  filters: { itemId?: string | null; batchId?: string | null; requestId?: string | null } = {}
): ImageJobRecord[] {
  const jobs = ledgerFor(store, canvasId).list();
  const selection = filters.requestId ? matchedRequest(jobs, filters.requestId) : jobs;
  return selection
    .filter(
      (job) =>
        (!filters.itemId || job.itemId === filters.itemId) &&
        (!filters.batchId || job.batchId === filters.batchId)
    )
    .map(publicImageJob);
}

export async function getSvgCanvasImageJob(store: SvgCanvasFiles, canvasId: string, jobId: string) {
  const job = findJob(ledgerFor(store, canvasId).list(), jobId);
  const canvas = await store.get(canvasId, { refreshSvgMeta: false });
  return { canvas, ...errorDetails(job) };
}

export async function stopSvgCanvasImageJob(
  store: SvgCanvasFiles,
  canvasId: string,
  jobId: string,
  options: { attemptId?: string; expectedRevision?: number } = {}
) {
  const ledger = ledgerFor(store, canvasId);
  return ledger.transaction(async (jobs, save) => {
    const job = findJob(jobs, jobId);
    const canvas = await store.get(canvasId, { refreshSvgMeta: false });
    const item = findItem(canvas, job.itemId);
    if (options.attemptId && options.attemptId !== job.attemptId)
      throw new SvgStoreError('图片卡槽属于其他生成任务。', 409, 'IMAGE_ATTEMPT_CONFLICT');
    if (job.stopWaiting || job.deliveryState === 'delivered')
      return { canvas, item, ...errorDetails(job) };
    // Persist local intent even if the original slot was deleted.
    if (item && item.generation?.jobId === jobId) {
      const result = await store.cancelImage(canvasId, job.itemId, {
        ...options,
        allowLocked: true,
        preserveSlot: true,
        attemptId: job.attemptId,
      });
      applyStop();
      return { canvas: result.document, item: result.item, ...errorDetails(job) };
    }
    applyStop();
    return { canvas, item, ...errorDetails(job) };

    function applyStop() {
      updateJob(job, {
        stopWaiting: true,
        ...(job.executionState === 'queued' && {
          executionState: 'stopped',
          deliveryState: 'failed',
        }),
      });
      save();
    }
  });
}

export async function recoverSvgCanvasImageJob(
  store: SvgCanvasFiles,
  canvasId: string,
  jobId: string,
  expectedRevision?: number
) {
  const ledger = ledgerFor(store, canvasId);
  const job = findJob(ledger.list(), jobId);
  if (job.executionState === 'unknown')
    throw new SvgStoreError('渠道结果未知。请先核实原请求。', 409, 'IMAGE_RESULT_UNKNOWN', {
      ...errorDetails(job),
      automaticRetry: false,
    });
  if (job.executionState !== 'succeeded' || !job.artifact)
    throw new SvgStoreError(
      '该任务暂时没有可恢复的图片结果。',
      409,
      'IMAGE_RESULT_UNAVAILABLE',
      errorDetails(job)
    );
  try {
    const bytes = await stageOriginal(store, canvasId, ledger, job);
    const { document, ...result } = await deliverOriginal(
      store,
      canvasId,
      ledger,
      jobId,
      bytes,
      true,
      expectedRevision
    );
    return { canvas: document, ...result };
  } catch (error) {
    const current = await recordDeliveryFailure(store, canvasId, ledger, jobId);
    if (error instanceof SvgStoreError)
      throw new SvgStoreError(error.message, error.status, error.code, {
        ...error.details,
        ...errorDetails(current),
      });
    throw new SvgStoreError(
      '原图片暂时无法重新交付。',
      409,
      'IMAGE_RECOVERY_FAILED',
      errorDetails(current)
    );
  }
}
