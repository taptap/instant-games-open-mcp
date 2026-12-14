// A stage lays out at desktop size before its rendered view is fitted into the card.
export const STAGE_PREVIEW_VIEWPORT = { width: 1280, height: 900 } as const;
export const STAGE_COVER_RENDER_VERSION = 1;

const MAX_STAGE_PREVIEW_EDGE = 2048;

export function expandStagePreviewViewport(
  viewport: { width: number; height: number },
  documentSize?: { width: number; height: number }
) {
  const expand = (current: number, measured?: number) =>
    typeof measured === 'number' && Number.isFinite(measured)
      ? Math.max(current, Math.min(MAX_STAGE_PREVIEW_EDGE, Math.ceil(measured)))
      : current;
  return {
    width: expand(viewport.width, documentSize?.width),
    height: expand(viewport.height, documentSize?.height),
  };
}

export function fitStagePreview(
  bounds: { width: number; height: number },
  viewport: { width: number; height: number }
) {
  const scale = Math.min(bounds.width / viewport.width, bounds.height / viewport.height);
  return {
    scale,
    left: (bounds.width - viewport.width * scale) / 2,
    top: (bounds.height - viewport.height * scale) / 2,
  };
}
