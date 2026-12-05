export function renderImageCard(box: HTMLElement, url: string, name: string) {
  if (box.dataset.imageUrl === url) return;
  box.dataset.imageUrl = url;
  const load = (retry = false) => {
    const img = document.createElement('img');
    img.className = 'item-image-el';
    img.draggable = false;
    img.alt = name;
    img.hidden = true;
    const status = document.createElement('div');
    status.className = 'image-card-status';
    status.role = 'status';
    status.dataset.loading = 'true';
    status.textContent = '加载参考图…';
    box.replaceChildren(img, status);
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (img.parentElement !== box) return;
      if (ok) {
        img.hidden = false;
        status.remove();
        return;
      }
      img.remove();
      delete status.dataset.loading;
      status.textContent = '参考图加载失败';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip-btn';
      button.textContent = '重试加载';
      button.addEventListener('click', () => load(true));
      status.append(button);
    };
    const timer = window.setTimeout(() => finish(false), 15_000);
    img.addEventListener('load', () => finish(true), { once: true });
    img.addEventListener('error', () => finish(false), { once: true });
    const src = new URL(url, window.location.href);
    if (retry) src.searchParams.set('retry', String(Date.now()));
    img.src = src.href;
  };
  load();
}
