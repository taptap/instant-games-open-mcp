export const KIND_LABELS: Record<string, string> = {
  static: '静态',
  layered: '分层',
  interactive: '可动',
  assembly: '组合',
};

export const canvas = document.querySelector<HTMLElement>('#svg-canvas')!;

export const world = canvas.querySelector<HTMLElement>('#canvas-world')!;

export const guidesLayer = canvas.querySelector<SVGSVGElement>('#guides-layer')!;

export const marqueeBox = canvas.querySelector<HTMLElement>('#marquee-box')!;

export const emptyState = canvas.querySelector<HTMLElement>('#empty-state')!;

export const canvasMenuTrigger = canvas.querySelector<HTMLButtonElement>('#canvas-menu-trigger')!;

export const copyCanvasIdBtn = canvas.querySelector<HTMLButtonElement>('#copy-canvas-id')!;

export const canvasTitleText = canvas.querySelector<HTMLElement>('#canvas-title-text')!;

export const canvasMenu = canvas.querySelector<HTMLElement>('#canvas-menu')!;

export const canvasMenuList = canvas.querySelector<HTMLElement>('#canvas-menu-list')!;

export const newCanvasBtn = canvas.querySelector<HTMLButtonElement>('#new-canvas-btn')!;

export const openTutorialCanvasBtn = canvas.querySelector<HTMLButtonElement>(
  '#open-tutorial-canvas-btn'
)!;

export const emptyTutorialCanvasBtn = canvas.querySelector<HTMLButtonElement>(
  '#empty-tutorial-canvas-btn'
)!;

export const exportCanvasBundleBtn = canvas.querySelector<HTMLButtonElement>(
  '#export-canvas-bundle-btn'
)!;

export const importCanvasBundleBtn = canvas.querySelector<HTMLButtonElement>(
  '#import-canvas-bundle-btn'
)!;

export const openSdkGuideBtn = canvas.querySelector<HTMLButtonElement>('#open-sdk-guide-btn')!;

export const menuSdkGuideBtn = canvas.querySelector<HTMLButtonElement>('#menu-sdk-guide-btn')!;

export const undoBtn = canvas.querySelector<HTMLButtonElement>('#undo-btn')!;

export const redoBtn = canvas.querySelector<HTMLButtonElement>('#redo-btn')!;

export const searchJumpBtn = canvas.querySelector<HTMLButtonElement>('#search-jump-btn')!;

export const storageFootnote = canvas.querySelector<HTMLElement>('#storage-footnote')!;

export const saveStatus = canvas.querySelector<HTMLElement>('#save-status')!;

export const toast = canvas.querySelector<HTMLElement>('#toast')!;

export const assemblyEditBanner = canvas.querySelector<HTMLElement>('#assembly-edit-banner')!;

export const assemblyEditLabel = canvas.querySelector<HTMLElement>('#assembly-edit-label')!;

export const assemblyEditDoneBtn = canvas.querySelector<HTMLButtonElement>('#assembly-edit-done')!;

export const dockSnapPreview = canvas.querySelector<HTMLElement>('#dock-snap-preview')!;

export const toolsDock = canvas.querySelector<HTMLElement>('#tools-dock')!;

export const dockGrip = canvas.querySelector<HTMLButtonElement>('#dock-grip')!;

export const toolIndicator = canvas.querySelector<HTMLElement>('#tool-indicator')!;

export const tools = Array.from(canvas.querySelectorAll<HTMLButtonElement>('button[data-tool]'));

export const addSvgBtn = canvas.querySelector<HTMLButtonElement>('#add-svg-btn')!;

export const importSvgBtn = canvas.querySelector<HTMLButtonElement>('#import-svg-btn')!;

export const composeSvgBtn = canvas.querySelector<HTMLButtonElement>('#compose-svg-btn')!;

export const addSandboxBtn = canvas.querySelector<HTMLButtonElement>('#add-sandbox-btn')!;

export const emptyNewSvgBtn = canvas.querySelector<HTMLButtonElement>('#empty-new-svg')!;

export const emptyImportSvgBtn = canvas.querySelector<HTMLButtonElement>('#empty-import-svg')!;

export const emptyImportBundleBtn = canvas.querySelector<HTMLButtonElement>(
  '#empty-import-bundle-btn'
)!;

export const emptySdkGuideBtn = canvas.querySelector<HTMLButtonElement>('#empty-sdk-guide-btn')!;

export const canvasBundleInput = canvas.querySelector<HTMLInputElement>('#canvas-bundle-input')!;

export const confirmBackdrop = canvas.querySelector<HTMLElement>('#confirm-backdrop')!;

export const confirmTitle = canvas.querySelector<HTMLElement>('#confirm-title')!;

export const confirmMessage = canvas.querySelector<HTMLElement>('#confirm-message')!;

export const confirmCloseBtn = canvas.querySelector<HTMLButtonElement>('#confirm-close-btn')!;

export const confirmCancelBtn = canvas.querySelector<HTMLButtonElement>('#confirm-cancel-btn')!;

export const confirmOkBtn = canvas.querySelector<HTMLButtonElement>('#confirm-ok-btn')!;

export const specDocBackdrop = canvas.querySelector<HTMLElement>('#spec-doc-backdrop')!;

export const specDocTabs = canvas.querySelector<HTMLElement>('#spec-doc-tabs')!;

export const specDocDesc = canvas.querySelector<HTMLElement>('#spec-doc-desc')!;

export const specDocCode = canvas.querySelector<HTMLTextAreaElement>('#spec-doc-code')!;

export const specDocReader = canvas.querySelector<HTMLElement>('#spec-doc-reader')!;

export const specDocPath = canvas.querySelector<HTMLElement>('#spec-doc-path')!;

export const specDocCloseBtn = canvas.querySelector<HTMLButtonElement>('#spec-doc-close-btn')!;

export const specDocCopyBtn = canvas.querySelector<HTMLButtonElement>('#spec-doc-copy-btn')!;

export const specDocDownloadBtn =
  canvas.querySelector<HTMLButtonElement>('#spec-doc-download-btn')!;

export const stageModalBackdrop = canvas.querySelector<HTMLElement>('#stage-modal-backdrop')!;

export const stageWindow = canvas.querySelector<HTMLElement>('#stage-modal')!;

export const minimapToggleBtn = canvas.querySelector<HTMLButtonElement>('#minimap-toggle-btn')!;

export const shortcutsBtn = canvas.querySelector<HTMLButtonElement>('#shortcuts-btn')!;

export const zoomIn = canvas.querySelector<HTMLButtonElement>('#zoom-in')!;

export const zoomOut = canvas.querySelector<HTMLButtonElement>('#zoom-out')!;

export const zoomValue = canvas.querySelector<HTMLOutputElement>('#zoom-value')!;

export const resetViewBtn = canvas.querySelector<HTMLButtonElement>('#reset-view')!;

export const inspectorToggle = canvas.querySelector<HTMLButtonElement>('#toggle-inspector')!;

export const inspectorPanel = canvas.querySelector<HTMLElement>('#inspector-panel')!;

export const inspectorTabs = Array.from(
  canvas.querySelectorAll<HTMLButtonElement>('.inspector-tab[data-tab]')
);

export const inspectorBody = canvas.querySelector<HTMLElement>('#inspector-body')!;

export const selectionBar = canvas.querySelector<HTMLElement>('#selection-bar')!;

export const selectionBarDynamic = canvas.querySelector<HTMLElement>('#selection-bar-dynamic')!;

export const selectionBarSingle = canvas.querySelector<HTMLElement>('#selection-bar-single')!;

export const editAssemblyBtn = canvas.querySelector<HTMLButtonElement>('#edit-assembly-btn')!;

export const inspectArtboardBtn = canvas.querySelector<HTMLButtonElement>('#inspect-artboard-btn')!;

export const duplicateArtboardBtn =
  canvas.querySelector<HTMLButtonElement>('#duplicate-artboard-btn')!;

export const deliverSvgBtn = canvas.querySelector<HTMLButtonElement>('#deliver-svg-btn')!;

export const downloadSvgBtn = canvas.querySelector<HTMLButtonElement>('#download-svg-btn')!;

export const lockArtboardBtn = canvas.querySelector<HTMLButtonElement>('#lock-artboard-btn')!;

export const deleteArtboardBtn = canvas.querySelector<HTMLButtonElement>('#delete-artboard-btn')!;

export const toolOptionsBar = canvas.querySelector<HTMLElement>('#tool-options-bar')!;

export const importPanel = canvas.querySelector<HTMLElement>('#import-panel')!;

export const closeImportPanelBtn = canvas.querySelector<HTMLButtonElement>('#close-import-panel')!;

export const refreshProjectSvgsBtn =
  canvas.querySelector<HTMLButtonElement>('#refresh-project-svgs')!;

export const projectSvgSection = canvas.querySelector<HTMLElement>('#project-svg-section')!;

export const projectSvgFilter = canvas.querySelector<HTMLInputElement>('#project-svg-filter')!;

export const projectSvgList = canvas.querySelector<HTMLElement>('#project-svg-list')!;

export const pickLocalSvgBtn = canvas.querySelector<HTMLButtonElement>('#pick-local-svg')!;

export const localSvgInput = canvas.querySelector<HTMLInputElement>('#local-svg-input')!;

export const deliverPanel = canvas.querySelector<HTMLElement>('#deliver-panel')!;

export const closeDeliverPanelBtn =
  canvas.querySelector<HTMLButtonElement>('#close-deliver-panel')!;

export const deliverPathInput = canvas.querySelector<HTMLInputElement>('#deliver-path-input')!;

export const confirmDeliverBtn = canvas.querySelector<HTMLButtonElement>('#confirm-deliver-btn')!;

export const composePanel = canvas.querySelector<HTMLElement>('#compose-panel')!;

export const closeComposePanelBtn =
  canvas.querySelector<HTMLButtonElement>('#close-compose-panel')!;

export const composePreviewCanvas = canvas.querySelector<HTMLElement>('#compose-preview-canvas')!;

export const composeTitleInput = canvas.querySelector<HTMLInputElement>('#compose-title-input')!;

export const composeWidthInput = canvas.querySelector<HTMLInputElement>('#compose-width-input')!;

export const composeHeightInput = canvas.querySelector<HTMLInputElement>('#compose-height-input')!;

export const composePartsList = canvas.querySelector<HTMLElement>('#compose-parts-list')!;

export const composeHint = canvas.querySelector<HTMLElement>('#compose-hint')!;

export const confirmComposeBtn = canvas.querySelector<HTMLButtonElement>('#confirm-compose-btn')!;

export const shortcutsPanel = canvas.querySelector<HTMLElement>('#shortcuts-panel')!;

export const closeShortcutsPanelBtn =
  canvas.querySelector<HTMLButtonElement>('#close-shortcuts-panel')!;

export const contextMenuEl = canvas.querySelector<HTMLElement>('#context-menu')!;

export const tooltipEl = canvas.querySelector<HTMLElement>('#canvas-tooltip')!;

export const globalMotionBtn = canvas.querySelector<HTMLButtonElement>('#global-motion-btn')!;

const UI_ICON_PATHS: Record<string, string> = {
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.4 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.6 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
  pause:
    '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
  flip: '<path d="M8 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h3M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3M12 20v2M12 14v2M12 8v2M12 2v2"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2m-9 0 1 14a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2l1-14"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  folder:
    '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  ungroup:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><path d="M14 5h5v5M10 19H5v-5"/>',
  shape: '<path d="M12 3 20 8.5v7L12 21 4 15.5v-7L12 3Z"/>',
  pivot: '<circle cx="12" cy="12" r="3.5"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
  replay: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};

export function makeSvgIcon(name: keyof typeof UI_ICON_PATHS): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = UI_ICON_PATHS[name] || '';
  return svg;
}
