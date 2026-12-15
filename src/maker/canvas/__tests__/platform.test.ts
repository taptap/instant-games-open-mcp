import {
  canvasSupportsPlatform,
  validateCanvasPlatforms,
} from '../../../../packages/maker-canvas/src/contracts/platform.js';
import {
  CANVAS_FEATURE_PLATFORMS,
  canvasCapabilityReason,
  canvasFeatureEnabled,
} from '../../../../packages/maker-canvas/src/browser/capabilities.js';
import { cloneDocument } from '../../../../packages/maker-canvas/src/browser/document.js';
import { layoutKey, removeNodes } from '../../../../packages/maker-canvas/src/core/edit.js';
import type { CanvasDocument } from '../../../../packages/maker-canvas/src/contracts.js';

import { getCanvasPageHtml } from '../../../../packages/maker-canvas/src/browser/page.js';
import { getCanvasPageHtml as getLocalCanvas } from '../page.js';

test('local pages omit the studio and Web keeps the factory with or without explicit platform', () => {
  const hostScript = 'function createCanvasHost() {}';
  const web = getCanvasPageHtml({ hostScript, platform: 'web' });
  expect(web).toContain('createUiSplitStudio');
  expect(web).toBe(getCanvasPageHtml({ hostScript }));
  for (const local of [getLocalCanvas(), getCanvasPageHtml({ hostScript, platform: 'local' })]) {
    expect(local).not.toMatch(/createUiSplitStudio|uiSplitStudioCss|createCanvasUiSplitController/);
  }
});

test('legacy templates support both hosts; explicit scopes do not leak', () => {
  expect(canvasSupportsPlatform({}, 'local')).toBe(true);
  expect(canvasSupportsPlatform({}, 'web')).toBe(true);
  expect(canvasSupportsPlatform({ platforms: ['web'] }, 'local')).toBe(false);
  expect(canvasSupportsPlatform({ platforms: ['local'] }, 'web')).toBe(false);
  expect(canvasSupportsPlatform({ platforms: ['web'] }, undefined)).toBe(false);
  expect(canvasSupportsPlatform({ platforms: ['local', 'web'] }, 'web')).toBe(true);
});

test.each([[], ['desktop'], ['web', 'web'], 'web', null])(
  'invalid scope is never treated as both: %j',
  (scope) => {
    expect(() => validateCanvasPlatforms(scope)).toThrow('适用端');
  }
);

test('platform and availability are independent checks', () => {
  const capabilities = { imageGeneration: { available: true, platforms: ['local'] as const } };
  const host = {
    platform: 'web' as const,
    capabilities: {
      imageGeneration: { ...capabilities.imageGeneration, platforms: ['local' as const] },
    },
  };
  expect(canvasCapabilityReason(host, 'imageGeneration')).toBe('此功能不适用于当前平台。');
  expect(canvasCapabilityReason({ ...host, platform: 'local' }, 'imageGeneration')).toBeUndefined();
  expect(
    canvasCapabilityReason(
      {
        platform: 'web',
        capabilities: { imageGeneration: { available: false, reason: '未接通' } },
      },
      'imageGeneration'
    )
  ).toBe('未接通');
});

test('web-only page features declared in CANVAS_FEATURE_PLATFORMS are blocked on local hosts', () => {
  expect(CANVAS_FEATURE_PLATFORMS.uiSplit).toEqual({ platforms: ['web'] });
  expect(CANVAS_FEATURE_PLATFORMS.spriteGen).toEqual({ platforms: ['web'] });
  expect(CANVAS_FEATURE_PLATFORMS.imageTools).toEqual({ platforms: ['web'] });

  const localHost = {
    store: { platform: 'local' as const },
    features: { uiSplit: true, spriteGen: true, imageTools: true, connectors: true },
  };
  expect(canvasFeatureEnabled(localHost, 'uiSplit')).toBe(false);
  expect(canvasFeatureEnabled(localHost, 'spriteGen')).toBe(false);
  expect(canvasFeatureEnabled(localHost, 'imageTools')).toBe(false);
  expect(canvasFeatureEnabled(localHost, 'connectors')).toBe(true);
  expect(canvasFeatureEnabled(localHost, 'templates')).toBe(true);

  const webHost = { store: { platform: 'web' as const }, features: {} };
  expect(canvasFeatureEnabled(webHost, 'uiSplit')).toBe(true);
  expect(canvasFeatureEnabled({ ...webHost, features: { uiSplit: false } }, 'uiSplit')).toBe(false);
  expect(canvasFeatureEnabled(webHost, 'spriteGen')).toBe(false);
  expect(canvasFeatureEnabled({ ...webHost, features: { spriteGen: true } }, 'spriteGen')).toBe(
    true
  );
  expect(canvasFeatureEnabled({ ...webHost, features: { imageTools: true } }, 'imageTools')).toBe(
    true
  );
});

test('shared document helpers preserve peer-platform nodes and unknown custom fields', () => {
  const peerAudioNode = {
    id: 'audio-1',
    type: 'audio',
    x: 24,
    y: 48,
    width: 220,
    height: 120,
    title: '背景音乐',
    audioMeta: { durationSec: 18, loop: true },
  };
  const webSplitSection = {
    id: 'sec-1',
    type: 'section',
    x: 300,
    y: 48,
    width: 360,
    height: 420,
    title: 'UI 切分：主界面',
    uiSplit: { name: 'hud', sourcePath: 'assets/hud.png', phase: '已完成', chatId: 'c-1' },
  };
  const noteNode = {
    id: 'note-1',
    type: 'note',
    x: 700,
    y: 48,
    width: 180,
    height: 120,
    title: '临时便签',
    text: '待删除',
  };
  const doc = {
    id: 'canvas-forward-compat',
    title: '双端兼容测试',
    revision: 3,
    viewport: { x: 0, y: 0, scale: 1 },
    nodes: [peerAudioNode, webSplitSection, noteNode],
    edges: [],
  } as unknown as CanvasDocument;

  const cloned = cloneDocument(doc);
  expect(cloned.nodes[0]).toEqual(peerAudioNode);
  expect(cloned.nodes[1]).toEqual(webSplitSection);
  expect(layoutKey(cloned)).toBe(layoutKey(doc));

  const afterRemove = removeNodes(doc, ['note-1']);
  expect(afterRemove.nodes).toHaveLength(2);
  expect(afterRemove.nodes[0]).toEqual(peerAudioNode);
  expect(afterRemove.nodes[1]).toEqual(webSplitSection);
});
