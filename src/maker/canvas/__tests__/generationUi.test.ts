import { imageModelsFixture } from '../__fixtures__/imageModels.js';
import { createCanvasGenerationUi } from '../generationUi.js';
import {
  createCanvasGenerationUiWithHost,
  gptCutoutPrompt,
} from '../../../../packages/maker-canvas/src/browser/generationUi.js';
import { cutoutTargetVersion } from '../../../../packages/maker-canvas/src/features/localImageResult.js';
import { snapshotCanvasSource } from '../dependencies.js';
import { canvasNeedsProcessing } from '../templateWorkflow.js';
import { configureMergeIcons, mergeIconNeedsGeneration, mergeIconPrompt } from '../mergeIcons.js';
import { createCanvasGroupQueue } from '../groupQueue.js';
import { MakerCanvasFiles } from '../files.js';
import { createId } from '../model.js';
import * as uiCutout from '../uiCutout.js';
import { canvasPresets } from '../presets.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('UI atlas transparency preparation saves an existing image through the real document validator', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-cutout-save-'));
  const color = jest.spyOn(uiCutout, 'detectUiCutoutColor').mockResolvedValue('#00FF00');
  try {
    const files = new MakerCanvasFiles(root);
    const document = await files.create(undefined, 'starter');
    const [source, target] = document.nodes;
    const sectionId = createId();
    const assetsId = createId();
    Object.assign(target, {
      type: 'image',
      assetPath: source.assetPath,
      sectionId,
      templatePending: true,
      uiAtlasGroup: 'controls',
      uiBaselineGrid: { columns: 3, rows: 3, marginX: 0, marginY: 0, gapX: 0, gapY: 0 },
      generation: {
        prompt: 'UI atlas: only buttons in a 3 by 3 grid',
        operation: 'variant',
        sourceImageId: source.id,
        sourceImageIds: [source.id],
      },
    });
    document.nodes = [
      source,
      target,
      {
        id: sectionId,
        type: 'section',
        title: 'UI',
        x: 0,
        y: 0,
        width: 900,
        height: 600,
        templateId: '7e1cb6ad-732f-4dc3-a951-000000000013',
      },
      {
        id: assetsId,
        type: 'image-assets',
        title: 'assets',
        x: 600,
        y: 0,
        width: 300,
        height: 300,
        sectionId,
      },
    ];
    document.edges = [
      { id: createId(), from: source.id, to: target.id, kind: 'image-variant' },
      { id: createId(), from: target.id, to: assetsId, kind: 'image-assets' },
    ];
    const { options } = fixture();
    options.getDocument.mockImplementation(() => document);
    options.store.listGeneration.mockResolvedValue([]);
    options.flush.mockImplementation(async () => {
      const saved = await files.save(document.id, document, document.revision);
      document.revision = saved.revision;
      return true;
    });
    options.store.generateImage.mockResolvedValue({
      id: createId(),
      kind: 'image',
      status: 'failed',
      error: 'fixture failure',
    });
    await createCanvasGenerationUi(options).runTemplateImage(target.id);
    expect(options.setError.mock.calls).toEqual([['fixture failure', 'error']]);
    expect(options.store.generateImage).toHaveBeenCalledTimes(1);
    expect(options.store.generateImage.mock.calls[0][1].prompt).toContain(
      'only buttons in a 3 by 3 grid'
    );
    expect(options.store.generateImage.mock.calls[0][1].prompt).not.toContain('按槽位清单');
    expect(target.generationDraft).toBeUndefined();
    expect(
      (await files.load(document.id)).nodes.find((node) => node.id === target.id)?.generation
        ?.prompt
    ).toContain('真实 Alpha 通道');
    expect(options.store.generateImage.mock.calls[0][1].cutoutColor).toBe('transparent');
    expect(color).not.toHaveBeenCalled();
  } finally {
    color.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a hanging image releases the serial queue, preserves its dependent branch and recovers without repayment', async () => {
  jest.useFakeTimers();
  try {
    const { document, options } = fixture();
    delete document.templateFlow;
    const target = document.nodes[1];
    Object.assign(target, {
      type: 'image',
      assetPath: 'old.png',
      sectionId: 'group',
      templatePending: true,
      referenceInput: { includeSelf: false },
      generation: { prompt: 'atlas' },
    });
    document.edges[0].kind = 'image-variant';
    document.nodes.push(
      { id: 'group', type: 'section', templateId: 'template' },
      { ...target, id: 'other', generation: { prompt: 'other' } },
      { id: 'assets', type: 'image-assets', sectionId: 'group', templatePending: true }
    );
    document.edges.push(
      { id: 'ha', from: 'head', to: 'other', kind: 'image-variant' },
      { id: 'ta', from: target.id, to: 'assets', kind: 'image-assets' }
    );
    options.store.listGeneration.mockResolvedValue([]);
    let late!: (value: any) => void;
    let original: any;
    const submitted: string[] = [];
    options.store.generateImage.mockImplementation(async (canvasId, input) => {
      submitted.push(input.targetNodeId);
      const result = {
        ...input,
        canvasId,
        id: input.targetNodeId + '-attempt',
        kind: 'image',
        createdAt: new Date().toISOString(),
        targetAssetPath: 'old.png',
        status: 'succeeded',
        resultAssetPath: input.targetNodeId + '.png',
        sourceSnapshots: [snapshotCanvasSource(document.nodes[0])],
      };
      if (input.targetNodeId === target.id) {
        original = result;
        return new Promise((resolve) => {
          late = resolve;
        });
      }
      return result;
    });
    const ui = createCanvasGenerationUi(options);
    const queue = createCanvasGroupQueue({
      getDocument: () => document,
      needs: (id) => Boolean(document.nodes.find((n: any) => n.id === id)?.templatePending),
      problem: ui.queueBlockReason,
      busy: () => ui.isBusy,
      run: ui.runTemplateImage,
      confirm: () => true,
      error: options.setError,
      changed: () => {},
    });
    queue.start('group');
    await jest.advanceTimersByTimeAsync(5 * 60_000 + 1000);
    expect(submitted).toEqual([target.id, 'other']);
    expect(ui.isBusy).toBe(false);
    expect(ui.hasUnsettledResult(target.id)).toBe(true);
    expect(ui.nodeState(target.id)).toEqual({ status: 'unknown', canQuery: true });
    expect(queue.view('group')).toMatchObject({ phase: 'paused', completed: 1 });
    expect(queue.blockedBy('group', 'assets')).toBe(target.id);
    late(original);
    await jest.advanceTimersByTimeAsync(0);
    expect(target.assetPath).toBe('old.png');
    expect(await ui.runTemplateImage(target.id)).toBe(false);
    expect(submitted).toHaveLength(2);
    options.store.listGeneration.mockResolvedValue([original]);
    await ui.queryNode(target.id, true);
    expect(target.assetPath).toBe(target.id + '.png');
    expect(ui.hasUnsettledResult(target.id)).toBe(false);
    expect(submitted).toHaveLength(2);
  } finally {
    jest.useRealTimers();
  }
});

test('stopping a hanging image releases the queue before the request timeout', async () => {
  jest.useFakeTimers();
  try {
    const { document, options } = fixture();
    delete document.templateFlow;
    const target = document.nodes[1];
    Object.assign(target, {
      type: 'image',
      assetPath: 'old.png',
      sectionId: 'group',
      templatePending: true,
      referenceInput: { includeSelf: false },
      generation: { prompt: 'atlas' },
    });
    document.edges[0].kind = 'image-variant';
    document.nodes.push({ id: 'group', type: 'section', templateId: 'template' });
    options.store.listGeneration.mockResolvedValue([]);
    options.store.generateImage.mockImplementation(() => new Promise(() => {}));
    const ui = createCanvasGenerationUi(options);
    const queue = createCanvasGroupQueue({
      getDocument: () => document,
      needs: (id) => Boolean(document.nodes.find((node: any) => node.id === id)?.templatePending),
      problem: ui.queueBlockReason,
      busy: () => ui.isBusy,
      run: ui.runTemplateImage,
      stopActive: ui.stopWaiting,
      confirm: () => true,
      error: options.setError,
      changed: () => {},
    });
    queue.start('group');
    await jest.advanceTimersByTimeAsync(0);
    expect(ui.canStopWaiting(target.id)).toBe(true);

    queue.stop('group');
    await jest.advanceTimersByTimeAsync(0);

    expect(options.store.generateImage.mock.calls[0][2]?.aborted).toBe(true);
    expect(ui.isBusy).toBe(false);
    expect(queue.isBusy).toBe(false);
    expect(queue.view('group')).toMatchObject({ phase: 'paused', active: undefined });
    expect(ui.hasUnsettledResult(target.id)).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});

test.each(['succeeded', 'failed', 'missing', 'unknown'])(
  'merge icon execution respects settings and result protection: %s',
  async (status) => {
    const { document, options } = fixture();
    delete document.templateFlow;
    const target = document.nodes[1];
    target.type = 'image';
    target.assetPath = 'old-atlas.png';
    target.generation = { prompt: '旧提示词', sourceImageId: 'head' };
    document.edges[0].kind = 'image-variant';
    const settings = {
      stageCount: 3,
      instructions: '',
      series: [{ name: '面包', stages: ['圆面包', '一篮', '礼篮'] }],
    };
    configureMergeIcons(target, settings);
    options.store.listGeneration.mockResolvedValue(
      status === 'unknown'
        ? [
            {
              id: 'unknown-image',
              kind: 'image',
              canvasId: document.id,
              targetNodeId: target.id,
              status: 'unknown',
            } as any,
          ]
        : []
    );
    if (status === 'missing') document.edges = [];
    options.store.generateImage.mockImplementation(async (canvasId, input) => ({
      ...input,
      id: 'merge-result',
      canvasId,
      kind: 'image',
      status,
      resultAssetPath: status === 'succeeded' ? 'new-atlas.png' : undefined,
    }));
    const ui = createCanvasGenerationUi(options);
    const success = await ui.runTemplateImage(target.id);
    expect(success).toBe(status === 'succeeded');
    expect(document.nodes).toHaveLength(2);
    if (status === 'missing' || status === 'unknown')
      expect(options.store.generateImage).not.toHaveBeenCalled();
    else
      expect(options.store.generateImage).toHaveBeenCalledWith(
        document.id,
        expect.objectContaining({
          prompt: mergeIconPrompt(settings),
          targetNodeId: target.id,
          sourceImageIds: ['head'],
        }),
        expect.any(AbortSignal)
      );
    expect(target.assetPath).toBe(status === 'succeeded' ? 'new-atlas.png' : 'old-atlas.png');
    expect(target.mergeIcons).toEqual(settings);
    expect(canvasNeedsProcessing(document, target)).toBe(status !== 'succeeded');
  }
);

test.each(['005', '006', '008', '009'])(
  'static atlas %s records its fixed cutout color without recognition or prompt rewriting',
  async (suffix) => {
    const { document, options } = fixture();
    delete document.templateFlow;
    const preset = canvasPresets().find((item) => item.id.endsWith(suffix))!;
    const reference = { ...structuredClone(preset.nodes[0]), id: 'head' };
    const target = { ...structuredClone(preset.nodes[1]), id: 'atlas', templatePending: true };
    target.generation!.sourceImageId = reference.id;
    target.generation!.sourceImageIds = [reference.id];
    target.generation!.referenceImagePaths = [];
    document.nodes = [reference, target, { ...preset.nodes[2], id: 'assets' }];
    document.edges = [
      { id: 'reference', from: reference.id, to: target.id, kind: 'image-variant' },
      { id: 'assets', from: target.id, to: 'assets', kind: 'image-assets' },
    ];
    options.store.listGeneration.mockResolvedValue([]);
    options.store.generateImage.mockImplementation(async (canvasId, input) => ({
      ...input,
      id: 'result',
      canvasId,
      kind: 'image',
      status: 'succeeded',
      resultAssetPath: 'new-atlas.png',
      resultImageInfo: { width: 2304, height: 1536 },
      parameters: { ...input, targetSize: '2048x1536' },
    }));
    const color = jest.spyOn(uiCutout, 'detectUiCutoutColor');
    try {
      const ui = createCanvasGenerationUi(options);
      expect(await ui.runTemplateImage(target.id)).toBe(true);
      expect(options.store.generateImage).toHaveBeenCalledWith(
        document.id,
        expect.objectContaining({
          cutoutColor: '#FF00FF',
          prompt: preset.nodes[1].generation!.prompt,
          sourceImageIds: [reference.id],
        }),
        expect.any(AbortSignal)
      );
      expect(color).not.toHaveBeenCalled();
      expect(target.generation?.cutoutColor).toBe('#FF00FF');
      expect(canvasNeedsProcessing(document, target)).toBe(false);
    } finally {
      color.mockRestore();
    }
  }
);

test('portrait templates pass their declared transparent output mode to image generation', async () => {
  const { document, options } = fixture();
  delete document.templateFlow;
  const preset = canvasPresets().find((item) => item.id.endsWith('014'))!;
  const target = structuredClone(preset.nodes[0]);
  document.nodes = [target];
  document.edges = [];
  options.store.listGeneration.mockResolvedValue([]);
  options.store.generateImage.mockImplementation(async (canvasId, input) => ({
    ...input,
    id: 'result',
    canvasId,
    kind: 'image',
    status: 'succeeded',
    resultAssetPath: 'transparent-portrait.png',
  }));
  const ui = createCanvasGenerationUi(options);
  expect(await ui.runTemplateImage(target.id)).toBe(true);
  expect(options.store.generateImage).toHaveBeenCalledWith(
    document.id,
    expect.objectContaining({
      cutoutColor: 'transparent',
      prompt: expect.stringContaining('透明背景 PNG'),
    }),
    expect.any(AbortSignal)
  );
});

test('UI style variants follow a portrait reference without applying atlas cutout', async () => {
  const { document, options } = fixture();
  delete document.templateFlow;
  const preset = canvasPresets().find((item) => item.id.endsWith('010'))!;
  const reference = { ...preset.nodes[0], id: 'head', imageInfo: { width: 1080, height: 1920 } };
  const target = { ...structuredClone(preset.nodes[1]), id: 'variant', templatePending: true };
  target.generation!.sourceImageId = reference.id;
  target.generation!.sourceImageIds = [reference.id];
  document.nodes = [reference, target];
  document.edges = [{ id: 'reference', from: reference.id, to: target.id, kind: 'image-variant' }];
  options.store.listGeneration.mockResolvedValue([]);
  options.store.generateImage.mockImplementation(async (canvasId, input) => ({
    ...input,
    id: 'result',
    canvasId,
    kind: 'image',
    status: 'succeeded',
    resultAssetPath: 'portrait.png',
  }));
  const ui = createCanvasGenerationUi(options);
  expect(await ui.runTemplateImage(target.id)).toBe(true);
  expect(options.log).toHaveBeenCalledWith(
    expect.stringContaining('开始生成图片'),
    'info',
    document.id
  );
  expect(options.log).toHaveBeenCalledWith(
    expect.stringContaining('图片生成完成'),
    'info',
    document.id
  );
  expect(options.log).toHaveBeenCalledWith(
    expect.stringContaining('图片已回填并保存'),
    'info',
    document.id
  );
  expect(options.store.generateImage).toHaveBeenCalledWith(
    document.id,
    expect.objectContaining({
      aspectRatio: 'source',
      targetSize: '1152x2048',
      cutoutColor: undefined,
    }),
    expect.any(AbortSignal)
  );
});

test('updating an existing template image preserves its workflow step title', async () => {
  const { document, options } = fixture();
  delete document.templateFlow;
  const target = document.nodes[1];
  target.type = 'image';
  target.title = '② 去文字设计稿';
  target.sectionId = 'group';
  target.generation = { prompt: '移除文字', sourceImageId: 'head' };
  document.edges[0].kind = 'image-variant';
  document.nodes.push({ id: 'group', type: 'section', templateId: 'ui-template' });
  options.store.generateImage.mockImplementation(async (canvasId, input) => ({
    ...input,
    id: 'result',
    canvasId,
    kind: 'image',
    status: 'succeeded',
    resultAssetPath: 'new-atlas.png',
  }));
  const ui = createCanvasGenerationUi(options);
  expect(await ui.runTemplateImage(target.id)).toBe(true);
  expect(target.title).toBe('② 去文字设计稿');
  expect(target.assetPath).toBe('new-atlas.png');
});

function imageRecoveryFixture(legacy = false) {
  const { document, options } = fixture();
  delete document.templateFlow;
  const target = document.nodes[1];
  Object.assign(target, {
    type: 'image',
    assetPath: 'old.png',
    templatePending: true,
    referenceInput: { includeSelf: false },
    generation: { prompt: 'seven frames', attemptId: 'previous', parameters: { model: 'gpt' } },
  });
  document.edges[0].kind = 'image-variant';
  const previous = {
    id: 'previous',
    canvasId: document.id,
    targetNodeId: target.id,
    kind: 'image',
    createdAt: '2026-10-08T01:00:00Z',
    status: 'succeeded',
    resultAssetPath: 'old.png',
  };
  const completed = {
    ...previous,
    id: 'completed',
    createdAt: '2026-10-08T02:00:00Z',
    resultAssetPath: 'new.png',
    prompt: 'seven frames',
    parameters: { model: 'gpt' },
    sourceImageIds: ['head'],
    sourceImagePaths: [document.nodes[0].assetPath],
    sourceSnapshots: [snapshotCanvasSource(document.nodes[0])],
    ...(legacy ? {} : { targetAssetPath: 'old.png' }),
  };
  options.store.listGeneration.mockResolvedValue([previous, completed] as any);
  return { document, options, target, completed, previous, ui: createCanvasGenerationUi(options) };
}

function cutoutRecoveryFixture() {
  const { document, options, ui } = fixture();
  delete document.templateFlow;
  const [reference, atlas] = document.nodes;
  Object.assign(atlas, { type: 'image', title: '二合图标', assetPath: 'atlas.png' });
  configureMergeIcons(atlas, {
    stageCount: 3,
    instructions: '',
    series: [{ name: '面包', stages: ['圆面包', '一篮', '礼篮'] }],
  });
  Object.assign(atlas, {
    sectionId: 'group',
    assetVersion: { path: atlas.assetPath, version: 'original' },
    generation: {
      prompt: mergeIconPrompt(atlas.mergeIcons),
      attemptId: 'atlas-generation',
      sourceImageId: reference.id,
      operation: 'generate',
    },
    sourceSnapshot: snapshotCanvasSource(reference),
  });
  const assets = { id: 'assets', type: 'image-assets', sectionId: 'group' };
  document.nodes.push(assets);
  document.edges = [
    { id: 'reference', kind: 'image-variant', from: reference.id, to: atlas.id },
    { id: 'split', kind: 'image-assets', from: atlas.id, to: assets.id },
  ];
  const cutout = {
    id: 'cutout',
    canvasId: document.id,
    kind: 'image',
    toolName: 'edit_image',
    status: 'succeeded',
    operation: 'variant',
    cutoutColor: 'transparent',
    prompt: gptCutoutPrompt(),
    createdAt: '2026-12-15T01:00:00Z',
    updatedAt: '2026-12-15T01:01:00Z',
    sourceImageId: atlas.id,
    sourceImagePath: atlas.assetPath,
    sourceSnapshots: [snapshotCanvasSource(atlas)],
    targetNodeId: atlas.id,
    targetAssetPath: atlas.assetPath,
    resultAssetPath: 'transparent-atlas.png',
    resultImageInfo: { width: 1024, height: 512 },
  } as const;
  options.store.listGeneration.mockResolvedValue([cutout] as any);
  return { document, options, ui, atlas, assets, cutout };
}

test.each(['live', 'restore', 'query'])(
  'GPT cutout keeps the atlas generation and references after %s',
  async (entry) => {
    const { document, options, ui, atlas, assets, cutout } = cutoutRecoveryFixture();
    const original = structuredClone(atlas);
    const edges = structuredClone(document.edges);
    if (entry === 'live') ui.applyCutoutAttempt(cutout as any, atlas.id, atlas);
    else if (entry === 'query') await ui.queryNode(atlas.id, true);
    else await ui.restore();

    expect(atlas).toMatchObject({
      assetPath: cutout.resultAssetPath,
      imageInfo: cutout.resultImageInfo,
      generation: original.generation,
      sourceSnapshot: original.sourceSnapshot,
    });
    expect(mergeIconNeedsGeneration(atlas)).toBe(false);
    expect(document.edges).toEqual(edges);
    expect(assets).toHaveProperty('templatePending', true);
    expect(ui.nodeState(atlas.id)).toBeUndefined();
    options.flush.mockClear();
    await ui.restore();
    expect(atlas.title).toBe('二合图标 · GPT精抠');
    expect(options.flush).not.toHaveBeenCalled();
    expect(options.store.generateImage).not.toHaveBeenCalled();
  }
);

test.each(['new pixels at the same path', 'edited stages', 'newer attempt'])(
  'GPT cutout recovery leaves the atlas alone after %s',
  async (change) => {
    const { options, ui, atlas, cutout } = cutoutRecoveryFixture();
    if (change === 'new pixels at the same path') atlas.assetVersion.version = 'changed';
    if (change === 'edited stages') atlas.mergeIcons.series[0].stages[0] = '全麦面包';
    if (change === 'newer attempt') {
      options.store.listGeneration.mockResolvedValue([
        cutout,
        { ...cutout, id: 'newer', status: 'running', createdAt: '2026-12-15T02:00:00Z' },
      ] as any);
    }
    await ui.restore();
    expect(atlas.assetPath).toBe('atlas.png');
    expect(options.flush).not.toHaveBeenCalled();
  }
);

test.each(['unchanged', 'prompt', 'model', 'wiring', 'no-version', 'legacy', 'legacy-edit'])(
  'a completed GPT cutout respects the submitted downstream target after %s',
  async (change) => {
    const { document, options, ui, atlas, cutout } = cutoutRecoveryFixture();
    const target = {
      id: 'downstream',
      type: 'image' as const,
      title: '下游卡',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      assetPath: 'old-target.png',
      templatePending: true,
      generationDraft: {
        operation: 'variant' as const,
        prompt: change.startsWith('legacy') ? 'old' : '保持图层和边缘'.repeat(700),
        parameters: { model: 'a' },
      },
    };
    document.nodes.push(target);
    document.edges.push({
      id: 'downstream-wire',
      kind: 'image-variant',
      from: atlas.id,
      to: target.id,
    });
    const version = cutoutTargetVersion(document, target, change.startsWith('legacy'));
    if (change === 'unchanged') {
      expect(new TextEncoder().encode(target.generationDraft.prompt).length).toBeGreaterThan(8192);
      expect(version).toMatch(/^fnv1a128:[a-f0-9]{32}$/);
    }
    const receipt = {
      ...cutout,
      targetNodeId: target.id,
      targetAssetPath: target.assetPath,
      cutoutTargetVersion: change === 'no-version' ? undefined : version,
    };
    options.store.listGeneration.mockResolvedValue([receipt] as any);

    if (change === 'prompt' || change === 'legacy-edit')
      target.generationDraft.prompt = 'new prompt';
    if (change === 'model') target.generationDraft.parameters.model = 'new model';
    if (change === 'wiring') {
      document.edges.push({ id: 'other-wire', kind: 'image-variant', from: 'head', to: target.id });
    }
    target.x += 50;
    if (change !== 'unchanged' && change !== 'legacy') {
      const editedDraft = structuredClone(target.generationDraft);
      expect(
        ui.applyCutoutAttempt(receipt as any, target.id, atlas, receipt.cutoutTargetVersion)
      ).toBeUndefined();
      await ui.restore();
      expect(target.assetPath).toBe('old-target.png');
      expect(target.generationDraft).toEqual(editedDraft);
      expect(options.flush).not.toHaveBeenCalled();
    } else {
      await ui.restore();
      expect(target.assetPath).toBe(cutout.resultAssetPath);
      expect(target.generationDraft).toBeUndefined();
      expect(options.flush).toHaveBeenCalledTimes(1);
    }
    expect(options.store.generateImage).not.toHaveBeenCalled();
  }
);

test.each([
  [1920, 1080, '1024x576'],
  [1080, 1920, '576x1024'],
  [1700, 1000, '1024x602'],
])('template image sizing handles %ix%i before submitting', async (width, height, targetSize) => {
  const { document, options, target, ui } = imageRecoveryFixture();
  document.nodes[0].imageInfo = { width, height };
  target.generation.parameters.aspectRatio = 'source';
  options.store.listGeneration.mockResolvedValue([]);
  options.store.generateImage.mockResolvedValue({
    id: 'failure',
    kind: 'image',
    status: 'failed',
    error: 'fixture failure',
  });
  await ui.runTemplateImage(target.id);
  expect(options.store.generateImage).toHaveBeenCalledWith(
    document.id,
    expect.objectContaining({ aspectRatio: 'source', targetSize }),
    expect.anything()
  );
});

test.each(['restore', 'query', 'run', 'legacy'])(
  'recovers a completed image after page disconnect without paying again: %s',
  async (entry) => {
    const { options, target, ui } = imageRecoveryFixture(entry === 'legacy');
    if (entry === 'query') await ui.queryNode(target.id, true);
    else if (entry === 'run') expect(await ui.runTemplateImage(target.id)).toBe(true);
    else await ui.restore();
    expect(target.assetPath).toBe('new.png');
    expect(target.templatePending).toBeUndefined();
    expect(options.store.generateImage).not.toHaveBeenCalled();
    expect(options.store.generationAction).not.toHaveBeenCalled();
    expect(options.flush).toHaveBeenCalled();
  }
);

test.each(['target', 'source', 'prompt', 'parameters', 'draft-parameters', 'references', 'newer'])(
  'image recovery preserves edits made after submission: %s',
  async (change) => {
    const { document, options, target, completed, previous, ui } = imageRecoveryFixture();
    if (change === 'target') target.assetPath = 'manual.png';
    if (change === 'source') document.nodes[0].assetPath = 'changed-source.png';
    if (change === 'prompt') target.generation.prompt = 'changed prompt';
    if (change === 'parameters') target.generation.parameters.model = 'nanobanana';
    if (change === 'draft-parameters')
      target.generationDraft = { prompt: completed.prompt, parameters: { model: 'nanobanana' } };
    if (change === 'references') target.generation.referenceImagePaths = ['another.png'];
    if (change === 'newer')
      options.store.listGeneration.mockResolvedValue([
        previous,
        completed,
        { ...completed, id: 'newer', createdAt: '2026-10-08T03:00:00Z', status: 'running' },
      ] as any);
    const path = target.assetPath;
    await ui.restore();
    expect(target.assetPath).toBe(path);
    expect(target.templatePending).toBe(true);
    expect(options.store.generateImage).not.toHaveBeenCalled();
  }
);

test.each(['restore', 'query', 'run'])(
  'recovers the automatic image model across wire normalization through %s',
  async (entry) => {
    const { options, target, completed, ui } = imageRecoveryFixture();
    target.generation.parameters.model = 'auto';
    completed.parameters = {} as typeof completed.parameters;
    if (entry === 'query') await ui.queryNode(target.id, true);
    else if (entry === 'run') expect(await ui.runTemplateImage(target.id)).toBe(true);
    else await ui.restore();
    expect(target.assetPath).toBe('new.png');
    expect(target.templatePending).toBeUndefined();
    expect(options.store.generateImage).not.toHaveBeenCalled();
  }
);

test('an explicitly changed image model still refuses the old automatic result', async () => {
  const { options, target, completed, ui } = imageRecoveryFixture();
  target.generation.parameters.model = 'nanobanana';
  completed.parameters = {} as typeof completed.parameters;
  await ui.restore();
  expect(target.assetPath).toBe('old.png');
  expect(options.store.generateImage).not.toHaveBeenCalled();
});

test.each(['restore', 'run', 'applied-restore', 'applied-run'])(
  'static atlas ratio warnings do not block recovery or repeat payment through %s',
  async (entry) => {
    const { document, options, target, completed, ui } = imageRecoveryFixture();
    target.sectionId = 'group';
    document.nodes.push(
      { id: 'group', type: 'section', templateId: 'template' },
      { id: 'assets', type: 'image-assets', sectionId: 'group' }
    );
    document.edges.push({
      id: 'atlas-assets',
      from: target.id,
      to: 'assets',
      kind: 'image-assets',
    });
    Object.assign(completed, {
      cutoutColor: '#FF00FF',
      resultImageInfo: { width: 2304, height: 1536 },
      parameters: { ...completed.parameters, targetSize: '2048x1536' },
    });
    if (entry.startsWith('applied-')) {
      target.assetPath = completed.resultAssetPath;
      target.generation.attemptId = completed.id;
    }
    if (entry.endsWith('restore')) await ui.restore();
    else expect(await ui.runTemplateImage(target.id)).toBe(true);
    expect(target.assetPath).toBe('new.png');
    expect(target.templatePending).toBeUndefined();
    expect(options.store.generateImage).not.toHaveBeenCalled();
  }
);

test.each(['restore', 'run'])(
  'wrong-ratio results remain pending after %s without another paid request',
  async (entry) => {
    const { document, options, target, completed, ui } = imageRecoveryFixture();
    target.sectionId = 'group';
    document.nodes.push({ id: 'group', type: 'section', templateId: 'template' });
    Object.assign(completed, {
      resultImageInfo: { width: 576, height: 1024 },
      parameters: { ...completed.parameters, targetSize: '1024x576' },
    });
    if (entry === 'restore') await ui.restore();
    else expect(await ui.runTemplateImage(target.id)).toBe(false);
    expect(target.assetPath).toBe('new.png');
    expect(target.templatePending).toBe(true);
    expect(options.store.generateImage).not.toHaveBeenCalled();
    expect(options.setError).toHaveBeenCalledWith(expect.stringContaining('比例与请求不一致'));
  }
);

test.each(['source', 'prompt', 'model', 'ui'])(
  'a previously applied atlas does not clear pending after %s changes',
  async (change) => {
    const { document, options, target, completed, ui } = imageRecoveryFixture();
    target.sectionId = 'group';
    target.assetPath = completed.resultAssetPath;
    target.generation.attemptId = completed.id;
    document.nodes.push(
      {
        id: 'group',
        type: 'section',
        templateId: change === 'ui' ? '7e1cb6ad-732f-4dc3-a951-000000000013' : 'template',
      },
      { id: 'assets', type: 'image-assets', sectionId: 'group' }
    );
    document.edges.push({
      id: 'atlas-assets',
      from: target.id,
      to: 'assets',
      kind: 'image-assets',
    });
    Object.assign(completed, {
      cutoutColor: '#FF00FF',
      resultImageInfo: { width: 2304, height: 1536 },
      parameters: { ...completed.parameters, targetSize: '2048x1536' },
    });
    if (change === 'source') document.nodes[0].assetPath = 'replacement.png';
    if (change === 'prompt') target.generation.prompt = 'new items';
    if (change === 'model') target.generation.parameters.model = 'nanobanana';
    await ui.restore();
    expect(target.templatePending).toBe(true);
    expect(options.store.generateImage).not.toHaveBeenCalled();
  }
);

test.each(['query', 'restore'])(
  'successful %s recovery clears stale image failure and retry eligibility without regenerating',
  async (entry) => {
    const { options, target, completed, previous, ui } = imageRecoveryFixture();
    options.store.listGeneration.mockResolvedValue([]);
    options.store.generateImage.mockResolvedValue({
      ...completed,
      status: 'failed',
      remoteStatus: 'failed',
      error: 'old failure',
    });
    expect(await ui.runTemplateImage(target.id)).toBe(false);
    expect(ui.failure(target.id)).toBe('old failure');
    expect(ui.retryableImage(target.id)).toBe(true);
    options.store.listGeneration.mockResolvedValue([
      previous,
      {
        ...completed,
        status: 'succeeded',
        remoteStatus: 'succeeded',
        error: undefined,
        resultAssetPath: 'recovered.png',
      },
    ]);
    if (entry === 'query') await ui.queryNode(target.id, true);
    else await ui.restore();
    expect(target.assetPath).toBe('recovered.png');
    expect(ui.failure(target.id)).toBeUndefined();
    expect(ui.retryableImage(target.id)).toBe(false);
    expect(options.store.generateImage).toHaveBeenCalledTimes(1);
  }
);

test('image query refreshes a formerly running local record without submitting a remote query', async () => {
  const { options, target, completed, previous, ui } = imageRecoveryFixture();
  options.store.listGeneration.mockResolvedValue([
    previous,
    { ...completed, status: 'running' },
  ] as any);
  await ui.restore();
  expect(ui.nodeState(target.id)?.canQuery).toBe(true);
  options.store.listGeneration.mockResolvedValue([previous, completed] as any);
  await ui.queryNode(target.id, true);
  expect(target.assetPath).toBe('new.png');
  expect(options.store.generateImage).not.toHaveBeenCalled();
  expect(options.store.generationAction).not.toHaveBeenCalled();
});

test.each(['succeeded', 'unknown'])(
  'an agent replacement supersedes only a completed image attempt (%s)',
  async (status) => {
    const { options, target, completed, ui } = imageRecoveryFixture();
    target.assetPath = 'reviewed-work-image.png';
    target.generation = { prompt: 'reuse reviewed image', origin: 'agent' };
    delete target.templatePending;
    options.store.listGeneration.mockResolvedValue([{ ...completed, status }] as any);
    await ui.restore();
    expect(target.assetPath).toBe('reviewed-work-image.png');
    expect(ui.nodeState(target.id)?.status).toBe(status === 'succeeded' ? undefined : 'unknown');
    expect(options.store.generateImage).not.toHaveBeenCalled();
  }
);

test.each([
  [{ status: 'failed', executionState: 'not_executed' }, true],
  [{ status: 'failed', remoteStatus: 'failed' }, true],
  [{ status: 'failed', executionState: 'not_executed', rejectedInput: true }, false],
  [{ status: 'unknown', executionState: 'unknown' }, false],
  [{ status: 'failed', remoteStatus: 'succeeded', failureStage: 'download' }, false],
  [{ status: 'succeeded' }, false],
] as const)(
  'only definite image failures allow bounded queue retries: %j',
  async (state, retryable) => {
    const { document, options } = fixture();
    delete document.templateFlow;
    const target = document.nodes[1];
    target.type = 'image';
    target.generation = { prompt: 'draw', sourceImageId: 'head' };
    document.edges[0].kind = 'image-variant';
    options.store.generateImage.mockImplementation(async (canvasId, input) => ({
      ...input,
      id: 'attempt',
      kind: 'image',
      canvasId,
      ...state,
    }));
    const ui = createCanvasGenerationUi(options);
    await ui.runTemplateImage(target.id);
    expect(ui.retryableImage(target.id)).toBe(retryable);
  }
);

test('rejected image parameters offer no card retry and are never resent', async () => {
  const { document, options } = fixture();
  delete document.templateFlow;
  const target = document.nodes[1];
  target.type = 'image';
  target.generation = { prompt: 'draw', sourceImageId: 'head' };
  document.edges[0].kind = 'image-variant';
  const failed = { status: 'failed', executionState: 'not_executed' };
  options.store.generateImage.mockImplementation(async (canvasId, input) => ({
    ...input,
    id: 'attempt',
    kind: 'image',
    canvasId,
    ...failed,
    rejectedInput: true,
  }));
  const ui = createCanvasGenerationUi(options);
  await ui.runTemplateImage(target.id);
  expect(ui.nodeState(target.id)).toMatchObject({ status: 'failed' });
  expect(ui.nodeState(target.id)?.canRetry).toBeUndefined();
  await ui.retryImage(target.id);
  expect(options.store.generationAction).not.toHaveBeenCalled();
});

test('the composer source key follows the original image behind an intermediate card', () => {
  const { document, options } = fixture();
  document.nodes[1].type = 'image';
  document.nodes.push({ id: 'current', type: 'image', x: 0, y: 0 });
  document.edges = [
    { id: 'a', kind: 'image-variant', from: 'head', to: 'video' },
    { id: 'b', kind: 'image-variant', from: 'video', to: 'current' },
  ];
  delete document.nodes[1].assetPath;
  document.nodes[0].imageInfo = { width: 1920, height: 1081 };
  const ui = createCanvasGenerationUi(options);
  const before = ui.composerSourceKey('current');
  expect(before).toContain('1920');
  document.nodes[0].imageInfo = { width: 1080, height: 1920 };
  expect(ui.composerSourceKey('current')).not.toBe(before);
});

function fixture(status = 'succeeded') {
  const document: any = {
    id: 'canvas',
    templateFlow: { imageId: 'head' },
    nodes: [
      { id: 'head', type: 'image', assetPath: 'assets/image/new.png', x: 0, y: 0, width: 300 },
      { id: 'video', type: 'video-source', assetPath: 'old.mp4', generation: { prompt: '挥剑' } },
    ],
    edges: [{ id: 'edge', kind: 'image-to-video', from: 'head', to: 'video' }],
  };
  const attempt = {
    id: 'attempt',
    kind: 'video',
    canvasId: 'canvas',
    targetNodeId: 'video',
    sourceImageId: 'head',
    sourceImagePath: 'assets/image/new.png',
    createdAt: new Date(Date.now()).toISOString(),
    status,
    taskId: 'task' as string | undefined,
    resultAssetPath: 'new.mp4' as string | undefined,
    toolName: 'create_video_task',
    executionState: undefined as string | undefined,
    error: undefined as string | undefined,
    targetAssetPath: 'old.mp4',
    sourceSnapshots: [snapshotCanvasSource(document.nodes[0])],
  };
  const listGeneration = jest.fn(async () => [attempt]);
  const options = {
    store: {
      imageModels: jest.fn(async (tool: 'generate_image' | 'edit_image') =>
        imageModelsFixture(tool)
      ),
      listGeneration,
      createVideo: jest.fn<Promise<typeof attempt>, [string, any, AbortSignal?]>(async () => {
        listGeneration.mockResolvedValue([attempt]);
        return attempt;
      }),
      generationAction: jest.fn(async () => {
        const result = { ...attempt, status: 'succeeded' };
        listGeneration.mockResolvedValue([result]);
        return result;
      }),
      importImage: jest.fn(),
      mediaUrl: (value: string) => value,
      generateImage: jest.fn(),
    },
    getDocument: jest.fn(() => document),
    getSelected: () => new Set<string>(),
    remember: jest.fn(),
    markDirty: jest.fn(),
    flush: jest.fn(async () => true),
    render: jest.fn(),
    nextPlacement: () => ({ x: 0, y: 0 }),
    loadMedia: jest.fn(async () => {}),
    requestImageImport: jest.fn(),
    requestVideoImport: jest.fn(),
    onGenerated: jest.fn(async () => {}),
    setError: jest.fn(),
    log: jest.fn(),
    createId: () => 'new-id',
  };
  return { document, attempt, options, ui: createCanvasGenerationUi(options) };
}

test.each([false, true])(
  'image generation handles a replaced document (changed inputs: %s)',
  async (changed) => {
    const { document, options } = fixture();
    const slot = document.nodes[0];
    slot.generation = { prompt: '小猫', operation: 'generate' };
    options.store.generateImage.mockResolvedValue({ status: 'failed', error: 'fixture failure' });
    options.flush.mockImplementationOnce(async () => {
      const incoming = structuredClone(document);
      incoming.nodes[0].x += 40;
      if (changed) incoming.nodes[0].generation.prompt = '小狗';
      options.getDocument.mockReturnValue(incoming);
      return true;
    });

    await createCanvasGenerationUi(options).runTemplateImage(slot.id);

    expect(options.store.generateImage).toHaveBeenCalledTimes(changed ? 0 : 1);
    if (changed)
      expect(options.setError).toHaveBeenCalledWith(expect.stringContaining('本次未提交'));
  }
);

test.each([false, true])(
  'capture accepts its own reference version acknowledgement (remote change: %s)',
  async (remoteChange) => {
    const { document, options } = fixture();
    const slot = document.nodes[0];
    slot.generation = { prompt: '小猫', operation: 'variant' };
    options.store.generateImage.mockResolvedValue({ status: 'failed', error: 'fixture failure' });
    const mediaVersions = jest.fn(async () => {
      const current = structuredClone(document);
      current.nodes[0].x += 40;
      if (remoteChange) current.nodes[0].generation.prompt = '小狗';
      options.getDocument.mockReturnValue(current);
      return { [slot.assetPath]: 'content-v2' };
    });
    options.markDirty.mockImplementation(() => {
      options.getDocument.mockReturnValue(structuredClone(options.getDocument()));
    });

    await createCanvasGenerationUi({
      ...options,
      store: { ...options.store, mediaVersions },
    }).runTemplateImage(slot.id);

    expect(mediaVersions).toHaveBeenCalledTimes(1);
    expect(options.store.generateImage).toHaveBeenCalledTimes(remoteChange ? 0 : 1);
    if (remoteChange) {
      expect(options.getDocument().nodes[0].assetVersion).toBeUndefined();
      expect(options.setError).toHaveBeenCalledWith(expect.stringContaining('本次未提交'));
    } else {
      expect(options.getDocument().nodes[0].assetVersion).toEqual({
        path: slot.assetPath,
        version: 'content-v2',
      });
    }
  }
);

test('a preview thumbnail can finish decoding while reference versions load', async () => {
  const { document, options } = fixture();
  const slot = document.nodes[0];
  slot.generation = { prompt: '小猫', operation: 'variant' };
  slot.imageInfo = { width: 300, height: 200 };
  options.store.generateImage.mockResolvedValue({ status: 'failed', error: 'fixture failure' });
  const mediaVersions = jest.fn(async () => {
    slot.imageInfo.thumbhash = 'preview';
    return { [slot.assetPath]: 'content-v2' };
  });

  await createCanvasGenerationUi({
    ...options,
    store: { ...options.store, mediaVersions },
  }).runTemplateImage(slot.id);

  expect(options.store.generateImage).toHaveBeenCalledTimes(1);
});

test('restore leaves a host-owned completed image result for explicit refresh', async () => {
  const { document, attempt, options } = fixture();
  delete document.templateFlow;
  const slot = document.nodes[0];
  delete slot.assetPath;
  slot.generationDraft = { operation: 'generate', prompt: 'current draft' };
  options.store.listGeneration.mockResolvedValue([
    {
      ...attempt,
      kind: 'image',
      targetNodeId: slot.id,
      resultAssetPath: 'old.png',
      backfill: 'skipped',
    } as typeof attempt,
  ]);

  await createCanvasGenerationUi(options).restore();

  expect(slot.assetPath).toBeUndefined();
  expect(slot.generationDraft.prompt).toBe('current draft');
  expect(options.flush).not.toHaveBeenCalled();
});

test('video logs distinguish generation from a saved canvas result and retain the canvas id', async () => {
  const { document, options } = fixture();
  delete document.templateFlow;
  document.nodes[1].title = '测试视频';
  options.store.listGeneration.mockResolvedValue([]);
  const ui = createCanvasGenerationUi(options);
  expect(await ui.runTemplateVideo('video', 4, true, true)).toBe(true);
  expect(options.log).toHaveBeenCalledWith('测试视频：开始生成视频', 'info', 'canvas');
  expect(options.log).toHaveBeenCalledWith(
    expect.stringContaining('视频生成完成'),
    'info',
    'canvas'
  );
  expect(options.log).toHaveBeenCalledWith(
    expect.stringContaining('视频已回填并保存'),
    'info',
    'canvas'
  );
});

test('paired generation submits first then last and preserves the pair connection after recovery', async () => {
  const { document, attempt, options } = fixture();
  delete document.templateFlow;
  const first = document.nodes[0];
  const video = document.nodes[1];
  const last = { ...first, id: 'tail', assetPath: 'assets/image/tail.png' };
  document.nodes.push(last);
  video.videoInputMode = 'first_last_frame';
  document.edges = [
    { id: 'last', kind: 'frame-last', from: last.id, to: video.id },
    { id: 'first', kind: 'frame-first', from: first.id, to: video.id },
  ];
  video.generation.parameters = { mode: 'first_last_frame' };
  Object.assign(attempt, {
    sourceImageIds: [first.id, last.id],
    sourceImagePaths: [first.assetPath, last.assetPath],
    sourceSnapshots: [snapshotCanvasSource(first), snapshotCanvasSource(last)],
    parameters: { mode: 'first_last_frame' },
  });
  options.store.listGeneration.mockResolvedValue([]);
  const ui = createCanvasGenerationUi(options);
  expect(await ui.runTemplateVideo(video.id, 4, true, true)).toBe(true);
  expect(options.store.createVideo).toHaveBeenCalledWith(
    document.id,
    expect.objectContaining({
      sourceImageIds: [first.id, last.id],
      sourceImagePaths: [first.assetPath, last.assetPath],
      mode: 'first_last_frame',
      referenceImagePaths: [],
    }),
    expect.anything()
  );
  expect(document.edges.filter((edge: any) => edge.to === video.id)).toHaveLength(2);
  expect(canvasNeedsProcessing(document, video)).toBe(false);
});

test('automation video execution uses explicitly saved parameters rather than a rejected attempt', async () => {
  const { document, attempt, options } = fixture('failed');
  attempt.taskId = undefined;
  attempt.executionState = 'not_executed';
  Object.assign(attempt, {
    prompt: 'old prompt',
    parameters: { model: '2.0', duration: 4, resolution: '720p' },
  });
  document.nodes[1].generation = {
    prompt: 'new prompt',
    parameters: { model: '2.5', duration: 8, resolution: '480p' },
  };
  const ui = createCanvasGenerationUi(options);
  await ui.runTemplateVideo('video', 8, true, true);
  expect(options.store.createVideo).toHaveBeenCalledWith(
    'canvas',
    expect.objectContaining({
      prompt: expect.stringContaining('new prompt'),
      model: '2.5',
      duration: 8,
      resolution: '480p',
    }),
    expect.anything()
  );
});

test('video submission rejection preserves the actual error without inventing a queryable task', async () => {
  const { options, ui } = fixture();
  options.store.listGeneration.mockResolvedValue([]);
  options.store.createVideo.mockRejectedValue(new Error('Seedance 2.5 requires adaptive ratio'));
  expect(await ui.runTemplateVideo('video', 4, true, true)).toBe(false);
  expect(options.setError).toHaveBeenLastCalledWith('Seedance 2.5 requires adaptive ratio');
  expect(options.store.generationAction).not.toHaveBeenCalled();
});

test('automation query refreshes a task ID that arrived after stopping local wait', async () => {
  const { document, attempt, options, ui } = fixture('canceled');
  attempt.taskId = undefined;
  await ui.restore();
  expect(ui.nodeState('video')?.canQuery).toBe(false);
  options.store.listGeneration.mockResolvedValue([{ ...attempt, taskId: 'late-task' }]);
  options.store.generationAction.mockResolvedValue({
    ...attempt,
    taskId: 'late-task',
    status: 'succeeded',
  });
  await ui.queryNode('video', true);
  expect(options.store.generationAction).toHaveBeenCalledWith('canvas', 'attempt', 'query');
  expect(options.store.createVideo).not.toHaveBeenCalled();
  expect(document.nodes[1].assetPath).toBe('new.mp4');
});

test('automation query stops when the canvas changes during history refresh', async () => {
  const { options, ui } = fixture('pending');
  options.store.listGeneration.mockImplementation(async () => {
    options.getDocument.mockImplementation(() => ({ id: 'different', nodes: [] }));
    return [];
  });
  await expect(ui.queryNode('video', true)).rejects.toThrow('画布已切换');
  expect(options.store.generationAction).not.toHaveBeenCalled();
});

test('automation query reports request errors while the existing UI keeps its error display', async () => {
  const { options } = fixture('pending');
  const ui = createCanvasGenerationUi(options);
  await ui.restore();
  options.store.generationAction.mockRejectedValue(new Error('network down'));
  await expect(ui.queryNode('video', true)).rejects.toThrow('network down');
  await expect(ui.queryNode('video')).resolves.toBeUndefined();
  expect(options.setError).toHaveBeenCalledWith('network down');
});

describe('generation panels, reference drafts and refresh', () => {
  const globals = globalThis as any;
  const originalDocument = globals.document;
  let elements: any[];

  beforeEach(() => {
    elements = [];
    globals.document = {
      createElement: (tag: string) => {
        const element: any = {
          tag,
          value: '',
          style: {},
          dataset: {},
          events: {},
          children: [],
          isConnected: true,
          append(...children: any[]) {
            if (tag === 'select') {
              const selected = children.find((child) => child.selected);
              if (selected) this.value = selected.value;
              else if (!this.children.length && children.length) this.value = children[0].value;
            }
            this.children.push(...children);
          },
          replaceChildren(...children: any[]) {
            this.children = children;
          },
          get options() {
            return this.children.filter((child: any) => child.tag === 'option');
          },
          querySelector(selector: string) {
            return this.children.find((child: any) => child.tag === selector);
          },
          setAttribute: jest.fn(),
          addEventListener(event: string, callback: (event: any) => void) {
            this.events[event] = callback;
          },
        };
        elements.push(element);
        return element;
      },
    };
  });

  afterEach(() => {
    if (originalDocument === undefined) delete globals.document;
    else globals.document = originalDocument;
  });

  function imageFixture(imported = false) {
    const result = fixture();
    const { document, options } = result;
    delete document.templateFlow;
    const source = document.nodes[0];
    const image = {
      ...source,
      id: 'image',
      title: '派生图片',
      assetPath: 'assets/image/result.png',
      generation: {
        prompt: '角色挥剑',
        operation: 'variant',
        sourceImageId: source.id,
        referenceImagePaths: imported ? ['assets/image/imported.png'] : [],
      },
      sourceSnapshot: snapshotCanvasSource({ ...source, assetPath: 'assets/image/old.png' }),
    };
    document.nodes = [source, image];
    document.edges = [{ id: 'edge', from: source.id, to: image.id, kind: 'image-variant' }];
    options.store.listGeneration.mockResolvedValue([]);
    options.store.generateImage.mockResolvedValue({ id: 'image-attempt', status: 'failed' });
    return { ...result, image, source };
  }

  function displayedPaths() {
    return elements.filter((element) => element.tag === 'img').map((element) => element.src);
  }

  function unknownImageFixture() {
    const value = imageFixture();
    const { document, image, source, options } = value;
    const original: any = {
      id: 'unknown-original',
      canvasId: document.id,
      kind: 'image',
      status: 'unknown',
      targetNodeId: image.id,
      prompt: image.generation.prompt,
      sourceImageIds: [source.id],
      sourceImagePaths: ['assets/image/old.png'],
      createdAt: '2026-11-12T00:00:00.000Z',
    };
    options.store.listGeneration.mockResolvedValue([original]);
    return { ...value, original };
  }

  test.each([false, true])(
    'automatic recovery never releases unknown images, even force=%s',
    async (force) => {
      const { ui, image, options } = unknownImageFixture();
      expect(await ui.recoverForRetry(image.id, force)).toBe('unknown');
      expect(await ui.runTemplateImage(image.id)).toBe(false);
      expect(options.store.generateImage).not.toHaveBeenCalled();
    }
  );

  test.each(['same-source', 'changed-prompt', 'task-id', 'active', 'unverifiable-source'])(
    'explicit changed-image retry refuses %s',
    async (reason) => {
      const { ui, image, source, original, options } = unknownImageFixture();
      if (reason === 'same-source') original.sourceImagePaths = [source.assetPath];
      if (reason === 'changed-prompt') image.generation.prompt = 'different prompt';
      if (reason === 'task-id') original.taskId = 'remote-task';
      if (reason === 'unverifiable-source') delete original.sourceImagePaths;
      if (reason === 'active')
        options.store.listGeneration.mockResolvedValue([
          original,
          { ...original, id: 'running', status: 'running', createdAt: '2026-11-11T00:00:00.000Z' },
        ]);
      expect(await ui.retryChangedImageOnce(image.id)).toBe(false);
      expect(options.store.generateImage).not.toHaveBeenCalled();
    }
  );

  test('an explicit changed-image retry submits once; another unknown stops both repeated and automatic actions', async () => {
    const { document, ui, image, source, original, options } = unknownImageFixture();
    options.store.generateImage.mockImplementation(async (_canvasId, input) => {
      const next = {
        ...input,
        id: 'unknown-retry',
        canvasId: document.id,
        kind: 'image',
        status: 'unknown',
        createdAt: '2026-11-12T01:00:00.000Z',
        sourceSnapshots: [snapshotCanvasSource(source)],
      };
      options.store.listGeneration.mockResolvedValue([original, next]);
      return next;
    });
    expect(await ui.retryChangedImageOnce(image.id)).toBe(false);
    expect(options.store.generateImage).toHaveBeenCalledTimes(1);
    expect(await ui.retryChangedImageOnce(image.id)).toBe(false);
    expect(await ui.recoverForRetry(image.id, true)).toBe('unknown');
    expect(await ui.runTemplateImage(image.id)).toBe(false);
    const reopened = createCanvasGenerationUi(options);
    expect(await reopened.retryChangedImageOnce(image.id)).toBe(false);
    expect(options.store.generateImage).toHaveBeenCalledTimes(1);
  });

  test('failed preflight of an explicit retry does not release unknown to later automatic actions', async () => {
    const { ui, image, options } = unknownImageFixture();
    options.store.imageModels.mockRejectedValue(new Error('model unavailable'));
    expect(await ui.retryChangedImageOnce(image.id)).toBe(false);
    options.store.imageModels.mockResolvedValue(imageModelsFixture());
    expect(await ui.runTemplateImage(image.id)).toBe(false);
    expect(options.store.generateImage).not.toHaveBeenCalled();
  });

  test('explicit changed-image retry installs a successful result without replaying the group', async () => {
    const { document, ui, image, source, original, options } = unknownImageFixture();
    options.store.generateImage.mockImplementation(async (_canvasId, input) => ({
      ...input,
      id: 'successful-retry',
      canvasId: document.id,
      kind: 'image',
      status: 'succeeded',
      createdAt: '2026-11-12T01:00:00.000Z',
      sourceSnapshots: [snapshotCanvasSource(source)],
      targetAssetPath: image.assetPath,
      resultAssetPath: 'assets/image/new-result.png',
    }));
    expect(await ui.retryChangedImageOnce(image.id)).toBe(true);
    expect(image.assetPath).toBe('assets/image/new-result.png');
    expect(document.supersededImageAttemptIds).toEqual([original.id]);
    expect(ui.hasUnsettledResult(image.id)).toBe(false);
    expect(options.store.generateImage).toHaveBeenCalledTimes(1);
    expect(options.onGenerated).toHaveBeenCalledWith(image.id, 'image');

    const replacement = await options.store.generateImage.mock.results[0].value;
    options.store.listGeneration.mockResolvedValue([original, replacement]);
    const reopened = createCanvasGenerationUi(options);
    await reopened.restore();
    expect(reopened.hasUnsettledResult(image.id)).toBe(false);
    expect(options.store.generateImage).toHaveBeenCalledTimes(1);
    options.store.listGeneration.mockResolvedValue([
      original,
      replacement,
      {
        ...original,
        id: 'another-unknown',
        createdAt: '2026-11-12T02:00:00.000Z',
      },
    ]);
    expect(await reopened.runTemplateImage(image.id)).toBe(false);
    expect(reopened.hasUnsettledResult(image.id)).toBe(true);
    expect(options.store.generateImage).toHaveBeenCalledTimes(1);
  });

  function selectFor(label: string) {
    return elements
      .find((element) => element.tag === 'label' && element.children[0]?.textContent === label)
      .querySelector('select');
  }

  test.each(['2.0', '2.5'])(
    'local video duration choices stay at 4–8 seconds after switching model %s',
    (model) => {
      const { document, ui } = fixture();
      document.nodes[1].generation.parameters = { model };
      ui.render({ append: jest.fn() }, document.nodes[1], document.nodes);
      const duration = selectFor('时长（秒）');
      expect(duration.options.map((option: any) => option.value)).toEqual([
        '4',
        '5',
        '6',
        '7',
        '8',
      ]);
      expect(duration.value).toBe('4');
      duration.value = '8';
      const modelSelect = selectFor('模型');
      modelSelect.value = model === '2.0' ? '2.5' : '2.0';
      modelSelect.events.change();
      expect(duration.options.map((option: any) => option.value)).toEqual([
        '4',
        '5',
        '6',
        '7',
        '8',
      ]);
      expect(duration.value).toBe('8');
      expect(duration.options[4].style.color).toBe('#ef6464');
    }
  );

  test.each(['generation', 'generationDraft'])(
    'local duration choices preserve an explicit long video in %s',
    (source) => {
      const { document, ui } = fixture();
      document.nodes[1][source] = {
        prompt: '家具入场',
        parameters: { model: '2.0', duration: 10 },
      };
      ui.render({ append: jest.fn() }, document.nodes[1], document.nodes);
      const duration = selectFor('时长（秒）');
      expect(duration.options.map((option: any) => option.value)).toEqual([
        '4',
        '5',
        '6',
        '7',
        '8',
        '10',
      ]);
      expect(duration.value).toBe('10');
      const model = selectFor('模型');
      model.value = '2.5';
      model.events.change();
      expect(duration.value).toBe('10');
      expect(duration.options.map((option: any) => option.value)).not.toContain('9');
    }
  );

  test.each([{ videoDurationOptions: undefined }, { videoDurationOptions: [4, 5, 6, 7, 8] }])(
    'shared video duration choices follow the host options: %j',
    ({ videoDurationOptions }) => {
      const { document, options } = fixture();
      document.nodes[1].generation.parameters = { model: '2.5' };
      const ui = createCanvasGenerationUiWithHost({
        ...options,
        web: true,
        videoDurationOptions,
        detectUiCutoutColor: jest.fn(),
      });
      ui.render({ append: jest.fn() }, document.nodes[1], document.nodes);
      const duration = selectFor('时长（秒）');
      expect(duration.options.map((option: any) => option.value)).toEqual(
        (videoDurationOptions || Array.from({ length: 27 }, (_, index) => index + 4)).map(String)
      );
      expect(duration.value).toBe('4');
    }
  );

  test.each([true, false])(
    'only an explicit unsubmitted rejection clears unknown state (%s)',
    async (explicit) => {
      const { options, ui, image } = imageFixture();
      const error = new Error('source changed before submission');
      if (explicit)
        Object.assign(error, {
          code: 'CANVAS_IMAGE_NOT_SUBMITTED',
          executionState: 'not_executed',
        });
      options.store.generateImage.mockRejectedValue(error);
      expect(await ui.runTemplateImage(image.id)).toBe(false);
      expect(options.store.generateImage).toHaveBeenCalledTimes(1);
      expect(ui.nodeState(image.id)?.status).toBe(explicit ? undefined : 'unknown');
    }
  );

  test('changing the displayed provider refuses submission without creating an unknown request', async () => {
    const { document, options, ui, image } = imageFixture();
    ui.render({ append: jest.fn() }, image, document.nodes);
    await Promise.resolve();
    options.store.imageModels.mockResolvedValue({
      ...imageModelsFixture(),
      provider: { source: 'maker', identity: 'changed' },
    });
    expect(await ui.runTemplateImage(image.id)).toBe(false);
    expect(options.store.generateImage).not.toHaveBeenCalled();
    expect(options.setError).toHaveBeenCalledWith(expect.stringContaining('配置已变化'));
    expect(ui.nodeState(image.id)).toBeUndefined();
  });

  test('changing size while model discovery is pending preserves the saved model', async () => {
    const { document, options, ui, image } = imageFixture();
    (image.generation as any).parameters = { model: 'gpt' };
    let complete!: (value: ReturnType<typeof imageModelsFixture>) => void;
    options.store.imageModels.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        })
    );
    ui.render({ append: jest.fn() }, image, document.nodes);
    const fields = elements.find((element) => element.className === 'generation-fields');
    const selects = elements.filter((element) => element.tag === 'select');
    selects[1].value = '2K';
    fields.events.change({ target: selects[1] });
    complete(imageModelsFixture());
    await Promise.resolve();
    expect(selects[0].value).toBe('gpt');
    options.store.imageModels.mockResolvedValue(imageModelsFixture());
    elements
      .find((element) => element.textContent === '刷新结果')
      .events.click({ stopPropagation() {} });
    await new Promise((resolve) => setImmediate(resolve));
    expect(options.store.generateImage.mock.calls[0][1]).toMatchObject({
      model: 'gpt',
      resolution: '2K',
    });
  });

  test.each([false, true])(
    'local image retry does not start a new generation, including merge icons: %s',
    async (mergeIcons) => {
      const { document, options, ui, image } = imageFixture();
      if (mergeIcons)
        configureMergeIcons(image as any, {
          stageCount: 2,
          instructions: '',
          series: [{ name: 'bread', stages: ['one', 'two'] }],
        });
      const attempt: any = {
        id: 'delivered-image',
        canvasId: document.id,
        kind: 'image',
        targetNodeId: image.id,
        prompt: image.generation.prompt,
        sourceImageId: image.id,
        sourceImagePath: image.assetPath,
        sourceImageIds: [image.id],
        sourceImagePaths: [image.assetPath],
        sourceSnapshots: [snapshotCanvasSource(image)],
        targetAssetPath: image.assetPath,
        status: 'failed',
        remoteStatus: 'succeeded',
        failureStage: 'download',
        deliveredAssetPath: 'assets/image/generated.png',
        updatedAt: new Date().toISOString(),
      };
      options.store.listGeneration.mockResolvedValue([attempt]);
      options.store.generationAction.mockResolvedValue({
        ...attempt,
        status: 'succeeded',
        resultAssetPath: 'assets/image/recovered.png',
      });
      await ui.restore();
      ui.render({ append: jest.fn() }, image, document.nodes);
      expect(elements.some((element) => element.textContent === '本地导入未完成')).toBe(true);
      elements
        .find((element) => element.textContent === '重试本地导入')
        .events.click({ stopPropagation() {} });
      await new Promise((resolve) => setImmediate(resolve));
      expect(options.store.generationAction).toHaveBeenCalledWith(document.id, attempt.id, 'retry');
      expect(options.store.generateImage).not.toHaveBeenCalled();
      if (!mergeIcons) expect(options.onGenerated).toHaveBeenCalledWith(image.id, 'image');
    }
  );

  test.each(['download', 'save'] as const)(
    'local image retry reports the real reason when recovery does not finish: %s',
    async (failure) => {
      const { document, options, ui, image } = imageFixture();
      const attempt: any = {
        id: 'delivered-image',
        canvasId: document.id,
        kind: 'image',
        targetNodeId: image.id,
        prompt: image.generation.prompt,
        sourceImageId: image.id,
        sourceImagePath: image.assetPath,
        sourceImageIds: [image.id],
        sourceImagePaths: [image.assetPath],
        sourceSnapshots: [snapshotCanvasSource(image)],
        targetAssetPath: image.assetPath,
        status: 'failed',
        remoteStatus: 'succeeded',
        failureStage: 'download',
        remoteAssetUrl: 'https://cdn.example/generated.png',
        updatedAt: new Date().toISOString(),
      };
      options.store.listGeneration.mockResolvedValue([attempt]);
      options.store.generationAction.mockResolvedValue(
        failure === 'download'
          ? {
              ...attempt,
              error:
                'fetch failed 图片请求已返回，不会重新生成；已保留原图片地址，可重试本地下载。',
            }
          : { ...attempt, status: 'succeeded', resultAssetPath: 'assets/image/recovered.png' }
      );
      await ui.restore();
      ui.render({ append: jest.fn() }, image, document.nodes);
      if (failure === 'save') options.flush.mockResolvedValue(false);
      elements
        .find((element) => element.textContent === '重试本地导入')
        .events.click({ stopPropagation() {} });
      await new Promise((resolve) => setImmediate(resolve));
      expect(options.store.generationAction).toHaveBeenCalledWith(document.id, attempt.id, 'retry');
      expect(options.store.generateImage).not.toHaveBeenCalled();
      expect(options.onGenerated).not.toHaveBeenCalled();
      const messages = options.setError.mock.calls.map(([message]: [string]) => message);
      expect(messages).not.toContain('图片已取回，但卡片或输入已变化，未覆盖当前内容。');
      if (failure === 'download')
        expect(options.setError).toHaveBeenCalledWith(
          '本地导入仍未完成：fetch failed 图片请求已返回，不会重新生成；已保留原图片地址，可重试本地下载。',
          'warning'
        );
      // A failed save keeps the page's own save error instead of overwriting it.
      else expect(options.setError).not.toHaveBeenCalled();
    }
  );

  test('unsubmitted manual inputs remain detectable after closing a panel, unlike unchanged caches', async () => {
    const { document, ui, image } = imageFixture(true);
    ui.render({ append: jest.fn() }, image, document.nodes);
    expect(ui.hasInputDraft()).toBe(false);
    const input = elements.find((element) => element.tag === 'textarea');
    const before = input.value;
    input.value = 'manual unsent prompt';
    input.events.input();
    expect(ui.hasInputDraft()).toBe(true);
    input.value = before;
    input.events.input();
    expect(ui.hasInputDraft()).toBe(false);
    await Promise.resolve();
    const fields = elements.find((element) => element.className === 'generation-fields');
    const model = elements.find((element) => element.tag === 'select');
    model.value = 'nanobanana';
    fields.events.change({ target: model });
    expect(ui.hasInputDraft()).toBe(true);
    model.value = 'auto';
    fields.events.change({ target: model });
    expect(ui.hasInputDraft()).toBe(false);
    elements
      .find((element) => element.title === '移除参考图 1')
      .events.click({ stopPropagation() {} });
    expect(ui.hasInputDraft()).toBe(true);
  });

  test('model selection records the previous saved image draft for undo', async () => {
    const { document, options, ui, image } = imageFixture();
    const draft = { operation: 'generate', prompt: 'existing', parameters: { model: 'auto' } };
    const node = Object.assign(image, { generationDraft: draft });
    const history: (typeof draft)[] = [];
    options.remember.mockImplementation(() => {
      history.push(structuredClone(node.generationDraft));
    });
    ui.render({ append: jest.fn() }, image, document.nodes);
    await Promise.resolve();
    const fields = elements.find((element) => element.className === 'generation-fields');
    const model = elements.find((element) => element.tag === 'select');
    model.value = 'nanobanana';
    fields.events.change({ target: model });
    expect(image).toMatchObject({
      generationDraft: { prompt: 'existing', parameters: { model: 'nanobanana' } },
    });
    expect(history).toEqual([
      { operation: 'generate', prompt: 'existing', parameters: { model: 'auto' } },
    ]);
    expect(options.markDirty).toHaveBeenCalledTimes(1);
    expect(ui.hasInputDraft()).toBe(false);
  });

  test('saved automatic image model uses the discovered service default', async () => {
    const { options, ui, image } = imageFixture();
    (image.generation as any).parameters = { model: 'auto' };
    await ui.runTemplateImage(image.id);
    expect(options.store.generateImage).toHaveBeenCalled();
    expect(options.store.generateImage.mock.calls[0][1].model).toBe('default');
  });

  test.each(['variant', 'outpaint', 'generate'])(
    '%s preserves edit instructions and only new generation receives asset defaults',
    async (operation) => {
      const { options, ui, image } = imageFixture();
      const prompt = '只去掉按钮文字和Icon，保留原底板、边框、底部厚度与阴影';
      image.generation.prompt = prompt;
      image.generation.operation = operation;
      await ui.runTemplateImage(image.id);
      const submitted = options.store.generateImage.mock.calls[0][1].prompt;
      if (operation === 'generate') {
        expect(submitted).toContain(prompt);
        expect(submitted).toContain('游戏素材约束：');
      } else {
        expect(submitted).toBe(prompt);
      }
    }
  );

  test('manual panels show explicit references in edge order and template generation respects removals', async () => {
    const { document, options, ui, image, source } = imageFixture(true);
    (image as any).referenceInput = { includeSelf: true };
    image.generation!.referenceImagePaths = [];
    const other = { ...source, id: 'other', assetPath: 'assets/image/other.png' };
    document.nodes.push(other);
    document.edges.unshift({
      id: 'other-edge',
      from: other.id,
      to: image.id,
      kind: 'image-variant',
    });
    ui.render({ append: jest.fn() }, image, document.nodes);
    expect(displayedPaths()).toEqual([other.assetPath, source.assetPath, image.assetPath]);
    elements
      .filter((element) => element.className === 'generation-reference-remove')
      .forEach((element) => element.events.click({ stopPropagation() {} }));
    elements = [];
    ui.render({ append: jest.fn() }, image, document.nodes);
    expect(displayedPaths()).toEqual([]);
    await ui.runTemplateImage(image.id);
    const input = options.store.generateImage.mock.calls[0][1];
    expect(input).toMatchObject({ operation: 'generate', referenceImagePaths: [] });
    expect(input.sourceImageIds).toBeUndefined();
    ui.resetDraft(image.id);
    (image as any).referenceInput.includeSelf = false;
    elements = [];
    ui.render({ append: jest.fn() }, image, document.nodes);
    expect(displayedPaths()).toEqual([other.assetPath, source.assetPath]);
  });

  test.each([
    { remove: false, imported: false },
    { remove: true, imported: false },
    { remove: true, imported: true },
  ])('manual refresh submits the displayed draft: %j', async ({ remove, imported }) => {
    const { document, options, ui, image } = imageFixture(imported);
    const before = structuredClone(document);
    const card = { append: jest.fn() };
    ui.render(card, image, document.nodes);
    expect(displayedPaths()).toEqual([image.assetPath, ...image.generation.referenceImagePaths]);
    if (remove) {
      elements
        .find((element) => element.title === '移除当前图片参考')
        .events.click({
          stopPropagation() {},
        });
      elements = [];
      ui.render(card, image, document.nodes);
      expect(displayedPaths()).toEqual(image.generation.referenceImagePaths);
    }
    await Promise.resolve();
    elements
      .find((element) => element.textContent === '刷新结果')
      .events.click({
        stopPropagation() {},
      });
    await new Promise((resolve) => setImmediate(resolve));
    expect(options.store.generateImage).toHaveBeenCalledTimes(1);
    const input = options.store.generateImage.mock.calls[0][1];
    expect(input.operation).toBe(remove ? 'generate' : 'variant');
    expect(input.sourceImageIds).toEqual(remove ? undefined : [image.id]);
    expect(input.sourceImagePaths).toEqual(remove ? undefined : [image.assetPath]);
    expect(input.referenceImagePaths).toEqual(image.generation.referenceImagePaths);
    expect(document).toEqual(before);
  });

  test('template refresh respects manual reference removals', async () => {
    const { document, options, ui, image, source } = imageFixture();
    ui.render({ append: jest.fn() }, image, document.nodes, undefined, {
      canSubmit: true,
      submit: async (execute) => {
        await execute();
      },
    });
    expect(displayedPaths()).toEqual([source.assetPath, image.assetPath]);
    elements
      .filter((element) => element.className === 'generation-reference-remove')
      .forEach((element) => element.events.click({ stopPropagation() {} }));
    await ui.runTemplateImage(image.id);
    expect(options.store.generateImage).toHaveBeenCalledWith(
      document.id,
      expect.objectContaining({
        targetNodeId: image.id,
        operation: 'generate',
      }),
      expect.any(AbortSignal)
    );
  });
});

test('template recovers an existing successful attempt without new paid generation', async () => {
  const { document, options, ui } = fixture();
  expect(await ui.runTemplateVideo('video', 4)).toBe(true);
  expect(options.store.createVideo).not.toHaveBeenCalled();
  expect(document.nodes[1].assetPath).toBe('new.mp4');
  expect(document.edges).toHaveLength(1);
});

test('history recovery updates only an unchanged target and never starts downstream work', async () => {
  const { document, attempt, options, ui } = fixture();
  Object.assign(attempt, {
    targetAssetPath: 'old.mp4',
    sourceSnapshots: [snapshotCanvasSource(document.nodes[0])],
  });
  expect(await ui.recoverVideo(attempt)).toBe(true);
  expect(document.nodes[1].assetPath).toBe('new.mp4');
  expect(options.store.createVideo).not.toHaveBeenCalled();
  expect(options.store.generationAction).not.toHaveBeenCalled();
});

test.each(['target', 'source', 'deleted', 'newer', 'canvas', 'snapshot', 'legacy'])(
  'history recovery preserves changed or unverifiable card: %s',
  async (change) => {
    const { document, attempt, options, ui } = fixture();
    Object.assign(attempt, {
      targetAssetPath: 'old.mp4',
      sourceSnapshots: [snapshotCanvasSource(document.nodes[0])],
    });
    if (change === 'target') document.nodes[1].assetPath = 'replacement.mp4';
    if (change === 'source') document.nodes[0].assetPath = 'replacement.png';
    if (change === 'deleted') document.nodes.pop();
    if (change === 'newer')
      options.store.listGeneration.mockResolvedValue([
        attempt,
        {
          ...attempt,
          id: 'newer',
          createdAt: new Date(Date.parse(attempt.createdAt) + 1000).toISOString(),
        },
      ]);
    if (change === 'canvas') attempt.canvasId = 'different';
    if (change === 'snapshot') delete (attempt as any).sourceSnapshots;
    if (change === 'legacy') delete (attempt as any).targetAssetPath;
    const before = JSON.stringify(document);
    expect(await ui.recoverVideo(attempt)).toBe(false);
    expect(JSON.stringify(document)).toBe(before);
    expect(options.store.createVideo).not.toHaveBeenCalled();
  }
);

test('failed video with a task ID queries instead of submitting a second paid job', async () => {
  const { options, ui } = fixture('failed');
  expect(await ui.runTemplateVideo('video', 4)).toBe(true);
  expect(options.store.createVideo).not.toHaveBeenCalled();
  expect(options.store.generationAction).toHaveBeenCalledWith('canvas', 'attempt', 'query');
});

test('reopening after rejected recovery never overwrites a manual replacement', async () => {
  const { document, attempt, options, ui } = fixture();
  document.nodes[1].assetPath = 'replacement.mp4';
  expect(await ui.recoverVideo(attempt)).toBe(false);
  await createCanvasGenerationUi(options).restore();
  expect(document.nodes[1].assetPath).toBe('replacement.mp4');
  expect(options.store.createVideo).not.toHaveBeenCalled();
});

test('historical video occupancy does not block an explicit submission', async () => {
  const { options } = fixture();
  options.store.listGeneration.mockResolvedValue([]);
  const videoHistory = jest.fn(async () => ({ busy: { reason: '等待原任务' } }));
  const ui = createCanvasGenerationUi({ ...options, store: { ...options.store, videoHistory } });
  expect(await ui.runTemplateVideo('video', 4)).toBe(true);
  expect(videoHistory).not.toHaveBeenCalled();
  expect(options.store.createVideo).toHaveBeenCalledTimes(1);
});

test('credits belong to the displayed result, not its source or a later attempt', async () => {
  const { document, attempt, ui } = fixture();
  Object.assign(attempt, { credits: 605 });
  await ui.restore();
  expect(ui.creditsLabel(document.nodes[0])).toBeUndefined();
  expect(ui.creditsLabel(document.nodes[1])).toBe('积分：605');
  document.nodes[1].generation.attemptId = 'another-attempt';
  expect(ui.creditsLabel(document.nodes[1])).toBe('积分：未返回');
});

test.each([undefined, -1, '20', NaN, Infinity, 0, 20])(
  'credits display does not treat missing or invalid values as free: %s',
  async (credits) => {
    const { document, attempt, ui } = fixture();
    Object.assign(attempt, { credits });
    await ui.restore();
    expect(ui.creditsLabel(document.nodes[1])).toBe(
      credits === 0 || credits === 20 ? '积分：' + credits : '积分：未返回'
    );
  }
);

test('restoring a two-image video keeps both source links without paid regeneration', async () => {
  const { document, attempt, options, ui } = fixture();
  document.nodes.push({
    id: 'tail',
    type: 'image',
    assetPath: 'assets/image/tail.png',
    x: 0,
    y: 300,
    width: 300,
  });
  document.edges.push({ id: 'tail-edge', from: 'tail', to: 'video', kind: 'image-to-video' });
  Object.assign(attempt, {
    sourceImageIds: ['head', 'tail'],
    sourceImagePaths: ['assets/image/new.png', 'assets/image/tail.png'],
    sourceSnapshots: [
      snapshotCanvasSource(document.nodes[0]),
      snapshotCanvasSource(document.nodes[2]),
    ],
  });
  expect(await ui.runTemplateVideo('video', 4)).toBe(true);
  expect(document.nodes[1].generation.sourceImageIds).toEqual(['head', 'tail']);
  expect(document.edges.map((edge: any) => edge.from)).toEqual(['head', 'tail']);
  expect(options.store.createVideo).not.toHaveBeenCalled();
});

function twoFrameFixture() {
  const fixtureResult = fixture();
  const { document, options } = fixtureResult;
  delete document.templateFlow;
  const head = document.nodes[0];
  const video = document.nodes[1];
  const tail = { ...head, id: 'tail', assetPath: 'assets/image/tail.png' };
  document.nodes.unshift(tail);
  document.edges.unshift({ id: 'tail-edge', from: tail.id, to: video.id, kind: 'image-to-video' });
  video.generation = {
    prompt: '从灰狼变为狼王',
    sourceImageId: head.id,
    sourceImageIds: [head.id, tail.id],
    parameters: { mode: 'first_last_frame' },
  };
  options.store.listGeneration.mockResolvedValue([]);
  options.store.createVideo.mockImplementation(async (canvasId, input) => {
    const result = {
      ...fixtureResult.attempt,
      ...input,
      canvasId,
      targetAssetPath: video.assetPath || '',
      parameters: { mode: input.mode },
      sourceSnapshots: input.sourceImageIds.map((id: string) =>
        snapshotCanvasSource(document.nodes.find((node: any) => node.id === id))
      ),
    };
    options.store.listGeneration.mockResolvedValue([result]);
    return result;
  });
  return { ...fixtureResult, head, tail, video };
}

test('two-frame workflow submits all current references in role order and invalidates on tail changes', async () => {
  const { document, ui, options, tail, video } = twoFrameFixture();
  expect(await ui.runTemplateVideo('video', 4)).toBe(true);
  expect(options.store.createVideo).toHaveBeenCalledWith(
    'canvas',
    expect.objectContaining({
      mode: 'first_last_frame',
      sourceImageIds: ['head', 'tail'],
      sourceImagePaths: ['assets/image/new.png', 'assets/image/tail.png'],
      targetNodeId: 'video',
    }),
    expect.any(AbortSignal)
  );
  expect(video.generation.parameters.mode).toBe('first_last_frame');
  expect(video.sourceSnapshots).toHaveLength(2);
  expect(canvasNeedsProcessing(document, video)).toBe(false);
  tail.assetPath = 'assets/image/changed-tail.png';
  expect(canvasNeedsProcessing(document, video)).toBe(true);
  expect(video.assetPath).toBe('new.mp4');
});

test('a missing tail never silently degrades into a paid single-image request', async () => {
  const { document, ui, options } = twoFrameFixture();
  document.edges = document.edges.filter((edge: any) => edge.from !== 'tail');
  expect(await ui.runTemplateVideo('video', 4)).toBe(false);
  expect(options.store.createVideo).not.toHaveBeenCalled();
  expect(options.setError).toHaveBeenCalledWith(expect.stringContaining('两张'));
});

test('unsettled video from an old tail blocks resubmission even when the first frame is unchanged', async () => {
  const { ui, options, attempt } = twoFrameFixture();
  options.store.listGeneration.mockResolvedValue([
    {
      ...attempt,
      status: 'unknown',
      sourceImageIds: ['head', 'tail'],
      sourceImagePaths: ['assets/image/new.png', 'assets/image/old-tail.png'],
      parameters: { mode: 'first_last_frame' },
    } as any,
  ]);
  expect(await ui.runTemplateVideo('video', 4)).toBe(false);
  expect(options.store.createVideo).not.toHaveBeenCalled();
});

test.each(['head', 'tail'])(
  'restoring a result does not reconnect the removed %s reference',
  async (removedId) => {
    const { ui, document, options, attempt, head, tail, video } = twoFrameFixture();
    Object.assign(attempt, {
      sourceImageIds: [head.id, tail.id],
      sourceImagePaths: [head.assetPath, tail.assetPath],
      sourceSnapshots: [snapshotCanvasSource(head), snapshotCanvasSource(tail)],
      targetAssetPath: '',
    });
    delete video.assetPath;
    document.edges = document.edges.filter((edge: any) => edge.from !== removedId);
    const edgesBefore = structuredClone(document.edges);
    options.store.listGeneration.mockResolvedValue([attempt]);
    await ui.restore();
    expect(video.assetPath).toBeUndefined();
    expect(document.edges).toEqual(edgesBefore);
    expect(video.generation.attemptId).toBeUndefined();
    expect(options.store.createVideo).not.toHaveBeenCalled();
  }
);

test('legacy multi-image recovery with missing sources leaves the result only in history', async () => {
  const { ui, document, options, attempt, head, tail, video } = twoFrameFixture();
  Object.assign(attempt, {
    sourceImageIds: [head.id, tail.id],
    sourceImagePaths: [head.assetPath, tail.assetPath],
    sourceSnapshot: snapshotCanvasSource(head),
  });
  delete video.assetPath;
  document.nodes = document.nodes.filter((node: any) => node.id !== tail.id);
  document.edges = document.edges.filter((edge: any) => edge.from !== tail.id);
  options.store.listGeneration.mockResolvedValue([attempt]);
  await ui.restore();
  expect(video.sourceSnapshots).toBeUndefined();
  expect(video.assetPath).toBeUndefined();
  expect(video.generation.attemptId).toBeUndefined();
  expect(options.store.createVideo).not.toHaveBeenCalled();
});

test('tail changes during generation preserve the old card and keep the new result in history', async () => {
  const { ui, options, attempt, head, tail, video } = twoFrameFixture();
  const snapshots = [snapshotCanvasSource(head), snapshotCanvasSource(tail)];
  const before = structuredClone(video);
  options.store.createVideo.mockImplementation(async (canvasId, input) => {
    const result = {
      ...attempt,
      ...input,
      canvasId,
      targetAssetPath: video.assetPath || '',
      parameters: { mode: input.mode },
      sourceSnapshots: snapshots,
    };
    options.store.listGeneration.mockResolvedValue([result]);
    tail.assetPath = 'assets/image/changed-during-generation.png';
    return result;
  });
  expect(await ui.runTemplateVideo(video.id, 4)).toBe(false);
  expect(video).toEqual(before);
  expect(await options.store.listGeneration()).toEqual([
    expect.objectContaining({
      id: attempt.id,
      status: 'succeeded',
      resultAssetPath: 'new.mp4',
      sourceSnapshots: snapshots,
      sourceImagePaths: ['assets/image/new.png', 'assets/image/tail.png'],
    }),
  ]);
  expect(options.store.createVideo).toHaveBeenCalledTimes(1);
  expect(options.onGenerated).not.toHaveBeenCalled();
});

test('template queries pending task at 120 seconds without resubmitting', async () => {
  jest.useFakeTimers();
  try {
    const { options, ui } = fixture('pending');
    const pending = ui.runTemplateVideo('video', 4);
    await jest.advanceTimersByTimeAsync(119999);
    expect(options.store.generationAction).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(await pending).toBe(true);
    expect(options.store.generationAction).toHaveBeenCalledWith('canvas', 'attempt', 'query');
    expect(options.store.createVideo).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test('unknown task without task ID stops without submitting', async () => {
  const { attempt, options, ui } = fixture('unknown');
  attempt.taskId = '';
  expect(await ui.runTemplateVideo('video', 4)).toBe(false);
  expect(options.store.createVideo).not.toHaveBeenCalled();
  expect(options.store.generationAction).not.toHaveBeenCalled();
});

test('user template resolves the current connected image and reuses stored video parameters', async () => {
  const { document, options, ui, attempt } = fixture();
  delete document.templateFlow;
  document.nodes[1].generation.parameters = {
    model: '2.0',
    resolution: '480p',
    duration: 7,
    ratio: '1:1',
  };
  options.store.listGeneration.mockResolvedValue([]);
  expect(await ui.runTemplateVideo('video', 4, true)).toBe(true);
  expect(options.store.createVideo).toHaveBeenCalledWith(
    'canvas',
    expect.objectContaining({
      sourceImagePath: 'assets/image/new.png',
      sourceImageId: 'head',
      targetNodeId: 'video',
      model: '2.0',
      resolution: '480p',
      duration: 7,
      ratio: '1:1',
    }),
    expect.any(AbortSignal)
  );
  expect(document.nodes).toHaveLength(2);
  expect(document.nodes[1].generation.parameters.duration).toBe(7);
  expect(document.nodes[1].generation.attemptId).toBe(attempt.id);
});

test('an already applied success is not reused as a new generation for a pending card', async () => {
  const { document, options, ui, attempt } = fixture();
  document.nodes[1].generation.attemptId = attempt.id;
  document.nodes[1].templatePending = true;
  const next = {
    ...attempt,
    id: 'new-attempt',
    createdAt: new Date(Date.parse(attempt.createdAt) + 1).toISOString(),
  };
  options.store.createVideo.mockImplementation(async () => {
    options.store.listGeneration.mockResolvedValue([next, attempt]);
    return next;
  });
  expect(await ui.runTemplateVideo('video', 6, true)).toBe(true);
  expect(options.store.createVideo).toHaveBeenCalledTimes(1);
  expect(options.store.createVideo.mock.calls[0][1].duration).toBe(6);
  expect(document.nodes[1].generation.attemptId).toBe('new-attempt');
});

test('an explicitly authorized long video is not shortened by local duration choices', async () => {
  const { document, options, ui } = fixture();
  delete document.templateFlow;
  options.store.listGeneration.mockResolvedValue([]);
  expect(await ui.runTemplateVideo('video', 10, true, true)).toBe(true);
  expect(options.store.createVideo).toHaveBeenCalledWith(
    'canvas',
    expect.objectContaining({ duration: 10, userConfirmed: true }),
    expect.any(AbortSignal)
  );
});

test('a ten-second native video names its cost and cancellation submits nothing', async () => {
  const { document, options, ui } = fixture();
  delete document.templateFlow;
  document.nodes[1].generation.parameters = { model: '2.0', duration: 10 };
  options.store.listGeneration.mockResolvedValue([]);
  const globals = globalThis as { window?: unknown };
  const previous = globals.window;
  const confirm = jest.fn(() => false);
  globals.window = { confirm };
  try {
    expect(await ui.runTemplateVideo('video', 10)).toBe(false);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('2000'));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('实际以平台扣费为准'));
    expect(options.store.createVideo).not.toHaveBeenCalled();
  } finally {
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  }
});

test('noninteractive video reports missing authorization without opening a confirmation dialog', async () => {
  const { document, options, ui } = fixture();
  delete document.templateFlow;
  document.nodes[1].generation.parameters = { model: '2.0', duration: 10 };
  options.store.listGeneration.mockResolvedValue([]);
  const globals = globalThis as { window?: unknown };
  const previous = globals.window;
  const confirm = jest.fn(() => {
    throw new Error('unexpected dialog');
  });
  globals.window = { confirm };
  try {
    expect(await ui.runTemplateVideo('video', 10, false, true)).toBe(false);
    expect(options.setError).toHaveBeenCalledWith(expect.stringContaining('--allow-paid'));
    expect(confirm).not.toHaveBeenCalled();
    expect(options.store.createVideo).not.toHaveBeenCalled();
  } finally {
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  }
});

test('changing the input never bypasses an unresolved task for the old input', async () => {
  const { options, ui, attempt } = fixture('unknown');
  attempt.sourceImagePath = 'old-image.png';
  expect(await ui.runTemplateVideo('video', 4)).toBe(false);
  expect(options.store.createVideo).not.toHaveBeenCalled();
  expect(options.setError).toHaveBeenCalledWith(expect.stringContaining('旧来源'));
});

test('image continuation recovers only its recorded parameters and reference images', async () => {
  const { document, options, ui } = fixture();
  delete document.templateFlow;
  const target = document.nodes[1];
  target.type = 'image';
  target.generation = {
    prompt: '游戏剑士换红色护甲',
    operation: 'variant',
    attemptId: 'recorded',
    sourceImageId: 'head',
  };
  document.edges[0].kind = 'image-variant';
  const recorded: any = {
    id: 'recorded',
    canvasId: 'canvas',
    targetNodeId: 'video',
    kind: 'image',
    status: 'succeeded',
    parameters: { model: 'gpt', resolution: '2K', aspectRatio: '3:2', userConfirmed: true },
    referenceImagePaths: ['assets/image/reference.png'],
  };
  options.store.listGeneration.mockResolvedValue([recorded]);
  options.store.generateImage.mockImplementation(async (canvasId, input) => ({
    ...input,
    id: 'new-image',
    canvasId,
    kind: 'image',
    status: 'succeeded',
    resultAssetPath: 'result.png',
    parameters: {
      model: input.model,
      resolution: input.resolution,
      aspectRatio: input.aspectRatio,
    },
  }));
  expect(await ui.runTemplateImage('video')).toBe(true);
  expect(options.store.generateImage).toHaveBeenCalledWith(
    'canvas',
    expect.objectContaining({
      targetNodeId: 'video',
      sourceImagePath: 'assets/image/new.png',
      model: 'gpt',
      resolution: '2K',
      aspectRatio: '3:2',
      referenceImagePaths: ['assets/image/reference.png'],
    }),
    expect.any(AbortSignal)
  );
  expect(options.store.generateImage.mock.calls[0][1].userConfirmed).toBeUndefined();
  expect(target.generation.referenceImagePaths).toEqual(['assets/image/reference.png']);
  expect(document.nodes).toHaveLength(2);
});

test('restore fills reusable settings only from the exact applied attempt, never payment consent', async () => {
  const { document, options, ui, attempt } = fixture();
  document.nodes[1].generation.attemptId = attempt.id;
  options.store.listGeneration.mockResolvedValue([
    { ...attempt, parameters: { model: '2.5', duration: 7, userConfirmed: true } } as any,
  ]);
  await ui.restore();
  expect(document.nodes[1].generation.parameters).toEqual({ model: '2.5', duration: 7 });
});

test('failed paid generation is not automatically retried within a workflow run', async () => {
  const { options, ui } = fixture('failed');
  options.store.listGeneration.mockResolvedValue([]);
  expect(await ui.runTemplateVideo('video', 4)).toBe(true);
  expect(options.store.createVideo).toHaveBeenCalledTimes(1);
  expect(options.store.generationAction).toHaveBeenCalledWith('canvas', 'attempt', 'query');
});

test('template video submits visible prompt without hidden constraints', async () => {
  const { options, ui } = fixture('failed');
  options.store.listGeneration.mockResolvedValue([]);

  await ui.runTemplateVideo('video', 4);

  const input = options.store.createVideo.mock.calls[0][1];
  expect(input.prompt).toBe('挥剑');
});

test('page restore does not overwrite template results or advance paid workflow', async () => {
  const { document, options, ui } = fixture();
  document.templateFlow.videoId = 'video';
  await ui.restore();
  expect(document.nodes[1].assetPath).toBe('old.mp4');
  expect(options.store.createVideo).not.toHaveBeenCalled();
});

test('page restore does not recreate explicitly deleted generation results', async () => {
  const { document, ui } = fixture();
  delete document.templateFlow;
  document.deletedGenerationIds = ['attempt'];
  await ui.restore();
  expect(document.nodes[1].assetPath).toBe('old.mp4');
});

test('page restore does not recreate a deleted generation target', async () => {
  const { document, ui } = fixture();
  delete document.templateFlow;
  document.nodes.pop();
  await ui.restore();
  expect(document.nodes).toHaveLength(1);
});

test.each(['pending', 'running', 'unknown', 'failed', 'canceled'])(
  'exposes %s only on its target card',
  async (status) => {
    const { ui } = fixture(status);
    await ui.restore();
    expect(ui.nodeState('video')).toEqual({ status, canQuery: true });
    expect(ui.nodeState('head')).toBeUndefined();
  }
);

test('unknown history does not lock adjustment; only querying expires after six hours', async () => {
  jest.useFakeTimers();
  try {
    const { ui, attempt, options } = fixture('unknown');
    await ui.restore();
    expect(ui.hasUnsettledResult('video')).toBe(false);
    await jest.advanceTimersByTimeAsync(600_000);
    expect(ui.nodeState('video')).toEqual({ status: 'unknown', canQuery: true });
    await jest.advanceTimersByTimeAsync(21_000_000);
    expect(ui.nodeState('video')).toEqual({ status: 'unknown', canQuery: false });
    await ui.queryNode('video');
    expect(options.store.generationAction).not.toHaveBeenCalled();
    expect(attempt.status).toBe('unknown');
  } finally {
    jest.useRealTimers();
  }
});

test('pending queries continue beyond ten minutes and stop immediately on request', async () => {
  jest.useFakeTimers();
  try {
    const { options, ui, attempt } = fixture('pending');
    options.store.generationAction.mockResolvedValue(attempt);
    const completed = jest.fn();
    const running = ui.runTemplateVideo('video', 4).then(completed);
    await jest.advanceTimersByTimeAsync(600_000);
    expect(completed).not.toHaveBeenCalled();
    expect(ui.canStopWaiting('video')).toBe(true);
    ui.stopWaiting('video');
    await running;
    expect(completed).toHaveBeenCalledWith(false);
    expect(ui.isBusy).toBe(false);
    const calls = options.store.generationAction.mock.calls.length;
    await jest.advanceTimersByTimeAsync(600_000);
    expect(options.store.generationAction).toHaveBeenCalledTimes(calls);
    expect(options.store.createVideo).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test('stopping during history lookup prevents a later paid submission', async () => {
  const { options, ui } = fixture();
  let finishLookup!: (attempts: any[]) => void;
  options.store.listGeneration.mockImplementation(
    () =>
      new Promise((resolve) => {
        finishLookup = resolve;
      })
  );
  const running = ui.runTemplateVideo('video', 4, true);
  ui.stopWaiting('video');
  finishLookup([]);
  expect(await running).toBe(false);
  expect(options.store.createVideo).not.toHaveBeenCalled();
});

test.each(['stop', 'timeout'])(
  'submission releases waiting on %s and does not restore a late result',
  async (method) => {
    jest.useFakeTimers();
    try {
      const { document, options, ui, attempt } = fixture('running');
      attempt.taskId = '';
      attempt.resultAssetPath = '';
      options.store.listGeneration.mockResolvedValue([]);
      let finishSubmission!: (result: typeof attempt) => void;
      options.store.createVideo.mockImplementation(() => {
        options.store.listGeneration.mockResolvedValue([attempt]);
        return new Promise((resolve) => {
          finishSubmission = resolve;
        });
      });
      options.store.generationAction.mockResolvedValue(attempt);
      const before = structuredClone(document);
      const running = ui.runTemplateVideo('video', 4);
      await jest.advanceTimersByTimeAsync(0);
      expect(ui.canStopWaiting('video')).toBe(true);
      if (method === 'stop') ui.stopWaiting('video');
      else await jest.advanceTimersByTimeAsync(300_000);
      expect(await running).toBe(false);
      expect(ui.isNodeBusy('video')).toBe(false);
      expect(ui.isBusy).toBe(false);
      expect(options.store.createVideo.mock.calls[0][2]?.aborted).toBe(true);
      expect(document).toEqual(before);
      const lateResult = {
        ...attempt,
        status: 'succeeded',
        taskId: 'late-task',
        resultAssetPath: 'late.mp4',
      };
      options.store.listGeneration.mockResolvedValue([lateResult]);
      finishSubmission(lateResult);
      await jest.advanceTimersByTimeAsync(0);
      await ui.restore();
      expect(document).toEqual(before);
      expect(ui.nodeState('video')).toEqual({ status: 'canceled', canQuery: true });
      expect(ui.queueBlockReason('video')).toBeDefined();
      expect(options.store.createVideo).toHaveBeenCalledTimes(1);
      expect(options.store.generationAction).toHaveBeenCalledWith('canvas', attempt.id, 'cancel');
      expect(options.onGenerated).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  }
);

test('stopping an in-flight query releases the card and ignores its late success', async () => {
  jest.useFakeTimers();
  try {
    const { document, options, ui, attempt } = fixture('pending');
    let finishQuery!: (result: typeof attempt) => void;
    options.store.generationAction.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishQuery = resolve;
        })
    );
    const before = structuredClone(document);
    await ui.restore();
    const running = ui.queryNode('video');
    expect(ui.canStopWaiting('video')).toBe(true);
    ui.stopWaiting('video');
    finishQuery({ ...attempt, status: 'succeeded', resultAssetPath: 'late.mp4' });
    await running;
    expect(ui.isBusy).toBe(false);
    expect(document).toEqual(before);
    expect(options.onGenerated).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test.each(['unknown', 'failed', 'canceled'])(
  'automatic group pauses a first %s video response even with task ID',
  async (status) => {
    const { ui, options } = fixture(status);
    options.store.listGeneration.mockResolvedValueOnce([]);
    expect(await ui.runTemplateVideo('video', 4, true)).toBe(false);
    expect(options.store.createVideo).toHaveBeenCalledTimes(1);
    expect(options.store.generationAction).not.toHaveBeenCalled();
    expect(options.onGenerated).not.toHaveBeenCalled();
  }
);

test('confirmed queue retries an unsent local video failure and keeps the submission error', async () => {
  const { ui, options, attempt } = fixture('failed');
  attempt.taskId = undefined;
  attempt.executionState = 'not_executed';
  attempt.error = 'Cannot resolve user_id';
  attempt.resultAssetPath = undefined;
  await ui.restore();
  expect(ui.nodeState('video')).toEqual({ status: 'failed', canQuery: false });
  expect(ui.queueBlockReason('video')).toBeUndefined();
  const retry = {
    ...attempt,
    id: 'retry',
    createdAt: new Date(Date.now() + 1000).toISOString(),
  };
  options.store.listGeneration.mockResolvedValue([attempt]);
  options.store.createVideo.mockImplementation(async () => {
    options.store.listGeneration.mockResolvedValue([retry, attempt]);
    return retry;
  });
  expect(await ui.runTemplateVideo('video', 4, true)).toBe(false);
  expect(options.store.createVideo).toHaveBeenCalledTimes(1);
  expect(options.store.generationAction).not.toHaveBeenCalled();
  const messages = options.setError.mock.calls.map((call) => String(call[0]));
  expect(messages.join('\n')).toContain('Cannot resolve user_id');
  expect(messages.join('\n')).not.toContain('视频结果未确认');
});

test('a remote failed video still blocks the confirmed queue', async () => {
  const { ui } = fixture('failed');
  await ui.restore();
  expect(ui.queueBlockReason('video')).toContain('卡片结果未确认');
  expect(ui.nodeState('video')).toEqual({ status: 'failed', canQuery: true });
});

test.each(['项目授权失败', 'reference=-326001', 'MCP error -32600: 项目授权失败'])(
  'unknown image result stays locked despite diagnostic text %s',
  async (error) => {
    const { ui, attempt, document, options } = fixture('unknown');
    attempt.kind = 'image';
    attempt.toolName = 'generate_image';
    attempt.taskId = undefined;
    attempt.executionState = 'unknown';
    attempt.targetNodeId = 'head';
    attempt.error = error;
    document.nodes[0].templatePending = true;
    await ui.restore();
    expect(ui.queueBlockReason('head')).toBeDefined();
    expect(ui.hasUnsettledResult('head')).toBe(true);
    await ui.runTemplateImage('head');
    expect(options.store.generateImage).not.toHaveBeenCalled();
  }
);

test('overlay queries an existing video task without submitting generation', async () => {
  const { ui, options } = fixture('unknown');
  await ui.restore();
  await ui.queryNode('video');
  expect(options.store.generationAction).toHaveBeenCalledWith('canvas', 'attempt', 'query');
  expect(options.store.createVideo).not.toHaveBeenCalled();
  expect(ui.nodeState('video')).toBeUndefined();
});

test.each([
  { status: 'unknown', executionState: 'unknown', expected: 'unknown' },
  { status: 'failed', executionState: 'unknown', expected: 'blocked' },
  { status: 'failed', executionState: 'not_executed', expected: 'released' },
  { status: 'running', executionState: undefined, expected: 'blocked' },
])(
  '015 forced recovery never replays an uncertain paid image: %j',
  async ({ status, executionState, expected }) => {
    const { document, options } = fixture();
    const attempt = {
      id: 'uncertain-image',
      canvasId: document.id,
      targetNodeId: 'image',
      kind: 'image',
      status,
      executionState,
      createdAt: new Date().toISOString(),
      error: 'upstream result unknown',
    };
    options.store.listGeneration.mockResolvedValue([attempt] as any);
    const ui = createCanvasGenerationUi(options);
    expect(await ui.recoverForRetry('image', true)).toBe(expected);
    expect(options.store.generateImage).not.toHaveBeenCalled();
    if (status === 'running') expect(await ui.recoverForRetry('image')).toBe('waiting');
    else if (expected !== 'released') expect(ui.queueBlockReason('image')).toBeTruthy();
  }
);

test('a succeeded original-pixel UI result with the wrong size blocks recovery without regeneration', async () => {
  const { document, options } = fixture();
  const wrong = {
    id: 'wrong-ui-pixels',
    kind: 'image',
    canvasId: document.id,
    targetNodeId: 'head',
    status: 'succeeded',
    createdAt: new Date().toISOString(),
    resultAssetPath: 'assets/image/wrong.png',
    resultImageInfo: { width: 2048, height: 1152 },
    parameters: { targetSize: '1920x1080', preserveOriginalPixels: true },
    uiAtlasPlan: { slots: [{ role: 'background' }] },
  };
  options.store.listGeneration.mockResolvedValue([wrong] as any);
  const ui = createCanvasGenerationUi(options);
  expect(await ui.recoverForRetry('head')).toBe('blocked');
  expect(options.store.generateImage).not.toHaveBeenCalled();
  expect(options.setError).toHaveBeenCalledWith(expect.stringContaining('像素尺寸与原稿不一致'));
});

test.each([
  ['host id', (id: string) => 'result-' + id, 'result-attempt'],
  ['no hook', undefined, 'new-id'],
  ['taken id', () => 'head', 'new-id'],
])(
  'a new image result card takes the host node id (%s)',
  async (_label, resultNodeId, expected) => {
    const { document, attempt, options } = fixture();
    delete document.templateFlow;
    Object.assign(attempt, {
      kind: 'image',
      targetNodeId: undefined,
      targetAssetPath: undefined,
      resultAssetPath: 'assets/image/result.png',
      prompt: 'result',
    });
    const ui = createCanvasGenerationUi({ ...options, resultNodeId });
    await ui.restore();
    const created = document.nodes.find((node: any) => node.generation?.attemptId === 'attempt');
    expect(created?.id).toBe(expected);
  }
);
