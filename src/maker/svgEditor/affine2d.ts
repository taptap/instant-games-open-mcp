import { SvgStoreError } from './model.js';
import {
  TRACK_ERROR_CODES,
  type AffineMatrix2D,
  type Rect2D,
  type Vec2,
} from './tracksContract.js';

export type { AffineMatrix2D } from './tracksContract.js';

export function identity(): AffineMatrix2D {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

/** In column-vector order, right is applied before left. */
export function multiply(left: AffineMatrix2D, right: AffineMatrix2D): AffineMatrix2D {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

export function invert({ a, b, c, d, e, f }: AffineMatrix2D): AffineMatrix2D {
  const error = () =>
    new SvgStoreError('仿射矩阵奇异或病态，无法可靠求逆。', 400, TRACK_ERROR_CODES.MATRIX_SINGULAR);
  const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  if (!scale || !Number.isFinite(scale)) throw error();
  const det = (a / scale) * (d / scale) - (b / scale) * (c / scale);
  if (Math.abs(det) <= 1e-12) throw error();
  const inverse = {
    a: d / scale / det / scale,
    b: -b / scale / det / scale,
    c: -c / scale / det / scale,
    d: a / scale / det / scale,
    e: 0,
    f: 0,
  };
  inverse.e = -(inverse.a * e + inverse.c * f);
  inverse.f = -(inverse.b * e + inverse.d * f);
  if (!Object.values(inverse).every(Number.isFinite)) throw error();
  return inverse;
}

export function applyPoint(matrix: AffineMatrix2D, [x, y]: Vec2): Vec2 {
  return [matrix.a * x + matrix.c * y + matrix.e, matrix.b * x + matrix.d * y + matrix.f];
}

export function transformRect(matrix: AffineMatrix2D, rect: Rect2D): Rect2D {
  const { x, y, width, height } = rect;
  const points = (
    [
      [x, y],
      [x + width, y],
      [x, y + height],
      [x + width, y + height],
    ] as const
  ).map((point) => applyPoint(matrix, point));
  const left = Math.min(...points.map(([x]) => x));
  const top = Math.min(...points.map(([, y]) => y));
  return {
    x: left,
    y: top,
    width: Math.max(...points.map(([x]) => x)) - left,
    height: Math.max(...points.map(([, y]) => y)) - top,
  };
}

function transform(name: string, args: number[]): AffineMatrix2D | undefined {
  const [x, y, z, d, e, f] = args;
  const n = args.length;
  if (name === 'matrix' && n === 6) return { a: x, b: y, c: z, d, e, f };
  if (name === 'translate' && (n === 1 || n === 2)) return { ...identity(), e: x, f: y ?? 0 };
  if (name === 'scale' && (n === 1 || n === 2)) return { ...identity(), a: x, d: y ?? x };
  const radians = ((x % 360) * Math.PI) / 180;
  if (name === 'rotate' && (n === 1 || n === 3)) {
    const a = Math.cos(radians),
      b = Math.sin(radians);
    const cx = y ?? 0,
      cy = z ?? 0;
    return { a, b, c: -b, d: a, e: cx - a * cx + b * cy, f: cy - b * cx - a * cy };
  }
  if ((name === 'skewX' || name === 'skewY') && n === 1 && Math.abs(Math.cos(radians)) > 1e-12) {
    const shear = Math.tan(radians);
    return { ...identity(), ...(name === 'skewX' ? { c: shear } : { b: shear }) };
  }
  return undefined;
}

const NUMBER = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
const ARGUMENTS = new RegExp('^' + NUMBER + '(?:(?:\\s*,\\s*|\\s+)' + NUMBER + ')*$');

export function parseSvgTransform(value?: string): {
  matrix: AffineMatrix2D;
  approximate: boolean;
} {
  const source = value?.trim() ?? '';
  let matrix = identity();
  let approximate = false;
  let end = 0;
  for (const call of source.matchAll(/([a-zA-Z][a-zA-Z0-9-]*)\s*\(([^()]*)\)/g)) {
    const gap = source.slice(end, call.index);
    if (!(end ? /^\s*,?\s*$/ : /^\s*$/).test(gap)) approximate = true;
    end = call.index + call[0].length;
    const raw = call[2].trim();
    const args = ARGUMENTS.test(raw) ? raw.split(/\s*,\s*|\s+/).map(Number) : [];
    const next = args.every(Number.isFinite) ? transform(call[1], args) : undefined;
    if (!next) {
      approximate = true;
      continue;
    }
    const product = multiply(matrix, next);
    if (Object.values(product).every(Number.isFinite)) matrix = product;
    else approximate = true;
  }
  return { matrix, approximate: approximate || Boolean(source.slice(end).trim()) };
}

export function formatSvgMatrix({ a, b, c, d, e, f }: AffineMatrix2D): string {
  return 'matrix(' + [a, b, c, d, e, f].join(' ') + ')';
}
