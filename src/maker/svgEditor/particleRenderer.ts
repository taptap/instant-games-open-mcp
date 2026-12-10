import type { SvgParticleBlendMode } from './particleContract.js';

export interface ParticleVec2 {
  x: number;
  y: number;
}

export type ParticleVec3 = [number, number, number];

export interface ParticleDrawSprite {
  materialKey: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  color: ParticleVec3;
  alpha: number;
  cols: number;
  rows: number;
  frameA: number;
  frameB: number;
  frameBlend: number;
}

export interface ParticleRibbonSample {
  x: number;
  y: number;
  width: number;
  alpha: number;
  color: ParticleVec3;
  length: number;
}

export interface ParticleDrawRibbon {
  materialKey: string;
  samples: ParticleRibbonSample[];
  tilingDistance: number;
}

export interface ParticleMaterialVisual {
  image: HTMLImageElement | HTMLCanvasElement;
  blend: SvgParticleBlendMode;
  uvScroll?: [number, number];
  repeat?: boolean;
  version: number;
}

export interface ParticleRenderFrame {
  width: number;
  height: number;
  dpr: number;
  timeSec: number;
  sprites: readonly ParticleDrawSprite[];
  ribbons: readonly ParticleDrawRibbon[];
  materials: ReadonlyMap<string, ParticleMaterialVisual>;
}

export interface ParticleRenderer {
  readonly backend: 'webgl2' | 'canvas2d';
  render(frame: ParticleRenderFrame): void;
  clear(): void;
  dispose(): void;
}

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uvA;
layout(location = 2) in vec2 a_uvB;
layout(location = 3) in float a_blend;
layout(location = 4) in vec4 a_color;

uniform vec2 u_resolution;

out vec2 v_uvA;
out vec2 v_uvB;
out float v_blend;
out vec4 v_color;

void main() {
  vec2 zeroToTwo = (a_pos / max(u_resolution, vec2(1.0))) * 2.0;
  vec2 clip = vec2(zeroToTwo.x - 1.0, 1.0 - zeroToTwo.y);
  gl_Position = vec4(clip, 0.0, 1.0);
  v_uvA = a_uvA;
  v_uvB = a_uvB;
  v_blend = a_blend;
  v_color = a_color;
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform sampler2D u_tex;
uniform vec2 u_uvScroll;
uniform float u_time;

in vec2 v_uvA;
in vec2 v_uvB;
in float v_blend;
in vec4 v_color;

out vec4 outColor;

vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

vec3 linearToSrgb(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  return mix(clamped * 12.92, 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), clamped));
}

void main() {
  vec2 scroll = u_uvScroll * u_time;
  vec4 sampleA = texture(u_tex, v_uvA + scroll);
  vec4 texel = v_blend > 0.001
    ? mix(sampleA, texture(u_tex, v_uvB + scroll), v_blend)
    : sampleA;
  vec3 rgb = linearToSrgb(srgbToLinear(texel.rgb) * max(v_color.rgb, vec3(0.0)));
  float alpha = clamp(texel.a * v_color.a, 0.0, 1.0);
  if (alpha <= 0.001) discard;
  outColor = vec4(rgb, alpha);
}
`;

// Vertex stride: pos(2) + uvA(2) + uvB(2) + blend(1) + color(4) = 11 floats
const FLOATS_PER_VERTEX = 11;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 shader creation failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('WebGL2 program creation failed');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}

function imageReady(img: HTMLImageElement | HTMLCanvasElement): boolean {
  if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
    return img.width > 0 && img.height > 0;
  }
  const el = img as HTMLImageElement;
  return Boolean(el.complete && el.naturalWidth > 0 && el.naturalHeight > 0);
}

function uvRectForFrame(
  frame: number,
  cols: number,
  rows: number
): [number, number, number, number] {
  if (frame < 0 || (cols <= 1 && rows <= 1)) return [0, 0, 1, 1];
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const idx = Math.max(0, Math.min(safeCols * safeRows - 1, Math.floor(frame)));
  const col = idx % safeCols;
  const row = Math.floor(idx / safeCols);
  const u0 = col / safeCols;
  const v0 = row / safeRows;
  return [u0, v0, (col + 1) / safeCols, (row + 1) / safeRows];
}

class WebGL2ParticleRenderer implements ParticleRenderer {
  readonly backend = 'webgl2' as const;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly uResolution: WebGLUniformLocation | null;
  private readonly uTex: WebGLUniformLocation | null;
  private readonly uUvScroll: WebGLUniformLocation | null;
  private readonly uTime: WebGLUniformLocation | null;
  private readonly textures = new Map<
    string,
    { tex: WebGLTexture; version: number; repeat: boolean }
  >();
  private scratch = new Float32Array(4096 * FLOATS_PER_VERTEX);
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGL2RenderingContext
  ) {
    this.program = createProgram(gl);
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) {
      if (vao) gl.deleteVertexArray(vao);
      if (vbo) gl.deleteBuffer(vbo);
      gl.deleteProgram(this.program);
      throw new Error('WebGL2 buffer allocation failed');
    }
    this.vao = vao;
    this.vbo = vbo;
    this.uResolution = gl.getUniformLocation(this.program, 'u_resolution');
    this.uTex = gl.getUniformLocation(this.program, 'u_tex');
    this.uUvScroll = gl.getUniformLocation(this.program, 'u_uvScroll');
    this.uTime = gl.getUniformLocation(this.program, 'u_time');

    const stride = FLOATS_PER_VERTEX * 4;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, stride, 28);
    gl.bindVertexArray(null);
  }

  private ensureScratch(vertexCount: number) {
    const needed = vertexCount * FLOATS_PER_VERTEX;
    if (this.scratch.length >= needed) return;
    let next = this.scratch.length;
    while (next < needed) next *= 2;
    this.scratch = new Float32Array(next);
  }

  private getTexture(key: string, mat: ParticleMaterialVisual): WebGLTexture | null {
    if (!imageReady(mat.image)) return null;
    const gl = this.gl;
    const repeat =
      mat.repeat === true ||
      Boolean(mat.uvScroll && (mat.uvScroll[0] !== 0 || mat.uvScroll[1] !== 0));
    const existing = this.textures.get(key);
    if (existing && existing.version === mat.version && existing.repeat === repeat) {
      return existing.tex;
    }
    const tex = existing?.tex ?? gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mat.image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    this.textures.set(key, { tex, version: mat.version, repeat });
    return tex;
  }

  private pruneUnusedTextures(materials: ReadonlyMap<string, ParticleMaterialVisual>) {
    for (const [key, entry] of this.textures) {
      if (!materials.has(key)) {
        this.gl.deleteTexture(entry.tex);
        this.textures.delete(key);
      }
    }
  }

  private flushBatch(
    vertexCount: number,
    matKey: string,
    mat: ParticleMaterialVisual,
    timeSec: number
  ) {
    if (vertexCount <= 0) return;
    const tex = this.getTexture(matKey, mat);
    if (!tex) return;
    const gl = this.gl;
    if (mat.blend === 'add') {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
    } else {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.uTex, 0);
    gl.uniform2f(this.uUvScroll, mat.uvScroll?.[0] ?? 0, mat.uvScroll?.[1] ?? 0);
    gl.uniform1f(this.uTime, timeSec);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.scratch.subarray(0, vertexCount * FLOATS_PER_VERTEX),
      gl.DYNAMIC_DRAW
    );
    gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
  }

  clear(): void {
    if (this.disposed) return;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  render(frame: ParticleRenderFrame): void {
    if (this.disposed) return;
    const gl = this.gl;
    const pixelW = Math.max(1, Math.round(frame.width * frame.dpr));
    const pixelH = Math.max(1, Math.round(frame.height * frame.dpr));
    if (this.canvas.width !== pixelW) this.canvas.width = pixelW;
    if (this.canvas.height !== pixelH) this.canvas.height = pixelH;

    this.pruneUnusedTextures(frame.materials);

    gl.viewport(0, 0, pixelW, pixelH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(this.uResolution, frame.width, frame.height);

    // 1. Draw ribbons first (trails sit behind droplets/sparks when in same order).
    for (const ribbon of frame.ribbons) {
      const mat = frame.materials.get(ribbon.materialKey);
      if (!mat || ribbon.samples.length < 2) continue;
      const samples = ribbon.samples;
      const totalLen = Math.max(1e-4, samples[samples.length - 1].length - samples[0].length);
      const quadCount = samples.length - 1;
      this.ensureScratch(quadCount * 6);
      let cursor = 0;

      const writeVert = (
        x: number,
        y: number,
        u: number,
        v: number,
        r: number,
        g: number,
        b: number,
        a: number
      ) => {
        this.scratch[cursor++] = x;
        this.scratch[cursor++] = y;
        this.scratch[cursor++] = u;
        this.scratch[cursor++] = v;
        this.scratch[cursor++] = u;
        this.scratch[cursor++] = v;
        this.scratch[cursor++] = 0;
        this.scratch[cursor++] = r;
        this.scratch[cursor++] = g;
        this.scratch[cursor++] = b;
        this.scratch[cursor++] = a;
      };

      const halfNormals: Array<{ nx: number; ny: number }> = [];
      for (let i = 0; i < samples.length; i++) {
        const prev = samples[Math.max(0, i - 1)];
        const next = samples[Math.min(samples.length - 1, i + 1)];
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const len = Math.hypot(dx, dy) || 1;
        halfNormals.push({
          nx: (-dy / len) * (samples[i].width * 0.5),
          ny: (dx / len) * (samples[i].width * 0.5),
        });
      }

      for (let i = 0; i < quadCount; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        const na = halfNormals[i];
        const nb = halfNormals[i + 1];
        const uA =
          ribbon.tilingDistance > 0
            ? (a.length - samples[0].length) / ribbon.tilingDistance
            : (a.length - samples[0].length) / totalLen;
        const uB =
          ribbon.tilingDistance > 0
            ? (b.length - samples[0].length) / ribbon.tilingDistance
            : (b.length - samples[0].length) / totalLen;

        const aTopX = a.x + na.nx;
        const aTopY = a.y + na.ny;
        const aBotX = a.x - na.nx;
        const aBotY = a.y - na.ny;
        const bTopX = b.x + nb.nx;
        const bTopY = b.y + nb.ny;
        const bBotX = b.x - nb.nx;
        const bBotY = b.y - nb.ny;

        writeVert(aTopX, aTopY, uA, 0, a.color[0], a.color[1], a.color[2], a.alpha);
        writeVert(aBotX, aBotY, uA, 1, a.color[0], a.color[1], a.color[2], a.alpha);
        writeVert(bTopX, bTopY, uB, 0, b.color[0], b.color[1], b.color[2], b.alpha);

        writeVert(bTopX, bTopY, uB, 0, b.color[0], b.color[1], b.color[2], b.alpha);
        writeVert(aBotX, aBotY, uA, 1, a.color[0], a.color[1], a.color[2], a.alpha);
        writeVert(bBotX, bBotY, uB, 1, b.color[0], b.color[1], b.color[2], b.alpha);
      }
      this.flushBatch(cursor / FLOATS_PER_VERTEX, ribbon.materialKey, mat, frame.timeSec);
    }

    // 2. Batch sprites by consecutive materialKey to preserve draw order while minimizing draw calls.
    let batchKey = '';
    let batchMat: ParticleMaterialVisual | undefined;
    let vertexCount = 0;

    const flushSprites = () => {
      if (batchMat && vertexCount > 0) {
        this.flushBatch(vertexCount, batchKey, batchMat, frame.timeSec);
      }
      vertexCount = 0;
    };

    for (const p of frame.sprites) {
      if (p.alpha <= 0.001 || p.width <= 0 || p.height <= 0) continue;
      const mat = frame.materials.get(p.materialKey);
      if (!mat) continue;
      if (p.materialKey !== batchKey) {
        flushSprites();
        batchKey = p.materialKey;
        batchMat = mat;
      }
      this.ensureScratch(vertexCount + 6);
      const [u0A, v0A, u1A, v1A] = uvRectForFrame(p.frameA, p.cols, p.rows);
      const [u0B, v0B, u1B, v1B] =
        p.frameBlend > 0.001 ? uvRectForFrame(p.frameB, p.cols, p.rows) : [u0A, v0A, u1A, v1A];

      const hw = p.width * 0.5;
      const hh = p.height * 0.5;
      const cos = Math.cos(p.angle);
      const sin = Math.sin(p.angle);
      const rx = hw * cos;
      const ry = hw * sin;
      const ux = -hh * sin;
      const uy = hh * cos;

      const x0 = p.x - rx - ux;
      const y0 = p.y - ry - uy;
      const x1 = p.x + rx - ux;
      const y1 = p.y + ry - uy;
      const x2 = p.x + rx + ux;
      const y2 = p.y + ry + uy;
      const x3 = p.x - rx + ux;
      const y3 = p.y - ry + uy;

      const [r, g, b] = p.color;
      const a = p.alpha;
      const blend = p.frameBlend;
      let cursor = vertexCount * FLOATS_PER_VERTEX;
      const push = (px: number, py: number, uA: number, vA: number, uB: number, vB: number) => {
        this.scratch[cursor++] = px;
        this.scratch[cursor++] = py;
        this.scratch[cursor++] = uA;
        this.scratch[cursor++] = vA;
        this.scratch[cursor++] = uB;
        this.scratch[cursor++] = vB;
        this.scratch[cursor++] = blend;
        this.scratch[cursor++] = r;
        this.scratch[cursor++] = g;
        this.scratch[cursor++] = b;
        this.scratch[cursor++] = a;
      };

      push(x0, y0, u0A, v0A, u0B, v0B);
      push(x3, y3, u0A, v1A, u0B, v1B);
      push(x1, y1, u1A, v0A, u1B, v0B);
      push(x1, y1, u1A, v0A, u1B, v0B);
      push(x3, y3, u0A, v1A, u0B, v1B);
      push(x2, y2, u1A, v1A, u1B, v1B);
      vertexCount += 6;
    }
    flushSprites();
    gl.bindVertexArray(null);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    for (const entry of this.textures.values()) {
      gl.deleteTexture(entry.tex);
    }
    this.textures.clear();
    gl.deleteBuffer(this.vbo);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Ignore if context is already lost.
    }
  }
}

class Canvas2DParticleRenderer implements ParticleRenderer {
  readonly backend = 'canvas2d' as const;
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ctx: CanvasRenderingContext2D
  ) {}

  clear(): void {
    if (this.disposed) return;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  render(frame: ParticleRenderFrame): void {
    if (this.disposed) return;
    const pixelW = Math.max(1, Math.round(frame.width * frame.dpr));
    const pixelH = Math.max(1, Math.round(frame.height * frame.dpr));
    if (this.canvas.width !== pixelW) this.canvas.width = pixelW;
    if (this.canvas.height !== pixelH) this.canvas.height = pixelH;

    const ctx = this.ctx;
    ctx.setTransform(frame.dpr, 0, 0, frame.dpr, 0, 0);
    ctx.clearRect(0, 0, frame.width, frame.height);

    for (const ribbon of frame.ribbons) {
      const mat = frame.materials.get(ribbon.materialKey);
      if (!mat || ribbon.samples.length < 2) continue;
      ctx.save();
      ctx.globalCompositeOperation = mat.blend === 'add' ? 'lighter' : 'source-over';
      for (let i = 0; i < ribbon.samples.length - 1; i++) {
        const a = ribbon.samples[i];
        const b = ribbon.samples[i + 1];
        const alpha = (a.alpha + b.alpha) * 0.5;
        if (alpha <= 0.001) continue;
        const r = Math.round(Math.min(1, (a.color[0] + b.color[0]) * 0.5) * 255);
        const g = Math.round(Math.min(1, (a.color[1] + b.color[1]) * 0.5) * 255);
        const bl = Math.round(Math.min(1, (a.color[2] + b.color[2]) * 0.5) * 255);
        ctx.strokeStyle = `rgba(${r},${g},${bl},${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(1, (a.width + b.width) * 0.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const p of frame.sprites) {
      if (p.alpha <= 0.001 || p.width <= 0 || p.height <= 0) continue;
      const mat = frame.materials.get(p.materialKey);
      if (!mat || !imageReady(mat.image)) continue;
      ctx.save();
      ctx.globalCompositeOperation = mat.blend === 'add' ? 'lighter' : 'source-over';
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
      const natW = 'naturalWidth' in mat.image ? mat.image.naturalWidth : mat.image.width;
      const natH = 'naturalHeight' in mat.image ? mat.image.naturalHeight : mat.image.height;
      if (p.frameA < 0 || (p.cols <= 1 && p.rows <= 1)) {
        ctx.drawImage(mat.image, -p.width * 0.5, -p.height * 0.5, p.width, p.height);
      } else {
        const cellW = natW / Math.max(1, p.cols);
        const cellH = natH / Math.max(1, p.rows);
        const idx = Math.max(0, Math.min(p.cols * p.rows - 1, Math.floor(p.frameA)));
        const col = idx % p.cols;
        const row = Math.floor(idx / p.cols);
        ctx.drawImage(
          mat.image,
          col * cellW,
          row * cellH,
          cellW,
          cellH,
          -p.width * 0.5,
          -p.height * 0.5,
          p.width,
          p.height
        );
      }
      ctx.restore();
    }
  }

  dispose(): void {
    this.disposed = true;
  }
}

export function createParticleRenderer(
  canvas: HTMLCanvasElement,
  options?: { preferCanvas2D?: boolean }
): ParticleRenderer {
  if (!options?.preferCanvas2D) {
    try {
      const gl = canvas.getContext('webgl2', {
        alpha: true,
        premultipliedAlpha: false,
        antialias: true,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
      if (gl) return new WebGL2ParticleRenderer(canvas, gl);
    } catch {
      // Fall back to Canvas2D below.
    }
  }
  const ctx = canvas.getContext('2d');
  if (!ctx)
    throw new Error('Unable to acquire WebGL2 or 2D rendering context for particle canvas.');
  return new Canvas2DParticleRenderer(canvas, ctx);
}
