import { createCardFeedback, type CardFeedback } from './cardFeedback.js';

export function canvasImageUrl(apiBase: string, canvasId: string, imagePath: string) {
  return (
    apiBase +
    '/canvases/' +
    encodeURIComponent(canvasId) +
    '/images/' +
    encodeURIComponent(imagePath)
  );
}

const imageFeedback = new WeakMap<HTMLElement, { feedback: CardFeedback; corner: HTMLElement }>();

export function disposeImageCard(box: HTMLElement) {
  const visual = imageFeedback.get(box);
  visual?.feedback.dispose();
  visual?.corner.remove();
  imageFeedback.delete(box);
  delete box.dataset.imageUrl;
}

/** Wait until the browser can paint the image, including cold-cache decoding. */
export async function decodeCardImage(img: HTMLImageElement, url: string, timeoutMs = 15_000) {
  img.src = url;
  let timer: number | undefined;
  try {
    await Promise.race([
      img.decode(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Image decode timed out')), timeoutMs);
      }),
    ]);
    return img.naturalWidth > 0;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export function renderImageCard(
  box: HTMLElement,
  url: string,
  name: string,
  replace: (file: File) => Promise<boolean>,
  onImageMounted?: (img: HTMLImageElement) => void
) {
  if (box.dataset.imageUrl === url) {
    const existing = box.querySelector<HTMLImageElement>('.item-image-el');
    if (existing) {
      if (existing.alt !== name) existing.alt = name;
      onImageMounted?.(existing);
    }
    return;
  }
  box.dataset.imageUrl = url;
  let visual = imageFeedback.get(box);
  if (!visual) {
    const corner = document.createElement('div');
    corner.className = 'card-feedback-corner';
    box.append(corner);
    visual = { feedback: createCardFeedback(box), corner };
    imageFeedback.set(box, visual);
  }
  const { feedback, corner } = visual;
  const display = (feedbackState: Parameters<CardFeedback['show']>[0]) => {
    const hasPicture = Boolean(box.querySelector('.item-image-el'));
    feedback.show(feedbackState, hasPicture ? corner : undefined);
  };
  let attempt = 0;
  const current = () => box.isConnected && box.dataset.imageUrl === url;
  const choose = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file || !current()) return;
      display({ label: '上传图片', tone: 'active' });
      if (!(await replace(file)) && current()) fail('图片上传失败');
    });
    input.click();
  };
  function fail(label: string) {
    display({
      label,
      tone: 'error',
      action: { label: '重试', run: () => void load(true) },
      secondaryAction: { label: '重选图片', run: choose },
    });
  }
  async function load(retry = false) {
    const id = ++attempt;
    const img = document.createElement('img');
    img.className = 'item-image-el image-reveal';
    img.draggable = false;
    img.alt = name;
    img.decoding = 'async';
    const src = new URL(url, window.location.href);
    if (retry) src.searchParams.set('retry', String(Date.now()));
    display({ label: '加载图片', tone: 'active' });
    const ok = await decodeCardImage(img, src.href);
    if (!current() || attempt !== id) return;
    if (!ok) {
      fail('图片加载失败');
      return;
    }
    onImageMounted?.(img);
    box.querySelector('.item-image-el')?.remove();
    box.prepend(img);
    feedback.show();
  }
  void load();
}
