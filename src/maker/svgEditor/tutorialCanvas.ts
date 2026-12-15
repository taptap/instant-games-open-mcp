import type { SvgCanvasFiles } from './files.js';
import type { SvgCanvasDocument, SvgCanvasItem } from './model.js';

export const TUTORIAL_CANVAS_TITLE = '教程画布';

/**
 * Placeholder SVG artboard IDs introduced in 0.0.44 when reference WebP bitmaps
 * were temporarily stripped from the built-in tutorial canvas.
 */
const BROKEN_044_PLACEHOLDER_NODE_IDS = new Set([
  '584054b2-9cb5-4023-83ce-929e7447a184',
  '4669c5cb-830a-43e8-9fe4-72ac0e249373',
  '4c888b60-6175-4f68-bd23-79d54aef78c7',
  '50e53330-742c-4268-9d37-e06980778387',
  '29cbd4ba-2f63-4465-9886-0623d1b86920',
  '5873857c-f601-423b-8320-abd16a08a6bc',
  'a51fd0fa-b024-4eb2-91ee-f804e6658652',
  '585b7712-2174-4a5c-8436-f404b3787e4d',
]);

/**
 * Copy edits introduced in 0.0.44 alongside the placeholder SVGs. Only items
 * still matching these exact strings are restored so user copy edits remain intact.
 */
const BROKEN_044_TEXT_OVERRIDES: Readonly<Record<string, string>> = {
  text_mx8lqgyg_itkjn: 'Image2.6 · 构图示意',
  text_mx8lrfum_vvzlg: 'Banana · 重绘示意',
  note_mx8n0vay_sqmim:
    '可以复制右侧的 Q 版矢量示意作为参考，也可以提供自己的角色图。\n参考【你的角色】的角色形象（描述形象），以【参考图】的贴纸画风与清晰平涂色块重新绘制一张完整全身Q版贴纸。角色自然站立，头、身体与鞋尖一致朝向画面右方，呈明显的45度四分之三角度。最关键：左右手各有且只有五根清晰可辨的手指，每手一根拇指加四根长指，轮廓可数清五指，不省略、不粘连、不多画。双臂自然垂于大腿两侧，两手完全露出袖口，指尖放松朝下；袖口略收短，手与裙摆、长发间留出空隙，避免远侧手被遮挡；手掌自然微转露出拇指，不刻意张开成扇形，不抬手，不握拳；不要照搬两张参考图的手势。画面为单张完整全身，不裁切，无文字、无道具，透明背景，带奶白贴纸边。',
  txt_mx8uyfhw_dxmaa: '选中右侧的表情头部画板 →\n在「验收」面板切换表情或预览眨眼。',
};

type TutorialCanvasResult = { canvas: SvgCanvasDocument; reused: boolean };
const pendingTutorials = new Map<string, Promise<TutorialCanvasResult>>();
const pendingRepairs = new Map<string, Promise<SvgCanvasDocument>>();

function isTutorialCanvas(canvas: SvgCanvasDocument): boolean {
  const items = canvas.items ?? [];
  return (
    items.some(
      (item) =>
        (item.type === 'frame' && item.id === 'frame_stage4_compose') ||
        (item.type === 'note' && item.id === 'note_stage4_compose_prompt')
    ) ||
    (items.some((item) => item.type === 'sandbox' && item.id === 'stage_visual_qa_template') &&
      items.some((item) => item.type === 'sandbox' && item.id === 'stage_humanoid_walk_review'))
  );
}

/**
 * Detect a tutorial canvas persisted by 0.0.44 that still contains placeholder
 * vector artboards instead of the 7 reference WebP images.
 */
export function isBroken044TutorialCanvas(canvas: SvgCanvasDocument): boolean {
  if (!isTutorialCanvas(canvas)) return false;
  if ((canvas.items ?? []).some((item) => item.type === 'image')) return false;
  return canvas.nodes.some((node) => BROKEN_044_PLACEHOLDER_NODE_IDS.has(node.id.toLowerCase()));
}

/**
 * In-place, idempotent repair for tutorial canvases created on 0.0.44.
 * Restores the 7 WebP reference images, removes the 8 placeholder SVGs, and
 * restores unmodified 0.0.44 copy while preserving user title, camera, and edits.
 */
export async function repairBrokenTutorialCanvasIfNeeded(
  store: SvgCanvasFiles,
  canvas: SvgCanvasDocument
): Promise<SvgCanvasDocument> {
  if (!isBroken044TutorialCanvas(canvas)) return canvas;
  const key = `${store.storageKey}::${canvas.id.toLowerCase()}`;
  const pending = pendingRepairs.get(key);
  if (pending) return pending;

  const repairing = (async () => {
    const { default: tutorialCanvasBundle } = await import('./tutorialCanvasBundle.json');
    const images = new Map<string, Buffer>();
    for (const [name, payload] of Object.entries(tutorialCanvasBundle.images)) {
      images.set(name, Buffer.from(payload.dataBase64, 'base64'));
    }

    const bundleItems = tutorialCanvasBundle.document.items as unknown as SvgCanvasItem[];
    const goodCopyById = new Map<string, SvgCanvasItem>();
    const imageInsertionsByAnchor = new Map<string, SvgCanvasItem[]>();
    const fallbackImages: SvgCanvasItem[] = [];
    let lastNonImageId: string | null = null;
    for (const item of bundleItems) {
      if (item.type === 'image') {
        const cloned = JSON.parse(JSON.stringify(item)) as SvgCanvasItem;
        if (lastNonImageId) {
          const bucket = imageInsertionsByAnchor.get(lastNonImageId) ?? [];
          bucket.push(cloned);
          imageInsertionsByAnchor.set(lastNonImageId, bucket);
        } else {
          fallbackImages.push(cloned);
        }
      } else {
        lastNonImageId = item.id;
        if (Object.prototype.hasOwnProperty.call(BROKEN_044_TEXT_OVERRIDES, item.id)) {
          goodCopyById.set(item.id, JSON.parse(JSON.stringify(item)) as SvgCanvasItem);
        }
      }
    }

    const { canvas: updated } = await store.patchCanvasInPlace(canvas.id, {
      shouldApply: isBroken044TutorialCanvas,
      images,
      patch: (current) => {
        const removedSvgNodeIds = current.nodes
          .filter((node) => BROKEN_044_PLACEHOLDER_NODE_IDS.has(node.id.toLowerCase()))
          .map((node) => node.id);
        const removedSet = new Set(removedSvgNodeIds.map((id) => id.toLowerCase()));
        const nextNodes = current.nodes.filter((node) => !removedSet.has(node.id.toLowerCase()));

        const insertedAnchors = new Set<string>();
        const nextItems: SvgCanvasItem[] = [...fallbackImages];
        for (const item of current.items ?? []) {
          const badText = BROKEN_044_TEXT_OVERRIDES[item.id];
          const goodCopy = goodCopyById.get(item.id);
          if (
            badText !== undefined &&
            goodCopy &&
            (item.type === 'text' || item.type === 'note') &&
            item.text === badText &&
            goodCopy.type === item.type
          ) {
            nextItems.push({
              ...item,
              text: goodCopy.text,
              x: goodCopy.x,
              width: goodCopy.width,
            });
          } else {
            nextItems.push(item);
          }

          const anchoredImages = imageInsertionsByAnchor.get(item.id);
          if (anchoredImages) {
            nextItems.push(...anchoredImages);
            insertedAnchors.add(item.id);
          }
        }
        // Append any reference images whose anchor item was deleted by the user.
        for (const [anchorId, anchoredImages] of imageInsertionsByAnchor) {
          if (!insertedAnchors.has(anchorId)) {
            nextItems.push(...anchoredImages);
          }
        }

        return {
          nodes: nextNodes,
          items: nextItems,
          removedSvgNodeIds,
        };
      },
    });
    return updated;
  })();

  pendingRepairs.set(key, repairing);
  try {
    return await repairing;
  } finally {
    pendingRepairs.delete(key);
  }
}

export async function openOrRestoreTutorialCanvas(
  store: SvgCanvasFiles
): Promise<TutorialCanvasResult> {
  const key = store.storageKey;
  const pending = pendingTutorials.get(key);
  if (pending) return { canvas: (await pending).canvas, reused: true };

  const opening = (async () => {
    for (const summary of await store.list()) {
      const canvas = await store.get(summary.id);
      if (isTutorialCanvas(canvas)) {
        const repaired = await repairBrokenTutorialCanvasIfNeeded(store, canvas);
        return { canvas: repaired, reused: true };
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
