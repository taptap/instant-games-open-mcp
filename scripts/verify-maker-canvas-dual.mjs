#!/usr/bin/env node
/**
 * 双端画布一键自检（Local + Web）。
 *
 * 修改 packages/maker-canvas/ 后运行 `npm run maker:canvas:verify-dual`：
 * 1. 类型检查（domain + browser）
 * 2. 共享包构建、Node 冒烟与只读 api-surface 快照校验
 * 3. 平台隔离、文档前向兼容与生成/切分核心单测
 * 4. 包内独立回归测试（canvasFollowups / canvasCreateDialog）
 * 5. 真实浏览器双外观（default + web）核心冒烟（传 --skip-browser 可跳过）
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const skipBrowser = process.argv.includes('--skip-browser');
const isWin = process.platform === 'win32';

function run(label, file, args, extraEnv = {}) {
  console.log(`\n▶ ${label}`);
  execFileSync(file, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

function runBrowserCheck(check) {
  console.log(`\n▶ 5/5 浏览器双外观冒烟（${check}）`);
  const stdout = execFileSync(
    process.execPath,
    ['scripts/tests/test-maker-canvas-web-basics.mjs'],
    {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, CANVAS_CHECK: check },
    }
  );
  process.stdout.write(stdout);
  const match = stdout.match(/全部通过：(\d+)\s*项/u);
  const matchedCount = match ? Number(match[1]) : 0;
  if (!matchedCount) {
    throw new Error(
      `浏览器筛选条件「${check}」未命中任何用例（matched=${matchedCount}），请检查用例名称是否已变更。`
    );
  }
}

function runNpm(label, script) {
  run(
    label,
    isWin ? process.env.ComSpec || 'cmd.exe' : 'npm',
    isWin ? ['/d', '/s', '/c', `npm.cmd run ${script}`] : ['run', script]
  );
}

runNpm('1/5 类型检查（domain + browser）', 'maker:canvas:check');
run('2/5 共享包构建与只读快照校验', process.execPath, ['scripts/build-maker-shared.mjs']);
run('3/5 平台隔离与共享包核心单测（Jest）', process.execPath, [
  'node_modules/jest/bin/jest.js',
  '--runInBand',
  'src/maker/canvas/__tests__/platform.test.ts',
  'src/maker/canvas/__tests__/uiSplitMirror.test.ts',
  'src/maker/canvas/__tests__/generationUi.test.ts',
  'src/__tests__/makerSharedPackages.test.ts',
]);
run('4/5 包内独立回归测试（node:test）', process.execPath, [
  'node_modules/tsx/dist/cli.mjs',
  '--test',
  'packages/maker-canvas/canvasFollowups.test.ts',
  'packages/maker-canvas/canvasCreateDialog.test.ts',
]);

if (skipBrowser) {
  console.log('\n↷ 5/5 已按 --skip-browser 跳过浏览器双外观冒烟');
} else {
  for (const check of ['默认宿主', '拖拽图片', '裁剪', 'Web 音频 P1', 'Web 音频 P2']) {
    runBrowserCheck(check);
  }
}

console.log('\n✅ 双端画布自检全部通过');
