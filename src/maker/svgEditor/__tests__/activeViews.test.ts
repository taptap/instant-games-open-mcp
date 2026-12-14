import { SvgActiveViews } from '../activeViews.js';

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
const c = '33333333-3333-4333-8333-333333333333';
const id = '44444444-4444-4444-8444-444444444444';

function view(viewId: string, canvasId: string, focused: boolean, sequence = 1) {
  return { viewId, canvasId, visible: true, focused, sequence, selectedNodeIds: [id] };
}

test('only recent visible views can identify the current canvas, preferring focus', () => {
  const views = new SvgActiveViews();
  views.publish('project-a', view(a, a, false), 100);
  expect(views.resolve('project-a', 200)).toMatchObject({ status: 'active', canvasId: a });
  views.publish('project-a', view(b, b, false), 300);
  expect(views.resolve('project-a', 350)).toMatchObject({ status: 'ambiguous' });
  views.publish('project-a', view(b, b, true, 2), 400);
  expect(views.resolve('project-a', 450)).toMatchObject({
    status: 'active',
    canvasId: b,
    selectedNodeIds: [id],
  });
  views.publish('project-b', view(c, c, true), 500);
  expect(views.resolve('project-a', 550)).toMatchObject({ status: 'scope-conflict' });
  expect(views.resolve('project-a', 16_000)).toEqual({ status: 'none', candidates: [] });
});

test('a hide wins over a late heartbeat and different selections on the same board remain ambiguous', () => {
  const views = new SvgActiveViews();
  views.publish('scope', view(a, a, false), 100);
  views.publish('scope', { ...view(b, a, false), selectedNodeIds: [b] }, 110);
  expect(views.resolve('scope', 120)).toMatchObject({
    status: 'active',
    canvasId: a,
    selectedNodeIds: [],
    selectionAmbiguous: true,
  });
  views.publish('scope', { ...view(b, a, false, 3), visible: false }, 130);
  views.publish('scope', view(b, b, true, 2), 140);
  expect(views.resolve('scope', 150)).toMatchObject({ canvasId: a, selectedNodeIds: [id] });
});
