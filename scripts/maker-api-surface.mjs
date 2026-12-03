#!/usr/bin/env node
/**
 * 生成共享包公开导出快照。
 *
 * 快照文件用于审核 diff：任何导出增删都会体现在 `api-surface.*.txt` 里。
 * 只读取 `.d.ts`，不执行包代码。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

/** 每个快照列出参与比对的声明文件。 */
export const SNAPSHOTS = [
  {
    output: 'packages/maker-canvas/api-surface.canvas.txt',
    packageRoot: 'packages/maker-canvas',
    declarations: [
      'dist/types/browser.d.ts',
      'dist/types/domain.d.ts',
      'dist/types/contracts.d.ts',
      'dist/types/contracts-platform.d.ts',
      'dist/types/presets.d.ts',
      'dist/types/modelPreview.d.ts',
      'dist/types/templateCover.d.ts',
    ],
  },
  {
    output: 'packages/maker-ui-editor/api-surface.ui-editor.txt',
    packageRoot: 'packages/maker-ui-editor',
    declarations: ['dist/types/page.d.ts', 'dist/types/ui-assembly.d.mts'],
  },
];

const EXPORT_PATTERN =
  /^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:interface|type|class|function|const|let|var|enum|namespace)\s+([A-Za-z_$][\w$]*)/;

/**
 * 从声明文件里提取公开导出符号。
 *
 * esbuild 打包入口用 `export { a, b }` 重导出，tsc 生成的 `.d.ts` 同样保留这种形式，
 * 因此同时解析声明与导出列表。
 */
export function collectExports(source) {
  const names = new Set();
  for (const match of source.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const raw of match[1].split(',')) {
      const name = raw.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) names.add(name);
    }
  }
  for (const line of source.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('export')) continue;
    const match = EXPORT_PATTERN.exec(trimmed);
    if (match) names.add(match[1]);
    const star = /^export\s+\*/.test(trimmed);
    if (star) names.add(trimmed.replace(/\s+/g, ' '));
  }
  return [...names].sort();
}

export function renderSnapshot({ packageRoot, declarations }) {
  const lines = [];
  for (const declaration of declarations) {
    const source = readFileSync(path.join(root, packageRoot, declaration), 'utf8');
    lines.push(`# ${declaration}`);
    for (const name of collectExports(source)) lines.push(name);
    lines.push('');
  }
  // One trailing newline, produced identically by write and verify.
  return lines.join('\n').trimEnd() + '\n';
}

export function writeSnapshots() {
  for (const snapshot of SNAPSHOTS) {
    writeFileSync(path.join(root, snapshot.output), renderSnapshot(snapshot), 'utf8');
    console.log('已写入 ' + snapshot.output);
  }
}

/**
 * Read-only snapshot verification.
 *
 * Never writes: a gate that rewrites the file it compares against can never fail.
 * Throws when a snapshot is missing or out of date.
 */
export function verifySnapshots({ snapshots = SNAPSHOTS, rootDir = root } = {}) {
  const failures = [];
  for (const snapshot of snapshots) {
    const expected = renderSnapshot(snapshot);
    const target = path.resolve(rootDir, snapshot.output);
    let actual;
    try {
      actual = readFileSync(target, 'utf8');
    } catch {
      failures.push(snapshot.output + '：快照文件不存在');
      continue;
    }
    if (actual !== expected) failures.push(snapshot.output + '：与当前 .d.ts 不一致');
  }
  if (failures.length)
    throw new Error(
      '导出快照校验失败，请运行 npm run maker:api-surface:update 后提交快照：\n' +
        failures.join('\n')
    );
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  if (process.argv.includes('--write')) writeSnapshots();
  else {
    verifySnapshots();
    console.log('导出快照与 .d.ts 一致');
  }
}
