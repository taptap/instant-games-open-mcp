import type { CanvasNode } from '../contracts.js';
import type { SequenceRunView, SequenceSettings, SequenceCardSource } from './sequence.js';
import type { createSequenceUiControllerWithMedia } from './sequenceUi.js';
import type { openFrameEditor } from './frameEditor.js';
import { canvasCachedImage, canvasWhenImageReady } from './mediaReuse.js';

export function renderSequenceResult(
  card: HTMLElement,
  node: { frameSetInfo?: CanvasNode['frameSetInfo']; sourceStale?: boolean },
  source: SequenceCardSource | undefined,
  run: SequenceRunView | undefined,
  atlasUrl: string | undefined,
  _onSetting: (key: keyof SequenceSettings, value: unknown) => void,
  onAction: (action: string) => void,
  mediaUrl?: (path: string) => string
): void {
  const label = document.createElement('div');
  label.className = 'sequence-source-label';
  label.textContent = source ? '视频源：' + source.title : '视频来源缺失';
  if (node.frameSetInfo?.pages && node.frameSetInfo.pages > 1)
    label.textContent += ' · 共 ' + node.frameSetInfo.pages + ' 张图集';
  if (node.frameSetInfo?.missingPages?.length) label.textContent += ' · 图集缺失，预览不完整';
  if (node.sourceStale && node.frameSetInfo) {
    const stale = document.createElement('small');
    stale.className = 'generation-status generation-status-stale';
    stale.textContent = '视频源已变化，当前序列帧仍保留；点击编辑后重新处理。';
    card.append(stale);
  }
  const grid = document.createElement('div');
  grid.className = 'sequence-result-grid';
  grid.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) event.stopPropagation();
  });
  if (node.frameSetInfo && atlasUrl) {
    // Panning re-renders the card; a cached decoded atlas redraws in the same frame instead of flashing.
    const atlas = canvasCachedImage(atlasUrl);
    const info = node.frameSetInfo;
    const canvases = info.frames.map((frame, index) => {
      const tile = document.createElement('figure');
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 120;
      const caption = document.createElement('figcaption');
      caption.textContent = String(index + 1);
      tile.append(canvas, caption);
      grid.append(tile);
      return {
        canvas,
        frame,
        atlas: frame.atlasPath && mediaUrl ? canvasCachedImage(mediaUrl(frame.atlasPath)) : atlas,
      };
    });
    const paint = () => {
      for (const { canvas, frame, atlas } of canvases) {
        if (!atlas.complete || !atlas.naturalWidth) continue;
        canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
        // Trimmed sheet frames are drawn at their offset inside the untrimmed source box.
        const boxWidth = frame.sourceWidth || frame.width;
        const boxHeight = frame.sourceHeight || frame.height;
        const scale = Math.min(canvas.width / boxWidth, canvas.height / boxHeight);
        canvas
          .getContext('2d')
          ?.drawImage(
            atlas,
            frame.x,
            frame.y,
            frame.width,
            frame.height,
            (canvas.width - boxWidth * scale) / 2 + (frame.offsetX || 0) * scale,
            (canvas.height - boxHeight * scale) / 2 + (frame.offsetY || 0) * scale,
            frame.width * scale,
            frame.height * scale
          );
      }
    };
    for (const image of new Set(canvases.map((item) => item.atlas)))
      canvasWhenImageReady(image, paint, () => {
        grid.textContent = '帧集图片读取失败，请点击编辑检查。';
      });
  } else {
    grid.classList.add('sequence-result-empty');
    grid.textContent =
      run?.status === 'failed' ? '处理未完成，点击编辑重试' : '尚无帧集，点击编辑开始';
  }
  const edit = document.createElement('button');
  edit.className = 'sequence-edit-button';
  edit.type = 'button';
  edit.textContent = '编辑';
  edit.addEventListener('pointerdown', (event) => event.stopPropagation());
  edit.addEventListener('click', (event) => {
    event.stopPropagation();
    onAction('edit');
  });
  card.append(label, grid, edit);
  if (node.frameSetInfo) {
    const animate = document.createElement('button');
    animate.type = 'button';
    animate.className = 'sequence-animation-button';
    animate.textContent = '创建动画卡';
    animate.addEventListener('click', (event) => {
      event.stopPropagation();
      onAction('animation');
    });
    card.append(animate);
  }
}

export function createSequenceEditor(options: {
  maxFrames: number;
  frameCollection: ReturnType<
    typeof import('../features/frameCollection.js').createFrameCollection
  >;
  backgroundRemoval: ReturnType<typeof import('./backgroundRemoval.js').createBackgroundRemoval>;
  openBackgroundEditor: typeof import('./backgroundUi.js').openBackgroundEditor;
  openFrameEditor: typeof openFrameEditor;
  controller: ReturnType<typeof createSequenceUiControllerWithMedia>;
  mediaUrl: (path: string) => string;
  actions: (
    run: SequenceRunView | undefined,
    saved: boolean,
    cutout: boolean
  ) => Array<{ label: string; action: string; disabled?: boolean }>;
}) {
  let activeId: string | undefined;
  let selectedFrame = 0;
  let playback: ReturnType<typeof setInterval> | undefined;
  let renderVersion = 0;
  let pendingClose = false;
  let restoreFocus: HTMLElement | null = null;
  let lockRatio = true;
  let tab: 'edit' | 'organize' = 'edit';
  let selected = new Set<number>();
  let anchor = 0;
  let speed = 1;
  let stageBackdrop: 'checker' | 'black' | 'white' | 'green' = 'checker';
  let onion = false;
  let onionOpacity = 0.25;
  let localError = '';
  let loadingEdit = false;
  // Progress ticks re-render the dialog; keeping these across renders stops the preview and thumbnails flashing.
  let previewCanvas: HTMLCanvasElement | undefined;
  let stagePlayer: HTMLVideoElement | undefined;
  const bitmapCache = new Map<Blob, ImageBitmap>();
  let liveBlobs = new Set<Blob>();
  const dialog = document.createElement('dialog');
  dialog.className = 'sequence-editor';
  dialog.setAttribute('aria-label', '序列帧编辑');
  document.body.append(dialog);

  function stopPlayback() {
    if (playback) clearInterval(playback);
    playback = undefined;
  }

  function finishClose() {
    if (options.controller.isBusy) return;
    const closingId = activeId;
    activeId = undefined;
    if (closingId) options.controller.discardEdit(closingId);
    pendingClose = false;
    stopPlayback();
    disposePreview();
    renderVersion += 1;
    dialog.close();
    dialog.replaceChildren();
    if (restoreFocus?.isConnected) restoreFocus.focus();
  }

  function button(label: string, action: () => void, className = '') {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.className = className;
    element.addEventListener('click', action);
    return element;
  }

  function confirmAction(message: string, action: () => void) {
    if (dialog.querySelector('.sequence-confirm')) return;
    const panel = document.createElement('div');
    panel.className = 'sequence-confirm';
    panel.setAttribute('role', 'alertdialog');
    panel.setAttribute('aria-label', message);
    const text = document.createElement('p');
    text.textContent = message;
    const cancel = button('继续编辑', () => {
      panel.remove();
    });
    const confirm = button(
      '确认',
      () => {
        panel.remove();
        action();
      },
      'primary'
    );
    panel.append(text, cancel, confirm);
    dialog.append(panel);
    cancel.focus();
  }

  function requestClose() {
    if (!activeId) return;
    const view = options.controller.view(activeId);
    if (view.run?.uploading) return;
    if (!options.controller.hasDraft(activeId) && !options.controller.isBusy) {
      finishClose();
      return;
    }
    confirmAction('放弃本次未保存的编辑？已保存的帧集不会改变。', () => {
      if (options.controller.isBusy) {
        pendingClose = true;
        void options.controller.action(activeId!, 'cancel');
      } else finishClose();
    });
  }

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    requestClose();
  });
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape' && dialog.querySelector('.sequence-confirm')) {
      event.preventDefault();
      dialog.querySelector('.sequence-confirm')?.remove();
    }
  });
  dialog.addEventListener('keyup', (event) => event.stopPropagation());

  function render() {
    if (!activeId) return;
    if (pendingClose && !options.controller.isBusy) {
      finishClose();
      return;
    }
    const { node, source, run } = options.controller.view(activeId);
    if (!node?.sequenceSettings) {
      finishClose();
      return;
    }
    stopPlayback();
    const version = ++renderVersion;
    const settings = node.sequenceSettings;
    const saved = Boolean(node.frameSetInfo && !run?.frames.length);
    const stage = saved ? 'complete' : run?.stage || 'extract';
    const busy = run?.status === 'running' || loadingEdit;
    const stageIndex =
      stage === 'complete'
        ? 4
        : stage === 'extract'
          ? 0
          : stage === 'cutout'
            ? 1
            : stage.startsWith('dedupe')
              ? 2
              : 3;
    const root = document.createElement('div');
    root.className = 'sequence-editor-shell';
    const header = document.createElement('header');
    header.className = 'sequence-editor-header';
    const heading = document.createElement('div');
    const eyebrow = document.createElement('small');
    eyebrow.textContent = 'SEQUENCE STUDIO / 本地处理';
    const title = document.createElement('h2');
    title.textContent = '序列帧编辑';
    const subtitle = document.createElement('span');
    subtitle.textContent = '视频源：' + (source?.title || '已缺失');
    heading.append(eyebrow, title, subtitle);
    const close = button('×', requestClose, 'canvas-close-icon');
    close.setAttribute('aria-label', '关闭');
    close.title = '关闭';
    close.disabled = Boolean(run?.uploading);
    header.append(heading, close);

    const tabs = document.createElement('nav');
    tabs.className = 'sequence-editor-tabs';
    tabs.append(
      button(
        '帧编辑',
        () => {
          tab = 'edit';
          render();
        },
        tab === 'edit' ? 'primary' : ''
      ),
      button(
        '整理与输出',
        () => {
          tab = 'organize';
          render();
        },
        tab === 'organize' ? 'primary' : ''
      )
    );
    heading.append(tabs);

    const steps = document.createElement('nav');
    steps.className = 'sequence-editor-steps';
    steps.setAttribute('aria-label', '处理步骤');
    ['抽帧', '统一抠图', '去重复帧', '尺寸与保存'].forEach((label, index) => {
      const step = document.createElement('span');
      step.textContent =
        (index < stageIndex ? '✓ ' : String(index + 1).padStart(2, '0') + ' ') + label;
      step.className = index < stageIndex ? 'complete' : index === stageIndex ? 'active' : '';
      steps.append(step);
    });
    const body = document.createElement('div');
    body.className = 'sequence-editor-body';
    const previewArea = document.createElement('section');
    previewArea.className = 'sequence-editor-preview';
    const stageArea = document.createElement('div');
    stageArea.className = 'sequence-editor-stage checkerboard';
    stageArea.dataset.backdrop = stageBackdrop;
    const canvas = previewCanvas || (previewCanvas = document.createElement('canvas'));
    canvas.hidden = false;
    canvas.className = 'sequence-editor-canvas';
    canvas.setAttribute('aria-label', '当前帧预览');
    stageArea.append(canvas);
    const controls = document.createElement('div');
    controls.className = 'sequence-preview-controls';
    const strip = document.createElement('div');
    strip.className = 'sequence-editor-strip';
    const panel = document.createElement('aside');
    panel.className = 'sequence-editor-panel';
    const panelTitle = document.createElement('h3');
    panelTitle.textContent = [
      '抽取视频帧',
      '去除统一背景',
      '检查重复帧',
      '输出尺寸',
      '已保存的结果',
    ][stageIndex];
    panel.append(panelTitle);
    let frames = saved
      ? node.frameSetInfo!.frames.map(() => undefined)
      : (run?.frames || []).map((frame) => frame.blob);
    if (!frames.length && run?.previewFrame) frames = [run.previewFrame.blob];
    const timing = saved ? node.frameSetInfo!.frames : run?.frames || [];
    selectedFrame = Math.min(selectedFrame, Math.max(0, frames.length - 1));
    selected = new Set([...selected].filter((index) => index < frames.length));
    let comparing = false;
    let drawSequence = 0;
    const frameLabel = document.createElement('span');
    const atlas =
      saved && node.assetPath ? canvasCachedImage(options.mediaUrl(node.assetPath)) : undefined;
    const atlasReady =
      atlas &&
      new Promise<boolean>((resolve) =>
        canvasWhenImageReady(
          atlas,
          () => resolve(true),
          () => resolve(false)
        )
      );
    liveBlobs = new Set(frames.filter((blob): blob is Blob => Boolean(blob)));
    for (const [blob, bitmap] of bitmapCache)
      if (!liveBlobs.has(blob)) {
        bitmap.close();
        bitmapCache.delete(blob);
      }
    async function bitmapAt(index: number): Promise<CanvasImageSource | undefined> {
      if (atlas) {
        if (!(await atlasReady)) throw new Error('图集读取失败');
        return atlas;
      }
      const blob = frames[index];
      if (!blob) return undefined;
      const cached = bitmapCache.get(blob);
      if (cached) return cached;
      const bitmap = await createImageBitmap(blob);
      const raced = bitmapCache.get(blob);
      if (raced || !liveBlobs.has(blob)) {
        bitmap.close();
        return raced;
      }
      bitmapCache.set(blob, bitmap);
      return bitmap;
    }
    async function draw(index: number, target: HTMLCanvasElement, thumbnail = false) {
      const ticket = thumbnail ? 0 : ++drawSequence;
      try {
        const image = await bitmapAt(index);
        if (!image || version !== renderVersion || (!thumbnail && ticket !== drawSequence)) return;
        const crop = atlas ? node!.frameSetInfo!.frames[index] : undefined;
        const width = crop?.width || (image as ImageBitmap).width;
        const height = crop?.height || (image as ImageBitmap).height;
        target.width = thumbnail ? 112 : width;
        target.height = thumbnail ? 84 : height;
        const context = target.getContext('2d')!;
        const scale = Math.min(target.width / width, target.height / height);
        context.drawImage(
          image,
          crop?.x || 0,
          crop?.y || 0,
          width,
          height,
          (target.width - width * scale) / 2,
          (target.height - height * scale) / 2,
          width * scale,
          height * scale
        );
      } catch {
        frameLabel.textContent = '图片读取失败，请重新打开检查素材。';
      }
    }
    function selectFrame(index: number) {
      selectedFrame = index;
      void drawPreview(index);
      frameLabel.textContent =
        index +
        1 +
        ' / ' +
        frames.length +
        ' 帧 · 输出 ' +
        (
          timing.reduce((total, frame) => total + (frame.duration ?? 1000 / settings.fps), 0) / 1000
        ).toFixed(2) +
        ' 秒';
      for (const tile of Array.from(strip.children))
        tile.classList.toggle('active', Number((tile as HTMLElement).dataset.index) === index);
    }
    async function drawPreview(index: number) {
      const ticket = ++drawSequence;
      const layers: Array<{ image: CanvasImageSource; index: number; alpha: number }> = [];
      const positions = onion ? [index - 1, index + 1, index] : [index];
      try {
        for (const position of positions) {
          if (position < 0 || position >= frames.length) continue;
          const image = await bitmapAt(position);
          if (image)
            layers.push({ image, index: position, alpha: position === index ? 1 : onionOpacity });
        }
        if (ticket !== drawSequence || version !== renderVersion || !layers.length) return;
        const reference = layers[layers.length - 1];
        const bounds = atlas ? node!.frameSetInfo!.frames[index] : undefined;
        canvas.width = bounds?.width || (reference.image as ImageBitmap).width;
        canvas.height = bounds?.height || (reference.image as ImageBitmap).height;
        const context = canvas.getContext('2d')!;
        for (const layer of layers) {
          context.globalAlpha = layer.alpha;
          const crop = atlas ? node!.frameSetInfo!.frames[layer.index] : undefined;
          if (crop)
            context.drawImage(
              layer.image,
              crop.x,
              crop.y,
              crop.width,
              crop.height,
              0,
              0,
              crop.width,
              crop.height
            );
          else context.drawImage(layer.image, 0, 0);
        }
        context.globalAlpha = 1;
      } catch {
        frameLabel.textContent = '帧预览读取失败，请重试。';
      }
    }
    async function withEditable(
      action: (
        editable: import('./sequence.js').SequenceFrame[],
        id: string
      ) => void | Promise<void>
    ) {
      if (loadingEdit || options.controller.isBusy || !activeId) return;
      const id = activeId;
      stopPlayback();
      loadingEdit = true;
      localError = '';
      try {
        const editable = await options.controller.editableFrames(id);
        if (id === activeId && editable.length) await action(editable, id);
      } catch (error) {
        localError = error instanceof Error ? error.message : '编辑失败，请重试。';
      } finally {
        loadingEdit = false;
        if (id === activeId) render();
      }
    }
    function editFrame(index: number) {
      void withEditable((editable, id) =>
        options.openFrameEditor({
          frames: editable,
          index,
          navigate: editFrame,
          apply: (result) => options.controller.replaceFrames(id, result),
        })
      );
    }
    function removeBackground() {
      void withEditable((editable, id) => {
        const baseline = options.controller.backgroundInput(id) || editable;
        const seqMode = settings.cutoutMode;
        const initialMode =
          seqMode === 'black-unpremultiply' ||
          seqMode === 'white-unpremultiply' ||
          seqMode === 'pixel-crisp' ||
          seqMode === 'smart-matte' ||
          seqMode === 'connected'
            ? seqMode
            : settings.pixel
              ? 'pixel-crisp'
              : 'smart-matte';
        const isUnpremult =
          initialMode === 'black-unpremultiply' || initialMode === 'white-unpremultiply';
        const initialSettings = {
          tolerance: settings.tolerance,
          despill:
            settings.cutoutDespill ??
            (isUnpremult ? 1 : initialMode === 'smart-matte' ? 0.82 : undefined),
          ...(settings.cutoutChoke !== undefined ? { choke: settings.cutoutChoke } : {}),
          ...(settings.cutoutAlphaBlack !== undefined
            ? { alphaBlack: settings.cutoutAlphaBlack }
            : {}),
          ...(settings.cutoutAlphaWhite !== undefined
            ? { alphaWhite: settings.cutoutAlphaWhite }
            : {}),
          ...(settings.cutoutAlphaGamma !== undefined
            ? { alphaGamma: settings.cutoutAlphaGamma }
            : {}),
          ...(settings.cutoutColorBrightness !== undefined
            ? { colorBrightness: settings.cutoutColorBrightness }
            : {}),
          ...(settings.cutoutColorSaturation !== undefined
            ? { colorSaturation: settings.cutoutColorSaturation }
            : {}),
        };
        return options.openBackgroundEditor({
          frames: baseline,
          currentFrames: editable,
          index: selectedFrame,
          removal: options.backgroundRemoval,
          initialMode,
          initialSettings,
          apply: (result) => options.controller.replaceBackgroundFrames(id, result, baseline),
        });
      });
    }
    function changeCollection(action: 'delete' | 'duplicate' | 'reverse' | 'reduce') {
      const chosen = new Set(selected);
      void withEditable((editable, id) => {
        const result = options.frameCollection.change(editable, chosen, action, options.maxFrames);
        const baseline = options.controller.backgroundInput(id);
        if (baseline)
          options.controller.replaceBackgroundFrames(
            id,
            result,
            options.frameCollection.change(baseline, chosen, action, options.maxFrames)
          );
        else options.controller.replaceFrames(id, result);
        selected.clear();
      });
    }
    const play = button('播放', () => {
      if (playback) {
        stopPlayback();
        play.textContent = '播放';
        return;
      }
      play.textContent = '暂停';
      const schedule = () => {
        playback = setTimeout(
          () => {
            selectFrame((selectedFrame + 1) % frames.length);
            schedule();
          },
          (timing[selectedFrame]?.duration ?? 1000 / settings.fps) / speed
        );
      };
      schedule();
    });
    play.disabled = frames.length < 2 || busy;
    controls.append(play, frameLabel);
    const previous = button('上一帧', () => selectFrame(Math.max(0, selectedFrame - 1)));
    const next = button('下一帧', () =>
      selectFrame(Math.min(frames.length - 1, selectedFrame + 1))
    );
    previous.disabled = next.disabled = !frames.length || busy;
    controls.append(previous, next);
    const speedSelect = document.createElement('select');
    speedSelect.setAttribute('aria-label', '预览速度');
    for (const value of [0.25, 0.5, 1, 1.5, 2]) {
      const option = document.createElement('option');
      option.value = String(value);
      option.textContent = value + '×';
      speedSelect.append(option);
    }
    speedSelect.value = String(speed);
    speedSelect.addEventListener('change', () => {
      speed = Number(speedSelect.value);
      render();
    });
    const onionLabel = document.createElement('label');
    const onionInput = document.createElement('input');
    onionInput.type = 'checkbox';
    onionInput.checked = onion;
    onionInput.addEventListener('change', () => {
      onion = onionInput.checked;
      void drawPreview(selectedFrame);
    });
    onionLabel.append(onionInput, '前后帧叠影');
    const opacity = document.createElement('input');
    opacity.type = 'range';
    opacity.min = '0.05';
    opacity.max = '0.8';
    opacity.step = '0.05';
    opacity.value = String(onionOpacity);
    opacity.setAttribute('aria-label', '叠影透明度');
    opacity.addEventListener('input', () => {
      onionOpacity = Number(opacity.value);
      if (onion) void drawPreview(selectedFrame);
    });
    controls.append('预览速度（不改输出）', speedSelect, onionLabel, opacity);
    const backdropGroup = document.createElement('span');
    backdropGroup.className = 'sequence-backdrop-group';
    backdropGroup.setAttribute('role', 'group');
    backdropGroup.setAttribute('aria-label', '查边底色');
    for (const [val, txt] of [
      ['checker', '棋盘'],
      ['black', '黑底'],
      ['white', '白底'],
      ['green', '绿底'],
    ] as const) {
      const b = button(txt, () => {
        stageBackdrop = val;
        stageArea.dataset.backdrop = val;
        backdropGroup.querySelectorAll('button').forEach((btn) => {
          btn.setAttribute('aria-pressed', String(btn === b));
        });
      });
      b.setAttribute('aria-pressed', String(stageBackdrop === val));
      backdropGroup.append(b);
    }
    controls.append(backdropGroup);
    if (frames.length && !busy && tab === 'edit') {
      controls.append(
        button('编辑当前帧', () => {
          editFrame(selectedFrame);
        })
      );
    }
    const gridArea = document.createElement('section');
    gridArea.className = 'sequence-grid-area';
    const gridTools = document.createElement('div');
    gridTools.className = 'sequence-grid-tools';
    const count = document.createElement('strong');
    count.textContent =
      '全部帧 / ' +
      frames.length +
      (tab === 'organize' ? ' · 已选 ' + selected.size : ' · 点击帧编辑画面');
    gridTools.append(count);
    if (frames.length && !busy) gridTools.append(button('自动去背景 / 调整参数', removeBackground));
    if (frames.length && !busy && tab === 'organize') {
      gridTools.append(
        button('全选', () => {
          selected = new Set(frames.map((_frame, index) => index));
          render();
        }),
        button('反选', () => {
          selected = new Set(
            frames.map((_frame, index) => index).filter((index) => !selected.has(index))
          );
          render();
        }),
        button('取消选择', () => {
          selected.clear();
          render();
        })
      );
      const remove = button('删除所选帧（' + selected.size + '）', () =>
        changeCollection('delete')
      );
      remove.disabled = !selected.size || selected.size === frames.length;
      const duplicate = button('复制所选帧', () => changeCollection('duplicate'));
      duplicate.disabled = !selected.size;
      gridTools.append(
        remove,
        duplicate,
        button('倒序', () => changeCollection('reverse')),
        button('隔帧精简', () => changeCollection('reduce')),
        button('检查重复帧', () => {
          void withEditable((_editable, id) => options.controller.action(id, 'organize-dedupe'));
        }),
        button('调整输出尺寸与帧率', () => {
          void withEditable((_editable, id) => options.controller.action(id, 'organize-resize'));
        })
      );
    }
    if (run?.frames.length && !busy) {
      gridTools.append(
        button('撤销帧编辑', () => {
          selected.clear();
          options.controller.undoFrames(activeId!);
        }),
        button('重做', () => {
          selected.clear();
          options.controller.undoFrames(activeId!, true);
        })
      );
    }
    gridArea.append(gridTools, strip);
    if (
      !saved &&
      tab === 'organize' &&
      !busy &&
      run?.frames.length &&
      ['cutout', 'dedupe', 'dedupe-review', 'resize'].includes(stage)
    ) {
      const remove = button('移除当前帧', () => {
        void options.controller.action(activeId!, 'remove-frame', selectedFrame);
      });
      remove.disabled = run.frames.length < 2;
      controls.append(remove);
    }
    if (frames.length) {
      frames.forEach((_frame, index) => {
        const tile = document.createElement('div');
        tile.className = 'sequence-editor-tile';
        tile.dataset.index = String(index);
        const thumb = document.createElement('canvas');
        const select = button(String(index + 1), () => {
          if (tab === 'edit' && !busy) editFrame(index);
        });
        select.addEventListener('click', (event) => {
          if (tab !== 'organize' || busy) return;
          selected = options.frameCollection.select(
            selected,
            index,
            anchor,
            event.shiftKey,
            event.ctrlKey || event.metaKey
          );
          if (!event.shiftKey) anchor = index;
          selectedFrame = index;
          render();
        });
        select.setAttribute('aria-label', '查看第 ' + (index + 1) + ' 帧');
        select.prepend(thumb);
        tile.append(select);
        if (tab === 'organize') {
          tile.classList.toggle('chosen', selected.has(index));
          const label = document.createElement('label');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.checked = selected.has(index);
          checkbox.disabled = busy;
          checkbox.setAttribute('aria-label', '选择第 ' + (index + 1) + ' 帧');
          checkbox.addEventListener('change', () => {
            selected = options.frameCollection.select(selected, index, anchor, false, true);
            anchor = index;
            selectedFrame = index;
            render();
          });
          label.append(checkbox, '选择');
          tile.append(label);
        }
        tile.draggable = tab === 'organize' && !busy;
        tile.addEventListener('dragstart', (event) => {
          event.dataTransfer?.setData('text/plain', String(index));
        });
        tile.addEventListener('dragover', (event) => event.preventDefault());
        tile.addEventListener('drop', (event) => {
          event.preventDefault();
          if (tab !== 'organize' || busy) return;
          const value = event.dataTransfer?.getData('text/plain');
          if (!value) return;
          const from = Number(value);
          if (!Number.isInteger(from) || from < 0 || from >= frames.length || from === index)
            return;
          void withEditable((editable, id) => {
            const reordered = [...editable];
            const [frame] = reordered.splice(from, 1);
            reordered.splice(index, 0, frame);
            const baseline = options.controller.backgroundInput(id)?.slice();
            if (baseline) {
              const [original] = baseline.splice(from, 1);
              baseline.splice(index, 0, original);
              options.controller.replaceBackgroundFrames(id, reordered, baseline);
            } else options.controller.replaceFrames(id, reordered);
            selected.clear();
          });
        });
        const candidate = run?.candidates.find((item) => item.index === index);
        if (candidate && tab === 'organize') {
          const label = document.createElement('label');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.checked = run!.removed.includes(index);
          checkbox.disabled = busy;
          checkbox.setAttribute('aria-label', '移除第 ' + (index + 1) + ' 帧');
          checkbox.addEventListener('change', () => {
            void options.controller.action(activeId!, 'toggle-duplicate', index);
          });
          label.append(checkbox, '重复 ' + Math.round(candidate.similarity * 100) + '%');
          tile.append(label);
        }
        strip.append(tile);
        void draw(index, thumb, true);
      });
      selectFrame(selectedFrame);
    } else {
      canvas.hidden = true;
      const url = source?.assetPath ? options.mediaUrl(source.assetPath) : '';
      if (!stagePlayer || stagePlayer.dataset.src !== url) {
        stagePlayer = document.createElement('video');
        stagePlayer.className = 'sequence-editor-video';
        stagePlayer.controls = true;
        stagePlayer.preload = 'metadata';
        stagePlayer.dataset.src = url;
        if (url) stagePlayer.src = url;
      }
      stageArea.append(stagePlayer);
      frameLabel.textContent = busy ? '正在抽取视频帧…' : '先预览视频，再选择抽帧范围';
    }

    function field(
      labelText: string,
      key: keyof SequenceSettings,
      type: string,
      min?: number,
      max?: number,
      step = '1'
    ) {
      const label = document.createElement('label');
      label.className = 'sequence-editor-field';
      label.append(labelText);
      const input = document.createElement('input');
      input.type = type;
      input.setAttribute('aria-label', labelText);
      if (min !== undefined) input.min = String(min);
      if (max !== undefined) input.max = String(max);
      input.step = step;
      input.value = String(settings[key]);
      input.disabled = busy || saved;
      input.addEventListener('change', () => {
        const value = type === 'color' ? input.value : Number(input.value);
        if (!input.checkValidity() || (typeof value === 'number' && !Number.isFinite(value))) {
          input.reportValidity();
          return;
        }
        if (lockRatio && (key === 'width' || key === 'height')) {
          const ratio = settings.width / settings.height;
          options.controller.updateSetting(
            activeId!,
            key === 'width' ? 'height' : 'width',
            Math.max(
              1,
              Math.min(
                2048,
                Math.round(key === 'width' ? Number(value) / ratio : Number(value) * ratio)
              )
            )
          );
        }
        options.controller.updateSetting(activeId!, key, value);
      });
      label.append(input);
      panel.append(label);
    }
    function check(labelText: string, checked: boolean, change: (checked: boolean) => void) {
      const label = document.createElement('label');
      label.className = 'sequence-editor-check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = checked;
      input.disabled = busy;
      input.addEventListener('change', () => change(input.checked));
      label.append(input, labelText);
      panel.append(label);
    }
    if (stage === 'extract') {
      field('起始时间（秒）', 'start', 'number', 0, source?.videoInfo?.duration, '0.1');
      field('结束时间（0 = 全片）', 'end', 'number', 0, source?.videoInfo?.duration, '0.1');
      field('抽帧 FPS', 'fps', 'number', 1, 30);
      check('全片去重减帧（保留首尾与原时长）', settings.sampling === 'adaptive', (checked) =>
        options.controller.updateSetting(activeId!, 'sampling', checked ? 'adaptive' : 'uniform')
      );
      if (settings.sampling === 'adaptive') {
        field('输出宽', 'width', 'number', 1, 2048);
        field('输出高', 'height', 'number', 1, 2048);
        const hint = document.createElement('p');
        hint.textContent =
          '先扫描完整区间，去掉静止重复画面，再均匀减至图集容量内（最多 120 帧）。FPS 是扫描精度，播放沿用原时间；建议 384×216、24 FPS。';
        panel.append(hint);
      }
    } else if (stage === 'cutout') {
      const modeLabel = document.createElement('label');
      modeLabel.className = 'sequence-editor-field';
      modeLabel.append('序列抠图方案');
      const modeSelect = document.createElement('select');
      modeSelect.setAttribute('aria-label', '序列抠图方案');
      modeSelect.disabled = busy || saved;
      for (const [val, txt] of [
        ['smart-matte', '纯色幕布（推荐 · 抗阴影/清内孔/防闪烁）'],
        ['black-unpremultiply', '发光特效 · 黑底反混合（火焰/刀光/技能）'],
        ['white-unpremultiply', '水墨烟雾 · 白底反混合'],
        ['pixel-crisp', '像素硬边（零羽化 · 保描边）'],
        ['connected', '仅边缘连通（保留内部同色）'],
        ['chroma', '兼容色键 / 动态立绘首帧引导'],
      ]) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = txt;
        modeSelect.append(opt);
      }
      modeSelect.value = settings.cutoutMode || 'smart-matte';
      modeSelect.addEventListener('change', () =>
        options.controller.updateSetting(activeId!, 'cutoutMode', modeSelect.value)
      );
      modeLabel.append(modeSelect);

      const sliderField = (
        labelText: string,
        key: keyof SequenceSettings,
        min: number,
        max: number,
        step: number,
        fallback: number,
        parent: HTMLElement = panel
      ) => {
        const wrapper = document.createElement('label');
        wrapper.className = 'sequence-editor-field';
        const caption = document.createElement('span');
        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(min);
        input.max = String(max);
        input.step = String(step);
        const cur = typeof settings[key] === 'number' ? Number(settings[key]) : fallback;
        input.value = String(cur);
        input.disabled = busy || saved;
        input.setAttribute('aria-label', labelText);
        const sync = () => {
          caption.textContent = labelText + ' · ' + input.value;
        };
        input.addEventListener('input', () => {
          sync();
        });
        input.addEventListener('change', () => {
          options.controller.updateSetting(activeId!, key, Number(input.value));
        });
        sync();
        wrapper.append(caption, input);
        parent.append(wrapper);
      };

      const hint = document.createElement('p');
      hint.textContent =
        '特效选「黑底反混合」；角色/变身选「纯色幕布」并调节去溢色与净边收缩，上方可切白/黑底查边。';
      const sliderGrid = document.createElement('div');
      sliderGrid.className = 'sequence-cutout-sliders';
      sliderField('颜色容差', 'tolerance', 0, 150, 1, 28, sliderGrid);
      sliderField(
        '去溢色强度（绿/洋红边）',
        'cutoutDespill',
        0,
        1,
        0.05,
        modeSelect.value === 'black-unpremultiply' || modeSelect.value === 'white-unpremultiply'
          ? 1
          : 0.82,
        sliderGrid
      );
      sliderField('边缘净边收缩（px）', 'cutoutChoke', 0, 2.5, 0.1, 0.5, sliderGrid);
      panel.append(modeLabel, hint, sliderGrid);

      const advanced = document.createElement('details');
      advanced.className = 'background-advanced';
      const advSummary = document.createElement('summary');
      advSummary.textContent = '精细调节（Alpha 曲线 / 亮度与饱和度恢复）';
      advanced.append(advSummary);
      const advGrid = document.createElement('div');
      advGrid.className = 'sequence-cutout-sliders';
      sliderField('Alpha 黑场阈值', 'cutoutAlphaBlack', 0, 0.85, 0.01, 0, advGrid);
      sliderField('Alpha 白场阈值', 'cutoutAlphaWhite', 0.1, 1, 0.01, 1, advGrid);
      sliderField('Alpha 曲线 Gamma', 'cutoutAlphaGamma', 0.3, 3, 0.05, 1, advGrid);
      sliderField('亮度恢复', 'cutoutColorBrightness', -0.4, 0.4, 0.02, 0, advGrid);
      sliderField('饱和度恢复', 'cutoutColorSaturation', -0.6, 0.8, 0.05, 0, advGrid);
      advanced.append(advGrid);
      const topRow = document.createElement('div');
      topRow.className = 'sequence-cutout-head';
      topRow.append(panelTitle, button('预览并精细调整去背景', removeBackground));
      panel.prepend(topRow);
      panel.append(advanced);
    } else if (tab === 'edit') {
      panelTitle.textContent = '编辑画面';
      const hint = document.createElement('p');
      hint.textContent =
        '点击缩略图修整单帧，或使用自动去背景。选择、删除、复制、排序和输出设置在「整理与输出」。';
      panel.append(
        hint,
        button('前往整理与输出', () => {
          tab = 'organize';
          render();
        })
      );
    } else if (stage.startsWith('dedupe')) {
      const hint = document.createElement('p');
      hint.textContent = run?.candidates.length
        ? '发现 ' + run.candidates.length + ' 张疑似重复帧。底部勾选项会在确认后移除。'
        : '只比较相邻帧；分析后由你确认，不自动删除。';
      panel.append(hint);
      const advanced = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = '调整识别阈值';
      advanced.append(summary);
      field('重复阈值', 'duplicateThreshold', 'number', 0.8, 0.999, '0.001');
      advanced.append(panel.lastElementChild!);
      panel.append(advanced);
    } else if (stage === 'resize') {
      field(
        timing.some((frame) => frame.duration !== undefined)
          ? '改为固定播放 FPS（会替换原时长）'
          : '播放 FPS',
        'fps',
        'number',
        1,
        30
      );
      field('输出宽', 'width', 'number', 1, 2048);
      field('输出高', 'height', 'number', 1, 2048);
      check('保持当前比例', lockRatio, (checked) => {
        lockRatio = checked;
      });
      check('像素清晰缩放', settings.pixel, (checked) =>
        options.controller.updateSetting(activeId!, 'pixel', checked)
      );
      const label = document.createElement('label');
      label.className = 'sequence-editor-field';
      label.append('尺寸适配');
      const fit = document.createElement('select');
      fit.setAttribute('aria-label', '尺寸适配');
      fit.disabled = busy;
      for (const [value, title] of [
        ['contain', '完整显示'],
        ['cover', '铺满裁切'],
        ['stretch', '拉伸'],
      ]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = title;
        fit.append(option);
      }
      fit.value = settings.fit;
      fit.addEventListener('change', () =>
        options.controller.updateSetting(activeId!, 'fit', fit.value)
      );
      label.append(fit);
      panel.append(label);
    } else {
      const info = document.createElement('p');
      info.textContent =
        frames.length +
        ' 帧 · ' +
        settings.width +
        ' × ' +
        settings.height +
        ' · ' +
        settings.fps +
        ' FPS';
      panel.append(info);
      const hint = document.createElement('p');
      hint.textContent = saved
        ? '结果已保存在项目中。重新编辑不会覆盖原结果，直到再次保存成功。'
        : '确认预览后保存回画布，结果会更新到原卡片。';
      panel.append(hint);
    }
    if (stage !== 'extract' && !saved) {
      const restart = button('重新设置抽帧', () =>
        confirmAction('重新抽帧会清除本次后续处理草稿，已保存结果不受影响。', () => {
          void options.controller.action(activeId!, 'reset');
        })
      );
      restart.disabled = busy;
      panel.append(restart);
    }
    if (run?.originalFrames?.length && stage !== 'cutout' && !saved && !busy) {
      const compare = button('查看原帧', () => {
        comparing = !comparing;
        compare.textContent = comparing ? '查看处理结果' : '查看原帧';
        if (!comparing) {
          selectFrame(selectedFrame);
          return;
        }
        stopPlayback();
        const time = run.frames[selectedFrame]?.time;
        const original = run.originalFrames!.find((frame) => frame.time === time);
        if (original)
          void createImageBitmap(original.blob)
            .then((bitmap) => {
              if (version === renderVersion) {
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
                canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
              }
              bitmap.close();
            })
            .catch(() => {
              frameLabel.textContent = '原帧读取失败。';
            });
      });
      compare.disabled = busy;
      controls.append(compare);
    }
    if (run?.boundaryFrames?.length) {
      const warning = document.createElement('p');
      warning.className = 'sequence-boundary-warning';
      warning.setAttribute('role', 'status');
      warning.textContent =
        '贴边风险：处理帧 ' +
        run.boundaryFrames.map((index) => index + 1).join('、') +
        ' 的可见内容接触边界。可能是源视频裁断或背景残留，请逐帧检查；缩放无法补回缺失内容。';
      previewArea.append(warning);
    }
    previewArea.append(stageArea, controls, panel);
    body.append(gridArea, previewArea);
    const footer = document.createElement('footer');
    footer.className = 'sequence-editor-footer';
    const status = document.createElement('div');
    status.className = run?.error ? 'sequence-editor-error' : 'sequence-editor-status';
    status.textContent =
      localError ||
      run?.error ||
      (saved
        ? '已保存到画布'
        : busy
          ? run?.uploading
            ? '正在保存，请稍候…'
            : '处理中 · ' + (run?.progress || 0) + ' / ' + (run?.total || 0) + ' 帧'
          : '修改仅在保存成功后应用到卡片');
    status.setAttribute('aria-live', 'polite');
    if (busy) {
      const progress = document.createElement('progress');
      progress.max = Math.max(1, run?.total || 0);
      progress.value = run?.progress || 0;
      status.append(progress);
    }
    const actions = document.createElement('div');
    actions.className = 'sequence-editor-actions';
    const choices = options
      .actions(run, saved, settings.cutout)
      .filter((item) => item.action !== 'discard')
      .filter(
        () => tab === 'organize' || stage === 'extract' || stage === 'cutout' || busy || saved
      );
    choices.forEach((choice, index) => {
      const action = button(
        choice.label,
        () => {
          if (choice.action === 'dedupe') tab = 'organize';
          void options.controller.action(activeId!, choice.action);
        },
        index === 0 ? 'primary' : ''
      );
      action.disabled = Boolean(choice.disabled) || !source || loadingEdit;
      actions.append(action);
    });
    if (saved) actions.append(button('完成并返回画布', finishClose, 'primary'));
    footer.append(status, actions);
    root.append(header, steps, body, footer);
    const confirm = dialog.querySelector('.sequence-confirm');
    dialog.replaceChildren(root);
    if (confirm) dialog.append(confirm);
  }
  function disposePreview() {
    for (const bitmap of bitmapCache.values()) bitmap.close();
    bitmapCache.clear();
    liveBlobs = new Set();
    stagePlayer?.pause();
    stagePlayer = undefined;
    previewCanvas = undefined;
  }
  return {
    open(nodeId: string) {
      if (activeId) return;
      restoreFocus = document.activeElement as HTMLElement;
      options.controller.beginEdit(nodeId);
      activeId = nodeId;
      selectedFrame = 0;
      selected.clear();
      anchor = 0;
      localError = '';
      tab = 'edit';
      speed = 1;
      onion = false;
      lockRatio = true;
      render();
      dialog.showModal();
    },
    refresh(nodeId: string) {
      if (activeId === nodeId) render();
    },
    get isOpen() {
      return Boolean(activeId);
    },
  };
}
