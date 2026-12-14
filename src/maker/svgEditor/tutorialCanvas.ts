import type { SvgCanvasFiles } from './files.js';
import type { SvgCanvasDocument } from './model.js';

export const TUTORIAL_CANVAS_TITLE = '教程画布';

type TutorialCanvasResult = { canvas: SvgCanvasDocument; reused: boolean };
const pendingTutorials = new Map<string, Promise<TutorialCanvasResult>>();

export async function openOrRestoreTutorialCanvas(
  store: SvgCanvasFiles
): Promise<TutorialCanvasResult> {
  const key = store.storageKey;
  const pending = pendingTutorials.get(key);
  if (pending) return { canvas: (await pending).canvas, reused: true };

  const opening = (async () => {
    for (const summary of await store.list()) {
      const canvas = await store.get(summary.id);
      const items = canvas.items ?? [];
      if (
        items.some(
          (item) =>
            (item.type === 'frame' && item.id === 'frame_stage4_compose') ||
            (item.type === 'note' && item.id === 'note_stage4_compose_prompt')
        ) ||
        (items.some((item) => item.type === 'sandbox' && item.id === 'stage_visual_qa_template') &&
          items.some((item) => item.type === 'sandbox' && item.id === 'stage_humanoid_walk_review'))
      ) {
        return { canvas, reused: true };
      }
    }
    const { default: tutorialCanvasBundle } = await import('./tutorialCanvasBundle.json');
    const canvas = await store.importCanvasBundle({
      ...tutorialCanvasBundle,
      title: TUTORIAL_CANVAS_TITLE,
    });
    return { canvas, reused: false };
  })();
  pendingTutorials.set(key, opening);
  try {
    return await opening;
  } finally {
    pendingTutorials.delete(key);
  }
}
