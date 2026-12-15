/// <reference lib="dom" />
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
// @ts-expect-error pngjs does not ship declarations.
import pngjs from 'pngjs';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';
import { evaluateAutoPulseNormalized, resolveSliderNormalizedValue } from './controlEval.js';
import type { SvgAssetSpec, SvgControlSpec, SvgTimelineSpec } from './controls.js';
import { SvgStoreError, type SvgArtboardNode } from './model.js';
import { inspectSvgContent, sanitizeAndScopeSvg, type ParsedSvgInfo } from './svgInfo.js';
import {
  compileTimelineTracks,
  formatTrackDeltaTransform,
  sampleCompiledTracks,
  validateTracksAgainstSvg,
} from './trackSampler.js';
import { resolveActiveAnimationTimeline, type TrackSampleResult } from './tracksContract.js';
import { declaredMotionDuration, nativeMotionDuration } from './animationDuration.js';
import { expandStagePreviewViewport, STAGE_PREVIEW_VIEWPORT } from './stagePreview.js';

type ControlValue = string | number | boolean;
type Background = 'transparent' | 'dark' | 'light' | 'checker';
type ControlValues = Record<string, ControlValue>;

export interface SvgRenderOptions {
  out: string;
  spec?: SvgAssetSpec;
  animationId?: string;
  zoom?: number;
  width?: number;
  height?: number;
  set?: string;
  timeMs?: number;
  background?: Background;
  strip?: number;
  durationMs?: number;
  transparent?: boolean;
  overwrite?: boolean;
}

function browserExecutable(): string {
  const win = process.platform === 'win32';
  const names = win
    ? ['msedge.exe', 'chrome.exe', 'chromium.exe']
    : ['microsoft-edge', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  const roots = win
    ? [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    : [];
  const common = [
    ...roots.flatMap((root) =>
      root
        ? [
            'Microsoft/Edge/Application/msedge.exe',
            'Google/Chrome/Application/chrome.exe',
            'Chromium/Application/chrome.exe',
          ].map((name) => path.join(root, name))
        : []
    ),
    ...(process.platform === 'darwin'
      ? ['Microsoft Edge', 'Google Chrome', 'Chromium'].map(
          (name) => '/Applications/' + name + '.app/Contents/MacOS/' + name
        )
      : []),
  ];
  const candidates = [
    process.env.TAPTAP_MAKER_SVG_BROWSER,
    ...common,
    ...names.flatMap((name) =>
      (process.env.PATH ?? '')
        .split(path.delimiter)
        .filter(Boolean)
        .map((folder) => path.join(folder.replace(/^"|"$/g, ''), name))
    ),
  ];
  for (const executable of candidates) {
    if (!executable) continue;
    try {
      if (fs.statSync(executable).isFile()) {
        fs.accessSync(executable, fs.constants.X_OK);
        return path.resolve(executable);
      }
    } catch {
      // Continue searching installed browsers.
    }
  }
  throw new SvgStoreError(
    '未找到 Edge、Chrome 或 Chromium。可用 TAPTAP_MAKER_SVG_BROWSER 指定可执行文件。',
    404,
    'BROWSER_NOT_FOUND'
  );
}

function controlSettings(
  raw: string | undefined,
  spec?: SvgAssetSpec
): { values: ControlValues; applied: ControlValues } {
  const invalid = (message: string): never => {
    throw new SvgStoreError(message, 400, 'INVALID_CONTROL_VALUE');
  };
  let requested: unknown = {};
  if (raw?.startsWith('{')) {
    try {
      requested = JSON.parse(raw);
    } catch {
      invalid('--set 必须是 JSON 对象或逗号分隔的 key=value。');
    }
  } else if (raw) {
    const entries = raw.split(',').map((entry) => {
      const equal = entry.indexOf('=');
      if (equal < 1 || !entry.slice(equal + 1).trim()) invalid('--set 要求 key=value。');
      return [entry.slice(0, equal).trim(), entry.slice(equal + 1).trim()];
    });
    if (new Set(entries.map(([id]) => id)).size !== entries.length) invalid('--set 控件重复。');
    requested = Object.fromEntries(entries);
  }
  if (!requested || typeof requested !== 'object' || Array.isArray(requested))
    invalid('--set 必须是对象。');
  const controls = new Map((spec?.controls ?? []).map((control) => [control.id, control]));
  const values: ControlValues = Object.fromEntries(
    (spec?.controls ?? []).map((control) => [
      control.id,
      control.type === 'action' ? false : control.defaultValue,
    ])
  );
  const applied: ControlValues = Object.create(null);
  for (const [id, rawValue] of Object.entries(requested as Record<string, unknown>)) {
    const control = controls.get(id);
    if (!control) return invalid('未知控件 ' + id + '。可选：' + [...controls.keys()].join(', '));
    let value: ControlValue;
    if (control.type === 'select') {
      value = String(rawValue);
      if (!control.options.some((option) => option.value === value))
        invalid('控件 ' + id + ' 的选项无效。');
    } else if (control.type === 'slider') {
      value =
        typeof rawValue === 'number' || (typeof rawValue === 'string' && rawValue.trim())
          ? Number(rawValue)
          : NaN;
      if (!Number.isFinite(value) || value < control.min || value > control.max) {
        invalid('控件 ' + id + ' 需要 ' + control.min + ' 至 ' + control.max + ' 之间的数值。');
      }
    } else {
      if (![true, false, 'true', 'false', 0, 1, '0', '1'].includes(rawValue as ControlValue)) {
        invalid('控件 ' + id + ' 需要 true 或 false。');
      }
      value = rawValue === true || rawValue === 'true' || rawValue === 1 || rawValue === '1';
    }
    values[id] = value;
    applied[id] = value;
  }
  return { values, applied };
}

interface CaptureOptions {
  svg: string;
  width: number;
  height: number;
  coverDuration?: number;
  background: Background;
  controls: SvgControlSpec[];
  values: ControlValues;
}

interface FrameOptions {
  timeMs: number;
  coverFraction?: number;
  trackSample?: TrackSampleResult;
  trackTransforms?: Record<string, string>;
}

// This function runs in the isolated browser target. Keep it self-contained.
function prepareFrame(
  captureOptions: CaptureOptions,
  nativeDuration: typeof nativeMotionDuration,
  autoPulse: typeof evaluateAutoPulseNormalized,
  normalizedSlider: typeof resolveSliderNormalizedValue
) {
  const ns = 'http://www.w3.org/2000/svg';
  const markup = captureOptions.svg.replace(/<svg\b[^>]*>/i, (open) =>
    /\sxmlns\s*=/.test(open) ? open : open.replace('<svg', '<svg xmlns="' + ns + '"')
  );
  const svgDoc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  if (svgDoc.documentElement.localName !== 'svg') throw new Error('SVG XML 无效。');
  const svg = document.importNode(svgDoc.documentElement, true) as unknown as SVGSVGElement;
  document.body.replaceChildren(svg);
  const attributes = [
    'transform',
    'opacity',
    'fill',
    'stroke',
    'filter',
    'clip-path',
    'mask',
    'd',
    'style',
    'data-source-hidden',
    'pathLength',
  ];
  const baseline = new Map<SVGElement, (string | null)[]>();
  const snapshot = (el: SVGElement) => attributes.map((name) => el.getAttribute(name));
  const changed = new Set<SVGElement>();
  const generated: SVGElement[] = [];
  const remember = (el: SVGElement) => {
    if (!baseline.has(el)) baseline.set(el, snapshot(el));
    changed.add(el);
  };
  const byId = new Map<string, SVGElement>();
  for (const el of [
    svg,
    ...Array.from(svg.querySelectorAll<SVGElement>('[data-orig-id], path[data-seal]')),
  ]) {
    baseline.set(el, snapshot(el));
    const id = el.getAttribute('data-orig-id');
    if (id && !byId.has(id)) byId.set(id, el);
  }
  const closestSlotAncestor = (el: Element, stopAt: Element): Element | null => {
    let cur = el.parentElement;
    while (cur && cur !== stopAt) {
      if (cur.hasAttribute('data-assembly-slot')) return cur;
      cur = cur.parentElement;
    }
    return null;
  };
  const findDirectSlot = (scope: Element, slot: string): Element | null => {
    const escSlot = slot.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    for (const candidate of Array.from(
      scope.querySelectorAll(`[data-assembly-slot="${escSlot}"]`)
    )) {
      if (closestSlotAncestor(candidate, scope) === null) return candidate;
    }
    return null;
  };
  const findTarget = (id: string): SVGElement | null => {
    if (!id) return null;
    if (id.includes('::')) {
      const parts = id.split('::');
      const leaf = parts.pop() ?? '';
      let scope: Element | null = svg;
      for (const slot of parts) {
        scope = findDirectSlot(scope, slot);
        if (!scope) return null;
      }
      const escLeaf = leaf.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      for (const candidate of Array.from(
        scope.querySelectorAll<SVGElement>(`[data-orig-id="${escLeaf}"]`)
      )) {
        if (closestSlotAncestor(candidate, scope) === null) return candidate;
      }
      return null;
    }
    for (const candidate of Array.from(svg.querySelectorAll<SVGElement>(`[data-orig-id]`))) {
      if (
        candidate.getAttribute('data-orig-id') === id &&
        closestSlotAncestor(candidate, svg) === null
      ) {
        return candidate;
      }
    }
    return byId.get(id) ?? null;
  };
  const resolvedTargets = new Map<string, SVGElement | null>();
  const resolveTarget = (id: string): SVGElement | null => {
    if (!resolvedTargets.has(id)) resolvedTargets.set(id, findTarget(id));
    return resolvedTargets.get(id) ?? null;
  };

  const show = (id: string, visible: boolean) => {
    const el = resolveTarget(id);
    if (el) {
      remember(el);
      el.style.display = visible ? 'inline' : 'none';
    }
  };
  const pair = (text: string | null, fallback: [number, number] = [0, 0]): [number, number] => {
    const value = text
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    return value?.length === 2 && value.every(Number.isFinite) ? [value[0], value[1]] : fallback;
  };
  const appendTransform = (element: SVGElement, transform: string) => {
    if (transform) {
      remember(element);
      element.setAttribute(
        'transform',
        ((element.getAttribute('transform') ?? '') + ' ' + transform).trim()
      );
    }
  };
  const selectOption = (control: SvgControlSpec | undefined) =>
    control?.type === 'select'
      ? control.options.find((opt) => opt.value === captureOptions.values[control.id])
      : undefined;
  const controls = new Map(captureOptions.controls.map((control) => [control.id, control]));
  const findMatches = (selector: string): SVGElement[] => {
    const originalIdSelector = selector.replace(
      /#([a-zA-Z0-9_-]+)/g,
      (_, id: string) => '[data-orig-id="' + id + '"]'
    );
    return Array.from(svg.querySelectorAll<SVGElement>(originalIdSelector));
  };

  let coverDuration = captureOptions.coverDuration;
  return async (frame: FrameOptions): Promise<number> => {
    for (const el of generated.splice(0)) el.remove();
    for (const el of changed) {
      const values = baseline.get(el)!;
      attributes.forEach((name, index) => {
        const value = values[index];
        if (el.getAttribute(name) === value) return;
        if (value === null) el.removeAttribute(name);
        else el.setAttribute(name, value);
      });
    }
    changed.clear();
    const options = { ...captureOptions, ...frame };
    if (frame.coverFraction !== undefined) {
      coverDuration ||= nativeDuration(svg, svg.getAnimations({ subtree: true })) || 1000;
      options.timeMs = coverDuration * frame.coverFraction;
    }
    const pulseValues = new Map<string, number>();
    for (const control of options.controls) {
      if (control.type === 'select') {
        const active = selectOption(control);
        const managed = new Set([
          ...(control.managedIds ?? []),
          ...control.options.flatMap((option) => [
            ...(option.showIds ?? []),
            ...(option.hideIds ?? []),
          ]),
        ]);
        for (const id of managed) show(id, false);
        for (const id of active?.showIds ?? []) show(id, true);
        for (const id of active?.hideIds ?? []) show(id, false);
        continue;
      }
      if (options.values[control.id] !== true) continue;
      for (const binding of control.bindings ?? []) {
        if (binding.kind !== 'auto-pulse') continue;
        const slider = controls.get(binding.targetControlId);
        if (slider?.type !== 'slider') continue;
        const pulse = autoPulse(
          options.timeMs / 1000,
          binding.intervalSec ?? 3.4,
          binding.pulseSec ?? 0.28
        );
        pulseValues.set(slider.id, Math.max(pulseValues.get(slider.id) ?? 0, pulse));
      }
    }

    remember(svg);
    svg.style.display = 'block';
    svg.style.width = options.width + 'px';
    svg.style.height = options.height + 'px';
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
    const backgrounds = {
      transparent: 'transparent',
      light: '#fafafa',
      dark: '#19191f',
      checker:
        'conic-gradient(#dcdce4 25%, #f7f7fa 0 50%, #dcdce4 0 75%, #f7f7fa 0) 0 0 / 24px 24px',
    };
    document.documentElement.style.background = backgrounds[options.background];

    for (const control of options.controls) {
      if (control.type === 'select') continue;
      const value = options.values[control.id];
      const active = value === true;
      if (control.type === 'action' && !active) continue;
      const tracked = options.trackSample?.affineClipValues[control.id];
      const t =
        control.type === 'slider'
          ? normalizedSlider({
              value: Number(value),
              min: control.min,
              max: control.max,
              pulseNormalized: pulseValues.get(control.id),
              trackNormalized: tracked,
            })
          : Number(active);
      const lerp = (range: [number, number] | undefined, fallback: number) =>
        range ? range[0] + (range[1] - range[0]) * t : fallback;
      for (const binding of control.bindings ?? []) {
        if (binding.kind === 'visibility') {
          for (const id of binding.targetIds) show(id, Boolean(t) !== (binding.mode === 'hide'));
        } else if (binding.kind === 'transform') {
          for (const id of binding.targetIds) {
            const el = resolveTarget(id);
            if (!el) continue;
            const [px, py] = binding.pivot ?? pair(el.getAttribute('data-pivot'));
            const x = lerp(binding.translateX, 0),
              y = lerp(binding.translateY, 0),
              angle = lerp(binding.rotate, 0);
            const sx = lerp(binding.scaleX, 1),
              sy = lerp(binding.scaleY, 1);
            const ops: string[] = [];
            if (x || y) ops.push('translate(' + x + ' ' + y + ')');
            if (angle) ops.push('rotate(' + angle + ' ' + px + ' ' + py + ')');
            if (sx !== 1 || sy !== 1)
              ops.push(
                'translate(' +
                  px +
                  ' ' +
                  py +
                  ') scale(' +
                  sx +
                  ' ' +
                  sy +
                  ') translate(' +
                  -px +
                  ' ' +
                  -py +
                  ')'
              );
            appendTransform(el, ops.join(' '));
            if (binding.opacity) {
              remember(el);
              el.style.opacity = String(Math.max(0, Math.min(1, lerp(binding.opacity, 1))));
            }
          }
        } else if (binding.kind === 'pivot-sway' && active) {
          findMatches(binding.targetSelector ?? '[data-pivot]').forEach((el, index) => {
            const [x, y] = pair(el.getAttribute('data-pivot'), [NaN, NaN]);
            if (!Number.isFinite(x)) return;
            const angle =
              (binding.amplitude ?? 2) *
              (0.8 + (index % 3) * 0.35) *
              Math.sin((options.timeMs / 1000) * (binding.speed ?? 2.4) + index * 0.85);
            appendTransform(el, 'rotate(' + angle + ' ' + x + ' ' + y + ')');
          });
        } else if (binding.kind === 'affine-clip') {
          const selected = selectOption(controls.get(binding.linkedSelectId ?? ''));
          const posedClosed = selected?.clipClosed === true;
          const progress = posedClosed ? 0 : t;
          const fadeStart = binding.crossfadeStart ?? 0.76;
          const fadeEnd = binding.crossfadeEnd ?? 0.95;
          const fade = Math.max(
            0,
            Math.min(1, (progress - fadeStart) / Math.max(0.01, fadeEnd - fadeStart))
          );
          const opacity = fade * fade * (3 - 2 * fade);
          const closedGroup = resolveTarget(binding.crossfadeTargetGroup ?? '');
          if (closedGroup) {
            remember(closedGroup);
            closedGroup.style.display = posedClosed || opacity > 0 ? 'inline' : 'none';
            for (const child of Array.from(closedGroup.children) as SVGElement[]) {
              const id = child.getAttribute('data-orig-id') ?? '';
              const selectedChild =
                posedClosed &&
                (selected?.showIds?.some((sid) => sid === id || sid.endsWith('::' + id)) ?? false);
              const fading =
                !posedClosed &&
                opacity > 0 &&
                binding.crossfadeSuffix &&
                id.endsWith(binding.crossfadeSuffix);
              remember(child);
              child.style.display = selectedChild || fading ? 'inline' : 'none';
              child.style.opacity = selectedChild ? '1' : String(opacity);
            }
          }
          let defs = svg.querySelector('defs');
          findMatches(binding.targetSelector ?? 'path[data-seal]').forEach((white, index) => {
            if (white.localName !== 'path' || !white.parentElement) return;
            const parent = white.parentElement as unknown as SVGElement;
            const d = white.getAttribute('d') ?? '';
            const parts = d
              .trim()
              .replace(/^M/i, '')
              .replace(/Z$/i, '')
              .split(/C/i)
              .map((segment) =>
                segment
                  .trim()
                  .split(/[\s,]+/)
                  .map(Number)
              );
            const [leftSeal, rightSeal] = pair(white.getAttribute('data-seal'), [NaN, NaN]);
            if (
              parts.length < 5 ||
              parts[0].length !== 2 ||
              parts
                .slice(1, 5)
                .some(
                  (segment) => segment.length !== 6 || segment.some((n) => !Number.isFinite(n))
                ) ||
              !Number.isFinite(leftSeal)
            )
              return;
            remember(parent);
            parent.style.opacity = posedClosed ? '0' : String(1 - opacity);
            if (posedClosed || opacity >= 1) return;
            const [x, y] = parts[0];
            const slope = (rightSeal - leftSeal) / (parts[2][4] - x || 1);
            const offset = leftSeal - slope * x;
            const upper = Math.max(0.02, (selected?.clipOpenness ?? 1) * (1 - progress));
            const lower = 1 - 0.18 * (1 - Math.min(1, upper));
            const move = (x: number, y: number, scale: number) =>
              scale * y + (1 - scale) * (slope * x + offset);
            const startY = move(x, y, upper);
            const pathData =
              'M ' +
              x +
              ' ' +
              startY +
              parts
                .slice(1, 5)
                .map(([x1, y1, x2, y2, x3, y3], i) => {
                  const scale = i < 2 ? upper : lower;
                  return (
                    ' C ' +
                    [
                      x1,
                      move(x1, y1, scale),
                      x2,
                      move(x2, y2, scale),
                      x3,
                      i === 3 ? startY : move(x3, y3, scale),
                    ].join(' ')
                  );
                })
                .join('') +
              ' Z';
            remember(white);
            white.setAttribute('d', pathData);
            const originalClip = Array.from(parent.querySelectorAll('clipPath use')).some(
              (use) => use.getAttribute('href') === '#' + white.id
            );
            const iris =
              parent.querySelector<SVGElement>('g[data-orig-id*="iris"]') ??
              (Array.from(parent.children).find((child) => child.localName === 'g') as
                | SVGElement
                | undefined);
            if (!originalClip && iris) {
              if (!defs) {
                defs = svg.insertBefore(document.createElementNS(ns, 'defs'), svg.firstChild);
                generated.push(defs);
              }
              const clip = document.createElementNS(ns, 'clipPath');
              clip.id = 'maker_snapshot_clip_' + control.id + '_' + index;
              const shape = document.createElementNS(ns, 'path');
              shape.setAttribute('d', pathData);
              clip.append(shape);
              defs.append(clip);
              generated.push(clip);
              remember(iris);
              iris.setAttribute('clip-path', 'url(#' + clip.id + ')');
            }
            const lash = parent.querySelector<SVGElement>('path[data-orig-id*="lash" i]');
            if (lash) {
              remember(lash);
              const transform =
                'matrix(1 ' +
                slope * (1 - upper) +
                ' 0 ' +
                upper +
                ' 0 ' +
                offset * (1 - upper) +
                ')';
              lash.setAttribute(
                'transform',
                transform + ' ' + (lash.getAttribute('transform') ?? '')
              );
            }
          });
        }
      }
    }
    if (options.trackSample) {
      const sample = options.trackSample;
      for (const pose of Object.values(sample.elements)) {
        const el = resolveTarget(pose.targetId);
        if (!el) continue;
        remember(el);
        const transform = options.trackTransforms?.[pose.targetId];
        if (transform) appendTransform(el, transform);
        if (pose.visibility !== undefined) show(pose.targetId, pose.visibility);
        if (pose.opacity !== undefined) {
          const base = Number(getComputedStyle(el).opacity);
          el.style.opacity = String((Number.isFinite(base) ? base : 1) * pose.opacity);
        }
        if (pose.fill !== undefined) el.style.fill = pose.fill;
        if (pose.stroke !== undefined) el.style.stroke = pose.stroke;
        if (pose.strokeProgress !== undefined) {
          el.setAttribute('pathLength', '1');
          el.style.strokeDasharray = '1 1';
          el.style.strokeDashoffset = String(1 - pose.strokeProgress);
        }
        for (const [key, value] of [
          ['clip-path', pose.clipPath],
          ['mask', pose.mask],
        ] as const) {
          if (value === undefined) continue;
          const ref = value === null ? null : resolveTarget(value);
          el.style.setProperty(key, ref?.id ? 'url("#' + ref.id + '")' : 'none');
        }
      }
      for (const swap of Object.values(sample.frameSwaps))
        for (const id of swap.frameIds) show(id, id === swap.activeFrameId);
      for (const glow of Object.values(sample.glowIntensities)) {
        const el = resolveTarget(glow.glowLayerId);
        if (el) {
          remember(el);
          el.style.opacity = String(glow.intensity);
        }
      }
    }
    svg.pauseAnimations();
    svg.setCurrentTime(options.timeMs / 1000);
    document.body.getBoundingClientRect();
    for (const animation of svg.getAnimations({ subtree: true })) {
      animation.pause();
      animation.currentTime = options.timeMs;
    }
    await document.fonts.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    return options.timeMs;
  };
}

interface CdpReply {
  id?: number;
  result?: unknown;
  error?: { message: string };
}

class Cdp {
  private nextId = 0;
  private readonly pending = new Map<number, (reply: CdpReply) => void>();

  constructor(readonly socket: WebSocket) {
    socket.on('message', (raw) => {
      const reply = JSON.parse(raw.toString()) as CdpReply;
      if (reply.id !== undefined) this.pending.get(reply.id)?.(reply);
    });
    socket.on('close', () => {
      for (const settle of this.pending.values())
        settle({ error: { message: '浏览器连接已关闭。' } });
    });
  }

  call<T = unknown>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const finish = (reply: CdpReply) => {
        this.pending.delete(id);
        clearTimeout(timer);
        if (reply.error)
          reject(new SvgStoreError(method + '：' + reply.error.message, 500, 'RENDER_FAILED'));
        else resolve(reply.result as T);
      };
      const timer = setTimeout(() => finish({ error: { message: '操作超时。' } }), 12_000);
      this.pending.set(id, finish);
      this.socket.send(
        JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }),
        (error) => {
          if (error) finish({ error: { message: error.message } });
        }
      );
    });
  }
}

interface CaptureBrowser {
  connect: () => Promise<Cdp>;
  isOpen: () => boolean;
  close: () => Promise<void>;
  forceClose: () => void;
}

let keepAliveTtlMs = 0;
let captureBrowser: { resource: CaptureBrowser; cdp?: Cdp } | undefined;
let captureIdleTimer: NodeJS.Timeout | undefined;
let captureQueue = Promise.resolve();
let captureHooksRegistered = false;
let captureShuttingDown = false;

function enqueueCapture<T>(run: () => Promise<T>): Promise<T> {
  const task = captureQueue.then(run);
  captureQueue = task.then(
    () => {},
    () => {}
  );
  return task;
}

function createCaptureBrowser(onDisconnect: () => void): CaptureBrowser {
  const browser = browserExecutable();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-render-'));
  let failure: Error | undefined;
  let stderr = '';
  let child: ChildProcess;
  try {
    child = spawn(
      browser,
      [
        '--headless=new',
        '--remote-debugging-port=0',
        '--remote-debugging-address=127.0.0.1',
        '--user-data-dir=' + workspace,
        ...(process.platform === 'linux' ? ['--disable-dev-shm-usage'] : []),
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-component-update',
        '--no-first-run',
        '--no-default-browser-check',
        'about:blank',
      ],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }
    );
  } catch (error) {
    try {
      fs.rmSync(workspace, { recursive: true, force: true });
    } catch {
      // Keep the browser launch error if cleanup also fails.
    }
    throw error;
  }
  child.once('error', (error) => {
    failure = error;
  });
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-4096);
  });
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  child.once('exit', onDisconnect);
  let socket: WebSocket | undefined;
  let cdp: Cdp | undefined;
  let closing: Promise<void> | undefined;
  async function connect(): Promise<Cdp> {
    const portFile = path.join(workspace, 'DevToolsActivePort');
    const deadline = Date.now() + 10_000;
    let endpoint: string | undefined;
    while (
      Date.now() < deadline &&
      !failure &&
      !closing &&
      child.exitCode === null &&
      child.signalCode === null
    ) {
      if (fs.existsSync(portFile)) {
        const [port, address] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
        if (/^\d+$/.test(port) && /^\/devtools\/browser\/[a-f0-9-]+$/i.test(address ?? '')) {
          endpoint = 'ws://127.0.0.1:' + port + address;
          break;
        }
      }
      await delay(40);
    }
    if (!endpoint) {
      const diagnostics = [
        failure?.message,
        child.exitCode !== null ? 'exit code ' + child.exitCode : child.signalCode,
        stderr.trim(),
      ]
        .filter(Boolean)
        .map(sanitizeDiagnosticValue);
      throw new SvgStoreError(
        ['无头浏览器启动失败或超时。', ...diagnostics].join('\n'),
        500,
        'RENDER_FAILED'
      );
    }
    socket = new WebSocket(endpoint, { handshakeTimeout: 5_000, maxPayload: 100 * 1024 * 1024 });
    await new Promise<void>((resolve, reject) => {
      socket!.once('open', resolve);
      socket!.on('error', reject);
    });
    socket.once('close', onDisconnect);
    cdp = new Cdp(socket);
    return cdp;
  }
  const removeProfile = () =>
    fs.rmSync(workspace, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  const forceKillBrowser = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32' && child.pid) {
      try {
        spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
          timeout: 3000,
        });
      } catch {
        // Fall back to direct kill below.
      }
    }
    try {
      child.kill('SIGKILL');
    } catch {
      // Process may already have exited after taskkill.
    }
  };
  async function dispose() {
    const cancellation = new AbortController();
    const timeout = () => delay(500, undefined, { signal: cancellation.signal }).catch(() => {});
    try {
      if (cdp && socket?.readyState === WebSocket.OPEN) {
        await Promise.race([cdp.call('Browser.close').catch(() => {}), timeout()]);
      }
      socket?.terminate();
      await Promise.race([closed, timeout()]);
    } finally {
      cancellation.abort();
    }
    if (child.exitCode === null && child.signalCode === null) {
      forceKillBrowser();
      await Promise.race([closed, delay(1500)]);
    }
    removeProfile();
  }
  return {
    connect,
    isOpen: () =>
      !closing &&
      child.exitCode === null &&
      child.signalCode === null &&
      socket?.readyState === WebSocket.OPEN,
    close: () => (closing ??= dispose()),
    forceClose: () => {
      forceKillBrowser();
      try {
        removeProfile();
      } catch {
        // The child can still be releasing its profile during synchronous process exit.
      }
    },
  };
}

async function dropCaptureBrowser(): Promise<void> {
  clearTimeout(captureIdleTimer);
  captureIdleTimer = undefined;
  const browser = captureBrowser;
  try {
    await browser?.resource.close();
  } finally {
    if (captureBrowser === browser) captureBrowser = undefined;
  }
}

function registerCaptureExitHooks() {
  if (captureHooksRegistered) return;
  captureHooksRegistered = true;
  process.once('exit', () => captureBrowser?.resource.forceClose());
  for (const [signal, exitCode] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const) {
    process.on(signal, () => {
      const hasOwner = process.listenerCount(signal) > 1;
      captureShuttingDown = true;
      // Interrupt a long capture on shutdown without waiting for queued exports.
      void dropCaptureBrowser()
        .catch(() => {})
        .finally(() => {
          if (!hasOwner) process.exit(exitCode);
        });
    });
  }
}

function scheduleCaptureIdleClose() {
  clearTimeout(captureIdleTimer);
  captureIdleTimer = setTimeout(() => {
    void closeCaptureBrowser().catch(() => {});
  }, keepAliveTtlMs);
  captureIdleTimer.unref();
}

export function configureCaptureBrowserKeepAlive(ttlMs = 25_000): void {
  const next = Number.isFinite(ttlMs) ? Math.max(0, ttlMs) : 0;
  if (keepAliveTtlMs === next) return;
  keepAliveTtlMs = next;
  if (captureIdleTimer) scheduleCaptureIdleClose();
}

export function closeCaptureBrowser(): Promise<void> {
  return enqueueCapture(dropCaptureBrowser);
}

function withCaptureBrowser<T>(run: (cdp: Cdp) => Promise<T>): Promise<T> {
  return enqueueCapture(async () => {
    clearTimeout(captureIdleTimer);
    captureIdleTimer = undefined;
    if (captureShuttingDown) throw new SvgStoreError('渲染进程正在关闭。', 503, 'RENDER_FAILED');
    try {
      if (!captureBrowser?.resource.isOpen()) {
        await dropCaptureBrowser();
        if (captureShuttingDown)
          throw new SvgStoreError('渲染进程正在关闭。', 503, 'RENDER_FAILED');
        const resource = createCaptureBrowser(() => {
          void enqueueCapture(async () => {
            if (captureBrowser?.resource === resource) await dropCaptureBrowser();
          }).catch(() => {});
        });
        const browser = { resource, cdp: undefined as Cdp | undefined };
        captureBrowser = browser;
        registerCaptureExitHooks();
        browser.cdp = await resource.connect();
      }
      return await run(captureBrowser.cdp!);
    } finally {
      if (keepAliveTtlMs > 0 && captureBrowser?.resource.isOpen()) scheduleCaptureIdleClose();
      else await dropCaptureBrowser();
    }
  });
}

type CaptureFrame = { png: Buffer; resolvedTimeMs: number };
type TargetCall = <T>(method: string, params?: object) => Promise<T>;

async function withCaptureTarget<T>(cdp: Cdp, run: (call: TargetCall) => Promise<T>): Promise<T> {
  const { targetId } = await cdp.call<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
  });
  try {
    const { sessionId } = await cdp.call<{ sessionId: string }>('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    return await run((method, params = {}) => cdp.call(method, params, sessionId));
  } finally {
    await cdp.call('Target.closeTarget', { targetId }).catch(() => {});
  }
}

function tracksForFrame(source: string, spec?: SvgAssetSpec, timeline?: SvgTimelineSpec) {
  if (!spec || !timeline?.tracks?.length) return [];
  const activeSpec = { ...spec, timeline };
  return compileTimelineTracks(activeSpec, validateTracksAgainstSvg(source, activeSpec));
}

function capture(
  cdp: Cdp,
  options: CaptureOptions,
  steps: readonly (number | { coverFraction: number })[],
  compiled: ReturnType<typeof compileTimelineTracks> = [],
  stopAt?: (image: CaptureFrame) => boolean
): Promise<CaptureFrame[]> {
  return withCaptureTarget(cdp, async (call) => {
    await call('Emulation.setDeviceMetricsOverride', {
      width: options.width,
      height: options.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (options.background === 'transparent') {
      await call('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
    }
    const { frameTree } = await call<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree');
    await call('Page.setDocumentContent', {
      frameId: frameTree.frame.id,
      html: '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:"><body></body>',
    });
    const evaluate = async (expression: string) => {
      const evaluated = await call<{
        result?: { value?: number };
        exceptionDetails?: { text: string; exception?: { description?: string } };
      }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (evaluated.exceptionDetails) {
        throw new SvgStoreError(
          evaluated.exceptionDetails.exception?.description ?? evaluated.exceptionDetails.text,
          400,
          'RENDER_FAILED'
        );
      }
      return evaluated.result?.value;
    };
    const frames: CaptureFrame[] = [];
    // Send the sanitized SVG, browser code and fixed controls only once.
    const mount =
      'globalThis.makerCaptureStep = (' +
      prepareFrame.toString() +
      ')(JSON.parse(' +
      JSON.stringify(JSON.stringify(options)) +
      '), ' +
      [nativeMotionDuration, evaluateAutoPulseNormalized, resolveSliderNormalizedValue]
        .map((fn) => '(' + fn.toString() + ')')
        .join(', ') +
      ');';
    for (const step of steps) {
      const timeMs = typeof step === 'number' ? step : 0;
      const trackSample = compiled.length ? sampleCompiledTracks(compiled, timeMs) : undefined;
      const trackTransforms =
        trackSample &&
        Object.fromEntries(
          Object.values(trackSample.elements).flatMap((pose) =>
            pose.deltaTransform
              ? [[pose.targetId, formatTrackDeltaTransform(pose.deltaTransform, pose.pivot)]]
              : []
          )
        );
      const frame: FrameOptions = {
        timeMs,
        coverFraction: typeof step === 'number' ? undefined : step.coverFraction,
        trackSample,
        trackTransforms,
      };
      const resolvedTimeMs = await evaluate(
        (frames.length === 0 ? mount : '') +
          'globalThis.makerCaptureStep(JSON.parse(' +
          JSON.stringify(JSON.stringify(frame)) +
          '))'
      );
      const { data } = await call<{ data: string }>('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        clip: { x: 0, y: 0, width: options.width, height: options.height, scale: 1 },
      });
      const image = {
        png: Buffer.from(data, 'base64'),
        resolvedTimeMs: resolvedTimeMs ?? timeMs,
      };
      frames.push(image);
      if (stopAt?.(image)) break;
    }
    return frames;
  });
}

interface RgbaImage {
  width: number;
  height: number;
  data: Buffer;
}

const PNG = pngjs.PNG as {
  new (size: { width: number; height: number }): RgbaImage;
  sync: { read(bytes: Buffer): RgbaImage; write(image: RgbaImage): Buffer };
};

interface CoverJob {
  node: SvgArtboardNode;
  source: string;
  resolve: (cover: CaptureFrame) => void;
  reject: (error: unknown) => void;
}

const pendingCovers: CoverJob[] = [];
let coverBatch: Promise<void> | undefined;

async function captureCover(cdp: Cdp, { node, source }: CoverJob): Promise<CaptureFrame> {
  const size = 768 / Math.max(node.viewBox.width, node.viewBox.height);
  const { timelineSpec, activeClip } = resolveActiveAnimationTimeline(node.spec);
  const options: CaptureOptions = {
    svg: sanitizeAndScopeSvg(source, 'snapshot'),
    width: Math.max(1, Math.round(node.viewBox.width * size)),
    height: Math.max(1, Math.round(node.viewBox.height * size)),
    coverDuration: declaredMotionDuration(node.spec && { ...node.spec, timeline: timelineSpec }),
    background: 'transparent',
    controls: node.spec?.controls ?? [],
    values: { ...controlSettings(undefined, node.spec).values, ...activeClip?.controlOverrides },
  };
  const compiled = tracksForFrame(source, node.spec, timelineSpec);
  if (node.coverTimeMs != null)
    return (await capture(cdp, options, [node.coverTimeMs], compiled))[0];

  const trackDuration = Math.max(0, ...compiled.map(({ track }) => track.keys.at(-1)?.atMs ?? 0));
  const steps = [0.5, 0.75, 0.25, 0.95, 0].map((coverFraction) =>
    compiled.length
      ? (options.coverDuration || trackDuration || 1000) * coverFraction
      : { coverFraction }
  );
  let visible: CaptureFrame | undefined;
  const [middle] = await capture(cdp, options, steps, compiled, (image) => {
    const { data } = PNG.sync.read(image.png);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] === 0) continue;
      visible = image;
      return true;
    }
    return false;
  });
  return visible ?? middle;
}

function startCoverBatch() {
  if (coverBatch) return;
  coverBatch = withCaptureBrowser(async (cdp) => {
    while (pendingCovers.length > 0) {
      const job = pendingCovers.shift();
      if (!job) return;
      try {
        job.resolve(await captureCover(cdp, job));
      } catch (error) {
        job.reject(error);
      }
    }
  })
    .catch((error: unknown) => {
      for (const job of pendingCovers.splice(0)) job.reject(error);
    })
    .finally(() => {
      coverBatch = undefined;
      if (pendingCovers.length > 0) startCoverBatch();
    });
}

export function renderArtboardCover(node: SvgArtboardNode, source: string): Promise<CaptureFrame> {
  if (pendingCovers.length >= 32) {
    return Promise.reject(new SvgStoreError('封面渲染队列已满。', 503, 'RENDER_BUSY'));
  }
  return new Promise((resolve, reject) => {
    pendingCovers.push({ node, source, resolve, reject });
    startCoverBatch();
  });
}

let stageCoverQueue = Promise.resolve();
let queuedStageCovers = 0;

async function measureStageDocument(cdp: Cdp, call: TargetCall) {
  const { root } = await call<{ root: { nodeId: number } }>('DOM.getDocument');
  const { nodeId } = await call<{ nodeId: number }>('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: '#stage-modal-web[data-stage-cover-ready] > iframe',
  });
  if (!nodeId) return undefined;
  const { node } = await call<{ node: { frameId?: string } }>('DOM.describeNode', { nodeId });
  const frameId = node.frameId;
  if (!frameId) return undefined;
  const world = { frameId, worldName: 'maker-stage-cover' };
  let sessionId: string | undefined;
  try {
    let frameCall = call;
    let context = await call<{ executionContextId: number }>(
      'Page.createIsolatedWorld',
      world
    ).catch(() => undefined);
    if (!context) {
      // Sandboxed plugins can be hosted in a separate Chromium renderer process.
      const { targetInfos } = await cdp.call<{
        targetInfos: Array<{ targetId: string; type: string }>;
      }>('Target.getTargets');
      if (!targetInfos.some((target) => target.targetId === frameId && target.type === 'iframe')) {
        return undefined;
      }
      ({ sessionId } = await cdp.call<{ sessionId: string }>('Target.attachToTarget', {
        targetId: frameId,
        flatten: true,
      }));
      frameCall = (method, params = {}) => cdp.call(method, params, sessionId);
      context = await frameCall<{ executionContextId: number }>('Page.createIsolatedWorld', world);
    }
    const { result } = await frameCall<{ result: { value?: { width: number; height: number } } }>(
      'Runtime.evaluate',
      {
        contextId: context.executionContextId,
        expression: `(() => {
          const root = document.scrollingElement || document.documentElement;
          return { width: root.scrollWidth, height: root.scrollHeight };
        })()`,
        returnByValue: true,
      }
    );
    return result.value;
  } finally {
    if (sessionId) await cdp.call('Target.detachFromTarget', { sessionId }).catch(() => {});
  }
}

export function renderStageCover(url: string): Promise<Buffer> {
  if (queuedStageCovers >= 12) {
    return Promise.reject(new SvgStoreError('验收台封面渲染队列已满。', 503, 'RENDER_BUSY'));
  }
  queuedStageCovers += 1;
  const task = stageCoverQueue
    .then(() =>
      withCaptureBrowser((cdp) =>
        withCaptureTarget(cdp, async (call) => {
          const setViewport = (size: { width: number; height: number }) =>
            call('Emulation.setDeviceMetricsOverride', {
              ...size,
              deviceScaleFactor: 1,
              mobile: false,
            });
          let viewport = expandStagePreviewViewport(STAGE_PREVIEW_VIEWPORT);
          await setViewport(viewport);
          await call('Page.bringToFront');
          await call('Page.navigate', { url });
          const deadline = Date.now() + 5500;
          let ready = false;
          while (!ready && Date.now() < deadline) {
            await delay(100);
            const sample = await call<{ result: { value?: boolean } }>('Runtime.evaluate', {
              expression:
                "Boolean(document.querySelector('#stage-modal-web[data-stage-cover-ready] iframe'))",
              returnByValue: true,
            }).catch(() => undefined);
            ready = sample?.result?.value === true;
          }
          if (!ready)
            throw new SvgStoreError('验收台封面等待插件初始化超时。', 503, 'RENDER_FAILED');
          await delay(900);
          // First resolve width-dependent reflow, then allow one more adjustment of the page extent.
          // Nested scroll panels are part of the plugin UI and retain their own scrolling.
          for (let pass = 0; pass < 2; pass += 1) {
            const size = await measureStageDocument(cdp, call).catch(() => undefined);
            const next = expandStagePreviewViewport(viewport, size);
            if (next.width === viewport.width && next.height === viewport.height) break;
            viewport = next;
            await setViewport(viewport);
            await delay(150);
          }
          const { data } = await call<{ data: string }>('Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
          });
          return Buffer.from(data, 'base64');
        })
      )
    )
    .finally(() => {
      queuedStageCovers -= 1;
    });
  stageCoverQueue = task.then(
    () => {},
    () => {}
  );
  return task;
}

async function captureFrames(
  svg: string,
  options: Omit<CaptureOptions, 'svg'>,
  timestamps: number[],
  spec?: SvgAssetSpec,
  timeline?: SvgTimelineSpec
) {
  const compiled = tracksForFrame(svg, spec, timeline);
  return withCaptureBrowser((cdp) =>
    capture(
      cdp,
      {
        ...options,
        svg: sanitizeAndScopeSvg(svg, 'snapshot'),
      },
      timestamps,
      compiled
    ).then((frames) => frames.map(({ png }) => png))
  );
}

/** Production frame buffers, without the labels and gutters of the inspection strip. */
export function withTransparentSvgFrames<T>(
  svg: string,
  spec: SvgAssetSpec | undefined,
  width: number,
  height: number,
  run: (render: (timestamps: number[]) => Promise<Buffer[]>) => Promise<T>,
  animationId?: string
): Promise<T> {
  const { timelineSpec, activeClip } = resolveActiveAnimationTimeline(spec, animationId);
  const compiled = tracksForFrame(svg, spec, timelineSpec);
  const frame: CaptureOptions = {
    svg: sanitizeAndScopeSvg(svg, 'snapshot'),
    width,
    height,
    background: 'transparent',
    controls: spec?.controls ?? [],
    values: { ...controlSettings(undefined, spec).values, ...activeClip?.controlOverrides },
  };
  return withCaptureBrowser((cdp) =>
    run(async (timestamps) =>
      (await capture(cdp, frame, timestamps, compiled)).map(({ png }) => png)
    )
  );
}

export async function readSvgPlaybackDuration(svg: string, spec?: SvgAssetSpec): Promise<number> {
  const duration = declaredMotionDuration(spec);
  if (duration) return duration;
  const [frame] = await withCaptureBrowser((cdp) =>
    capture(
      cdp,
      {
        svg: sanitizeAndScopeSvg(svg, 'snapshot'),
        width: 1,
        height: 1,
        background: 'transparent',
        controls: spec?.controls ?? [],
        values: controlSettings(undefined, spec).values,
      },
      [{ coverFraction: 1 }]
    )
  );
  return frame.resolvedTimeMs;
}

export function packTransparentSvgFrames(
  frames: readonly Buffer[],
  width: number,
  height: number,
  padding: number,
  columns: number
) {
  const cellW = width + 2 * padding;
  const cellH = height + 2 * padding;
  const atlas = new PNG({
    width: Math.min(columns, frames.length) * cellW,
    height: Math.ceil(frames.length / columns) * cellH,
  });
  atlas.data.fill(0);
  const positions = frames.map((bytes, index) => {
    const frame = PNG.sync.read(bytes);
    if (frame.width !== width || frame.height !== height)
      throw new SvgStoreError('精灵帧尺寸不一致。', 500, 'RENDER_FAILED');
    const x = (index % columns) * cellW + padding;
    const y = Math.floor(index / columns) * cellH + padding;
    for (let row = 0; row < height; row++)
      frame.data.copy(
        atlas.data,
        ((y + row) * atlas.width + x) * 4,
        row * width * 4,
        (row + 1) * width * 4
      );
    return { x, y, w: width, h: height };
  });
  return { png: PNG.sync.write(atlas), positions, width: atlas.width, height: atlas.height };
}

function timelineDuration(timeline?: SvgTimelineSpec): number | undefined {
  return (
    timeline?.durationMs ??
    (timeline?.segments?.length
      ? Math.max(...timeline.segments.map(({ endMs }) => endMs))
      : timeline?.tracks?.length
        ? Math.max(...timeline.tracks.map(({ keys }) => keys.at(-1)?.atMs ?? 0))
        : undefined)
  );
}

export async function verifySvgMotion(raw: string, info: ParsedSvgInfo): Promise<number> {
  const { timelineSpec, activeClip } = resolveActiveAnimationTimeline(info.spec);
  const first = timelineSpec?.segments?.[0];
  const duration = timelineDuration(timelineSpec);
  const sample = first ? (first.startMs + first.endMs) / 2 : Math.min(350, (duration ?? 700) / 2);
  const { width, height } = info.viewBox;
  const scale = 384 / Math.max(width, height);
  const [initial, end] = (
    await captureFrames(
      raw,
      {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
        background: 'transparent',
        controls: info.spec?.controls ?? [],
        values: {
          ...controlSettings(undefined, info.spec).values,
          ...activeClip?.controlOverrides,
        },
      },
      [0, sample],
      info.spec,
      timelineSpec
    )
  ).map((buffer) => PNG.sync.read(buffer));
  let changed = 0;
  for (let i = 0; i < initial.data.length; i += 4) {
    const a = initial.data[i + 3];
    const b = end.data[i + 3];
    if (
      Math.abs(a - b) > 1 ||
      [0, 1, 2].some(
        (channel) => Math.abs(initial.data[i + channel] * a - end.data[i + channel] * b) > 255
      )
    )
      changed += 1;
  }
  return changed / (initial.width * initial.height);
}

const TIMESTAMP_GLYPHS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  m: ['00000', '00000', '11011', '10101', '10101'],
  s: ['000', '011', '110', '001', '110'],
};

function renderStrip(
  buffers: Buffer[],
  timestamps: number[],
  width: number,
  height: number
): Buffer {
  const cellWidth = Math.max(width, 48);
  const output = new PNG({
    width: cellWidth * buffers.length + (buffers.length - 1),
    height: height + 14,
  });
  output.data.fill(0);
  const set = (x: number, y: number, value: number, alpha: number) => {
    const offset = (y * output.width + x) * 4;
    output.data.fill(value, offset, offset + 3);
    output.data[offset + 3] = alpha;
  };
  for (const [index, bytes] of buffers.entries()) {
    const frame = PNG.sync.read(bytes);
    const left = index * (cellWidth + 1);
    const center = left + Math.floor((cellWidth - width) / 2);
    for (let y = 0; y < height; y += 1) {
      frame.data.copy(
        output.data,
        (y * output.width + center) * 4,
        y * width * 4,
        (y + 1) * width * 4
      );
    }
    if (index < buffers.length - 1) {
      for (let y = 0; y < output.height; y += 1) set(left + cellWidth, y, 128, 90);
    }
    for (let y = height; y < output.height; y += 1) {
      for (let x = left; x < left + cellWidth; x += 1) set(x, y, 34, 220);
    }
    let x = left + 4;
    for (const char of String(Math.round(timestamps[index])) + 'ms') {
      const glyph = TIMESTAMP_GLYPHS[char];
      if (!glyph || x + glyph[0].length > left + cellWidth - 2) break;
      glyph.forEach((row, dy) =>
        [...row].forEach((value, dx) => {
          if (value === '1') set(x + dx, height + 4 + dy, 247, 255);
        })
      );
      x += glyph[0].length + 1;
    }
  }
  return PNG.sync.write(output);
}

function renderFileExists(outPath: string): SvgStoreError {
  return new SvgStoreError(
    '输出文件已存在：' + outPath + '。如需覆盖请显式传 overwrite=true。',
    409,
    'FILE_EXISTS'
  );
}

function assertRenderOutput(outPath: string, overwrite: boolean): void {
  const stat = fs.lstatSync(outPath, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile()) {
    throw new SvgStoreError('PNG 输出路径不能是符号链接或目录。', 400, 'UNSAFE_PATH');
  }
  if (!overwrite) throw renderFileExists(outPath);
}

export async function renderSvgSnapshot(raw: string, options: SvgRenderOptions) {
  const outPath = path.resolve(options.out);
  const overwrite = options.overwrite === true;
  if (!/\.png$/i.test(outPath))
    throw new SvgStoreError('--out 必须是 PNG 文件路径。', 400, 'INVALID_ARGS');
  const info = inspectSvgContent(raw, options.spec);
  const zoom = options.zoom ?? 1;
  if (!Number.isFinite(zoom) || zoom < 0.25 || zoom > 8) {
    throw new SvgStoreError('--zoom 必须在 0.25 至 8 之间。', 400, 'INVALID_ARGS');
  }
  const ratio = info.viewBox.width / info.viewBox.height;
  const renderWidth =
    (options.width ??
      (options.height === undefined ? info.viewBox.width : options.height * ratio)) * zoom;
  const renderHeight =
    (options.height ??
      (options.width === undefined ? info.viewBox.height : options.width / ratio)) * zoom;
  const width = Math.max(1, Math.round(renderWidth));
  const height = Math.max(1, Math.round(renderHeight));
  if (
    !Number.isFinite(renderWidth) ||
    !Number.isFinite(renderHeight) ||
    renderWidth <= 0 ||
    renderHeight <= 0 ||
    width > 8192 ||
    height > 8192 ||
    width * height > 32 * 1024 * 1024
  ) {
    throw new SvgStoreError('PNG 尺寸无效或超过渲染限制。', 400, 'INVALID_ARGS');
  }
  const background = options.transparent ? 'transparent' : (options.background ?? 'transparent');
  const frames = options.strip;
  if (frames !== undefined && (!Number.isInteger(frames) || frames < 2 || frames > 12)) {
    throw new SvgStoreError('--strip 必须为 2 至 12 的整数。', 400, 'INVALID_ARGS');
  }
  if (
    options.durationMs !== undefined &&
    (frames === undefined ||
      !Number.isFinite(options.durationMs) ||
      options.durationMs <= 0 ||
      options.durationMs > 3_600_000)
  ) {
    throw new SvgStoreError(
      '--duration-ms 需要 --strip，且时长须大于 0、至多 3600000。',
      400,
      'INVALID_ARGS'
    );
  }
  const stripWidth = frames === undefined ? width : Math.max(width, 48) * frames + frames - 1;
  const stripHeight = frames === undefined ? height : height + 14;
  if (stripWidth > 16_384 || stripWidth * stripHeight > 32 * 1024 * 1024) {
    throw new SvgStoreError('序列帧 PNG 超过尺寸限制，请减少帧数或缩小画面。', 400, 'INVALID_ARGS');
  }
  if (!['transparent', 'dark', 'light', 'checker'].includes(background)) {
    throw new SvgStoreError(
      '--background 必须为 transparent、dark、light 或 checker。',
      400,
      'INVALID_ARGS'
    );
  }
  const { timelineSpec, activeClip } = resolveActiveAnimationTimeline(
    info.spec,
    options.animationId
  );
  const { values, applied } = controlSettings(options.set, info.spec);
  Object.assign(values, activeClip?.controlOverrides, applied);
  const selectedSegment = info.spec?.controls.find(
    (control) => control.type === 'action' && control.targetSegmentId && values[control.id] === true
  );
  const segmentId =
    selectedSegment?.type === 'action'
      ? selectedSegment.targetSegmentId
      : timelineSpec?.defaultSegmentId;
  const start = timelineSpec?.segments?.find(({ id }) => id === segmentId)?.startMs ?? 0;
  const timeMs = options.timeMs ?? start;
  if (!Number.isFinite(timeMs) || timeMs < 0) {
    throw new SvgStoreError('--time-ms 必须是非负数。', 400, 'INVALID_ARGS');
  }
  const duration = options.durationMs ?? timelineDuration(timelineSpec) ?? 1000;
  const timestamps =
    frames === undefined
      ? [timeMs]
      : Array.from(
          { length: frames },
          (_, i) => Math.round((timeMs + (i * duration) / (frames - 1)) * 1000) / 1000
        );
  assertRenderOutput(outPath, overwrite);
  const images = await captureFrames(
    raw,
    {
      width,
      height,
      background,
      controls: info.spec?.controls ?? [],
      values,
    },
    timestamps,
    info.spec,
    timelineSpec
  );
  const png = frames === undefined ? images[0] : renderStrip(images, timestamps, width, height);
  const outDir = path.dirname(outPath);
  assertRenderOutput(outPath, overwrite);
  fs.mkdirSync(outDir, { recursive: true });
  if (!overwrite) {
    try {
      const fd = fs.openSync(outPath, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, png);
      } finally {
        fs.closeSync(fd);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw renderFileExists(outPath);
      }
      throw error;
    }
  } else {
    const tempOut = path.join(
      outDir,
      `.tmp-${process.pid}-${Date.now()}-${path.basename(outPath)}`
    );
    try {
      fs.writeFileSync(tempOut, png);
      fs.renameSync(tempOut, outPath);
    } catch (error) {
      try {
        fs.rmSync(tempOut, { force: true });
      } catch {
        /* ignore cleanup */
      }
      throw error;
    }
  }
  return {
    ok: true,
    outPath,
    outputPath: outPath,
    width: stripWidth,
    height: stripHeight,
    byteSize: png.length,
    appliedControls: applied,
    timeMs,
    ...(frames !== undefined ? { stripFrames: frames, sampleTimestampsMs: timestamps } : {}),
  };
}
