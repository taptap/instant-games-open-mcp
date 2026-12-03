import { runInNewContext } from 'node:vm';
import { getCanvasPageHtml } from '../../../../packages/maker-canvas/src/browser/page.js';
import {
  applySpriteMirror,
  canvasSpriteFrameSet,
  canvasSpriteMediaPath,
  canvasSpriteSheetIds,
  canvasSpriteStage,
  createSpriteSection,
  dismissSpriteMirrors,
  growSpriteSection,
  isCanvasSpriteName,
  reconcileSpriteMirror,
  sequenceExportManifest,
} from '../../../../packages/maker-canvas/src/domain.js';
import type { CanvasDocument } from '../../../../packages/maker-canvas/src/contracts.js';

const base = '.build/sprite-gen/hero/';
function progress(state: string, context: Record<string, unknown> = {}) {
  return {
    schema_version: 3,
    sprite_type: 'character',
    state,
    cursor: null,
    context: { sprite_name: 'hero', options: {}, flags: {}, anims: [], ...context },
  };
}
/** Two trimmed 24×32 frames inside a 40×40 source box, as sprite_export.py writes them. */
function trimmedSheet(extraPages = 0) {
  return {
    frames: {
      walk_0001: {
        frame: { x: 0, y: 0, w: 24, h: 32 },
        rotated: false,
        trimmed: true,
        spriteSourceSize: { x: 8, y: 4, w: 24, h: 32 },
        sourceSize: { w: 40, h: 40 },
        duration: 100,
      },
      walk_0002: {
        frame: { x: 24, y: 0, w: 24, h: 32 },
        rotated: false,
        trimmed: true,
        spriteSourceSize: { x: 6, y: 4, w: 24, h: 32 },
        sourceSize: { w: 40, h: 40 },
        duration: 150,
      },
    },
    animations: [
      { name: 'walk', frames: ['walk_0001', 'walk_0002', 'walk_0003'], repeat: -1, fps: 8 },
    ],
    meta: {
      image: 'spritesheet.png',
      size: { w: 64, h: 32 },
      ...(extraPages ? { relatedMultiPacks: ['spritesheet-1.json'] } : {}),
    },
  };
}
function documentWithSource(): CanvasDocument {
  return {
    id: 'c1',
    title: '画布',
    revision: 1,
    viewport: { x: 0, y: 0, scale: 1 },
    nodes: [
      {
        id: 'src',
        type: 'image',
        x: 100,
        y: 100,
        width: 200,
        height: 220,
        title: '来源',
        assetPath: 'assets/image/hero.png',
      },
    ],
    edges: [],
  };
}

test('sprite names follow the canvas rule', () => {
  for (const name of ['hero', '勇者_1', 'a-b']) expect(isCanvasSpriteName(name)).toBe(true);
  for (const name of ['', '.', '..', '.hero', 'a/b', 'a\\b', 'a:b', 'a b', 'x'.repeat(41)])
    expect(isCanvasSpriteName(name)).toBe(false);
});

test('candidate paths are normalised and unsafe ones rejected', () => {
  expect(canvasSpriteMediaPath('/workspace/assets/image/vp_1.png', 'hero', 'image')).toBe(
    'assets/image/vp_1.png'
  );
  expect(canvasSpriteMediaPath('assets/image/vp_1.webp', 'hero', 'image')).toBe(
    'assets/image/vp_1.webp'
  );
  expect(canvasSpriteMediaPath('_gen_images/aerial.png', 'hero', 'image')).toBe(
    base + '_gen_images/aerial.png'
  );
  for (const bad of [
    '/etc/passwd.png',
    '/workspace/../secret.png',
    'assets/../secret.png',
    'assets//x.png',
    'assets\\image\\x.png',
    'https://cdn.example.com/x.png',
    'C:/x.png',
    'src/x.png',
    'assets/image/x.txt',
    'assets/image/x.png?v=1',
    42,
    '',
  ])
    expect(canvasSpriteMediaPath(bad, 'hero', 'image')).toBeUndefined();
});

test('stage labels follow progress.state and gates ask for the conversation', () => {
  expect(canvasSpriteStage('missing').label).toBe('等待对话开始');
  expect(canvasSpriteStage('unsupported').label).toBe('中间过程暂不支持此版本');
  expect(canvasSpriteStage('ok', 'viewpoint_select')).toMatchObject({
    label: '选择视角 · 待确认',
    gate: true,
    done: false,
  });
  expect(canvasSpriteStage('ok', 'gen_video')).toMatchObject({ label: '生成视频', gate: false });
  expect(canvasSpriteStage('ok', 'done')).toMatchObject({ label: '已完成', done: true });
  expect(canvasSpriteStage('ok', 'constructor').label).toBe('进行中');
});

test('cold start: 404 progress has no cards and is not authoritative', () => {
  const plan = reconcileSpriteMirror({ name: 'hero' });
  expect(plan).toMatchObject({ status: 'missing', authoritative: false, cards: [] });
  expect(plan.stage.label).toBe('等待对话开始');
  const doc = documentWithSource();
  const section = createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1)!;
  doc.nodes.push({
    id: 'old',
    type: 'image',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    title: 'old',
    sectionId: section.id,
    assetPath: base + '_gen_images/ready.png',
    mirror: { source: 'sprite-gen', name: 'hero', key: 'ready' },
  });
  applySpriteMirror(doc, 'sec', plan, () => 'x');
  expect(doc.nodes.some((node) => node.id === 'old')).toBe(true);
});

test('mid-flow progress yields prep, viewpoint and pose cards linked in order', () => {
  const plan = reconcileSpriteMirror({
    name: 'hero',
    progress: progress('pose_select', {
      flags: {
        viewpoint_candidates: [
          '/workspace/assets/image/vp_1.png',
          'assets/image/vp_2.png',
          '../x.png',
        ],
        pose_candidates: { aerial: ['assets/image/aerial_1.png', 'assets/image/aerial_2.png'] },
        pose_gaps: [{ pose: 'aerial' }],
      },
    }),
    missing: [base + '_gen_images/cutout.png'],
    readyFrom: 'assets/image/vp_2.png',
  });
  expect(plan).toMatchObject({ status: 'ok', authoritative: true });
  expect(plan.stage.label).toBe('选择姿态 · 待确认');
  const byKey = Object.fromEntries(plan.cards.map((card) => [card.key, card]));
  expect(Object.keys(byKey)).toEqual([
    'cutout_ref',
    'viewpoint:assets/image/vp_1.png',
    'viewpoint:assets/image/vp_2.png',
    'pose:aerial:assets/image/aerial_1.png',
    'pose:aerial:assets/image/aerial_2.png',
    'pose-selected:aerial',
  ]);
  expect(byKey.cutout_ref).toMatchObject({ parent: 'source', edgeKind: 'image-variant', row: 0 });
  // cutout.png is missing, so the candidates link to the nearest available ancestor.
  expect(byKey['viewpoint:assets/image/vp_1.png']).toMatchObject({ parent: 'cutout_ref', row: 1 });
  // ready.png duplicates the chosen candidate (vp_2): no separate 主参考图, vp_2 stands in for it.
  expect(plan.mergedReady).toBe('viewpoint:assets/image/vp_2.png');
  expect(byKey['viewpoint:assets/image/vp_2.png'].title).toBe('视角候选 2 · 主参考图');
  expect(byKey['pose-selected:aerial']).toMatchObject({
    assetPath: base + '_gen_images/aerial.png',
    parent: 'viewpoint:assets/image/vp_2.png',
    row: 2,
  });
});

test('while a viewpoint is being chosen, ready.png (still the prep input) gets no card', () => {
  const plan = reconcileSpriteMirror({
    name: 'hero',
    progress: progress('viewpoint_select', {
      flags: { viewpoint_candidates: ['assets/image/vp_1.png'] },
    }),
  });
  expect(plan.cards.map((card) => [card.key, card.parent])).toEqual([
    ['cutout_ref', 'source'],
    ['cutout', 'cutout_ref'],
    ['viewpoint:assets/image/vp_1.png', 'cutout'],
  ]);
  // Without viewpoint candidates the flow has no choice step: ready follows the cutout.
  const direct = reconcileSpriteMirror({ name: 'hero', progress: progress('plan') });
  expect(direct.cards.find((card) => card.key === 'ready')).toMatchObject({ parent: 'cutout' });
});

test('重新整理 drops a 主参考图 card that duplicates the chosen candidate; sync alone keeps it', () => {
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  let id = 0;
  const createId = () => 'n' + id++;
  const state = progress('plan', { flags: { viewpoint_candidates: ['assets/image/vp_1.png'] } });
  // Before the match is known (or from an older version) 主参考图 got its own card.
  applySpriteMirror(doc, 'sec', reconcileSpriteMirror({ name: 'hero', progress: state }), createId);
  const ready = doc.nodes.find((node) => node.mirror?.key === 'ready')!;
  const merged = reconcileSpriteMirror({
    name: 'hero',
    progress: state,
    readyFrom: 'assets/image/vp_1.png',
  });
  applySpriteMirror(doc, 'sec', merged, createId);
  expect(doc.nodes.some((node) => node.id === ready.id)).toBe(true);
  applySpriteMirror(doc, 'sec', merged, createId, { tidy: true });
  expect(doc.nodes.some((node) => node.id === ready.id)).toBe(false);
  expect(doc.edges.some((edge) => edge.from === ready.id || edge.to === ready.id)).toBe(false);
  expect(
    doc.nodes.find((node) => node.mirror?.key === 'viewpoint:assets/image/vp_1.png')!.title
  ).toBe('视角候选 1 · 主参考图');
});

test('per-animation video and sheet become video → sequence → animation', () => {
  const state = progress('sheet_review', {
    anims: [
      {
        id: 'walk',
        play_type: 'loop',
        action: '走',
        status: 'pending',
        video_ref: 'https://cdn/x.mp4',
      },
      { id: 'idle', play_type: 'loop', action: '站', status: 'pending', video_ref: null },
    ],
  });
  state.cursor = 'walk' as never;
  expect(canvasSpriteSheetIds(state, undefined)).toEqual(['walk']);
  const plan = reconcileSpriteMirror({
    name: 'hero',
    progress: state,
    sheets: { walk: trimmedSheet() },
  });
  const byKey = Object.fromEntries(plan.cards.map((card) => [card.key, card]));
  expect(byKey['video:walk']).toMatchObject({
    type: 'video-source',
    assetPath: base + '_gen_videos/walk/anim.mp4',
    parent: 'ready',
    edgeKind: 'image-to-video',
  });
  expect(byKey['sequence:walk']).toMatchObject({
    type: 'sequence',
    assetPath: 'assets/sprites/hero/walk/spritesheet.png',
    parent: 'video:walk',
    edgeKind: 'sequence-source',
  });
  expect(byKey['animation:walk']).toMatchObject({
    parent: 'sequence:walk',
    edgeKind: 'sequence-animation',
  });
  expect(byKey['video:idle']).toBeUndefined();
});

test('dismissed keys stay out and their children relink', () => {
  const plan = reconcileSpriteMirror({
    name: 'hero',
    progress: progress('plan'),
    dismissed: ['ready', 'cutout'],
  });
  expect(plan.cards.map((card) => card.key)).toEqual(['cutout_ref']);
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  let id = 0;
  applySpriteMirror(
    doc,
    'sec',
    reconcileSpriteMirror({ name: 'hero', progress: progress('plan') }),
    () => 'n' + id++
  );
  const ready = doc.nodes.find((node) => node.mirror?.key === 'ready')!;
  expect(dismissSpriteMirrors(doc, [ready.id])).toBe(true);
  expect(doc.nodes.find((node) => node.id === 'sec')!.spriteGen!.dismissed).toEqual(['ready']);
  expect(dismissSpriteMirrors(doc, [ready.id])).toBe(false);
});

test('unknown schema_version mirrors only final sheets from sprite.json', () => {
  const plan = reconcileSpriteMirror({
    name: 'hero',
    progress: { schema_version: 9, state: 'whatever' },
    sprite: { meta: { relatedMultiPacks: ['walk/spritesheet.json', '../x/spritesheet.json'] } },
    sheets: { walk: trimmedSheet() },
  });
  expect(plan).toMatchObject({ status: 'unsupported', authoritative: false });
  expect(plan.stage.label).toBe('中间过程暂不支持此版本');
  expect(plan.cards.map((card) => card.key)).toEqual(['sequence:walk', 'animation:walk']);
  expect(plan.cards[0].parent).toBeUndefined();
});

test('apply lays out new cards, links edges, updates in place and keeps unlisted ones', () => {
  const doc = documentWithSource();
  const section = createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1)!;
  expect(section).toMatchObject({
    title: '精灵：hero',
    spriteGen: { name: 'hero', sourceId: 'src' },
  });
  expect(doc.nodes[0].sectionId).toBe('sec');
  let id = 0;
  const createId = () => 'n' + id++;
  const first = reconcileSpriteMirror({
    name: 'hero',
    progress: progress('viewpoint_select', {
      flags: { viewpoint_candidates: ['assets/image/vp_1.png'] },
    }),
  });
  expect(applySpriteMirror(doc, 'sec', first, createId)).toBe(true);
  const cutout = doc.nodes.find((node) => node.mirror?.key === 'cutout')!;
  const viewpoint = doc.nodes.find((node) => node.mirror?.key.startsWith('viewpoint:'))!;
  expect(cutout.x).toBeGreaterThan(300);
  // Tree layout: the candidate is one column right of the card it came from, same centre line.
  expect(viewpoint.x).toBeGreaterThan(cutout.x + cutout.width);
  expect(viewpoint.y + viewpoint.height / 2).toBe(cutout.y + cutout.height / 2);
  expect(doc.edges).toContainEqual(expect.objectContaining({ to: viewpoint.id, from: cutout.id }));
  const section2 = doc.nodes.find((node) => node.id === 'sec')!;
  expect(section2.y + section2.height).toBeGreaterThanOrEqual(viewpoint.y + viewpoint.height);
  expect(applySpriteMirror(doc, 'sec', first, createId)).toBe(false);
  // The viewpoint was chosen and candidates cleared: sync only adds, so the card and its edge stay
  // and 主参考图 now appears.
  const edges = doc.edges.map((edge) => edge.id);
  const second = reconcileSpriteMirror({ name: 'hero', progress: progress('plan') });
  expect(applySpriteMirror(doc, 'sec', second, createId)).toBe(true);
  expect(doc.nodes.some((node) => node.id === viewpoint.id)).toBe(true);
  expect(edges.every((edge) => doc.edges.some((item) => item.id === edge))).toBe(true);
  expect(doc.nodes.find((node) => node.mirror?.key === 'cutout')!.id).toBe(cutout.id);
  expect(doc.nodes.some((node) => node.mirror?.key === 'ready')).toBe(true);
});

test('edges are only added: a late intermediate never rewires, a removed edge stays removed', () => {
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  let id = 0;
  const createId = () => 'n' + id++;
  const state = progress('viewpoint_select', {
    flags: { viewpoint_candidates: ['assets/image/vp_1.png'] },
  });
  // cutout.png not readable yet: the candidate links to cutout_ref.
  applySpriteMirror(
    doc,
    'sec',
    reconcileSpriteMirror({
      name: 'hero',
      progress: state,
      missing: [base + '_gen_images/cutout.png'],
    }),
    createId
  );
  const byKey = (key: string) => doc.nodes.find((node) => node.mirror?.key === key)!;
  const viewpoint = byKey('viewpoint:assets/image/vp_1.png');
  const before = JSON.stringify(doc.edges);
  expect(doc.edges).toContainEqual(
    expect.objectContaining({ from: byKey('cutout_ref').id, to: viewpoint.id })
  );
  // cutout lands: it gets its own edge, the candidate's edge is left as it was.
  applySpriteMirror(doc, 'sec', reconcileSpriteMirror({ name: 'hero', progress: state }), createId);
  const added = doc.edges.filter((edge) => before.indexOf(edge.id) < 0);
  expect(added).toEqual([
    expect.objectContaining({ from: byKey('cutout_ref').id, to: byKey('cutout').id }),
  ]);
  expect(doc.edges.filter((edge) => edge.to === viewpoint.id)).toHaveLength(1);
  // The user deletes the candidate's edge: later syncs do not put it back.
  doc.edges = doc.edges.filter((edge) => edge.to !== viewpoint.id);
  applySpriteMirror(doc, 'sec', reconcileSpriteMirror({ name: 'hero', progress: state }), createId);
  expect(doc.edges.some((edge) => edge.to === viewpoint.id)).toBe(false);
  // 重新整理 rebuilds lines from the plan: the candidate links to cutout now.
  viewpoint.x += 900;
  applySpriteMirror(
    doc,
    'sec',
    reconcileSpriteMirror({ name: 'hero', progress: state }),
    createId,
    { tidy: true }
  );
  expect(doc.edges.filter((edge) => edge.to === viewpoint.id)).toEqual([
    expect.objectContaining({ from: byKey('cutout').id }),
  ]);
  const cutout = byKey('cutout');
  expect(viewpoint.x).toBeGreaterThan(cutout.x + cutout.width);
  expect(viewpoint.x).toBeLessThan(cutout.x + cutout.width + 200);
  const section = doc.nodes.find((node) => node.id === 'sec')!;
  expect(section.x + section.width).toBeLessThan(viewpoint.x + viewpoint.width + 100);
});

test('a parent sits midway between its first and last child even when one subtree is deep', () => {
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  let id = 0;
  const plan = reconcileSpriteMirror({
    name: 'hero',
    progress: progress('sheet_review', {
      flags: { viewpoint_candidates: ['assets/image/vp_1.png', 'assets/image/vp_2.png'] },
      anims: [
        { id: 'walk', video_ref: 'x' },
        { id: 'jump', video_ref: 'y' },
      ],
    }),
    readyFrom: 'assets/image/vp_2.png',
  });
  applySpriteMirror(doc, 'sec', plan, () => 'n' + id++);
  const at = (key: string) => doc.nodes.find((node) => node.mirror?.key === key)!;
  const middle = (node: { y: number; height: number }) => node.y + node.height / 2;
  const [cutout, first, second] = [
    at('cutout'),
    at('viewpoint:assets/image/vp_1.png'),
    at('viewpoint:assets/image/vp_2.png'),
  ];
  // 候选 2 carries the videos, yet 抠图's line runs exactly between the two candidates.
  expect(Math.abs(middle(cutout) - (middle(first) + middle(second)) / 2)).toBeLessThanOrEqual(1);
  const [walk, jump] = [at('video:walk'), at('video:jump')];
  expect(Math.abs(middle(second) - (middle(walk) + middle(jump)) / 2)).toBeLessThanOrEqual(1);
  // Subtrees never overlap: 候选 1 ends above the topmost video.
  expect(first.y + first.height).toBeLessThanOrEqual(Math.min(walk.y, second.y));
});

test('a sprite section grows left and up as well as right and down', () => {
  const doc = documentWithSource();
  const section = createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1)!;
  const source = doc.nodes.find((node) => node.id === 'src')!;
  const [right, bottom] = [section.x + section.width, section.y + section.height];
  source.x -= 100;
  source.y -= 50;
  expect(growSpriteSection(doc, 'sec')).toBe(true);
  expect(section.x).toBe(source.x - 28);
  expect(section.y).toBe(source.y - 68);
  expect(section.x + section.width).toBe(right);
  expect(section.y + section.height).toBe(bottom);
  expect(growSpriteSection(doc, 'sec')).toBe(false);
});

test('a growing sprite section pushes the cards and groups beside it out of the way', () => {
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  const section = doc.nodes.find((node) => node.id === 'sec')!;
  const right = section.x + section.width;
  const bottom = section.y + section.height;
  const card = (id: string, x: number, y: number, sectionId?: string) => ({
    id,
    type: 'image' as const,
    title: id,
    x,
    y,
    width: 100,
    height: 80,
    ...(sectionId ? { sectionId } : {}),
  });
  doc.nodes.push(
    // Right of the section, on its rows: pushed together, keeping their 40px spacing.
    card('beside', right + 40, section.y + 20),
    card('further', right + 180, section.y + 20),
    // Far below the section's rows: stays.
    card('away', right + 40, bottom + 400),
    // Another group and its member move as one.
    {
      id: 'other',
      type: 'section',
      title: '分组',
      x: right + 40,
      y: section.y + 150,
      width: 160,
      height: 120,
    },
    card('member', right + 60, section.y + 180, 'other'),
    // Below the section, under its columns: pushed down.
    card('under', section.x + 10, bottom + 20)
  );
  // The source (a member) moves past the bottom-right corner, so the section grows both ways.
  const member = doc.nodes.find((node) => node.id === 'member')!;
  member.mirror = {
    source: 'sprite-gen',
    name: 'other',
    key: 'ready',
    placed: { x: member.x - 7, y: member.y - 9 },
  };
  const source = doc.nodes.find((node) => node.id === 'src')!;
  expect(source.sectionId).toBe('sec');
  source.x = right + 200;
  source.y = bottom + 100;
  expect(growSpriteSection(doc, 'sec')).toBe(true);
  const at = (id: string) => doc.nodes.find((node) => node.id === id)!;
  const newRight = section.x + section.width;
  const newBottom = section.y + section.height;
  expect(at('beside').x).toBeGreaterThanOrEqual(newRight + 32);
  expect(at('further').x - at('beside').x).toBe(140);
  expect(at('member').x - at('other').x).toBe(20);
  expect(member.x - member.mirror!.placed!.x).toBe(7);
  expect(member.y - member.mirror!.placed!.y).toBe(9);
  expect(at('other').x).toBeGreaterThanOrEqual(newRight + 32);
  expect(at('under').y).toBeGreaterThanOrEqual(newBottom + 32);
  expect(at('away').x).toBe(right + 40);
});

test('tree layout fans siblings out downward and keeps cards the user moved', () => {
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  let id = 0;
  const createId = () => 'n' + id++;
  const plan = reconcileSpriteMirror({
    name: 'hero',
    progress: progress('viewpoint_select', {
      flags: { viewpoint_candidates: ['assets/image/vp_1.png', 'assets/image/vp_2.png'] },
    }),
  });
  applySpriteMirror(doc, 'sec', plan, createId);
  const key = (prefix: string) => doc.nodes.filter((node) => node.mirror?.key.startsWith(prefix));
  const [chain, ready] = [key('cutout_ref')[0], key('cutout')[0]];
  const source = doc.nodes.find((node) => node.id === 'src')!;
  // source → cutout_ref → cutout share one horizontal centre line, left to right.
  const middle = (node: { y: number; height: number }) => node.y + node.height / 2;
  expect(middle(chain)).toBe(middle(source));
  expect(middle(ready)).toBe(middle(source));
  expect(chain.x).toBeGreaterThan(source.x + source.width);
  const [first, second] = key('viewpoint:');
  expect(first.x).toBe(second.x);
  expect(first.x).toBeGreaterThan(ready.x + ready.width);
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  // The candidates fan out evenly above and below their parent's centre line.
  expect((first.y + second.y + second.height) / 2).toBe(middle(ready));
  // A moved card is left alone; a card still at its laid-out spot keeps following the layout.
  first.x += 500;
  const movedX = first.x;
  applySpriteMirror(doc, 'sec', plan, createId);
  expect(first.x).toBe(movedX);
  expect(second.x).toBe(first.mirror!.placed!.x);
});
test('trimmed sheet frames keep their offsets, durations and page count', () => {
  const parsed = canvasSpriteFrameSet(trimmedSheet(1))!;
  expect(parsed.image).toBe('spritesheet.png');
  expect(parsed.info).toMatchObject({ fps: 8, frameCount: 2, width: 64, height: 32, pages: 2 });
  expect(parsed.info.frames).toEqual([
    {
      index: 0,
      time: 0,
      x: 0,
      y: 0,
      width: 24,
      height: 32,
      sourceWidth: 40,
      sourceHeight: 40,
      offsetX: 8,
      offsetY: 4,
      duration: 100,
    },
    {
      index: 1,
      time: 0.1,
      x: 24,
      y: 0,
      width: 24,
      height: 32,
      sourceWidth: 40,
      sourceHeight: 40,
      offsetX: 6,
      offsetY: 4,
      duration: 150,
    },
  ]);
  // Canvas sequence export would drop the offsets, so it refuses trimmed frames.
  expect(() => sequenceExportManifest(parsed.info, 64, 32)).toThrow('裁边偏移');
});

test('untrimmed frames stay plain and invalid sheets are rejected', () => {
  const sheet = trimmedSheet();
  for (const entry of Object.values(sheet.frames)) {
    entry.spriteSourceSize = { x: 0, y: 0, w: 24, h: 32 };
    entry.sourceSize = { w: 24, h: 32 };
  }
  delete (sheet.animations[0] as { fps?: number }).fps;
  const parsed = canvasSpriteFrameSet(sheet)!;
  expect(parsed.info.frames[0].sourceWidth).toBeUndefined();
  expect(parsed.info.fps).toBe(8);
  expect(parsed.info.pages).toBeUndefined();
  expect(
    canvasSpriteFrameSet({ ...sheet, meta: { ...sheet.meta, image: '../x.png' } })
  ).toBeUndefined();
  const outside = trimmedSheet();
  outside.frames.walk_0002.frame.x = 60;
  expect(canvasSpriteFrameSet(outside)).toBeUndefined();
  expect(canvasSpriteFrameSet({ frames: {}, meta: sheet.meta })).toBeUndefined();
});

test('a full canvas rejects new mirror cards and stays unchanged', () => {
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  const plan = reconcileSpriteMirror({ name: 'hero', progress: progress('plan') });
  expect(plan.cards.length).toBeGreaterThan(0);
  while (doc.nodes.length < 400)
    doc.nodes.push({
      id: 'note-' + doc.nodes.length,
      type: 'note',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });
  const before = structuredClone(doc);
  expect(() => applySpriteMirror(doc, 'sec', plan, () => 'new')).toThrow('容量不足');
  expect(doc).toEqual(before);
});

test('line count alone does not block a sprite sync', () => {
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  const plan = reconcileSpriteMirror({ name: 'hero', progress: progress('plan') });
  for (let i = 0; i < 800; i++)
    doc.edges.push({ id: 'edge-' + i, from: 'src', to: 'sec', kind: 'image-variant' });
  expect(() => applySpriteMirror(doc, 'sec', plan, () => 'new-' + doc.nodes.length)).not.toThrow();
});

test('mirror lookup keys cannot mutate object prototypes', () => {
  const doc = documentWithSource();
  createSpriteSection(doc, 'src', 'hero', 'character', 'sec', 1);
  const plan = reconcileSpriteMirror({ name: 'hero', progress: progress('plan') });
  plan.cards = ['__proto__', 'constructor', 'toString'].map((key) => ({
    ...plan.cards[0],
    key,
    parent: 'source',
  }));
  const before = Object.getOwnPropertyNames(Object.prototype);
  let next = 0;
  expect(() => applySpriteMirror(doc, 'sec', plan, () => 'new-' + next++)).not.toThrow();
  expect(doc.nodes.filter((node) => node.mirror)).toHaveLength(3);
  expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(before);
});

test('combines atlas pages in animation order and reports missing pages', () => {
  const first = trimmedSheet(1);
  const second = trimmedSheet();
  second.meta.image = 'spritesheet-1.png';
  second.frames = { walk_0003: second.frames.walk_0001 } as typeof second.frames;
  second.animations[0].frames = ['walk_0003'];
  first.animations[0].frames = ['walk_0001', 'walk_0002'];
  const parsed = canvasSpriteFrameSet(first, { 'spritesheet-1.json': second })!;
  expect(parsed.info.frameCount).toBe(3);
  expect(parsed.info.frames.map((frame) => frame.atlasPath)).toEqual([
    'spritesheet.png',
    'spritesheet.png',
    'spritesheet-1.png',
  ]);
  expect(parsed.info.frames[2].time).toBe(0.25);
  expect(parsed.info.missingPages).toEqual([]);
  expect(
    canvasSpriteFrameSet(first, { 'spritesheet-1.json': undefined })!.info.missingPages
  ).toContain('spritesheet-1.json');
  expect(() => sequenceExportManifest(parsed.info, 64, 32)).toThrow();
});

function spritePollFixture(state: string | undefined, chatId?: string) {
  const html = getCanvasPageHtml({ hostScript: 'function createCanvasHost() {}' });
  const start = html.indexOf('function createCanvasPollReads(');
  const end = html.indexOf('  function refreshSpriteHeaders()', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const section = { id: 'section', type: 'section', spriteGen: { name: 'hero', chatId } };
  const notFound = Object.assign(new Error('File does not exist'), { status: 404 });
  const readProjectJson = jest.fn(async (path: string) => {
    if (path.endsWith('_progress.json') && state) return progress(state);
    if (path.endsWith('/sprite.json')) return {};
    throw notFound;
  });
  const prepareMedia = jest.fn(
    async (_path: string, _refresh: boolean, _timeoutMs: number): Promise<void> => {
      throw notFound;
    }
  );
  const document = { hidden: false, addEventListener: jest.fn() };
  const store = { readProjectJson, prepareMedia, mediaUrl: jest.fn((_path: string) => '') };
  const applyMirror = jest.fn(() => false);
  const fetchMedia = jest.fn<Promise<Response>, [string, { signal: AbortSignal }]>();
  const page = runInNewContext(html.slice(start, end) + '\n({ syncAllSprites, spriteNeedsPoll })', {
    document,
    window: { addEventListener: jest.fn() },
    documentState: { id: 'canvas', nodes: [section] },
    canvasWeb: true,
    canvasFeatureEnabled: () => true,
    host: {},
    store,
    canvasSpriteSheetIds,
    isCanvasSpriteName,
    reconcileSpriteMirror,
    applySpriteMirror: applyMirror,
    setError: (message: string) => {
      throw new Error(message);
    },
    render() {},
    media: {},
    missingMedia: new Set(),
    drag: false,
    canvasOpening: false,
    fetch: fetchMedia,
    AbortController,
    Date,
    setTimeout,
    clearTimeout,
  });
  return { page, section, prepareMedia, readProjectJson, document, store, applyMirror, fetchMedia };
}

test.each(['done', undefined])(
  'sprite poll stops when a completed or absent task has missing files (%s)',
  async (state) => {
    jest.useFakeTimers();
    try {
      const { page, section, prepareMedia, readProjectJson } = spritePollFixture(state);
      await page.syncAllSprites(false);
      expect(prepareMedia).toHaveBeenCalledTimes(state === 'done' ? 3 : 0);
      expect(page.spriteNeedsPoll(section)).toBe(false);
      await jest.advanceTimersByTimeAsync(120000);
      expect(prepareMedia).toHaveBeenCalledTimes(state === 'done' ? 3 : 0);
      expect(readProjectJson).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  }
);

test('a slow sprite file stays single-flight after 45 s and new reads pause when hidden', async () => {
  jest.useFakeTimers();
  try {
    const { page, prepareMedia, document } = spritePollFixture('preprocess', 'chat');
    let reject!: (error: Error) => void;
    prepareMedia.mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      })
    );
    const running = page.syncAllSprites(false);
    await jest.advanceTimersByTimeAsync(67000);
    expect(prepareMedia.mock.calls).toEqual([[base + '_gen_images/cutout_ref.png', false, 75000]]);
    document.hidden = true;
    reject(Object.assign(new Error('not found'), { status: 404 }));
    await running;
    await page.syncAllSprites(true);
    expect(prepareMedia).toHaveBeenCalledTimes(1);
    document.hidden = false;
    await page.syncAllSprites(false);
    expect(prepareMedia.mock.calls.map(([path]) => path)).toEqual([
      base + '_gen_images/cutout_ref.png',
      base + '_gen_images/cutout.png',
      base + '_gen_images/ready.png',
    ]);
  } finally {
    jest.useRealTimers();
  }
});

test('host sprite sync recovers previously missing JSON and media after polling stops', async () => {
  jest.useFakeTimers();
  try {
    const { page, section, store, applyMirror } = spritePollFixture('done');
    const missing = Object.assign(new Error('missing'), { status: 404 });
    store.readProjectJson.mockRejectedValueOnce(missing).mockRejectedValueOnce(missing);
    await page.syncAllSprites(false);
    expect(page.spriteNeedsPoll(section)).toBe(false);
    await page.syncAllSprites(true);
    expect(store.readProjectJson).toHaveBeenCalledTimes(4);
    expect(store.prepareMedia).toHaveBeenCalledTimes(3);
    expect(page.spriteNeedsPoll(section)).toBe(false);

    store.prepareMedia.mockResolvedValue(undefined);
    store.mediaUrl.mockImplementation((path) => 'blob:' + path);
    await page.syncAllSprites(true);
    expect(store.prepareMedia).toHaveBeenCalledTimes(6);
    expect(applyMirror).toHaveBeenLastCalledWith(
      expect.anything(),
      section.id,
      expect.objectContaining({
        cards: expect.arrayContaining([expect.objectContaining({ key: 'cutout' })]),
      }),
      expect.anything(),
      expect.anything()
    );
    expect(page.spriteNeedsPoll(section)).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

test('sprite media timeout allows a later poll to retry without overlapping', async () => {
  jest.useFakeTimers();
  try {
    const { page, prepareMedia } = spritePollFixture('preprocess', 'chat');
    prepareMedia.mockImplementationOnce(
      (_path, _refresh, timeoutMs) =>
        new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), timeoutMs))
    );
    const first = page.syncAllSprites(false);
    await jest.advanceTimersByTimeAsync(74999);
    expect(prepareMedia).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await first;
    const attempts = () =>
      prepareMedia.mock.calls.filter(([path]) => path.endsWith('cutout_ref.png'));
    expect(attempts()).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(15000);
    expect(attempts()).toHaveLength(2);
  } finally {
    jest.useRealTimers();
  }
});

test('a completed sprite retries a timed-out comparison until the selected viewpoint is matched', async () => {
  jest.useFakeTimers();
  try {
    const { page, section, store, fetchMedia, applyMirror } = spritePollFixture('done');
    const candidate = 'assets/image/view.png';
    store.readProjectJson.mockImplementation(async (path) =>
      path.endsWith('_progress.json')
        ? progress('done', { flags: { viewpoint_candidates: [candidate] } })
        : {}
    );
    store.prepareMedia.mockResolvedValue(undefined);
    store.mediaUrl.mockImplementation((path) => 'blob:' + path);
    fetchMedia.mockImplementationOnce(
      (_url, { signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('comparison timed out')), {
            once: true,
          });
        })
    );
    fetchMedia.mockImplementation(async () => new Response('same bytes'));
    const first = page.syncAllSprites(false);
    await jest.advanceTimersByTimeAsync(75000);
    await first;
    expect(page.spriteNeedsPoll(section)).toBe(true);
    expect(fetchMedia).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(15000);
    expect(page.spriteNeedsPoll(section)).toBe(false);
    expect(fetchMedia).toHaveBeenCalledTimes(3);
    expect(applyMirror).toHaveBeenLastCalledWith(
      expect.anything(),
      section.id,
      expect.objectContaining({
        cards: expect.arrayContaining([
          expect.objectContaining({
            key: 'viewpoint:' + candidate,
            assetPath: candidate,
            title: expect.stringContaining('主参考图'),
          }),
        ]),
      }),
      expect.anything(),
      expect.anything()
    );
  } finally {
    jest.useRealTimers();
  }
});
