import { createHash } from 'node:crypto';
import type { SvgAssetSpec } from './controls.js';
import { parseSvgTransform } from './affine2d.js';
import { decodeCssEscapes } from './cssScope.js';
import { SvgStoreError } from './model.js';
import { embedSvgSpec, inspectSvgContent, MAX_SVG_BYTES, stripInlineSvgSpec } from './svgInfo.js';
import {
  compileTimelineTracks,
  sliceTrackForSegment,
  validateTracksAgainstSvg,
} from './trackSampler.js';
import { parseSvgXml, xmlValue, type XmlElement } from './svgXml.js';
import { resolveActiveAnimationTimeline } from './tracksContract.js';
import type {
  BakeSvgOptions,
  BakeSvgResult,
  SvgTimelineTrack,
  TrackEase,
  TransformPoseValue,
} from './tracksContract.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const svgSubset = new Set([
  'svg',
  'g',
  'defs',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'title',
  'desc',
  'metadata',
]);
const unsafeElements = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'applet']);
type Edit = { start: number; end: number; text: string };

function applyEdits(source: string, edits: Edit[]): string {
  const parts: string[] = [];
  let cursor = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (edit.start < cursor) continue;
    parts.push(source.slice(cursor, edit.start), edit.text);
    cursor = edit.end;
  }
  return parts.join('') + source.slice(cursor);
}

function safeSource(svg: string, diagnostics: BakeSvgResult['diagnostics']): string {
  const { elements, omitted } = parseSvgXml(svg);
  const edits: Edit[] = omitted.map(({ start, end }) => ({ start, end, text: '' }));
  const external = (value: string, isHref = false) => {
    const decoded = decodeCssEscapes(value.replace(/\/\*[\s\S]*?\*\//g, ''));
    if (
      (isHref &&
        decoded.trim() &&
        !/^#|^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(decoded.trim())) ||
      /@(?:import|font-face)\b/i.test(decoded) ||
      [...decoded.matchAll(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/gi)].some(
        (m) =>
          !/^(?:#|data:image\/(?:png|jpeg|gif|webp);base64,)/i.test((m[1] ?? m[2] ?? m[3]).trim())
      )
    ) {
      throw new SvgStoreError(
        '单文件 SVG 需要移除外部引用或将资源内嵌。',
        400,
        'SVG_BAKE_EXTERNAL_DEPENDENCY'
      );
    }
  };
  let skipped = -1;
  let removedActiveContent = false;
  for (const el of elements) {
    if (el.start < skipped) continue;
    if (unsafeElements.has(el.localName.toLowerCase())) {
      edits.push({ start: el.start, end: el.end, text: '' });
      skipped = el.end;
      removedActiveContent = true;
      continue;
    }
    for (const [key, attr] of el.attrs) {
      if (/^on/i.test(attr.localName) || key === 'xml:base') {
        edits.push({ start: attr.start, end: attr.end, text: '' });
        removedActiveContent = true;
      } else if (!key.startsWith('xmlns'))
        external(attr.value, attr.localName === 'href' || attr.localName === 'src');
      if (
        (el.localName === 'animate' || el.localName === 'set') &&
        key === 'attributeName' &&
        /(?:^|:)(?:href|src|style|on\w+)$/i.test(attr.value)
      ) {
        throw new SvgStoreError(
          'SVG 动画不可运行时写入外部链接或脚本字段。',
          400,
          'SVG_BAKE_EXTERNAL_DEPENDENCY'
        );
      }
    }
    if (el.localName === 'style') external((el.text ?? []).join(''));
  }
  if (removedActiveContent)
    diagnostics.push({
      severity: 'warning',
      code: 'SVG_BAKE_ACTIVE_CONTENT_REMOVED',
      message: '已移除脚本、事件处理和嵌入式执行内容。',
    });
  return stripInlineSvgSpec(applyEdits(svg, edits));
}

export function bakeSvgArtboard(
  svg: string,
  spec: SvgAssetSpec | undefined,
  options: BakeSvgOptions & { animationId?: string }
): BakeSvgResult {
  if (options.profile !== 'web-css' && options.profile !== 'urhox-svg')
    throw new SvgStoreError('bake profile 必须为 web-css 或 urhox-svg。', 400, 'INVALID_ARGS');
  if (
    (options.animationId !== undefined && typeof options.animationId !== 'string') ||
    (options.segmentId !== undefined && typeof options.segmentId !== 'string') ||
    (options.includeMetadata !== undefined && typeof options.includeMetadata !== 'boolean') ||
    (options.controlValues !== undefined &&
      (!options.controlValues ||
        typeof options.controlValues !== 'object' ||
        Array.isArray(options.controlValues)))
  )
    throw new SvgStoreError('烘焙片段、控件值或元数据选项格式无效。', 400, 'INVALID_ARGS');
  const info = inspectSvgContent(svg, spec);
  spec = info.spec;
  const diagnostics: BakeSvgResult['diagnostics'] = [];
  const source = safeSource(svg, diagnostics);
  const document = parseSvgXml(source);
  const active = resolveActiveAnimationTimeline(spec, options.animationId);
  const timeline = active.timelineSpec;
  const requested = options.segmentId ?? timeline?.defaultSegmentId;
  const segment = timeline?.segments?.find(({ id }) => id === requested);
  if (requested !== undefined && !segment)
    throw new SvgStoreError('烘焙片段不存在。', 404, 'SEGMENT_NOT_FOUND', { segmentId: requested });
  const startMs = segment?.startMs ?? 0;
  const documentEndMs =
    timeline?.durationMs ??
    Math.max(
      0,
      ...(timeline?.segments ?? []).map(({ endMs }) => endMs),
      ...(timeline?.tracks ?? []).map(({ keys }) => keys.at(-1)?.atMs ?? 0)
    );
  const endMs = segment?.endMs ?? documentEndMs;
  const loop = segment ? (segment.loop ?? false) : (active.loopMode ?? 'loop') === 'loop';
  const compiledTrackIds = new Set(spec?.baked?.compiledTrackIds ?? []);
  const stylesheet = document.elements
    .filter((el) => el.localName === 'style')
    .map((el) => el.text?.join('') ?? '')
    .join('\n');
  if (
    options.profile === 'web-css' &&
    segment &&
    (startMs > 0 || endMs !== documentEndMs) &&
    (/@(?:-webkit-)?keyframes\b/i.test(stylesheet) ||
      document.elements.some(({ localName }) =>
        ['animate', 'animateTransform', 'animateMotion', 'set', 'animateColor'].includes(localName)
      ))
  ) {
    diagnostics.push({
      severity: 'warning',
      code: 'SVG_BAKE_NATIVE_CLOCK_DRIFT',
      message:
        '烘焙片段采样原时间轴 ' +
        startMs +
        '–' +
        endMs +
        ' ms，保留的原生 CSS/SMIL 动画仍从文档 0 ms 起播。需同步时请烘焙全时间轴，或导出 UrhoX UI.Sprite 精灵表。',
    });
  }
  if (options.profile === 'urhox-svg') {
    const unsupported = new Set(
      document.elements
        .filter((el) => !svgSubset.has(el.localName) && el.localName !== 'style')
        .map((el) => el.localName)
    );
    if (timeline?.tracks?.length) unsupported.add('timeline.tracks');
    if (
      /@(?:-webkit-)?keyframes\b|\banimation(?:-[\w-]+)?\s*:/i.test(stylesheet) ||
      document.elements.some((el) =>
        /\banimation(?:-[\w-]+)?\s*:/i.test(xmlValue(el, 'style') ?? '')
      )
    )
      unsupported.add('CSS animation');
    if (stylesheet.trim() && !unsupported.has('CSS animation')) unsupported.add('CSS stylesheet');
    if (
      document.elements.some(
        (el) =>
          /(?:filter|mask)\s*:/i.test(xmlValue(el, 'style') ?? '') ||
          el.attrs.has('filter') ||
          el.attrs.has('mask')
      )
    )
      unsupported.add('filter/mask references');
    for (const feature of unsupported)
      diagnostics.push({
        severity: 'error',
        code: 'URHOX_SVG_UNSUPPORTED',
        message: 'UrhoX 静态 SVG 模式未验收 ' + feature + '。请改用 UrhoX UI.Sprite 精灵表。',
      });
  }
  let result = source;
  if (options.profile === 'web-css' && spec) {
    const css = compileWebCss(
      document,
      source,
      { ...spec, timeline },
      { ...active.activeClip?.controlOverrides, ...options.controlValues },
      startMs,
      endMs,
      loop,
      diagnostics,
      compiledTrackIds
    );
    result = css;
  }
  const root = parseSvgXml(result).root;
  if (!root.namespace)
    result = applyEdits(result, [
      {
        start: root.start + root.name.length + 1,
        end: root.start + root.name.length + 1,
        text: ' xmlns="http://www.w3.org/2000/svg"',
      },
    ]);
  const metadata: BakeSvgResult['metadata'] = {
    profile: options.profile,
    compilerVersion: 1,
    ...(segment ? { segmentId: segment.id } : {}),
    startMs,
    endMs,
    loop,
    compiledTrackIds: [...compiledTrackIds],
    sourceContentHash: hash(svg),
    ...(spec ? { specHash: hash(JSON.stringify(spec)) } : {}),
    warnings: diagnostics
      .filter((entry) => entry.severity === 'warning')
      .map(({ message }) => message),
  };
  if (options.includeMetadata !== false && options.profile === 'web-css') {
    const root = parseSvgXml(result).root;
    if (root.selfClosing)
      result = applyEdits(result, [
        { start: root.openEnd - 2, end: root.openEnd, text: '></' + root.name + '>' },
      ]);
    result = embedSvgSpec(result, {
      ...spec,
      schema: 1,
      controls: spec?.controls ?? [],
      ...(active.activeAnimationId && {
        timeline: { ...spec?.timeline, defaultAnimationId: active.activeAnimationId },
      }),
      baked: metadata,
    });
  }
  if (Buffer.byteLength(result, 'utf8') > MAX_SVG_BYTES)
    throw new SvgStoreError('烘焙成品超过 SVG 体积上限。', 413, 'STORAGE_LIMIT');
  return { svg: result, metadata, diagnostics };
}

function compileWebCss(
  document: ReturnType<typeof parseSvgXml>,
  source: string,
  spec: SvgAssetSpec,
  controlValues: NonNullable<BakeSvgOptions['controlValues']>,
  startMs: number,
  endMs: number,
  loop: boolean,
  diagnostics: BakeSvgResult['diagnostics'],
  compiledIds: Set<string>
): string {
  const prefix = 'maker-bake-' + hash(source).slice(0, 12);
  const marker = 'data-' + prefix;
  const targets = new Map<string, XmlElement>();
  const scopes = new Map<XmlElement, string>();
  const data = new Map<
    XmlElement,
    { key: number; rules: string[]; animations: string[]; attrs: Map<string, string> }
  >();
  const css: string[] = [];
  const styles = document.elements
    .filter((el) => el.localName === 'style')
    .map((el) => el.text?.join('') ?? '')
    .join('\n')
    .replace(/@(?:-webkit-)?keyframes\s+[^{}]+\{(?:[^{}]|\{[^{}]*\})*\}/gi, '');
  const writer = (el: XmlElement) => {
    let entry = data.get(el);
    if (!entry) {
      entry = { key: data.size, rules: [], animations: [], attrs: new Map() };
      data.set(el, entry);
    }
    return entry;
  };
  for (const el of document.elements) {
    const scope = (el.parent && scopes.get(el.parent)) ?? '';
    const slot = xmlValue(el, 'data-assembly-slot');
    scopes.set(el, scope + (slot ? slot + '::' : ''));
    const id = xmlValue(el, 'id');
    const original = xmlValue(el, 'data-orig-id') ?? id;
    if (id) targets.set(id, el);
    if (original) targets.set(scope + original, el);
  }
  const authorAnim = (el: XmlElement) => {
    if (/\banimation(?:-[\w-]+)?\s*:/i.test(xmlValue(el, 'style') ?? '')) return true;
    return [...styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some(
      ([, selectors, body]) =>
        /\banimation(?:-[\w-]+)?\s*:/i.test(body) &&
        selectors.split(',').some((raw) => {
          const last =
            raw
              .trim()
              .split(/\s+|[>+~]/)
              .at(-1) ?? '';
          if (/^#[\w-]+$/.test(last)) return xmlValue(el, 'id') === last.slice(1);
          if (/^\.[\w-]+$/.test(last))
            return xmlValue(el, 'class')?.split(/\s+/).includes(last.slice(1));
          if (/^[\w-]+$/.test(last)) return el.localName === last;
          return true;
        })
    );
  };
  const carriers = new Map<XmlElement, boolean>();
  const carrier = (el: XmlElement) => {
    for (let path: XmlElement | undefined = el; path; path = path.parent) {
      if (!carriers.has(path)) carriers.set(path, !authorAnim(path));
    }
    let chosen: XmlElement | undefined;
    for (let path: XmlElement | undefined = el; path; path = path.parent)
      if (carriers.get(path)) chosen = path;
    return chosen;
  };
  const warn = (track: SvgTimelineTrack, message: string) =>
    diagnostics.push({
      severity: 'warning',
      code: 'SVG_BAKE_TRACK_SKIPPED',
      message,
      targetId: 'targetId' in track ? track.targetId : track.controlId,
    });
  const config = validateTracksAgainstSvg(source, spec);
  const dynamics = compileTimelineTracks(spec, config);
  for (const [index, { track, pivot }] of dynamics.entries()) {
    if (track.kind === 'clipMask') {
      warn(track, '动态裁切、遮罩或眼睑轨暂保留在验收配置中。可用 UrhoX UI.Sprite 保留该效果。');
      continue;
    }
    const host = targets.get(track.targetId);
    const output =
      track.property === 'frameSwap'
        ? track.frameIds.map((id) => targets.get(id))
        : [track.property === 'glowIntensity' ? targets.get(track.glowLayerId) : host];
    if (output.some((el) => !el || !carrier(el))) {
      warn(track, '该图层没有可承载新动画的祖先，已保留原作者 CSS 播放配置。');
      continue;
    }
    const sliced = endMs > startMs ? sliceTrackForSegment(track, startMs, endMs) : track;
    const keys = sliced.keys as Array<{ atMs: number; value: unknown; ease?: TrackEase }>;
    if (track.property === 'pose') {
      const el = output[0]!;
      const rest = parseSvgTransform(xmlValue(el, 'transform'));
      if (rest.approximate || el === document.root || el.localName === 'svg') {
        warn(track, '视口根或复杂基准变换暂保留原轨，推荐精灵表。');
        continue;
      }
    }
    for (const [subIndex, raw] of output.entries()) {
      const el = raw!;
      const id = prefix + '-' + index + '-' + subIndex;
      const entry = writer(el);
      const discrete = track.property === 'visibility' || track.property === 'frameSwap';
      const values = (value: unknown): string[] => {
        if (track.property === 'pose') {
          const pose = value as TransformPoseValue;
          return [
            ...(pose.translate ?? [0, 0]),
            pose.rotateDeg ?? 0,
            ...(pose.scale ?? [1, 1]),
          ].map(String);
        }
        if (track.property === 'fill' || track.property === 'stroke') {
          const color = String(value);
          return ((color.length === 7 ? color + 'ff' : color).slice(1).match(/../g) ?? []).map(
            (hex, i) => String(parseInt(hex, 16) / (i === 3 ? 255 : 1))
          );
        }
        if (track.property === 'visibility') return [value ? 'inline' : 'none'];
        if (track.property === 'frameSwap')
          return [value === track.frameIds[subIndex] ? 'inline' : 'none'];
        return [String(value)];
      };
      const initial = values(keys[0].value);
      const variables = initial.map((v, i) => {
        const name = '--' + id + '-' + i;
        if (!discrete)
          css.push(
            '@property ' + name + '{syntax:"<number>";inherits:true;initial-value:' + v + '}'
          );
        return name;
      });
      const refs = variables.map((name, i) => 'var(' + name + ',' + initial[i] + ')');
      const [a, b, c, d, e] = refs;
      const unit = 'clamp(0,' + a + ',1)';
      if (track.property === 'pose') {
        const matrix = parseSvgTransform(xmlValue(el, 'transform')).matrix;
        const [x, y] = pivot ?? [0, 0];
        entry.rules.push(
          'transform-box:view-box',
          'transform-origin:0px 0px',
          'transform:matrix(' +
            [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f].join(',') +
            ') ' +
            'translate(calc(' +
            a +
            '*1px),calc(' +
            b +
            '*1px)) translate(' +
            x +
            'px,' +
            y +
            'px) rotate(calc(' +
            c +
            '*1deg)) scale(' +
            d +
            ',' +
            e +
            ') translate(' +
            -x +
            'px,' +
            -y +
            'px)'
        );
      } else if (track.property === 'fill' || track.property === 'stroke') {
        entry.rules.push(
          track.property + ':rgb(' + refs.slice(0, 3).join(' ') + ' / ' + refs[3] + ')'
        );
      } else if (discrete) entry.rules.push('display:' + a);
      else if (track.property === 'opacity') {
        const attr = xmlValue(el, 'opacity');
        const base = attr?.endsWith('%') ? Number.parseFloat(attr) / 100 : Number(attr ?? 1);
        entry.rules.push('opacity:calc(' + (Number.isFinite(base) ? base : 1) + '*' + unit + ')');
      } else if (track.property === 'glowIntensity') entry.rules.push('opacity:' + unit);
      else if (track.property === 'strokeProgress') {
        entry.attrs.set('pathLength', '1');
        entry.rules.push(
          'stroke-dasharray:1 1',
          'stroke-dashoffset:calc(1 - ' + unit + ')',
          'stroke-opacity:calc(' +
            (Number(xmlValue(el, 'stroke-opacity') ?? 1) || 0) +
            ' * sign(' +
            unit +
            '))'
        );
      }
      const owner = writer(carrier(el)!);
      owner.rules.push(...variables.map((name, i) => name + ':' + initial[i]));
      const duration = endMs - startMs;
      if (duration > 0) {
        const frames = keys.map((key) => {
          const pct = ((key.atMs - startMs) / duration) * 100;
          const easing =
            discrete || key.ease === 'hold'
              ? 'steps(1, end)'
              : typeof key.ease === 'object'
                ? 'cubic-bezier(' + key.ease.cubicBezier.join(',') + ')'
                : 'linear';
          return (
            pct.toFixed(10).replace(/\.?0+$/, '') +
            '%{' +
            values(key.value)
              .map((v, i) => variables[i] + ':' + v)
              .join(';') +
            ';animation-timing-function:' +
            easing +
            '}'
          );
        });
        css.push('@keyframes ' + id + '{' + frames.join('') + '}');
        owner.animations.push(
          id + ' ' + duration + 'ms linear ' + (loop ? 'infinite' : '1 forwards')
        );
      }
    }
    compiledIds.add(track.id);
  }
  if (Object.keys(controlValues).length)
    freezeControls(spec, controlValues, targets, writer, diagnostics);
  const edits: Edit[] = [];
  for (const [el, entry] of data) {
    if (entry.animations.length) entry.rules.push('animation:' + entry.animations.join(','));
    css.push('[' + marker + '="' + entry.key + '"]{' + entry.rules.join(';') + '}');
    entry.attrs.set(marker, String(entry.key));
    for (const [name, value] of entry.attrs) {
      const old = el.attrs.get(name);
      const pos = el.start + el.name.length + 1;
      edits.push({
        start: old?.start ?? pos,
        end: old?.end ?? pos,
        text: ' ' + name + '="' + escapeXml(value) + '"',
      });
    }
  }
  if (css.length) {
    const root = document.root;
    const prefix = root.name.includes(':') ? root.name.split(':')[0] + ':' : '';
    const style = '<' + prefix + 'style>' + escapeXml(css.join('\n')) + '</' + prefix + 'style>';
    edits.push(
      root.selfClosing
        ? { start: root.openEnd - 2, end: root.openEnd, text: '>' + style + '</' + root.name + '>' }
        : { start: root.closeStart, end: root.closeStart, text: style }
    );
  }
  return applyEdits(source, edits);
}

function freezeControls(
  spec: SvgAssetSpec,
  values: NonNullable<BakeSvgOptions['controlValues']>,
  targets: ReadonlyMap<string, XmlElement>,
  writer: (el: XmlElement) => { rules: string[] },
  diagnostics: BakeSvgResult['diagnostics']
) {
  for (const [id, value] of Object.entries(values)) {
    const control = spec.controls.find((control) => control.id === id);
    const show = (key: string, visible: boolean) => {
      const target = targets.get(key);
      if (target) writer(target).rules.push('display:' + (visible ? 'inline' : 'none'));
    };
    if (control?.type === 'select') {
      const option = control.options.find((option) => option.value === value);
      if (!option)
        throw new SvgStoreError('控件预设无效。', 400, 'INVALID_ARGS', { controlId: id });
      const affected = new Set([
        ...(control.managedIds ?? []),
        ...control.options.flatMap((entry) => [...(entry.showIds ?? []), ...(entry.hideIds ?? [])]),
      ]);
      for (const target of affected)
        show(
          target,
          (option.showIds ?? []).includes(target) && !(option.hideIds ?? []).includes(target)
        );
    } else if (
      control?.type === 'toggle' &&
      typeof value === 'boolean' &&
      control.bindings.every((binding) => binding.kind === 'visibility')
    ) {
      for (const binding of control.bindings)
        if (binding.kind === 'visibility')
          for (const target of binding.targetIds) show(target, value !== (binding.mode === 'hide'));
    } else
      diagnostics.push({
        severity: 'warning',
        code: 'SVG_BAKE_CONTROL_SKIPPED',
        targetId: id,
        message: '该控件无法静态固化，原配置已保留。请在 Maker 验收或使用精灵表。',
      });
  }
}
