import {
  SVG_PARTICLE_SCHEMA,
  type SvgParticleLayerOrder,
  type SvgParticleMountMode,
  type SvgParticleSpec,
} from '../particleContract.js';
import type { SvgArtboardNode } from '../model.js';
import { getArtboardSvgRoot } from './shadowSvg.js';
import { state } from './editorState.js';
import { world } from './editorDom.js';
import { queueSave } from './canvasPersistence.js';
import { showToast } from './api.js';
import {
  getActiveParticleSnapshot,
  getParticlePreviewOptions,
  getRawNodeSvg,
  patchParticlePreviewOptions,
  resetParticleOverlay,
  resolveNodeParticleSpec,
  subscribeParticleStats,
  syncParticleOverlayForArtboard,
} from './particleOverlay.js';

let activeWasmBackdrop: HTMLElement | null = null;

function closeUrhoXWasmModal() {
  if (!activeWasmBackdrop) return;
  activeWasmBackdrop.remove();
  activeWasmBackdrop = null;
}

async function createBoardWasmSession(node: SvgArtboardNode, effectId?: string) {
  const svg = getRawNodeSvg(node);
  if (!svg) throw new Error('画板 SVG 尚未加载，请稍候重试。');
  const res = await fetch('/api/urhox-wasm/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'svg-board',
      title: node.title || 'UrhoX 粒子预览',
      svg,
      spec: node.spec,
      defaultEffectId: effectId,
      cameraMode: '2d',
      orbitMotion: false,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    playerUrl?: string;
    embedPlayerUrl?: string;
  };
  if (!res.ok || !data.ok || !data.embedPlayerUrl || !data.playerUrl) {
    throw new Error(data.error || `创建 UrhoX WASM 会话失败（HTTP ${res.status}）`);
  }
  return { playerUrl: data.playerUrl, embedPlayerUrl: data.embedPlayerUrl };
}

function openUrhoXWasmPreviewModal(node: SvgArtboardNode, effectId?: string) {
  closeUrhoXWasmModal();
  const backdrop = document.createElement('div');
  backdrop.className = 'wasm-preview-backdrop';

  const dialog = document.createElement('div');
  dialog.className = 'wasm-preview-modal';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', `${node.title} · 官方 UrhoX WASM 预览`);

  const header = document.createElement('div');
  header.className = 'wasm-preview-header';
  const titleEl = document.createElement('span');
  titleEl.className = 'wasm-preview-title';
  titleEl.textContent = `${node.title} · 官方 UrhoX WASM 实时引擎`;

  const actions = document.createElement('div');
  actions.className = 'wasm-preview-actions';

  const rebuildBtn = document.createElement('button');
  rebuildBtn.type = 'button';
  rebuildBtn.className = 'mk-btn';
  rebuildBtn.textContent = '热打包刷新';

  const openTabBtn = document.createElement('button');
  openTabBtn.type = 'button';
  openTabBtn.className = 'mk-btn';
  openTabBtn.textContent = '新标签全速打开';
  openTabBtn.disabled = true;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mk-btn';
  closeBtn.textContent = '关闭';
  closeBtn.addEventListener('click', closeUrhoXWasmModal);

  actions.append(rebuildBtn, openTabBtn, closeBtn);
  header.append(titleEl, actions);

  const body = document.createElement('div');
  body.className = 'wasm-preview-body';

  const status = document.createElement('div');
  status.className = 'wasm-preview-loading';
  status.textContent = '正在热拼虚拟资源包并拉起官方 UrhoX WASM 引擎…';
  body.append(status);

  dialog.append(header, body);
  backdrop.append(dialog);
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeUrhoXWasmModal();
  });
  document.body.append(backdrop);
  activeWasmBackdrop = backdrop;

  let currentPlayerUrl = '';
  openTabBtn.addEventListener('click', () => {
    if (currentPlayerUrl) window.open(currentPlayerUrl, '_blank', 'noopener');
  });

  const launch = async () => {
    rebuildBtn.disabled = true;
    openTabBtn.disabled = true;
    body.replaceChildren(status);
    status.textContent = '正在热拼虚拟资源包并拉起官方 UrhoX WASM 引擎…';
    try {
      const liveNode = state.doc?.nodes.find((entry) => entry.id === node.id) ?? node;
      const session = await createBoardWasmSession(liveNode, effectId);
      if (activeWasmBackdrop !== backdrop) return;
      currentPlayerUrl = session.playerUrl;
      openTabBtn.disabled = false;
      const iframe = document.createElement('iframe');
      iframe.className = 'wasm-preview-iframe';
      iframe.allow = 'cross-origin-isolated';
      iframe.src = session.embedPlayerUrl;
      iframe.title = `${liveNode.title} UrhoX WASM`;
      body.replaceChildren(iframe);
    } catch (error) {
      if (activeWasmBackdrop !== backdrop) return;
      status.textContent = error instanceof Error ? error.message : String(error);
      showToast(status.textContent, 'error');
    } finally {
      rebuildBtn.disabled = false;
    }
  };

  rebuildBtn.addEventListener('click', () => {
    void launch();
  });
  void launch();
}

function findArtboardFrame(nodeId: string): HTMLElement | null {
  return world.querySelector<HTMLElement>(
    `.artboard[data-node-id="${CSS.escape(nodeId)}"] .artboard-frame`
  );
}

function listSelectableSvgLayers(nodeId: string): Array<{ id: string; label: string }> {
  const svg = getArtboardSvgRoot(world, nodeId);
  if (!svg) return [];
  const out: Array<{ id: string; label: string }> = [];
  const seen = new Set<string>();
  const elements = Array.from(svg.querySelectorAll('[data-orig-id], [id]'));
  for (const el of elements) {
    if (el === svg || el.closest('defs') || el.closest('#urhox_atlas_sources')) continue;
    const id = el.getAttribute('data-orig-id') || el.getAttribute('id');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: `#${id}` });
    if (out.length >= 64) break;
  }
  return out;
}

function buildStarterParticleSpec(node: SvgArtboardNode): SvgParticleSpec {
  const layers = listSelectableSvgLayers(node.id);
  const sourceLayerId = layers[0]?.id ?? 'root';
  const defaultXml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<ParticleSystem version="2">',
    '  <Emitter emitterName="SparkBurst">',
    '    <Required material="Spark.material" useLocalSpace="false" screenAlignment="Square" emitterDuration="1.2" emitterLoops="0" />',
    '    <Spawn>',
    '      <Rate type="Constant" constant="22" />',
    '    </Spawn>',
    '    <Modules>',
    '      <Module type="Lifetime">',
    '        <Lifetime type="Uniform" min="0.45" max="0.85" />',
    '      </Module>',
    '      <Module type="Size">',
    '        <StartSize type="Uniform" min="0.18 0.18 0.18" max="0.34 0.34 0.34" />',
    '      </Module>',
    '      <Module type="SizeMultiplyLife">',
    '        <LifeMultiplier type="ConstantCurve">',
    '          <Point inVal="0" outVal="0.6 0.6 0.6" interpMode="CurveAutoClamped" />',
    '          <Point inVal="0.25" outVal="1 1 1" interpMode="CurveAutoClamped" />',
    '          <Point inVal="1" outVal="0 0 0" interpMode="CurveAutoClamped" />',
    '        </LifeMultiplier>',
    '      </Module>',
    '      <Module type="LocationPrimitiveSphere">',
    '        <StartRadius type="Constant" constant="0.16" />',
    '      </Module>',
    '      <Module type="Velocity">',
    '        <StartVelocity type="Uniform" min="-0.85 0.65 0" max="0.85 1.85 0" />',
    '      </Module>',
    '      <Module type="Acceleration" alwaysInWorldSpace="true">',
    '        <Acceleration type="Constant" constant="0 -1.8 0" />',
    '      </Module>',
    '      <Module type="ColorOverLife">',
    '        <ColorOverLife type="ConstantCurve">',
    '          <Point inVal="0" outVal="1 1 1" />',
    '          <Point inVal="1" outVal="1 0.85 0.55" />',
    '        </ColorOverLife>',
    '        <AlphaOverLife type="ConstantCurve">',
    '          <Point inVal="0" outVal="0.95" />',
    '          <Point inVal="0.7" outVal="0.75" />',
    '          <Point inVal="1" outVal="0" />',
    '        </AlphaOverLife>',
    '      </Module>',
    '    </Modules>',
    '  </Emitter>',
    '</ParticleSystem>',
  ].join('\n');

  return {
    schema: SVG_PARTICLE_SCHEMA,
    ppm: 100,
    defaultEffectId: 'default',
    textures: [
      {
        material: 'Spark.material',
        source: { kind: 'layer', layerId: sourceLayerId, padding: 2 },
        blend: 'add',
        hideSourceInPreview: false,
      },
    ],
    effects: [
      {
        id: 'default',
        label: '默认粒子',
        fileName: 'Default.effect',
        xml: defaultXml,
        mount: { mode: 'center', layerOrder: 'front' },
        trigger: { mode: 'loop' },
      },
    ],
  };
}

function syncOverlayNow(node: SvgArtboardNode) {
  const frame = findArtboardFrame(node.id);
  if (frame) syncParticleOverlayForArtboard(node, frame);
}

function persistParticleSpec(node: SvgArtboardNode, nextParticle: SvgParticleSpec) {
  const target = state.doc?.nodes.find((entry) => entry.id === node.id) ?? node;
  target.spec = {
    schema: 1,
    source: target.spec?.source ?? 'explicit',
    controls: target.spec?.controls ?? [],
    ...target.spec,
    particle: nextParticle,
  };
  queueSave();
  syncOverlayNow(target);
}

export function renderParticleInspectorSection(
  container: HTMLElement,
  node: SvgArtboardNode,
  options: { onOpenDeliverParticle?: () => void; onRefreshInspector?: () => void }
): () => void {
  const spec = resolveNodeParticleSpec(node);
  const section = document.createElement('div');
  section.className = 'img-insp-section particle-insp-section';

  const header = document.createElement('div');
  header.className = 'particle-insp-header';
  const title = document.createElement('span');
  title.className = 'particle-insp-title';
  title.textContent = '2D 粒子混合预览';
  header.append(title);

  if (!spec) {
    const empty = document.createElement('p');
    empty.className = 'particle-insp-hint';
    empty.textContent = '为当前画板挂载 Cascade v2 粒子层，可将 SVG 图层作为贴图源实时混合预览并交付。';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mk-btn';
    addBtn.style.width = '100%';
    addBtn.textContent = '添加 2D 粒子层';
    addBtn.addEventListener('click', () => {
      const starter = buildStarterParticleSpec(node);
      persistParticleSpec(node, starter);
      showToast('已为当前画板添加 2D 粒子预览层');
      options.onRefreshInspector?.();
    });
    section.append(header, empty, addBtn);
    container.append(section);
    return () => {};
  }

  const opts = getParticlePreviewOptions(node.id);
  const activeEffectId = opts.effectId ?? spec.defaultEffectId ?? spec.effects[0].id;
  const activeEffect =
    spec.effects.find((entry) => entry.id === activeEffectId) ?? spec.effects[0];

  const badge = document.createElement('span');
  badge.className = 'particle-insp-badge';
  header.append(badge);
  section.append(header);

  const updateBadge = () => {
    const snap = getActiveParticleSnapshot(node.id);
    if (!opts.enabled) {
      badge.textContent = '已关闭';
      return;
    }
    if (!snap) {
      badge.textContent = '待机';
      return;
    }
    const modeTag = snap.backend === 'webgl2' ? 'WebGL2' : '2D';
    badge.textContent = `${modeTag} · ${snap.stats.activeParticles} 粒子`;
  };
  updateBadge();

  // Top action row: enable toggle, play/pause, replay.
  const actionRow = document.createElement('div');
  actionRow.className = 'particle-insp-row';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = `mk-btn${opts.enabled ? ' is-active' : ''}`;
  toggleBtn.textContent = opts.enabled ? '隐藏粒子' : '显示粒子';
  toggleBtn.addEventListener('click', () => {
    patchParticlePreviewOptions(node.id, { enabled: !opts.enabled });
    syncOverlayNow(node);
    options.onRefreshInspector?.();
  });

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'mk-btn';
  playBtn.textContent = opts.playing ? '暂停' : '播放';
  playBtn.addEventListener('click', () => {
    patchParticlePreviewOptions(node.id, { playing: !opts.playing });
    options.onRefreshInspector?.();
  });

  const replayBtn = document.createElement('button');
  replayBtn.type = 'button';
  replayBtn.className = 'mk-btn';
  replayBtn.textContent = '重放';
  replayBtn.addEventListener('click', () => {
    resetParticleOverlay(node.id);
  });

  actionRow.append(toggleBtn, playBtn, replayBtn);
  section.append(actionRow);

  // Effect selector (if multiple effects declared).
  if (spec.effects.length > 1) {
    const effectRow = document.createElement('label');
    effectRow.className = 'particle-insp-field';
    const label = document.createElement('span');
    label.textContent = '效果';
    const select = document.createElement('select');
    select.className = 'particle-insp-select';
    for (const entry of spec.effects) {
      const opt = document.createElement('option');
      opt.value = entry.id;
      opt.textContent = entry.label;
      opt.selected = entry.id === activeEffect.id;
      select.append(opt);
    }
    select.addEventListener('change', () => {
      patchParticlePreviewOptions(node.id, { effectId: select.value });
      syncOverlayNow(node);
      options.onRefreshInspector?.();
    });
    effectRow.append(label, select);
    section.append(effectRow);
  }

  // Layer order & SVG mount controls.
  const orderRow = document.createElement('label');
  orderRow.className = 'particle-insp-field';
  const orderLabel = document.createElement('span');
  orderLabel.textContent = '叠加层级';
  const orderSelect = document.createElement('select');
  orderSelect.className = 'particle-insp-select';
  const curOrder: SvgParticleLayerOrder =
    opts.layerOrderOverride ?? activeEffect.mount?.layerOrder ?? 'front';
  for (const [val, text] of [
    ['front', 'SVG 前景'],
    ['back', 'SVG 背景'],
  ] as const) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = text;
    opt.selected = val === curOrder;
    orderSelect.append(opt);
  }
  orderSelect.addEventListener('change', () => {
    const nextOrder = orderSelect.value as SvgParticleLayerOrder;
    patchParticlePreviewOptions(node.id, { layerOrderOverride: nextOrder });
    const updated: SvgParticleSpec = {
      ...spec,
      effects: spec.effects.map((e) =>
        e.id === activeEffect.id
          ? { ...e, mount: { mode: e.mount?.mode ?? 'center', ...e.mount, layerOrder: nextOrder } }
          : e
      ),
    };
    persistParticleSpec(node, updated);
  });
  orderRow.append(orderLabel, orderSelect);
  section.append(orderRow);

  // Mount mode + SVG layer anchor selector.
  const mountRow = document.createElement('label');
  mountRow.className = 'particle-insp-field';
  const mountLabel = document.createElement('span');
  mountLabel.textContent = '发射挂载';
  const mountSelect = document.createElement('select');
  mountSelect.className = 'particle-insp-select';
  const curMountMode: SvgParticleMountMode = activeEffect.mount?.mode ?? 'center';
  for (const [val, text] of [
    ['center', '画板中心'],
    ['layer-anchor', '跟随 SVG 图层'],
    ['point', '固定坐标点'],
  ] as const) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = text;
    opt.selected = val === curMountMode;
    mountSelect.append(opt);
  }
  const layers = listSelectableSvgLayers(node.id);
  mountSelect.addEventListener('change', () => {
    const nextMode = mountSelect.value as SvgParticleMountMode;
    const nextMount =
      nextMode === 'layer-anchor'
        ? {
            mode: 'layer-anchor' as const,
            layerId: activeEffect.mount?.layerId ?? layers[0]?.id ?? 'root',
            layerOrder: curOrder,
          }
        : nextMode === 'point'
          ? {
              mode: 'point' as const,
              x: activeEffect.mount?.x ?? Math.round((node.width || 512) * 0.5),
              y: activeEffect.mount?.y ?? Math.round((node.height || 512) * 0.5),
              layerOrder: curOrder,
            }
          : { mode: 'center' as const, layerOrder: curOrder };
    const updated: SvgParticleSpec = {
      ...spec,
      effects: spec.effects.map((e) =>
        e.id === activeEffect.id ? { ...e, mount: nextMount } : e
      ),
    };
    persistParticleSpec(node, updated);
    options.onRefreshInspector?.();
  });
  mountRow.append(mountLabel, mountSelect);
  section.append(mountRow);

  if (curMountMode === 'layer-anchor') {
    const layerRow = document.createElement('label');
    layerRow.className = 'particle-insp-field';
    const layerLabel = document.createElement('span');
    layerLabel.textContent = '挂点图层';
    const layerSelect = document.createElement('select');
    layerSelect.className = 'particle-insp-select';
    const currentLayerId = activeEffect.mount?.layerId ?? '';
    if (currentLayerId && !layers.some((l) => l.id === currentLayerId)) {
      const fallbackOpt = document.createElement('option');
      fallbackOpt.value = currentLayerId;
      fallbackOpt.textContent = `#${currentLayerId}`;
      fallbackOpt.selected = true;
      layerSelect.append(fallbackOpt);
    }
    for (const item of layers) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      opt.selected = item.id === currentLayerId;
      layerSelect.append(opt);
    }
    layerSelect.addEventListener('change', () => {
      const updated: SvgParticleSpec = {
        ...spec,
        effects: spec.effects.map((e) =>
          e.id === activeEffect.id
            ? {
                ...e,
                mount: {
                  ...e.mount,
                  mode: 'layer-anchor',
                  layerId: layerSelect.value,
                  layerOrder: curOrder,
                },
              }
            : e
        ),
      };
      persistParticleSpec(node, updated);
    });
    layerRow.append(layerLabel, layerSelect);
    section.append(layerRow);
  }

  // Interactive toggles: drag emitter point & show/hide texture source layers.
  const helperRow = document.createElement('div');
  helperRow.className = 'particle-insp-row';

  const dragBtn = document.createElement('button');
  dragBtn.type = 'button';
  dragBtn.className = `mk-btn${opts.dragAnchor ? ' is-active' : ''}`;
  dragBtn.textContent = opts.dragAnchor ? '结束拖拽发射点' : '拖拽发射点测试';
  dragBtn.addEventListener('click', () => {
    patchParticlePreviewOptions(node.id, { dragAnchor: !opts.dragAnchor });
    syncOverlayNow(node);
    options.onRefreshInspector?.();
  });

  const sourceBtn = document.createElement('button');
  sourceBtn.type = 'button';
  sourceBtn.className = `mk-btn${opts.showSources ? ' is-active' : ''}`;
  sourceBtn.textContent = opts.showSources ? '隐藏贴图源层' : '显示贴图源层';
  sourceBtn.addEventListener('click', () => {
    patchParticlePreviewOptions(node.id, { showSources: !opts.showSources });
    syncOverlayNow(node);
    options.onRefreshInspector?.();
  });

  helperRow.append(dragBtn, sourceBtn);
  section.append(helperRow);

  // Realtime multiplier sliders for quick visual tuning.
  const sliders: Array<{
    key: 'rateScale' | 'sizeScale' | 'speedScale' | 'gravityScale';
    label: string;
    min: number;
    max: number;
    step: number;
  }> = [
    { key: 'rateScale', label: '发射率倍率', min: 0, max: 3, step: 0.1 },
    { key: 'sizeScale', label: '尺寸倍率', min: 0.2, max: 3, step: 0.1 },
    { key: 'speedScale', label: '速度倍率', min: 0, max: 3, step: 0.1 },
    { key: 'gravityScale', label: '重力倍率', min: 0, max: 3, step: 0.1 },
  ];

  const sliderGroup = document.createElement('div');
  sliderGroup.className = 'particle-insp-sliders';
  for (const cfg of sliders) {
    const row = document.createElement('label');
    row.className = 'particle-insp-slider-row';
    const top = document.createElement('div');
    top.className = 'particle-insp-slider-top';
    const nameEl = document.createElement('span');
    nameEl.textContent = cfg.label;
    const valEl = document.createElement('span');
    const curVal = opts.overrides[cfg.key] ?? 1;
    valEl.textContent = `${curVal.toFixed(1)}×`;
    top.append(nameEl, valEl);

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(cfg.min);
    input.max = String(cfg.max);
    input.step = String(cfg.step);
    input.value = String(curVal);
    input.addEventListener('input', () => {
      const next = Number(input.value);
      valEl.textContent = `${next.toFixed(1)}×`;
      patchParticlePreviewOptions(node.id, { overrides: { [cfg.key]: next } });
      syncOverlayNow(node);
    });
    row.append(top, input);
    sliderGroup.append(row);
  }
  section.append(sliderGroup);

  // Emitter toggles list.
  const snap = getActiveParticleSnapshot(node.id);
  if (snap && snap.stats.emitters.length > 0) {
    const listWrap = document.createElement('div');
    listWrap.className = 'particle-insp-emitters';
    for (const em of snap.stats.emitters) {
      const item = document.createElement('label');
      item.className = 'particle-insp-emitter-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = em.enabled;
      cb.addEventListener('change', () => {
        patchParticlePreviewOptions(node.id, {
          emitterOverrides: { [em.name]: cb.checked },
        });
        syncOverlayNow(node);
      });
      const emName = document.createElement('span');
      emName.className = 'particle-insp-emitter-name';
      emName.textContent = em.name;
      const emKind = document.createElement('span');
      emKind.className = 'particle-insp-emitter-kind';
      emKind.textContent = em.kind === 'ribbon' ? 'Ribbon' : 'Sprite';
      item.append(cb, emName, emKind);
      listWrap.append(item);
    }
    section.append(listWrap);
  }

  if (snap && snap.warnings.length > 0) {
    const warnBox = document.createElement('div');
    warnBox.className = 'particle-insp-warnings';
    warnBox.textContent = snap.warnings.join('；');
    section.append(warnBox);
  }

  // Real official UrhoX WASM engine preview button.
  const wasmBtn = document.createElement('button');
  wasmBtn.type = 'button';
  wasmBtn.className = 'mk-btn';
  wasmBtn.style.width = '100%';
  wasmBtn.textContent = '真 UrhoX WASM 引擎预览';
  wasmBtn.addEventListener('click', () => openUrhoXWasmPreviewModal(node, activeEffect.id));
  section.append(wasmBtn);

  // Deliver particle package button.
  if (options.onOpenDeliverParticle) {
    const deliverBtn = document.createElement('button');
    deliverBtn.type = 'button';
    deliverBtn.className = 'mk-btn primary';
    deliverBtn.style.width = '100%';
    deliverBtn.textContent = '交付 UrhoX 粒子包 (.effect)';
    deliverBtn.addEventListener('click', () => options.onOpenDeliverParticle?.());
    section.append(deliverBtn);
  }

  container.append(section);
  return subscribeParticleStats(node.id, updateBadge);
}
