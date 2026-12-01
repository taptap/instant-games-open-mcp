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
  if (!image || image.dataset?.mediaFailed) return;
  const label = document.createElement('small');
  label.className = 'image-size-info';
  const assetPath = node?.assetPath;
  const showSize = (width: number, height: number) => {
    label.textContent = imageSizeLabel(width, height, target);
    if (width && height) {
      const ratio = imageRatioInfo({ width, height });
      label.textContent +=
        ' · ' +
        (ratio.common || ratio.ratio) +
        (ratio.warning ? ' · 非常见比例，可能影响结果' : '');
    }
    label.title = label.textContent + (target ? '；请求：' + target : '');
    const tooSmall = node && (node.width < 180 || node.height < 160);
    if (tooSmall) image.title = label.title;
    label.hidden = !label.textContent || Boolean(tooSmall);
  };

  // The media queue redraws cards while other images arrive. Keep the known size visible
  // while the replacement element loads, without treating placeholder pixels as image metadata.
  showSize(node?.imageInfo?.width ?? 0, node?.imageInfo?.height ?? 0);
  if (!image.dataset?.mediaPlaceholder) {
    const update = () => {
      if (image.dataset?.mediaFailed || image.complete === false) return;
      const { naturalWidth: width, naturalHeight: height } = image;
      if (width && height && node && node.assetPath === assetPath) {
        if (node.imageInfo?.width !== width || node.imageInfo?.height !== height)
          node.imageInfo = { width, height };
        onSize?.();
      }
      showSize(width, height);
    };
    image.addEventListener('load', update, { once: true });
    image.addEventListener('error', () => showSize(0, 0), { once: true });
    update();
  }
  card.append(label);
}
