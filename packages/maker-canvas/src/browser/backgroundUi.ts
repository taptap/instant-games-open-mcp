import type {
  createBackgroundRemoval,
  BackgroundMode,
  BackgroundOptions,
} from './backgroundRemoval.js';
import { CANVAS_BACKGROUND_DEFAULTS } from './backgroundRemoval.js';
import type { SequenceFrame } from './sequence.js';

export async function openBackgroundEditor(options: {
  frames: readonly SequenceFrame[];
  currentFrames?: readonly SequenceFrame[];
  index: number;
  removal: ReturnType<typeof createBackgroundRemoval>;
  apply: (frames: SequenceFrame[]) => void | Promise<void>;
  /** Optional initial mode hint inferred from template or asset type. */
  initialMode?: BackgroundMode;
  /** Optional initial tuning parameters (e.g. from sequence cutout settings). */
  initialSettings?: Partial<BackgroundOptions>;
  /** Single-image mode: one primary action; an async apply failure keeps the dialog open. */
  confirm?: { label: string; hint: string };
  /** Optional fallback to Maker MCP built-in GPT transparent image edit (paid credits). */
  gptCutout?: {
    label?: string;
    run: () => void | Promise<void>;
  };
}) {
  const source = options.frames[options.index];
  if (!source) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'sequence-editor background-editor';
  dialog.setAttribute('aria-label', '自动去背景');
  const header = document.createElement('header');
  header.className = 'sequence-editor-header';
  const title = document.createElement('h2');
  title.textContent = '去背景';
  const body = document.createElement('div');
  body.className = 'background-body';
  const stage = document.createElement('div');
  stage.className = 'background-stage';
  const stageBar = document.createElement('div');
  stageBar.className = 'background-stage-bar';
  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'background-canvas-wrap';
  canvasWrap.dataset.backdrop = 'checker';
  canvasWrap.dataset.zoom = 'fit';
  const canvas = document.createElement('canvas');
  canvas.className = 'sequence-editor-canvas';
  canvas.setAttribute('aria-label', '背景处理预览');
  canvasWrap.append(canvas);
  stage.append(stageBar, canvasWrap);
  const panel = document.createElement('aside');
  const status = document.createElement('p');
  status.className = 'background-status';
  status.setAttribute('role', 'status');
  const hint = document.createElement('p');
  const hasGptCutout = Boolean(options.gptCutout);
  hint.textContent = hasGptCutout
    ? '按素材类型自动选择本地零积分方案：纯色幕布（抗阴影/自动清内孔）、发光特效反混合（保半透明）、像素硬边。效果不满意可切换 GPT 智能精抠。'
    : '按素材类型自动选择本地零积分方案：纯色幕布（抗阴影/自动清内孔）、发光特效反混合（保半透明）、像素硬边。';
  const actions = document.createElement('footer');
  actions.className = 'sequence-editor-footer';
  const saveHint = document.createElement('span');
  saveHint.className = 'background-save-hint';
  const definedInitial: Partial<BackgroundOptions> = {};
  if (options.initialSettings) {
    for (const [k, v] of Object.entries(options.initialSettings)) {
      if (v !== undefined) (definedInitial as Record<string, unknown>)[k] = v;
    }
  }
  const settings: BackgroundOptions = {
    ...CANVAS_BACKGROUND_DEFAULTS,
    choke: 0.5,
    alphaBlack: 0,
    alphaWhite: 1,
    alphaGamma: 1,
    colorBrightness: 0,
    colorSaturation: 0,
    ...definedInitial,
    ...(options.initialMode ? { mode: options.initialMode } : {}),
  };
  let revision = 0;
  let closed = false;
  let applying = false;
  let previewReady = false;
  let showOriginal = false;
  let viewMode: 'result' | 'original' | 'alpha' = 'result';
  let zoomLevel: 'fit' | '2' | '4' | '8' = 'fit';
  let picking = false;
  let detectedColor = '';
  let initialAutoAttempt = true;
  let autoDetectFailure: '' | 'transparent' | 'complex' = '';
  let previewFailed = false;
  let original: HTMLCanvasElement | undefined;
  let originalLoading: Promise<HTMLCanvasElement> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const parameterControls: Array<HTMLInputElement | HTMLSelectElement | HTMLButtonElement> = [];
  const parameterFields: HTMLLabelElement[] = [];

  function isUnpremultiplyMode() {
    return settings.mode === 'black-unpremultiply' || settings.mode === 'white-unpremultiply';
  }
  function setStatus(text: string, tone: 'info' | 'warning' | 'error' | 'picking' = 'info') {
    status.textContent = text;
    if (tone === 'info') delete status.dataset.tone;
    else status.dataset.tone = tone;
  }
  function button(text: string, run: () => void, parent = actions) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.addEventListener('click', run);
    parent.append(element);
    return element;
  }
  function close() {
    if (closed) return;
    closed = true;
    revision++;
    clearTimeout(timer);
    controller.abort();
    dialog.close();
    dialog.remove();
  }
  const single = options.confirm;
  if (single) hint.textContent = single.hint;
  const cancel = button('取消', close, single ? actions : header);
  header.prepend(title);
  const footerGroup = document.createElement('div');
  footerGroup.className = 'background-footer-group';
  actions.append(footerGroup);
  footerGroup.append(saveHint);
  const current = button(
    single ? single.label : '应用到当前帧',
    () => {
      void apply(false);
    },
    footerGroup
  );
  if (single) current.className = 'primary';
  const all = single
    ? current
    : button(
        '批量应用到全部帧',
        () => {
          void apply(true);
        },
        footerGroup
      );

  // Optional GPT Smart Cutout fallback box (visible in single-image mode when host provides gptCutout)
  const gptBox = document.createElement('div');
  gptBox.className = 'background-gpt-box';
  const gptNote = document.createElement('p');
  gptNote.textContent =
    '复杂背景、发丝镂空或本地有残边/抠破？可改用 Maker 自带 GPT 智能精抠（将消耗少量积分，生成透明新卡且保留原图）。';
  const gptBtn = document.createElement('button');
  gptBtn.type = 'button';
  gptBtn.className = 'background-gpt-btn';
  gptBtn.textContent = options.gptCutout?.label || '改用 GPT 智能精抠（消耗少量积分）';
  gptBtn.addEventListener('click', () => {
    if (closed || applying || !options.gptCutout) return;
    if (
      !window.confirm(
        '将使用 Maker MCP 内置 GPT 图像模型对该图片进行智能精抠，并在画布生成新透明卡片（原图保留）。此操作会消耗少量积分，确认继续？'
      )
    )
      return;
    close();
    void Promise.resolve(options.gptCutout.run());
  });
  gptBox.append(gptNote, gptBtn);
  if (!options.gptCutout) gptBox.hidden = true;

  function setGptSuggest(highlight: boolean, message?: string) {
    if (!options.gptCutout) return;
    gptBox.dataset.suggest = highlight ? 'true' : 'false';
    if (message) {
      gptNote.textContent = message;
    } else {
      gptNote.textContent =
        '复杂背景、发丝镂空或本地有残边/抠破？可改用 Maker 自带 GPT 智能精抠（将消耗少量积分，生成透明新卡且保留原图）。';
    }
  }

  function disabledReason() {
    if (applying || previewReady) return '';
    if (isUnpremultiplyMode()) {
      if (previewFailed) return single ? '当前预览不可用，无法保存' : '当前预览不可用';
      return '正在更新预览…';
    }
    if (picking) return '请在左侧原图点击背景取色，或输入 #RRGGBB';
    if (settings.automatic && autoDetectFailure === 'transparent')
      return single
        ? '当前图片已是透明背景，需先取色才可保存'
        : '当前帧已是透明背景，需先取色才可应用';
    if ((settings.automatic && autoDetectFailure) || (!settings.automatic && !settings.color))
      return single ? '请先选择或识别背景色后保存' : '请先选择或识别背景色';
    if (previewFailed) return single ? '当前预览不可用，无法保存' : '当前预览不可用';
    return '正在更新预览…';
  }

  function update() {
    const unpremult = isUnpremultiplyMode();
    const colorUnavailable =
      !unpremult &&
      (picking ||
        (!settings.automatic && !settings.color) ||
        (settings.automatic && Boolean(autoDetectFailure)));
    current.disabled = all.disabled = applying || !previewReady;
    const reason = disabledReason();
    saveHint.textContent = reason;
    current.title = reason;
    all.title = reason;
    if (single) cancel.disabled = applying;
    panel
      .querySelectorAll<
        HTMLInputElement | HTMLSelectElement | HTMLButtonElement
      >('input,select,button')
      .forEach((control) => (control.disabled = applying));
    strategy.disabled = applying || unpremult;
    colorInput.disabled = applying || unpremult || settings.automatic;
    pickButton.disabled = applying || unpremult;
    holesLabel.hidden = settings.mode !== 'smart-matte' && settings.mode !== 'pixel-crisp';
    const paramsDisabled = applying || colorUnavailable;
    parameterControls.forEach((control) => (control.disabled = paramsDisabled));
    // Always keep mode selector and GPT fallback usable so users can switch out of a failed auto-detect!
    mode.disabled = applying;
    gptBtn.disabled = applying;
    parameterFields.forEach((field) => {
      field.classList.toggle('is-disabled', paramsDisabled);
      field.setAttribute('aria-disabled', paramsDisabled ? 'true' : 'false');
    });
    pickButton.classList.toggle('primary', !applying && colorUnavailable);
    canvas.style.cursor = picking && !applying ? 'crosshair' : 'default';
  }

  function applyCanvasZoom() {
    canvasWrap.dataset.zoom = zoomLevel;
    if (zoomLevel === 'fit' || !canvas.width || !canvas.height) {
      canvas.style.width = '';
      canvas.style.height = '';
      return;
    }
    const factor = Number(zoomLevel) || 1;
    canvas.style.width = Math.round(canvas.width * factor) + 'px';
    canvas.style.height = Math.round(canvas.height * factor) + 'px';
  }

  function colorHex(color: readonly number[]) {
    return '#' + color.map((channel) => channel.toString(16).padStart(2, '0')).join('');
  }
  function manualColor(): [number, number, number] | undefined {
    const value = colorInput.value.trim();
    if (!/^#[\da-f]{6}$/i.test(value)) return;
    return [1, 3, 5].map((offset) => parseInt(value.slice(offset, offset + 2), 16)) as [
      number,
      number,
      number,
    ];
  }
  function loadOriginal(): Promise<HTMLCanvasElement> {
    originalLoading ??= (async () => {
      const bitmap = await createImageBitmap(source.blob);
      try {
        const image = document.createElement('canvas');
        image.width = bitmap.width;
        image.height = bitmap.height;
        image.getContext('2d')!.drawImage(bitmap, 0, 0);
        original = image;
        return image;
      } finally {
        bitmap.close();
      }
    })();
    return originalLoading;
  }
  async function drawOriginal(ticket: number) {
    const image = await loadOriginal();
    if (closed || ticket !== revision) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    canvas.dataset.view = 'original';
    applyCanvasZoom();
  }

  async function preview() {
    const ticket = ++revision;
    previewReady = false;
    previewFailed = false;
    const isInitialAuto = initialAutoAttempt && settings.automatic && !picking;
    if (isInitialAuto) initialAutoAttempt = false;
    update();
    try {
      if (picking && !isUnpremultiplyMode()) {
        await drawOriginal(ticket);
        if (!closed && ticket === revision)
          setStatus('请点击原图中的背景取色；留白区域不会取色。', 'picking');
        return;
      }
      if (!isUnpremultiplyMode() && !settings.automatic && !settings.color) {
        setStatus('请输入 #RRGGBB 背景色，或点击「从原图取色」。', 'warning');
        await drawOriginal(ticket).catch(() => undefined);
        return;
      }
      const result = await options.removal.apply(source.blob, { ...settings }, controller.signal);
      if (closed || ticket !== revision) return;
      const bitmap = await createImageBitmap(viewMode === 'original' ? source.blob : result.blob);
      try {
        if (closed || ticket !== revision) return;
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0);
        const rendered = ctx.getImageData(0, 0, canvas.width, canvas.height);
        // Run lightweight quality diagnosis on actual cutout result
        if (viewMode !== 'original' && typeof options.removal.diagnoseCutoutResult === 'function') {
          const diag = options.removal.diagnoseCutoutResult(
            rendered.data,
            rendered.width,
            rendered.height
          );
          setGptSuggest(Boolean(diag.suggestGpt), diag.message);
        } else {
          setGptSuggest(false);
        }
        if (viewMode === 'alpha') {
          const d = rendered.data;
          for (let i = 0; i < d.length; i += 4) {
            const a = d[i + 3];
            d[i] = a;
            d[i + 1] = a;
            d[i + 2] = a;
            d[i + 3] = 255;
          }
          ctx.putImageData(rendered, 0, 0);
        }
        canvas.dataset.view = viewMode;
        applyCanvasZoom();
        if (settings.automatic && !isUnpremultiplyMode()) {
          detectedColor = colorHex(result.color);
          autoDetectFailure = '';
        }
        const modeTag =
          settings.mode === 'black-unpremultiply'
            ? '发光特效 · 黑底反混合'
            : settings.mode === 'white-unpremultiply'
              ? '水墨烟雾 · 白底反混合'
              : settings.mode === 'pixel-crisp'
                ? '像素硬边'
                : settings.mode === 'smart-matte'
                  ? '纯色幕布'
                  : settings.mode === 'connected'
                    ? '仅边缘连通'
                    : '全图同色';
        const viewTag =
          viewMode === 'original'
            ? ' · 原帧'
            : viewMode === 'alpha'
              ? ' · Alpha 通道'
              : ' · 处理预览';
        setStatus(
          isUnpremultiplyMode()
            ? modeTag + viewTag
            : modeTag +
                ' · ' +
                (settings.automatic ? '自动识别 ' : '手动色 ') +
                colorHex(result.color) +
                viewTag,
          'info'
        );
        previewReady = true;
      } finally {
        bitmap.close();
      }
    } catch (error) {
      if (!closed && ticket === revision) {
        previewFailed = true;
        const code =
          error && typeof error === 'object' && 'code' in error
            ? String((error as { code?: unknown }).code || '')
            : '';
        if (settings.automatic && code === 'BACKGROUND_ALREADY_TRANSPARENT') {
          autoDetectFailure = 'transparent';
          setGptSuggest(false);
          setStatus(
            single
              ? '当前图片已是透明背景；如需继续抠除局部色块，请点击「从原图取色」或切换「手动固定色」。'
              : '未可靠识别到大面积纯色背景：当前帧已是透明背景；如需继续抠除局部色块，请点击「从原图取色」或切换「手动固定色」。',
            'warning'
          );
          await drawOriginal(ticket).catch(() => undefined);
        } else if (settings.automatic && code === 'BACKGROUND_NOT_DETECTED') {
          setGptSuggest(
            true,
            '未检测到纯色幕布（可能是复杂背景或渐变光照），推荐直接点击下方改用「GPT 智能精抠（消耗少量积分）」，或切换黑/白底反混合。'
          );
          if (single && isInitialAuto) {
            autoDetectFailure = '';
            strategy.value = 'manual';
            settings.automatic = false;
            delete settings.color;
            picking = true;
            showOriginal = true;
            viewMode = 'original';
            viewGroup.sync('original');
            setStatus(
              hasGptCutout
                ? '未自动识别到纯色背景：可点击下方「GPT 智能精抠（消耗少量积分）」，或在左侧原图手动取色 / 切换反混合模式。'
                : '未自动识别到纯色背景：请在左侧原图手动取色、输入 #RRGGBB 或切换反混合模式。',
              'picking'
            );
            await drawOriginal(ticket).catch(() => undefined);
          } else {
            autoDetectFailure = 'complex';
            setStatus(
              hasGptCutout
                ? '未可靠识别到大面积纯色背景：背景过于复杂；可切换「发光特效反混合」、手动取色，或改用「GPT 智能精抠（消耗少量积分）」。'
                : '未可靠识别到大面积纯色背景：背景过于复杂；可切换「发光特效反混合」或点击「从原图取色」。',
              'warning'
            );
            await drawOriginal(ticket).catch(() => undefined);
          }
        } else {
          setStatus(error instanceof Error ? error.message : '预览失败', 'error');
        }
      }
    } finally {
      if (!closed && ticket === revision) update();
    }
  }

  function schedule() {
    if (closed || applying) return;
    revision++;
    previewReady = false;
    previewFailed = false;
    update();
    clearTimeout(timer);
    timer = setTimeout(() => {
      void preview();
    }, 100);
  }

  // Primary Scene Mode Selector (placed at TOP of sidebar so user sees the 4 clear modes first!)
  const modeField = document.createElement('label');
  modeField.className = 'sequence-editor-field';
  const modeCaption = document.createElement('span');
  modeCaption.textContent = '抠图方案（本地 0 积分）';
  const mode = document.createElement('select');
  mode.setAttribute('aria-label', '背景处理范围');
  for (const [value, text] of [
    ['smart-matte', '纯色幕布（推荐 · 抗阴影/自动清内孔）'],
    ['black-unpremultiply', '发光特效 · 黑底反混合（火焰/刀光/光晕）'],
    ['white-unpremultiply', '水墨烟雾 · 白底反混合（深色烟雾/水墨）'],
    ['pixel-crisp', '像素硬边（零羽化 · 保 1px 描边）'],
    ['connected', '仅边缘连通（保护封闭内部同色）'],
    ['all', '全图同色（旧版全局色键）'],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    mode.append(option);
  }
  mode.value = settings.mode;
  mode.addEventListener('change', () => {
    settings.mode = mode.value as BackgroundMode;
    if (isUnpremultiplyMode()) {
      picking = false;
      autoDetectFailure = '';
      if (viewMode === 'original') {
        viewMode = 'result';
        showOriginal = false;
        viewGroup.sync('result');
      }
    }
    schedule();
  });
  modeField.append(modeCaption, mode);
  panel.append(modeField);

  const holesLabel = document.createElement('label');
  holesLabel.className = 'sequence-editor-check';
  const holesInput = document.createElement('input');
  holesInput.type = 'checkbox';
  holesInput.checked = settings.removeHoles !== false;
  holesInput.addEventListener('change', () => {
    settings.removeHoles = holesInput.checked;
    schedule();
  });
  holesLabel.append(holesInput, document.createTextNode('自动清理封闭内孔（腋下/腿间/把手）'));
  panel.append(holesLabel);

  const strategy = document.createElement('select');
  strategy.setAttribute('aria-label', '背景颜色模式');
  for (const [value, label] of [
    ['automatic', '自动识别背景色'],
    ['manual', '手动固定色'],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    strategy.append(option);
  }
  const colorInput = document.createElement('input');
  colorInput.type = 'text';
  colorInput.placeholder = '#RRGGBB';
  colorInput.maxLength = 7;
  colorInput.setAttribute('aria-label', '手动背景色 HEX');
  function selectStrategy() {
    initialAutoAttempt = false;
    settings.automatic = strategy.value === 'automatic';
    if (settings.automatic) {
      delete settings.color;
      autoDetectFailure = '';
    } else {
      if (!colorInput.value) colorInput.value = detectedColor;
      settings.color = manualColor();
      autoDetectFailure = '';
    }
    picking = false;
    showOriginal = false;
    viewMode = 'result';
    viewGroup.sync('result');
    schedule();
  }
  strategy.addEventListener('change', selectStrategy);
  colorInput.addEventListener('input', () => {
    settings.color = manualColor();
    picking = false;
    showOriginal = false;
    viewMode = 'result';
    viewGroup.sync('result');
    schedule();
  });
  panel.append(strategy, colorInput);
  const pickButton = button(
    '从原图取色',
    () => {
      if (closed || applying || isUnpremultiplyMode()) return;
      initialAutoAttempt = false;
      strategy.value = 'manual';
      settings.automatic = false;
      settings.color = manualColor();
      autoDetectFailure = '';
      picking = true;
      showOriginal = true;
      viewMode = 'original';
      viewGroup.sync('original');
      schedule();
    },
    panel
  );
  panel.append(status);

  canvas.addEventListener('click', (event) => {
    if (closed || applying || !picking || !original || canvas.dataset.view !== 'original') return;
    const bounds = canvas.getBoundingClientRect();
    const scale = Math.min(bounds.width / original.width, bounds.height / original.height);
    if (!(scale > 0)) return;
    const horizontal =
      (event.clientX - bounds.left - (bounds.width - original.width * scale) / 2) / scale;
    const vertical =
      (event.clientY - bounds.top - (bounds.height - original.height * scale) / 2) / scale;
    if (
      horizontal < 0 ||
      vertical < 0 ||
      horizontal >= original.width ||
      vertical >= original.height
    )
      return;
    const pixel = original
      .getContext('2d')!
      .getImageData(Math.floor(horizontal), Math.floor(vertical), 1, 1).data;
    if (!pixel[3]) {
      setStatus('该像素透明，请选择原图中有颜色的区域。', 'warning');
      return;
    }
    settings.color = [pixel[0], pixel[1], pixel[2]];
    colorInput.value = colorHex(settings.color);
    picking = false;
    showOriginal = false;
    viewMode = 'result';
    viewGroup.sync('result');
    schedule();
  });

  function range(
    label: string,
    key:
      | 'tolerance'
      | 'softness'
      | 'despill'
      | 'choke'
      | 'alphaBlack'
      | 'alphaWhite'
      | 'alphaGamma'
      | 'colorBrightness'
      | 'colorSaturation',
    min: number,
    max: number,
    step: number,
    parent: HTMLElement = panel
  ) {
    const wrapper = document.createElement('label');
    wrapper.className = 'sequence-editor-field';
    const caption = document.createElement('span');
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(settings[key] ?? 0);
    input.setAttribute('aria-label', label);
    const refresh = () => {
      caption.textContent = label + ' · ' + input.value;
    };
    input.addEventListener('input', () => {
      settings[key] = Number(input.value);
      refresh();
      schedule();
    });
    refresh();
    wrapper.append(caption, input);
    parent.append(wrapper);
    parameterControls.push(input);
    parameterFields.push(wrapper);
  }
  range('颜色容差', 'tolerance', 0, 150, 1);
  range('边缘过渡', 'softness', 0, 80, 1);
  range('去溢色强度（绿/洋红边）', 'despill', 0, 1, 0.05);
  range('边缘净边收缩（px）', 'choke', 0, 2.5, 0.1);

  const advanced = document.createElement('details');
  advanced.className = 'background-advanced';
  const advSummary = document.createElement('summary');
  advSummary.textContent = '精细调节（Alpha 曲线 / 颜色恢复）';
  advanced.append(advSummary);
  range('Alpha 黑场阈值', 'alphaBlack', 0, 0.85, 0.01, advanced);
  range('Alpha 白场阈值', 'alphaWhite', 0.1, 1, 0.01, advanced);
  range('Alpha 曲线 Gamma', 'alphaGamma', 0.3, 3, 0.05, advanced);
  range('亮度恢复', 'colorBrightness', -0.4, 0.4, 0.02, advanced);
  range('饱和度恢复', 'colorSaturation', -0.6, 0.8, 0.05, advanced);
  panel.append(advanced);

  // Stage preview toolbar: View mode / Backdrop / Zoom
  function makeToggleGroup<T extends string>(
    label: string,
    items: readonly (readonly [T, string])[],
    initial: T,
    onSelect: (value: T) => void
  ) {
    const group = document.createElement('div');
    group.className = 'background-stage-group';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons: Array<{ value: T; el: HTMLButtonElement }> = [];
    const sync = (active: T) => {
      buttons.forEach((b) => b.el.setAttribute('aria-pressed', String(b.value === active)));
    };
    for (const [value, text] of items) {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = text;
      el.setAttribute('aria-pressed', String(value === initial));
      el.addEventListener('click', () => {
        if (applying) return;
        sync(value);
        onSelect(value);
      });
      group.append(el);
      buttons.push({ value, el });
    }
    stageBar.append(group);
    return { sync };
  }
  const viewGroup = makeToggleGroup(
    '预览视图',
    [
      ['result', '结果'],
      ['original', '原帧'],
      ['alpha', 'Alpha'],
    ] as const,
    'result',
    (value) => {
      picking = false;
      viewMode = value;
      showOriginal = value === 'original';
      schedule();
    }
  );
  makeToggleGroup(
    '预览底色',
    [
      ['checker', '棋盘格'],
      ['black', '黑底'],
      ['white', '白底'],
      ['green', '绿底'],
    ] as const,
    'checker',
    (value) => {
      canvasWrap.dataset.backdrop = value;
    }
  );
  makeToggleGroup(
    '预览缩放',
    [
      ['fit', '适配'],
      ['2', '200%'],
      ['4', '400%'],
      ['8', '800%'],
    ] as const,
    'fit',
    (value) => {
      zoomLevel = value;
      applyCanvasZoom();
    }
  );

  const compareButton = button(
    '原帧／结果对比',
    () => {
      if (!applying) {
        picking = false;
        showOriginal = !showOriginal;
        viewMode = showOriginal ? 'original' : 'result';
        viewGroup.sync(viewMode);
        schedule();
      }
    },
    panel
  );
  parameterControls.push(compareButton);
  panel.append(gptBox);

  async function apply(batch: boolean) {
    if (closed || applying || !previewReady) return;
    applying = true;
    const ticket = ++revision;
    clearTimeout(timer);
    const appliedSettings = { ...settings };
    update();
    try {
      const frames = (options.currentFrames || options.frames).slice();
      for (let index = 0; index < frames.length; index++) {
        if (closed || controller.signal.aborted || ticket !== revision) return;
        if (!batch && index !== options.index) continue;
        setStatus('正在处理第 ' + (index + 1) + ' / ' + frames.length + ' 帧', 'info');
        try {
          const result = await options.removal.apply(
            options.frames[index].blob,
            appliedSettings,
            controller.signal
          );
          frames[index] = { ...frames[index], blob: result.blob };
        } catch (error) {
          throw new Error(
            '第 ' + (index + 1) + ' 帧：' + (error instanceof Error ? error.message : '处理失败')
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (closed || controller.signal.aborted || ticket !== revision) return;
      if (single) {
        setStatus('正在保存…', 'info');
        await options.apply(frames);
      } else options.apply(frames);
      close();
    } catch (error) {
      if (!closed)
        setStatus(
          (error instanceof Error ? error.message : '处理失败') +
            (single ? '；原图未改变，可重试。' : '；原帧集未改变。'),
          'error'
        );
    } finally {
      applying = false;
      if (!closed) update();
    }
  }
  panel.prepend(hint);
  body.append(stage, panel);
  dialog.append(header, body, actions);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!(single && applying)) close();
  });
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  document.body.append(dialog);
  dialog.showModal();
  await preview();
}
