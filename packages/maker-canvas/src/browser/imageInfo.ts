import type { CanvasNode } from '../contracts.js';
import { imageSizeLabel } from '../features/imageInfo.js';
import { imageRatioInfo } from '../features/imageSizing.js';

export function renderImageInfo(
  card: HTMLElement,
  target?: string,
  node?: CanvasNode,
  onSize?: () => void
): void {
  const image = card.querySelector('img');
  // A loading placeholder or an unreadable file is not the image: keep the stored size.
  if (!image || image.dataset?.mediaPlaceholder || image.dataset?.mediaFailed) return;
  const label = document.createElement('small');
  label.className = 'image-size-info';
  const assetPath = node?.assetPath;
  const update = () => {
    if (image.dataset?.mediaFailed || image.complete === false) return;
    label.textContent = imageSizeLabel(image.naturalWidth, image.naturalHeight, target);
    if (image.naturalWidth && image.naturalHeight) {
      const info = { width: image.naturalWidth, height: image.naturalHeight };
      const ratio = imageRatioInfo(info);
      if (node && node.assetPath === assetPath) {
        // Keep the stored object (and its thumbhash) while the size is unchanged; every render
        // re-runs this on load, and a new object would drop data written from the same pixels.
        if (node.imageInfo?.width !== info.width || node.imageInfo?.height !== info.height)
          node.imageInfo = info;
        onSize?.();
      }
      label.textContent +=
        ' · ' +
        (ratio.common || ratio.ratio) +
        (ratio.warning ? ' · 非常见比例，可能影响结果' : '');
    }
    label.title = label.textContent + (target ? '；请求：' + target : '');
    if (node && (node.width < 180 || node.height < 160)) {
      image.title = label.title;
      label.hidden = true;
      return;
    }
    label.hidden = !label.textContent;
  };
  image.addEventListener('load', update, { once: true });
  update();
  card.append(label);
}
