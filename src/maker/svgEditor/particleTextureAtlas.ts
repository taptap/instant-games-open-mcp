import {
  normalizeParticleMaterialKey,
  type SvgParticleSpec,
  type SvgParticleTextureBinding,
} from './particleContract.js';
import type { ParticleMaterialVisual } from './particleRenderer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function parseSvgMarkup(svgMarkup: string): SVGSVGElement | null {
  if (typeof DOMParser === 'undefined') return null;
  const parsed = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml');
  if (
    parsed.documentElement.localName !== 'svg' ||
    parsed.documentElement.namespaceURI !== SVG_NS
  ) {
    return null;
  }
  return parsed.documentElement as unknown as SVGSVGElement;
}

function findElementByIdOrOrig(root: SVGSVGElement, id: string): Element | null {
  const direct = root.getElementById?.(id);
  if (direct) return direct;
  const all = Array.from(root.querySelectorAll('[id], [data-orig-id]'));
  return (
    all.find((el) => el.getAttribute('data-orig-id') === id || el.getAttribute('id') === id) ?? null
  );
}

function serializeDefs(root: SVGSVGElement): string {
  const defs = Array.from(root.querySelectorAll('defs'));
  return defs.map((node) => node.outerHTML).join('');
}

function cloneIndependentLayer(root: SVGSVGElement, layerId: string): string | null {
  const source = findElementByIdOrOrig(root, layerId);
  if (!source || source === root) return null;
  let clone = source.cloneNode(true) as Element;
  clone.removeAttribute('display');
  clone.removeAttribute('visibility');
  if (clone.getAttribute('style')) {
    clone.setAttribute(
      'style',
      clone
        .getAttribute('style')!
        .replace(/\bdisplay\s*:\s*none\s*;?/gi, '')
        .replace(/\bvisibility\s*:\s*hidden\s*;?/gi, '')
    );
  }
  for (
    let parent = source.parentElement;
    parent && (parent as Element) !== root;
    parent = parent.parentElement
  ) {
    if (parent.getAttribute('id') === 'urhox_atlas_sources') break;
    const wrapper = parent.cloneNode(false) as Element;
    wrapper.removeAttribute('id');
    wrapper.removeAttribute('data-orig-id');
    wrapper.removeAttribute('display');
    wrapper.removeAttribute('visibility');
    if (wrapper.getAttribute('style')) {
      wrapper.setAttribute(
        'style',
        wrapper
          .getAttribute('style')!
          .replace(/\bdisplay\s*:\s*none\s*;?/gi, '')
          .replace(/\bvisibility\s*:\s*hidden\s*;?/gi, '')
      );
    }
    wrapper.append(clone);
    clone = wrapper;
  }
  return clone.outerHTML;
}

function measureContentBounds(
  content: string,
  defs: string,
  padding: number
): [number, number, number, number] {
  if (typeof document === 'undefined' || !document.body) {
    return [0, 0, 128, 128];
  }
  const host = document.createElementNS(SVG_NS, 'svg');
  host.setAttribute('xmlns', SVG_NS);
  host.style.cssText =
    'position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;width:1px;height:1px;overflow:visible;';
  host.innerHTML = `${defs}<g>${content}</g>`;
  document.body.append(host);
  try {
    const group = host.lastElementChild as SVGGElement | null;
    const box = group?.getBBox();
    if (!box || box.width <= 0 || box.height <= 0) {
      return [0, 0, 128, 128];
    }
    const left = Math.floor(box.x) - padding;
    const top = Math.floor(box.y) - padding;
    const width = Math.max(1, Math.ceil(box.x + box.width) + padding - left);
    const height = Math.max(1, Math.ceil(box.y + box.height) + padding - top);
    return [left, top, width, height];
  } catch {
    return [0, 0, 128, 128];
  } finally {
    host.remove();
  }
}

export function buildParticleTextureSvg(
  root: SVGSVGElement,
  binding: SvgParticleTextureBinding,
  defs: string
): string | null {
  if (binding.source.kind === 'layer') {
    const content = cloneIndependentLayer(root, binding.source.layerId);
    if (!content) return null;
    const padding = binding.source.padding ?? 2;
    const [x, y, bw, bh] = binding.source.viewBox ?? measureContentBounds(content, defs, padding);
    const outW = binding.source.width ?? Math.max(16, Math.min(1024, Math.round(bw)));
    const outH = binding.source.height ?? Math.max(16, Math.min(1024, Math.round(bh)));
    return (
      `<svg xmlns="${SVG_NS}" width="${outW}" height="${outH}" viewBox="${x} ${y} ${bw} ${bh}"` +
      (binding.source.viewBox ? ' preserveAspectRatio="none">' : '>') +
      `${defs}${content}</svg>`
    );
  }
  const { frameLayerIds, grid, cell, pivot } = binding.source;
  const [cols, rows] = grid;
  const totalW = cols * cell;
  const totalH = rows * cell;
  const half = cell * 0.5;
  const vx = pivot[0] - half;
  const vy = pivot[1] - half;
  const cells: string[] = [];
  for (let i = 0; i < frameLayerIds.length; i++) {
    const content = cloneIndependentLayer(root, frameLayerIds[i]);
    if (!content) continue;
    const cx = (i % cols) * cell;
    const cy = Math.floor(i / cols) * cell;
    cells.push(
      `<svg x="${cx}" y="${cy}" width="${cell}" height="${cell}" viewBox="${vx} ${vy} ${cell} ${cell}" overflow="hidden">${content}</svg>`
    );
  }
  if (!cells.length) return null;
  return `<svg xmlns="${SVG_NS}" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">${defs}${cells.join('')}</svg>`;
}

export class ParticleTextureAtlas {
  private readonly materials = new Map<string, ParticleMaterialVisual>();
  private readonly urls: string[] = [];
  private versionCounter = 0;
  private lastSignature = '';
  private disposed = false;

  constructor(private readonly onUpdated?: () => void) {}

  getMaterials(): ReadonlyMap<string, ParticleMaterialVisual> {
    return this.materials;
  }

  sync(svgMarkup: string, spec: SvgParticleSpec, signature: string): string[] {
    if (this.disposed) return [];
    if (signature === this.lastSignature && this.materials.size > 0) return [];
    this.lastSignature = signature;

    const warnings: string[] = [];
    const root = parseSvgMarkup(svgMarkup);
    if (!root) {
      warnings.push('无法解析画板 SVG 以提取粒子贴图。');
      return warnings;
    }
    const defs = serializeDefs(root);
    this.revokeUrls();
    this.materials.clear();

    for (const binding of spec.textures) {
      const svg = buildParticleTextureSvg(root, binding, defs);
      if (!svg) {
        const ref =
          binding.source.kind === 'layer'
            ? `#${binding.source.layerId}`
            : binding.source.frameLayerIds.join(', ');
        warnings.push(`缺少粒子贴图源图层：${ref}`);
        continue;
      }
      const key = normalizeParticleMaterialKey(binding.material);
      const baseKey = key.split('/').pop() ?? key;
      const version = ++this.versionCounter;
      const image = new Image();
      image.decoding = 'async';
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      this.urls.push(url);

      const entry: ParticleMaterialVisual = {
        image,
        blend: binding.blend,
        uvScroll: binding.uvScroll,
        repeat: binding.repeat,
        version,
      };
      this.materials.set(key, entry);
      if (baseKey !== key && !this.materials.has(baseKey)) {
        this.materials.set(baseKey, entry);
      }

      image.addEventListener(
        'load',
        () => {
          if (this.disposed) return;
          entry.version = ++this.versionCounter;
          this.onUpdated?.();
        },
        { once: true }
      );
      image.src = url;
    }
    return warnings;
  }

  private revokeUrls() {
    for (const url of this.urls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked blob URLs.
      }
    }
    this.urls.length = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.revokeUrls();
    this.materials.clear();
  }
}
