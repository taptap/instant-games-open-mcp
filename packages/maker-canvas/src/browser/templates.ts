import type { CanvasWorkflowTemplate, CanvasTemplateCoverAnimation } from '../contracts.js';
export type {
  CanvasWorkflowTemplate,
  CanvasTemplateCoverAnimation,
  CanvasTemplateSummary,
  CanvasTemplatePage,
} from '../contracts.js';
import type { CanvasDocument, CanvasNode } from '../contracts.js';
import { builtinPresetDescriptions } from '../features/presetDescriptions.js';
import { templatePresentation } from '../features/templatePresentation.js';
import { resetImageFeatureCopy } from '../features/imageFeatures.js';
import { canvasNodeVersion } from '../core/dependencies.js';
import { validateCanvasPlatforms, type CanvasPlatform } from '../contracts/platform.js';

export type { CanvasTemplateStore } from '../browser/store.js';

export function templateCoverNode(
  template: CanvasWorkflowTemplate,
  slot = 0
): CanvasNode | undefined {
  if (!Number.isInteger(slot) || slot < 0 || slot > 4) return;
  const previews = template.builtin ? templatePresentation(template.id).previews : undefined;
  if (previews) {
    const preview = previews[slot];
    return preview?.index !== undefined
      ? template.nodes.filter((node) => node.type === (preview.type || 'image'))[preview.index]
      : undefined;
  }
  if (slot !== 0) return;
  // An explicit choice wins when that card still holds something a cover can show.
  const chosen = template.nodes.find((node) => node.id === template.coverNodeId);
  if (
    chosen?.assetPath &&
    (chosen.type === 'image' ||
      (['animation', 'sequence'].includes(chosen.type) && chosen.frameSetInfo?.frames.length))
  )
    return chosen;
  const results = template.nodes
    .filter((node) => node.assetPath && node.frameSetInfo?.frames.length)
    .sort((left, right) => left.x - right.x || left.y - right.y || left.id.localeCompare(right.id));
  const animation =
    results.find((node) => node.type === 'animation') ||
    results.find((node) => node.type === 'sequence');
  if (animation) return animation;
  const images = template.nodes
    .filter((node) => node.type === 'image' && node.assetPath)
    .sort((left, right) => left.x - right.x || left.y - right.y || left.id.localeCompare(right.id));
  // Show what the workflow produces: the largest saved image that no later image is made from.
  const made = images.filter((node) => template.edges.some((edge) => edge.to === node.id));
  const final = made.filter(
    (node) =>
      !template.edges.some(
        (edge) => edge.from === node.id && made.some((next) => next.id === edge.to)
      )
  );
  return (
    (final.length ? final : made).reduce<CanvasNode | undefined>(
      (best, node) => (best && best.width * best.height >= node.width * node.height ? best : node),
      undefined
    ) || images[0]
  );
}

export function templateCoverSource(
  template: CanvasWorkflowTemplate,
  slot = 0
): string | undefined {
  const cover = template.builtin && templatePresentation(template.id).previews?.[slot]?.assetPath;
  if (cover) return cover;
  if (slot === 0 && template.coverAssetPath) return template.coverAssetPath;
  return templateCoverNode(template, slot)?.assetPath;
}

export function templateCoverFrame(frame: { width: number; height: number }, index: number) {
  const ratio = Math.min(128 / frame.width, 128 / frame.height);
  const width = frame.width * ratio;
  const height = frame.height * ratio;
  // Keep the cached square atlas cells, but sample only their original image area.
  return {
    x: (index % 8) * 128 + (128 - width) / 2,
    y: Math.floor(index / 8) * 128 + (128 - height) / 2,
    width,
    height,
  };
}

export function templateCoverAnimation(
  template: CanvasWorkflowTemplate,
  compact = false,
  slot = 0
): CanvasTemplateCoverAnimation | undefined {
  const info = templateCoverNode(template, slot)?.frameSetInfo;
  if (!info?.frames.length) return;
  let durationMs = 0;
  const ends = info.frames.map((frame) => (durationMs += frame.duration ?? 1000 / info.fps));
  // Sample elapsed time, not frame indices: deduplicated frames may have long holds.
  const count = Math.min(
    128,
    info.frames.length,
    Math.max(1, Math.floor((durationMs * 12) / 1000))
  );
  let sourceIndex = 0;
  return {
    fps: (1000 * count) / durationMs,
    ...(info.autoPlay ? { pixelated: true } : {}),
    frames: Array.from({ length: count }, (_, index) => {
      const at = (index * durationMs) / count;
      while (sourceIndex < ends.length - 1 && at >= ends[sourceIndex]) sourceIndex++;
      const frame = info.frames[index === count - 1 && count > 1 ? ends.length - 1 : sourceIndex];
      if (compact) return templateCoverFrame(frame, index);
      return { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
    }),
  };
}

export function isBuiltinCanvasTemplate(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(builtinPresetDescriptions, id);
}

export function createCanvasTemplateModel(createId: () => string = () => crypto.randomUUID()) {
  function members(document: CanvasDocument, ids: string[]): CanvasNode[] {
    const selected = new Set(ids);
    return document.nodes.filter(
      (node) =>
        node.type !== 'section' &&
        (selected.has(node.id) || Boolean(node.sectionId && selected.has(node.sectionId)))
    );
  }
  function snapshot(document: CanvasDocument, ids: string[], name: string): CanvasWorkflowTemplate {
    const nodes: CanvasNode[] = JSON.parse(JSON.stringify(members(document, ids)));
    if (nodes.some((node) => node.uiSplitRole)) throw new Error('切分结果卡不能独立存入模板。');
    if (nodes.length < 2) throw new Error('请至少选择两张卡片。');
    const selected = new Set(nodes.map((node) => node.id));
    const edges = document.edges.filter((edge) => selected.has(edge.from) && selected.has(edge.to));
    if (!edges.length) throw new Error('请选择至少有一条内部连线的卡片。');
    const left = Math.min(...nodes.map((node) => node.x));
    const top = Math.min(...nodes.map((node) => node.y));
    for (const node of nodes) {
      node.x -= left;
      node.y -= top;
      delete node.sectionId;
      delete node.templateId;
      delete node.templateRevision;
      delete node.templateSkills;
      delete node.templateCliOnly;
      delete node.templatePending;
      delete node.workDurationMs;
      delete node.workStartedAt;
      delete node.workTimingOpen;
      delete node.workflowState;
      delete node.workflowLayoutOrigin;
      resetImageFeatureCopy(node, false);
      if (node.uiRecognitionSourceId && !selected.has(node.uiRecognitionSourceId))
        delete node.uiRecognitionSourceId;
      if (node.sourceVideoId && !selected.has(node.sourceVideoId))
        throw new Error('抽帧卡依赖选区外的视频，请一起选中后保存。');
      if (node.sourceSnapshot && !selected.has(node.sourceSnapshot.nodeId))
        delete node.sourceSnapshot;
      if (node.sourceSnapshots)
        node.sourceSnapshots = node.sourceSnapshots.filter((snapshot) =>
          selected.has(snapshot.nodeId)
        );
      if (
        node.generationDraft?.sourceImageId &&
        !selected.has(node.generationDraft.sourceImageId)
      ) {
        throw new Error('图片草稿依赖选区外的参考卡，请一起选中后保存。');
      }
      if (node.generationDraft?.sourceImageIds) {
        if (node.generationDraft.sourceImageIds.some((id) => !selected.has(id)))
          throw new Error('图片草稿依赖选区外的参考卡，请一起选中后保存。');
      }
      if (node.generation) {
        delete node.generation.taskId;
        delete node.generation.attemptId;
        if (node.generation.sourceImageId && !selected.has(node.generation.sourceImageId))
          delete node.generation.sourceImageId;
        if (node.generation.sourceImageIds)
          node.generation.sourceImageIds = node.generation.sourceImageIds.filter((id) =>
            selected.has(id)
          );
      }
    }
    for (const node of nodes) {
      for (const snapshot of [
        ...(node.sourceSnapshots || []),
        ...(node.sourceSnapshot ? [node.sourceSnapshot] : []),
      ]) {
        const source = document.nodes.find((item) => item.id === snapshot.nodeId);
        const copy = nodes.find((item) => item.id === snapshot.nodeId);
        if (source && copy && snapshot.version === canvasNodeVersion(source))
          snapshot.version = canvasNodeVersion(copy)!;
      }
    }
    const sectionIds = new Set(members(document, ids).map((node) => node.sectionId));
    const scopes = document.nodes
      .filter((node) => node.type === 'section' && sectionIds.has(node.id))
      .map((node) => node.templatePlatforms)
      .filter((scope): scope is CanvasPlatform[] => scope !== undefined);
    scopes.forEach(validateCanvasPlatforms);
    const platforms = scopes.length
      ? (['local', 'web'] as CanvasPlatform[]).filter((platform) =>
          scopes.every((scope) => scope.includes(platform))
        )
      : undefined;
    validateCanvasPlatforms(platforms);
    const skills = [
      ...new Set(
        document.nodes
          .filter((node) => node.type === 'section' && sectionIds.has(node.id))
          .flatMap((node) => node.templateSkills || [])
      ),
    ];
    return {
      id: createId(),
      name: name.trim(),
      ...(platforms ? { platforms } : {}),
      ...(skills.length ? { skills } : {}),
      ...(document.nodes.some(
        (node) =>
          node.type === 'section' &&
          sectionIds.has(node.id) &&
          (node.templateCliOnly || node.templateId === '7e1cb6ad-732f-4dc3-a951-000000000015')
      )
        ? { cliOnly: true }
        : {}),
      revision: 0,
      nodes,
      edges: JSON.parse(JSON.stringify(edges)),
    };
  }
  function group(nodes: CanvasNode[], name: string): CanvasNode {
    const left = Math.min(...nodes.map((node) => node.x)) - 28;
    const top = Math.min(...nodes.map((node) => node.y)) - 56;
    return {
      id: createId(),
      type: 'section',
      title: name,
      x: left,
      y: top,
      width: Math.max(240, Math.max(...nodes.map((node) => node.x + node.width)) + 28 - left),
      height: Math.max(160, Math.max(...nodes.map((node) => node.y + node.height)) + 28 - top),
    };
  }
  function instantiate(template: CanvasWorkflowTemplate, position: { x: number; y: number }) {
    const nodes: CanvasNode[] = JSON.parse(JSON.stringify(template.nodes));
    // Chaptered examples, the furniture demo, and 2.5D showcase templates ship ready-to-use results.
    // TODO(web): Templates 028/029/030 currently require local CLI/Python skills (platforms: ['local']);
    // enable on Web once Web hosts equivalent sprite-stacking and HD-2D asset pipelines.
    const sampleReadyBuiltinIds = new Set([
      '7e1cb6ad-732f-4dc3-a951-000000000016',
      '7e1cb6ad-732f-4dc3-a951-000000000028',
      '7e1cb6ad-732f-4dc3-a951-000000000029',
      '7e1cb6ad-732f-4dc3-a951-000000000030',
    ]);
    const reuseSampleAssets =
      Boolean(template.previewChapters?.length) ||
      (Boolean(template.builtin) && sampleReadyBuiltinIds.has(template.id));
    const modelWorkflow = nodes.some((node) => node.type === 'model-views');
    const privateSources = template.builtin
      ? new Set<string>()
      : new Set(
          nodes
            .filter(
              (node) =>
                node.type === 'voice' ||
                node.audioInfo?.auditionForVoiceId ||
                node.audioInfo?.auditionState
            )
            .map((node) => node.assetPath)
            .filter(Boolean)
        );
    for (const node of nodes) {
      if (node.assetPath && privateSources.has(node.assetPath)) {
        delete node.assetPath;
        delete node.assetVersion;
      }
      if (node.type === 'voice') {
        if (!template.builtin) {
          delete node.voiceInfo;
        } else if (node.voiceInfo) {
          delete node.voiceInfo.fileId;
          delete node.voiceInfo.characterId;
          delete node.voiceInfo.voiceRevision;
        }
      }
      if (node.audioInfo) {
        const info = node.audioInfo;
        delete info.characterId;
        delete info.voiceRevision;
        delete info.generatedSnapshot;
        delete info.receiptId;
        delete info.audioJobId;
        delete info.pendingOperation;
        delete info.referenceImage;
        delete info.vocals;
        delete info.targetDuration;
        delete info.loopable;
        delete info.credits;
        if (!template.builtin) {
          delete info.characterName;
          delete info.auditionForVoiceId;
          delete info.auditionState;
          delete info.auditionSlot;
          delete info.auditionDescription;
        }
      }
    }
    const ids = new Map(nodes.map((node) => [node.id, createId()]));
    for (const node of nodes) {
      node.id = ids.get(node.id)!;
      delete node.workDurationMs;
      delete node.workStartedAt;
      delete node.workTimingOpen;
      delete node.workflowState;
      delete node.workflowLayoutOrigin;
      if (node.uiRecognitionSourceId)
        node.uiRecognitionSourceId = ids.get(node.uiRecognitionSourceId);
      resetImageFeatureCopy(node, true);
      if (node.uiAtlasGroup) delete node.uiAtlasPlan;
      node.x += position.x;
      node.y += position.y;
      if (node.sourceVideoId) node.sourceVideoId = ids.get(node.sourceVideoId);
      if (node.audioInfo?.sourceAudioId) {
        const mapped = ids.get(node.audioInfo.sourceAudioId);
        if (mapped) node.audioInfo.sourceAudioId = mapped;
        else delete node.audioInfo.sourceAudioId;
      }
      if (node.audioInfo?.auditionForVoiceId) {
        const mapped = ids.get(node.audioInfo.auditionForVoiceId);
        if (mapped) node.audioInfo.auditionForVoiceId = mapped;
        else delete node.audioInfo.auditionForVoiceId;
      }
      if (node.sourceSnapshot) node.sourceSnapshot.nodeId = ids.get(node.sourceSnapshot.nodeId)!;
      for (const snapshot of node.sourceSnapshots || [])
        snapshot.nodeId = ids.get(snapshot.nodeId)!;
      if (node.generationDraft?.sourceImageId)
        node.generationDraft.sourceImageId = ids.get(node.generationDraft.sourceImageId);
      if (node.generationDraft?.sourceImageIds)
        node.generationDraft.sourceImageIds = node.generationDraft.sourceImageIds.map(
          (id) => ids.get(id)!
        );
      if (node.generation?.sourceImageId)
        node.generation.sourceImageId = ids.get(node.generation.sourceImageId);
      if (node.generation?.sourceImageIds)
        node.generation.sourceImageIds = node.generation.sourceImageIds.map((id) => ids.get(id)!);
      if (
        !['model', 'model-views', 'resource-bundle', 'mark', 'audio', 'voice'].includes(
          node.type
        ) &&
        !(
          node.type === 'note' &&
          template.edges.some(
            (edge) =>
              edge.kind === 'audio-sync' &&
              (ids.get(edge.from) === node.id || ids.get(edge.to) === node.id)
          )
        ) &&
        !(reuseSampleAssets && node.assetPath) &&
        template.edges.some((edge) => edge.kind !== 'workflow-step' && ids.get(edge.to) === node.id)
      )
        node.templatePending = true;
      if (modelWorkflow && node.type === 'image' && !node.assetPath) node.templatePending = true;
    }
    const section = group(nodes, template.name);
    section.templateId = template.id;
    section.templateRevision = template.revision;
    if (template.cliOnly) section.templateCliOnly = true;
    if (template.platforms) section.templatePlatforms = [...template.platforms];
    if (template.skills?.length) section.templateSkills = [...template.skills];
    nodes.forEach((node) => {
      node.sectionId = section.id;
    });
    const edges = template.edges.map((edge) => ({
      ...edge,
      id: createId(),
      from: ids.get(edge.from)!,
      to: ids.get(edge.to)!,
    }));
    for (const node of nodes) {
      if (!node.uiRecognition || node.uiRecognition.inputRole === 'design') continue;
      const inputs = edges.filter((edge) => edge.to === node.id && edge.kind === 'image-variant');
      if (inputs.length !== 1) continue;
      const design = nodes.find(
        (candidate) => candidate.id === inputs[0].from && candidate.type === 'image'
      );
      if (design && !design.uiRecognition)
        design.uiRecognition = { enabled: false, inputRole: 'design', results: [] };
    }
    return { nodes: [section, ...nodes], edges, section };
  }
  function updateMembership(document: CanvasDocument, movedIds: string[]): void {
    const moved = new Set(movedIds);
    const sections = document.nodes.filter((node) => node.type === 'section');
    for (const node of document.nodes) {
      if (
        node.type === 'section' ||
        node.uiSplitRole ||
        !moved.has(node.id) ||
        (node.sectionId && moved.has(node.sectionId))
      )
        continue;
      const section = sections.find(
        (group) =>
          !moved.has(group.id) &&
          node.x >= group.x &&
          node.y >= group.y + 28 &&
          node.x + node.width <= group.x + group.width &&
          node.y + node.height <= group.y + group.height
      );
      if (section) node.sectionId = section.id;
      else {
        delete node.sectionId;
        delete node.templatePending;
      }
    }
  }
  return { members, snapshot, group, instantiate, updateMembership };
}
