import { createCanvasAudioJobsUi } from './audioJobsUi.js';
import { applyAudioPagePatch } from './audioUi.js';
import {
  readCutProgress,
  uiSplitArrivals,
  uiSplitGridRank,
  uiSplitVacancy,
} from './uiSplitView.js';
import {
  createUiSplitStudio,
  uiSplitRedoPrompt,
  uiSplitStudioCss,
  uiSplitSteps,
  updateUiSplitStepper,
} from './uiSplitStudio.js';
import { installWebToolbarDrag, installWebToolbarIndicator } from './webToolbar.js';
import { createCanvasReferenceImages } from './referenceImages.js';
import { canvasMediaSources, refreshCanvasMedia } from './mediaVersions.js';
import { createCanvasUiSplitController } from './uiSplit.js';
import { createCanvasPollReads } from './pollReads.js';
import {
  CANVAS_FEATURE_PLATFORMS,
  canvasCapabilityReason,
  canvasFeatureEnabled,
} from './capabilities.js';
import {
  canvasSupportsPlatform,
  validateCanvasPlatforms,
  type CanvasPlatform,
} from '../contracts/platform.js';
import { installCanvasPolyfills } from './polyfills.js';
import { nextCanvasExportCode } from './exportNaming.js';
import { downloadCanvasResourceWithHost } from './resourceDownload.js';
import {
  uiDataHash,
  uiBundleManifestWithValidation,
  resourceBundleEntriesFromReader,
  createResourceBundleZipWithHost,
} from './resourceBundle.js';
import { detectUiCutoutColorFromReader } from './uiCutout.js';
import {
  prepareCanvasImportedNodeFromMedia,
  validateImportedFrameSet,
  importedCanvasMediaPatch,
} from './automationAssets.js';
import { canvasEditorLayout, restoreCanvasEditorDraft } from './editorLifecycle.js';
import { canvasImageTool } from '../features/imageModels.js';
import { createCanvasResourceExportWithHost } from './resourceExport.js';
import { createImageAssetsUiWithHost } from './imageAssetsUi.js';
import { winterSource } from './winter/index.js';
import { createWinterPreference } from './winter/preference.js';
import { createCanvasGenerationUiWithHost } from './generationUi.js';
import { createUiRecognitionUiWithHost } from './uiRecognitionUi.js';
import { createCanvasModelUiWithHost } from './model3dUi.js';
import { createSequenceUiControllerWithMedia } from './sequenceUi.js';
import { createSequenceExportFromReader } from './sequenceExport.js';
import { validateImageAssetsInfoStructure } from '../features/imageAssets.js';
import { imageAssetsBindingPlanStructure } from '../features/imageAssets.js';
import { applyImageAssetsToDocument } from '../features/imageAssets.js';
import { validateBboxImageStructure } from '../features/uiBbox.js';
import {
  parseUiSceneType,
  parseUiScreenName,
  validateUiBboxStructure,
} from '../features/uiBbox.js';
import { validateUiRecognitionStructure } from '../features/uiRecognition.js';
import { validateUiAtlasPlanStructure } from '../features/uiAssetBindings.js';
import { collectImageAssetEntriesFromReader } from './imageAssets.js';
import { nodesInMarquee } from '../core/edit.js';
import { dismissUiSplitMembers, removeNodes, selectionDeletionIds } from '../core/edit.js';
import { saveAcknowledgement } from '../core/edit.js';
import { canvasStructureKey, createCanvasSaveScheduler } from './saveSchedule.js';
import { canvasFlowDuration } from './workTiming.js';
import { formatCanvasWorkDuration } from './workTiming.js';
import { renderCanvasWorkTiming } from './workTiming.js';
import { CANVAS_THEME_STYLES } from './themeStyles.js';
import { CANVAS_WEB_STYLES } from './webStyles.js';
import { canvasWireGeometry } from '../core/wirePath.js';
import { canvasWirePath } from '../core/wirePath.js';
import { canvasWebBox, canvasWebCurve, canvasWebWire, createCanvasWireUi } from './wireUi.js';
import {
  canvasWebFitArea,
  canvasWebPlacePopover,
  canvasComposerKey,
  canvasWebIconAction,
  canvasWebSlot,
  installCanvasWebTooltips,
  installCanvasWebSelects,
  installCanvasWebMentions,
  createCanvasWebChrome,
  decorateCanvasWebCards,
  canvasWebPlayIcon,
  canvasWebFileLabel,
  canvasWebSyncVideoPlay,
  canvasWebVideoBar,
  canvasWebSendOnEnter,
  openCanvasWebSlotChooser,
} from './webChrome.js';
import { canvasCropRatioRect, canvasTransformedImage } from './webImageTools.js';
import { canvasCachedImage, canvasWhenImageReady } from './mediaReuse.js';
import { CANVAS_WIRE_STYLES } from './wireUi.js';
import { drawUiRecognition } from './uiRecognitionUi.js';
import { IMAGE_FEATURES } from '../features/imageFeatures.js';
import { imageFeatures } from '../features/imageFeatures.js';
import { hasImageFeature } from '../features/imageFeatures.js';
import { imageAllowsOutpaint } from '../features/imageFeatures.js';
import { resetImageFeatureCopy } from '../features/imageFeatures.js';
import { openUiBboxPreview } from './uiBboxPreview.js';
import { UI_CUT_TYPES } from '../contracts.js';
import { validateBboxRect } from '../features/uiBbox.js';
import { validateCutElements } from '../features/uiBbox.js';
import { validateBboxTexts } from '../features/uiBbox.js';
import { scaleCutElements } from '../features/uiBbox.js';
import { UI_ELEMENT_CATEGORIES } from '../contracts.js';
import { bboxRecognitionElements } from '../features/uiRecognition.js';
import { validateUiElements } from '../features/uiRecognition.js';
import { selectedUiRecognition } from '../features/uiRecognition.js';
import { uiRecognitionSceneError } from '../features/uiRecognition.js';
import { uiRecognitionSource } from '../features/uiRecognition.js';
import { uiRecognitionNote } from '../features/uiRecognition.js';
import { uiRecognitionStatus } from '../features/uiRecognition.js';
import { uiRecognitionInputs } from '../features/uiRecognition.js';
import { uiRecognitionPreview } from '../features/uiRecognition.js';
import { uiRecognitionControlTarget } from '../features/uiRecognition.js';
import { uiExtractionPlan } from '../features/uiRecognition.js';
import { selectedUiExtraction } from '../features/uiRecognition.js';
import { setUiRecognitionMode } from '../features/uiRecognition.js';
import { createCanvasTemplateModel, templateCoverFrame } from './templates.js';
import { isBuiltinCanvasTemplate } from './templates.js';
import { createCanvasTemplateUiWithHost } from './templateUi.js';
import { openCanvasTemplatePreview } from './templatePreview.js';
import { mountTemplateReader } from './templateReader.js';
import { isGameUiResource } from '../features/uiWorkflow.js';
import { builtinPresetDescriptions } from '../features/presetDescriptions.js';
import { templateCategories } from '../features/templatePresentation.js';
import { templatePresentation } from '../features/templatePresentation.js';
import { canvasAutomationSnapshot } from '../features/automation.js';
import { validateCanvasCommandStructure as validateCanvasCommand } from '../features/automation.js';
import { syncUiBboxWorkflow, layoutUiWorkflowGroup } from './uiBboxWorkflow.js';
import { createUi015Workflow } from './ui015Workflow.js';
import { designPngData } from './designPng.js';
import { CANVAS_MODEL_STYLES } from './model3dUi.js';
import { canvasModelInput } from '../features/model3d.js';
import { canvasModelIsCurrent } from '../features/model3d.js';
import { canvasModelGroup } from '../features/model3d.js';
import { appendCanvasModelNode } from './model3d.js';
import { applyDocumentHookPatches } from './pageHooks.js';
import {
  canvasThumbHashEncode,
  canvasThumbHashDecode,
  canvasThumbHashAspectRatio,
  isCanvasThumbHash,
} from '../features/thumbhash.js';
import {
  canvasThumbHashFromImage,
  canvasThumbHashDataUrl,
  canvasMediaPriority,
} from './mediaLoading.js';
import {
  executeDocumentCommand,
  canvasCommandInputFields,
  canvasDocumentCommandActions,
  canvasNewNode,
  canvasFallbackPlacement,
  canvasDeleteNodes,
  canvasDuplicateRefusal,
  canvasDuplicateNodes,
  canvasGroupNodes,
  canvasConnectImages,
  canvasConnectNodes,
  canvasUnwireEdge,
  canvasImageSlotTitle,
  canvasPlaceImage,
  canvasEnsureRecognitionNote,
  canvasRecordAgentGeneration,
  canvasDocumentSnapshot,
  canvasReplaceDocument,
  canvasMarkPlacement,
  canvasAppendSequence,
  canvasDocumentLayout,
} from '../features/documentCommands.js';
import { canvasAppendModelNode } from '../features/model3d.js';
import { applyCanvasReferences } from '../features/automationReferences.js';
import { prepareCanvasReferences } from '../features/automationReferences.js';
import { canvasGenerationParameterChoices } from '../features/automationInfo.js';
import { canvasParameterSchema } from '../features/automationInfo.js';
import { selectCanvasSnapshot } from '../features/automationInfo.js';
import { createTemplateCovers } from './templateCovers.js';
import { TEMPLATE_LIBRARY_STYLES } from './templateStyles.js';
import { canvasCardStatus } from './cardStatus.js';
import { renderCanvasCardStatus } from './cardStatus.js';
import { CANVAS_CARD_STATUS_STYLES } from './cardStatus.js';
import { createCanvasLog } from './logUi.js';
import { canvasLogLevel } from './logUi.js';
import { CANVAS_LOG_STYLES } from './logUi.js';
import { createCanvasWorkspace } from './workspaceUi.js';
import { canvasWheelZoomFactor, createCanvasWheelInput } from './wheel.js';
import { CANVAS_WORKSPACE_STYLES } from './workspaceUi.js';
import { CANVAS_MARK_COLORS } from '../core/marks.js';
import { CANVAS_MARK_MIN } from '../core/marks.js';
import { CANVAS_MARK_MAX } from '../core/marks.js';
import { MARK_POINTS } from '../core/marks.js';
import { MARK_DIRECTIONS } from '../core/marks.js';
import { optionalMarkPoint } from '../core/marks.js';
import { markNumber } from '../core/marks.js';
import { validateCanvasMark } from '../core/marks.js';
import { CANVAS_MARK_STYLES } from './marks.js';
import { canvasMarkEnds } from '../core/marks.js';
import { canvasMarkMoveEndpoint } from '../core/marks.js';
import { canvasMarkResizeEdge } from '../core/marks.js';
import { canvasMarkFromInput } from '../core/marks.js';
import { renderCanvasMark } from './marks.js';
import { drawCanvasMark } from './marks.js';
import { canvasPngPlan, canvasPngStill } from './canvasPng.js';
import { createCanvasMarks } from './marks.js';
import { decorateCanvasCard } from './cardUi.js';
import { refreshCanvasGroupHeaders } from './cardUi.js';
import { canvasGroupState } from './cardUi.js';
import { CANVAS_CARD_UI_STYLES } from './cardUi.js';
import {
  decorateCanvasFlowCard,
  syncCanvasFlowEffects,
  CANVAS_FLOW_STYLES,
} from './flowEffects.js';
import { dispatchCanvasStoreRequest } from './store.js';
import { withCanvasTimeout } from './requestTimeout.js';
import { isUiCutoutSource } from '../features/uiCutout.js';
import { uiCutoutRgb } from '../features/uiCutout.js';
import { chooseUiCutoutColor } from '../features/uiCutout.js';
import { uiCutoutPrompt } from '../features/uiCutout.js';
import { createSequenceProcessor } from './sequence.js';
import { defaultSequenceSettings } from '../features/sequenceModel.js';
import { duplicateIndicesFromSignatures } from '../features/sequenceModel.js';
import { estimateSequenceFrameCount } from '../features/sequenceModel.js';
import { maxSequenceFrameCount } from '../features/sequenceModel.js';
import { maxSequenceInputFrameCount } from '../features/sequenceModel.js';
import { removeConnectedBackgroundPixels } from './sequence.js';
import { removeChromaBackgroundPixels } from './sequence.js';
import { hasOpaqueBoundary } from './sequence.js';
import { sequenceActionsForCard } from './sequence.js';
import { signatureSimilarity } from '../features/sequenceModel.js';
import { DEFAULT_SEQUENCE_SIDE } from '../features/sequenceModel.js';
import { MAX_ATLAS_SIDE } from '../features/sequenceModel.js';
import { MAX_SEQUENCE_FRAMES } from '../features/sequenceModel.js';
import { MAX_SEQUENCE_PIXEL_BUDGET } from '../features/sequenceModel.js';
import { MAX_SEQUENCE_SIDE } from '../features/sequenceModel.js';
import { MAX_SEQUENCE_SOURCE_SIDE } from '../features/sequenceModel.js';
import { createSequenceEditor } from './sequenceEditor.js';
import { renderSequenceResult } from './sequenceEditor.js';
import { SEQUENCE_EDITOR_STYLES } from './sequenceEditorStyles.js';
import { videoCardSize } from './videoCard.js';
import { createPromptEditor } from './promptEditor.js';
import { formatBuiltinPrompt } from './promptEditor.js';
import { appendAnimation } from '../features/animation.js';
import { createAnimationCards } from './animation.js';
import { refreshAnimationFromSource } from '../features/animation.js';
import { renderGenerationResult } from './generationResult.js';
import { DEFAULT_SEQUENCE_FPS } from '../features/sequenceModel.js';
import { DEFAULT_SEQUENCE_DURATION } from '../features/sequenceModel.js';
import { applyFrameOperations } from './frameEditor.js';
import { openFrameEditor } from './frameEditor.js';
import { backgroundColorsDiffer } from './backgroundRemoval.js';
import { CANVAS_BACKGROUND_DEFAULTS, createBackgroundRemoval } from './backgroundRemoval.js';
import { stableBackgroundColor } from './backgroundRemoval.js';
import { openBackgroundEditor } from './backgroundUi.js';
import { createFrameCollection } from '../features/frameCollection.js';
import { gptCutoutPrompt, imageEditSources } from './generationUi.js';
import { imageAtlasRegions } from '../features/imageAtlas.js';
import { imageAtlasManifest } from '../features/imageAtlas.js';
import { imageAtlasInstructions } from '../features/imageAtlas.js';
import { createImageAtlasExport } from './imageAtlasExport.js';
import { drawImageAtlasPreview } from './imageAtlasUi.js';
import { openImageAtlasDialogWithHost } from './imageAtlasUi.js';
import { validateMergeIcons } from '../features/mergeIcons.js';
import { mergeIconPrompt } from '../features/mergeIcons.js';
import { mergeIconGrid } from '../features/mergeIcons.js';
import { mergeIconNeedsGeneration } from '../features/mergeIcons.js';
import { configureMergeIcons } from '../features/mergeIcons.js';
import { editMergeIcons } from './mergeIconsUi.js';
import { resourceBundleMembers } from '../features/resourceBundle.js';
import { resourceBundleOwner } from '../features/resourceBundle.js';
import { configureBundleGallery, renderResourceBundle } from './resourceBundleUi.js';
import { addResourceBundle } from './resourceBundleUi.js';
import { splitImageAtlas } from './imageAtlasExport.js';
import { prepareImageAtlas } from './imageAtlasExport.js';
import { encodeImageAtlasRegions } from './imageAtlasExport.js';
import { findAtlasContentRegions } from '../features/atlasContent.js';
import { validateAtlasCrops } from '../features/atlasContent.js';
import { alignAtlasCells } from '../features/atlasAlignment.js';
import { alignNativeAtlasRegions, findNativeAtlasComponents } from '../features/atlasAlignment.js';
import { assignAtlasCellsByCenter } from '../features/atlasAlignment.js';
import { atlasLayoutError } from '../features/atlasAlignment.js';
import { IMAGE_ASSETS_STYLES } from './imageAssetsUi.js';
import { canvasExportIdentity } from '../features/exportNaming.js';
import { canvasExportFilename } from '../features/exportNaming.js';
import { createCanvasZip } from './zipArchive.js';
import { sequenceExportManifest } from '../features/sequenceExport.js';
import { sequenceExportLua } from '../features/sequenceExport.js';
import { sequenceExportInstructions } from '../features/sequenceExport.js';
import { canvasExportFormats } from '../features/resourceExport.js';
import { imageCardSize } from '../features/imageInfo.js';
import { fitImageCard } from '../features/imageInfo.js';
import { imageSizeLabel } from '../features/imageInfo.js';
import { renderImageInfo } from './imageInfo.js';
import { IMAGE_OUTPUT_RATIOS } from '../features/imageSizing.js';
import { IMAGE_COMMON_RATIOS } from '../features/imageSizing.js';
import { imageRatioInfo, nearestOutputRatio } from '../features/imageSizing.js';
import { resolveImageSize } from '../features/imageSizing.js';
import { canvasOriginalImage, preservesUiDesignPixels } from '../features/imageSizing.js';
import { imageResultWarning } from '../features/imageSizing.js';
import { createImageEditing } from './imageEditing.js';
import {
  applyLocalImageResult,
  cutoutTargetVersion,
  matchesCutoutTargetVersion,
} from '../features/localImageResult.js';
import { fnv1a128 } from '../core/fnv1a128.js';
import { createVideoHistoryUi } from './videoHistoryUi.js';
import { createVideoPrompts } from '../features/videoPrompts.js';
import { videoTaskTiming } from '../features/videoTaskTiming.js';
import { createCanvasGroupQueue } from './groupQueue.js';
import { createCanvasGroupQueueUi } from './groupQueueUi.js';
import { GROUP_QUEUE_STYLES } from './groupQueueUi.js';
import { createTemplateWorkflow } from './templateWorkflow.js';
import {
  canvasImageHasRegeneratePath,
  canvasNeedsProcessing,
} from '../features/templateWorkflow.js';
import { invalidateCanvasDependents } from '../features/templateWorkflow.js';
import { videoInputSources } from '../features/videoInputs.js';
import { videoAttemptMatchesSources } from '../features/videoInputs.js';
import { framePairSources } from '../features/framePair.js';
import { videoFramePair } from '../features/framePair.js';
import { validateFramePairVideo } from '../features/framePair.js';
import { validateFramePairGraph } from '../features/framePair.js';
import { setFramePairSource } from '../features/framePair.js';
import { canvasNodeVersion } from '../core/dependencies.js';
import { canvasReferences } from '../core/dependencies.js';
import { canvasDependents } from '../core/dependencies.js';
import { isCanvasNodeStale } from '../core/dependencies.js';
import { isCanvasSourceCurrent } from '../core/dependencies.js';
import { metadataVersion } from '../core/dependencies.js';
import { snapshotCanvasSource } from '../core/dependencies.js';
import { selectedUiAtlasPlan } from '../features/uiAssetBindings.js';
import { uiAtlasOrderPrompt } from '../features/uiAssetBindings.js';
import { uiBindingContentRect, validateUiNativeRegions } from '../features/uiAssetBindings.js';
import { validateUiAtlasGroup } from '../features/uiAssetBindings.js';
import { uiAtlasElementGroup } from '../features/uiAssetBindings.js';
import { UI_ATLAS_GROUP_LABELS } from '../features/uiAssetBindings.js';
import { uiAtlasElementSlots } from '../features/uiAssetBindings.js';
import { uiAtlasSheet } from '../features/uiAssetBindings.js';
import { cloneUiAtlasBatch } from './uiAssetBindings.js';
import { UI_ATLAS_MAX_EDGE } from '../features/uiAssetBindings.js';
import { UI_ATLAS_MAX_CELLS } from '../features/uiAssetBindings.js';
import { uiBatchAtlasPlan } from '../features/uiAssetBindings.js';
import { uiBatchAtlasPlans } from '../features/uiAssetBindings.js';
import { uiNativeAtlasPlans } from '../features/uiAssetBindings.js';
import { uiNativeArtTextPlan } from '../features/uiAssetBindings.js';
import { uiNativeSlotPlans } from '../features/uiAssetBindings.js';
import { uiNativeAtlasPrompt } from '../features/uiAssetBindings.js';
import { uiWorkflowAtlasPlans } from '../features/uiAssetBindings.js';
import { ensureUiAtlasBatchCards } from './uiAssetBindings.js';
import { uiBatchAtlasPrompt } from '../features/uiAssetBindings.js';
import {
  CANVAS_COMMAND_ACTIONS,
  CANVAS_SEQUENCE_SETTING_FIELDS,
  prepareCanvasNodeUpdatesWithValidation,
  canvasNodeGeometryValue,
} from '../features/automation.js';
import { createCanvasAutomationUiWithHost } from './automationUi.js';
import { validateResourceBundleStructure } from '../features/resourceBundle.js';
import { encodeCanvasImage, deliverCanvasImage } from './imageExport.js';
import {
  isCanvasSpriteName,
  canvasSpriteMediaPath,
  canvasSpriteStage,
  canvasSpriteFrameSet,
  canvasSpriteSheetIds,
  reconcileSpriteMirror,
  canvasTaskSectionBounds,
  createSpriteSection,
  dismissSpriteMirrors,
  growSpriteSection,
  applySpriteMirror,
} from '../features/spriteMirror.js';
import { openCanvasSpriteGenDialog, renderCanvasTaskHeader } from './spriteGenUi.js';
export const CANVAS_PAGE_MARKER = 'maker-canvas-page';

function replaceCanvasPageText(page: string, search: string, replacement: string): string {
  if (!page.includes(search))
    throw new Error('Canvas page template is out of sync: ' + search.slice(0, 96));
  return page.replace(search, () => replacement);
}

const template =
  "<!doctype html>\n<html lang=\"zh-CN\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title data-maker-canvas=\"maker-canvas-page\">创作画布</title>\n<style>\n:root { color-scheme: light dark; font-family: sans-serif; }\nbody { margin: 0; height: 100vh; display: flex; flex-direction: column; background: #101114; color: #f4f1ea; }\nheader { display: flex; gap: 8px; align-items: center; padding: 8px 12px; border-bottom: 1px solid #2a2d34; }\nheader button, header select { background: #1c1f26; color: inherit; border: 1px solid #3a3f4a; border-radius: 6px; padding: 6px 8px; }\n#status { margin-left: auto; font-size: 13px; }\n#error { min-height: 1.2em; padding: 0 12px; color: #e6b15c; font-size: 13px; }\n#board { position: relative; flex: 1; overflow: hidden; background-image: radial-gradient(#2c3038 1px, transparent 1px); background-size: 22px 22px; touch-action: none; }\n#wires { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }\n.wire { fill: none; stroke: #d7b56d; stroke-width: 2; }\n#world { position: absolute; inset: 0; transform-origin: 0 0; }\n.card { position: absolute; box-sizing: border-box; border: 1px solid #3d4250; border-radius: 10px; background: #1a1d24; padding: 8px; overflow: hidden; }\n.card.selected { outline: 2px solid #e6b15c; }\n.card img { width: 100%; height: calc(100% - 28px); object-fit: contain; }\n.card p { margin: 8px 0 0; color: #b7b1a6; font-size: 13px; }\n.port { position: absolute; right: -10px; top: 50%; width: 22px; height: 22px; border-radius: 50%; border: 0; background: #e6b15c; color: #1a1d24; }\n#marquee { position: absolute; border: 1px solid #e6b15c; background: rgba(230,177,92,.15); pointer-events: none; }\n</style>\n</head>\n<body>\n<header>\n  <strong>创作画布</strong>\n  <select id=\"canvases\" aria-label=\"画布\"></select>\n  <button id=\"new-canvas\" type=\"button\">新建</button>\n  <button id=\"add-image\" type=\"button\">导入图片</button>\n  <button id=\"add-video\" type=\"button\">视频输入卡</button>\n  <button id=\"add-note\" type=\"button\">便签</button>\n  <button id=\"tool-select\" type=\"button\" aria-pressed=\"true\">鼠标</button>\n  <button id=\"tool-pan\" type=\"button\">拖拽</button>\n  <button id=\"mark-ellipse\" type=\"button\">圈选</button>\n  <button id=\"mark-arrow\" type=\"button\">箭头</button>\n  <button id=\"undo\" type=\"button\">撤销</button>\n  <button id=\"redo\" type=\"button\">重做</button>\n  <button id=\"save\" type=\"button\">保存</button>\n  <span id=\"status\">未保存</span>\n</header>\n<p id=\"error\"></p>\n<div id=\"board\"><svg id=\"wires\"></svg><div id=\"world\"></div><div id=\"marquee\" hidden></div></div>\n<input id=\"file\" type=\"file\" accept=\"image/png,image/jpeg,image/webp\" hidden>\n<script>/*__HELPERS__*/\n\n(function () {\n  const host = createCanvasHost();\n  const store = host.store;\n  const board = document.getElementById('board');\n  const world = document.getElementById('world');\n  const wires = document.getElementById('wires');\n  const status = document.getElementById('status');\n  const error = document.getElementById('error');\n  const select = document.getElementById('canvases');\n  const file = document.getElementById('file');\n  let documentState = null;\n  let savedKey = '';\n  let fileBaseline = '';\n  let past = [];\n  let future = [];\n  let timer = 0;\n  let drag = null;\n  let space = false;\n  function handMode() { return Boolean(canvasMarks && canvasMarks.panning()); }\n  let opening = null;\n  const media = {};\n  const selected = new Set();\n  host.publishUnsaved(false);\n\n  function layout(value) {\n    return canvasEditorLayout(value);\n  }\n  function dirty() {\n    return Boolean(documentState) && layout(documentState) !== savedKey;\n  }\n  function publishDirty() {\n    host.publishUnsaved(dirty());\n  }\n  function setStatus(text) { status.textContent = text; publishDirty(); }\n  function setError(text) { error.textContent = text || ''; }\n  function remember() {\n    past.push(JSON.parse(JSON.stringify(documentState)));\n    if (past.length > 60) past.shift();\n    future = [];\n  }\n  async function request(path, options) {\n    const response = await dispatchCanvasStoreRequest(store, path, options);\n    const body = await response.json();\n    if (!response.ok) throw Object.assign(new Error(body.error || '请求失败 ' + response.status), { status: response.status });\n    return body;\n  }\n  function render() {\n    if (!documentState) return;\n    const view = documentState.viewport;\n    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    world.replaceChildren();\n    for (const node of documentState.nodes) {\n      const card = document.createElement('article');\n      card.className = 'card ' + node.type + (selected.has(node.id) ? ' selected' : '');\n      card.dataset.id = node.id;\n      card.style.left = node.x + 'px';\n      card.style.top = node.y + 'px';\n      card.style.width = node.width + 'px';\n      card.style.height = node.height + 'px';\n      const title = document.createElement('strong');\n      title.textContent = node.title || '未命名';\n      card.append(title);\n      if (node.type === 'image' && node.assetPath && media[node.assetPath]) {\n        const img = document.createElement('img');\n        img.alt = node.title;\n        img.src = media[node.assetPath];\n        card.append(img);\n      }\n      if (node.type === 'note') {\n        const text = document.createElement('p');\n        text.textContent = node.text || '便签';\n        card.append(text);\n      }\n      if (node.type === 'video') {\n        const hint = document.createElement('p');\n        hint.textContent = '视频输入卡。生视频将在下一阶段接入。';\n        card.append(hint);\n      }\n      if (node.type === 'image' && node.assetPath) {\n        const port = document.createElement('button');\n        port.type = 'button';\n        port.className = 'port';\n        port.textContent = '+';\n        port.title = '拖到视频输入卡，保存为首帧';\n        port.addEventListener('pointerdown', function (event) { startWire(event, node.id); });\n        card.append(port);\n      }\n      card.addEventListener('pointerdown', function (event) {\n        if (event.target.classList.contains('port')) return;\n        selectNode(node.id, event.shiftKey);\n        startDrag(event, node.id);\n      });\n      world.append(card);\n    }\n    wires.setAttribute('viewBox', '0 0 ' + board.clientWidth + ' ' + board.clientHeight);\n    wires.replaceChildren();\n    for (const edge of documentState.edges) {\n      const from = documentState.nodes.find(function (node) { return node.id === edge.from; });\n      const to = documentState.nodes.find(function (node) { return node.id === edge.to; });\n      if (!from || !to) continue;\n      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');\n      const x1 = view.x + (from.x + from.width) * view.scale;\n      const y1 = view.y + (from.y + from.height / 2) * view.scale;\n      const x2 = view.x + to.x * view.scale;\n      const y2 = view.y + (to.y + to.height / 2) * view.scale;\n      path.setAttribute('d', 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + 40) + ' ' + y1 + ', ' + (x2 - 40) + ' ' + y2 + ', ' + x2 + ' ' + y2);\n      path.setAttribute('class', 'wire');\n      path.dataset.from = edge.from;\n      path.dataset.to = edge.to;\n      wires.append(path);\n    }\n    if (layout(documentState) === savedKey) setStatus('已保存');\n    else if (status.textContent !== '保存中…') setStatus('未保存');\n    else publishDirty();\n  }\n  function selectNode(id, shift) {\n    if (!shift) selected.clear();\n    if (selected.has(id) && shift) selected.delete(id);\n    else selected.add(id);\n    render();\n  }\n  function localPoint(event) {\n    const rect = board.getBoundingClientRect();\n    return { x: event.clientX - rect.left, y: event.clientY - rect.top };\n  }\n  function startDrag(event, id) {\n    if (space) return;\n    const node = documentState.nodes.find(function (item) { return item.id === id; });\n    drag = { kind: 'move', id: id, x: event.clientX, y: event.clientY, ox: node.x, oy: node.y, moved: false };\n    board.setPointerCapture(event.pointerId);\n  }\n  function startWire(event, id) {\n    event.stopPropagation();\n    drag = { kind: 'wire', id: id };\n    board.setPointerCapture(event.pointerId);\n  }\n  board.addEventListener('pointerdown', function (event) {\n    if (event.target !== board && event.target !== world) return;\n    if (space || event.button === 1) {\n      drag = { kind: 'pan', x: event.clientX, y: event.clientY, ox: documentState.viewport.x, oy: documentState.viewport.y };\n      return;\n    }\n    const point = localPoint(event);\n    drag = { kind: 'marquee', x: point.x, y: point.y };\n    selected.clear();\n    render();\n  });\n  board.addEventListener('pointermove', function (event) {\n    if (!drag || !documentState) return;\n    if (drag.kind === 'move') {\n      const dx = (event.clientX - drag.x) / documentState.viewport.scale;\n      const dy = (event.clientY - drag.y) / documentState.viewport.scale;\n      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3) {\n        remember();\n        drag.moved = true;\n      }\n      const node = documentState.nodes.find(function (item) { return item.id === drag.id; });\n      node.x = drag.ox + dx;\n      node.y = drag.oy + dy;\n      markDirty();\n      render();\n    } else if (drag.kind === 'marquee') {\n      const box = document.getElementById('marquee');\n      const point = localPoint(event);\n      box.hidden = false;\n      box.style.left = Math.min(drag.x, point.x) + 'px';\n      box.style.top = Math.min(drag.y, point.y) + 'px';\n      box.style.width = Math.abs(point.x - drag.x) + 'px';\n      box.style.height = Math.abs(point.y - drag.y) + 'px';\n    } else if (drag.kind === 'pan') {\n      documentState.viewport.x = drag.ox + event.clientX - drag.x;\n      documentState.viewport.y = drag.oy + event.clientY - drag.y;\n      markDirty();\n      render();\n    }\n  });\n  board.addEventListener('pointerup', function (event) {\n    if (!drag) return;\n    if (drag.kind === 'marquee') {\n      const point = localPoint(event);\n      selected.clear();\n      for (const id of nodesInMarquee(documentState.nodes, documentState.viewport, { x1: drag.x, y1: drag.y, x2: point.x, y2: point.y })) {\n        selected.add(id);\n      }\n      document.getElementById('marquee').hidden = true;\n      render();\n    }\n    if (drag.kind === 'wire') {\n      const hit = document.elementFromPoint(event.clientX, event.clientY);\n      const card = hit && hit.closest ? hit.closest('[data-id]') : null;\n      if (card) connect(drag.id, card.dataset.id);\n    }\n    drag = null;\n  });\n  board.addEventListener('wheel', function (event) {\n    if (!documentState) return;\n    event.preventDefault();\n    const point = localPoint(event);\n    const before = documentState.viewport.scale;\n    const next = Math.min(4, Math.max(0.15, before * (event.deltaY > 0 ? 0.9 : 1.1)));\n    const worldX = (point.x - documentState.viewport.x) / before;\n    const worldY = (point.y - documentState.viewport.y) / before;\n    documentState.viewport.scale = next;\n    documentState.viewport.x = point.x - worldX * next;\n    documentState.viewport.y = point.y - worldY * next;\n    markDirty();\n    render();\n  }, { passive: false });\n  function markDirty() {\n    setStatus('未保存');\n    clearTimeout(timer);\n    timer = setTimeout(function () { void flush(); }, 800);\n  }\n  function connect(fromId, toId) {\n    const from = documentState.nodes.find(function (node) { return node.id === fromId; });\n    const to = documentState.nodes.find(function (node) { return node.id === toId; });\n    if (!from || !to || from.type !== 'image' || !from.assetPath || to.type !== 'video') {\n      setError('首帧线只能从已导入图片连到视频输入卡。');\n      return;\n    }\n    remember();\n    documentState.edges = documentState.edges.filter(function (edge) { return edge.to !== toId; });\n    documentState.edges.push({ id: crypto.randomUUID(), from: fromId, to: toId, kind: 'first-frame' });\n    setError('');\n    markDirty();\n    render();\n  }\n  function add(type, point) {\n    remember();\n    const node = {\n      id: crypto.randomUUID(),\n      type: type,\n      x: point.x,\n      y: point.y,\n      width: type === 'note' ? 180 : 220,\n      height: type === 'note' ? 120 : 150,\n      title: type === 'image' ? '图片' : type === 'video' ? '视频输入' : '便签',\n    };\n    if (type === 'note') node.text = '便签';\n    documentState.nodes.push(node);\n    selected.clear();\n    selected.add(node.id);\n    markDirty();\n    render();\n  }\n  async function saveOnce() {\n    if (!documentState) return true;\n    const submittedId = documentState.id;\n    const snapshot = JSON.parse(JSON.stringify(documentState));\n    const submittedLayout = layout(snapshot);\n    if (submittedLayout === savedKey) {\n      if (documentState && documentState.id === submittedId && layout(documentState) === submittedLayout) setStatus('已保存');\n      return true;\n    }\n    setStatus('保存中…');\n    try {\n      const saved = await request('/canvases/' + submittedId, {\n        method: 'PUT',\n        headers: { 'content-type': 'application/json' },\n        body: JSON.stringify(snapshot),\n      });\n      const ack = saveAcknowledgement({\n        currentId: documentState ? documentState.id : null,\n        currentLayout: documentState ? layout(documentState) : null,\n        submittedId: submittedId,\n        submittedLayout: submittedLayout,\n        savedRevision: saved.revision,\n      });\n      if (!ack.apply) return true;\n      documentState.revision = ack.revision;\n      savedKey = fileBaseline = ack.savedKey;\n      setStatus(ack.pending ? '未保存' : '已保存');\n      setError('');\n      return !ack.pending;\n    } catch (caught) {\n      if (!documentState || documentState.id !== submittedId) return false;\n      setStatus('未保存');\n      setError(caught.message || '保存失败');\n      return false;\n    }\n  }\n  async function flush() {\n    let guard = 0;\n    while (dirty() && guard < 5) {\n      guard += 1;\n      const ok = await saveOnce();\n      if (!ok) return false;\n    }\n    return !dirty();\n  }\n  function mediaUrl(assetPath) {\n    return store.mediaUrl(assetPath);\n  }\n  async function loadMedia(assetPath) {\n    media[assetPath] = mediaUrl(assetPath);\n  }\n  async function openDocument(id) {\n    const token = {};\n    opening = token;\n    const loaded = await request('/canvases/' + id);\n    if (opening !== token) return;\n    documentState = loaded;\n    savedKey = fileBaseline = restored.savedLayout;\n    past = [];\n    future = [];\n    selected.clear();\n    select.value = id;\n    for (const node of documentState.nodes) {\n      if (node.assetPath) await loadMedia(node.assetPath);\n      if (opening !== token) return;\n    }\n    setStatus(dirty() ? '未保存' : '已保存');\n    setError('');\n    render();\n  }\n  async function leaveCurrent(options) {\n    const id = documentState && documentState.id;\n    const ok = await flush();\n    if (documentState && documentState.id === id && dirty()) {\n      setError('当前画布还有未保存编辑，已留在此画布。');\n      if (id) select.value = id;\n      return false;\n    }\n    return ok;\n  }\n  async function boot() {\n    if (host.unavailableReason) {\n      setError(host.unavailableReason);\n      return;\n    }\n    let list = await request('/canvases');\n    if (!list.length) {\n      const created = await request('/canvases', {\n        method: 'POST',\n        headers: { 'content-type': 'application/json' },\n        body: JSON.stringify({ title: '创作画布' }),\n      });\n      list = [{ id: created.id, title: created.title }];\n    }\n    select.replaceChildren();\n    for (const item of list) {\n      const option = document.createElement('option');\n      option.value = item.id;\n      option.textContent = item.title;\n      select.append(option);\n    }\n    await openDocument(list[0].id);\n  }\n  select.addEventListener('change', function () {\n    const next = select.value;\n    const current = documentState && documentState.id;\n    if (next === current) return;\n    void leaveCurrent().then(function (ok) {\n      if (!ok) return;\n      void openDocument(next);\n    });\n  });\n  document.getElementById('new-canvas').addEventListener('click', function () {\n    void leaveCurrent().then(async function (ok) {\n      if (!ok || (documentState && dirty())) return;\n      const created = await request('/canvases', {\n        method: 'POST',\n        headers: { 'content-type': 'application/json' },\n        body: JSON.stringify({ title: '创作画布' }),\n      });\n      if (documentState && dirty()) return;\n      const option = document.createElement('option');\n      option.value = created.id;\n      option.textContent = created.title;\n      select.append(option);\n      await openDocument(created.id);\n    });\n  });\n  document.getElementById('add-note').addEventListener('click', function () { add('note', { x: 80, y: 80 }); });\n  document.getElementById('add-video').addEventListener('click', function () { add('video', { x: 360, y: 80 }); });\n  document.getElementById('add-image').addEventListener('click', function () { file.click(); });\n  function requestImageImport(nodeId) {\n    if (!documentState) return;\n    if (generationUi && generationUi.isBusy) { setError(\"请等待当前生成完成后再替换图片。\"); return; }\n    pendingImageImport = { canvasId: documentState.id, nodeId: nodeId };\n    file.click();\n  }\n  async function importImageFile(chosen, request) {\n    if (!chosen || !request || !documentState) return;\n    if (chosen.size > 20 * 1024 * 1024) { setError(\"图片不能超过 20 MiB。\"); return; }\n    if (chosen.type && [\"image/png\", \"image/jpeg\", \"image/webp\"].indexOf(chosen.type) < 0) { setError(\"只接受 PNG、JPEG 或 WebP。\"); return; }\n    pendingAssetImports += 1;\n    publishDirty();\n    try {\n      const saved = await store.importImage(request.canvasId, await chosen.arrayBuffer(), chosen.type || \"application/octet-stream\");\n      if (!documentState || documentState.id !== request.canvasId) {\n        setError(\"已离开原画布。图片已写入当前项目，但没有放进其他画布。\");\n        return;\n      }\n      const recognitionCard = Boolean(request.createUiRecognition);\n      let node = documentState.nodes.find(function (item) { return item.id === request.nodeId && item.type === \"image\"; });\n      if (!recognitionCard && (!node || (node.assetPath && !templateWorkflow.canEditImage(node.id)))) { setError(\"图片卡已被修改，导入结果未挂载。\"); return; }\n      remember();\n      if (recognitionCard) {\n        const bitmap = await createImageBitmap(chosen);\n        const scale = Math.min(1, 1080 / Math.max(bitmap.width, 1));\n        const point = nextPlacement(\"image\");\n        node = { id: crypto.randomUUID(), type: \"image\", x: point.x, y: point.y, width: Math.max(320, Math.round(bitmap.width * scale)), height: Math.max(240, Math.round(bitmap.height * scale) + 42), title: \"UI 设计稿\", assetPath: saved.relativePath, uiRecognition: { enabled: true, inputRole: \"design\", results: [] } };\n        bitmap.close();\n        documentState.nodes.push(node);\n      } else {\n        node.title = (chosen.name.replace(/\\.[^.]+$/, \"\") || \"图片\").slice(0, 80);\n        node.assetPath = saved.relativePath;\n        delete node.generationDraft;\n        delete node.generation;\n        delete node.sourceSnapshot;\n        delete node.sourceSnapshots;\n      }\n      await loadMedia(saved.relativePath);\n      selected.clear();\n      selected.add(node.id);\n      setError(\"\");\n      markDirty();\n      render();\n    } catch (caught) { setError(caught.message || \"图片导入失败\"); return; } finally { finishAssetImport(); }\n    selectionAction = \"\";\n    if (!request.createUiRecognition && request.nodeId) await templateWorkflow.headChanged(request.nodeId);\n  }\n  file.addEventListener(\"cancel\", function () {\n    pendingImageImport = null;\n    publishDirty();\n  });\n  file.addEventListener(\"change\", function () {\n    const chosen = file.files && file.files[0];\n    file.value = \"\";\n    const request = pendingImageImport;\n    pendingImageImport = null;\n    if (chosen) void importImageFile(chosen, request);\n  });\n  function requestVideoImport(nodeId) {\n    if (!documentState) return;\n    pendingVideoImport = { canvasId: documentState.id, nodeId: nodeId };\n    videoFile.click();\n  }\n  async function importVideoFile(chosen, request) {\n    if (!chosen || !documentState) return;\n    if (chosen.size > 100 * 1024 * 1024) { setError('视频不能超过 100 MiB。'); return; }\n    if (chosen.type && !['video/mp4', 'video/quicktime', 'video/webm'].includes(chosen.type)) { setError('只接受 MP4、MOV 或 WebM 视频。'); return; }\n    const canvasId = request && request.canvasId ? request.canvasId : documentState.id;\n    pendingAssetImports += 1;\n    publishDirty();\n    try {\n      const saved = await store.importVideo(canvasId, chosen, chosen.type || '');\n      if (!documentState || documentState.id !== canvasId) { setError('已离开原画布。视频已写入项目，但没有添加到其他画布。'); return; }\n      const target = request && request.nodeId ? documentState.nodes.find(function (item) { return item.id === request.nodeId && item.type === \"video\"; }) : null;\n      const point = request && request.point ? request.point : nextPlacement('video-source');\n      const node = target || { id: crypto.randomUUID(), type: 'video-source', x: point.x, y: point.y, width: 240, height: 210, title: (chosen.name.replace(/\\.[^.]+$/, '') || '视频').slice(0, 80), assetPath: saved.relativePath };\n      remember();\n      node.type = 'video-source';\n      node.width = 240;\n      node.height = 210;\n      node.title = (chosen.name.replace(/\\.[^.]+$/, '') || '视频').slice(0, 80);\n      node.assetPath = saved.relativePath;\n      delete node.generationDraft;\n      delete node.generation;\n      delete node.sourceSnapshot;\n      documentState.edges = documentState.edges.filter(function (edge) { return edge.to !== node.id; });\n      if (!target) documentState.nodes.push(node);\n      selected.clear();\n      selected.add(node.id);\n      setError('');\n      markDirty();\n      render();\n    } catch (caught) { setError(caught.message || '视频导入失败'); } finally { finishAssetImport(); }\n  }\n  videoFile.addEventListener(\"cancel\", function () {\n    pendingVideoImport = null;\n    publishDirty();\n  });\n  videoFile.addEventListener(\"change\", function () {\n    const chosen = videoFile.files && videoFile.files[0];\n    videoFile.value = \"\";\n    const request = pendingVideoImport;\n    pendingVideoImport = null;\n    if (chosen) void importVideoFile(chosen, request);\n  });\n  document.getElementById('undo').addEventListener('click', function () {\n    const previous = past.pop();\n    if (!previous || !documentState) return;\n    future.unshift(JSON.parse(JSON.stringify(documentState)));\n    previous.revision = documentState.revision;\n    documentState = previous;\n    markDirty();\n    render();\n  });\n  document.getElementById('redo').addEventListener('click', function () {\n    const next = future.shift();\n    if (!next || !documentState) return;\n    past.push(JSON.parse(JSON.stringify(documentState)));\n    next.revision = documentState.revision;\n    documentState = next;\n    markDirty();\n    render();\n  });\n  window.addEventListener('keydown', function (event) {\n    if (event.code === 'Space') space = true;\n    const meta = event.metaKey || event.ctrlKey;\n    if (meta && event.key === 'z') {\n      event.preventDefault();\n      document.getElementById(event.shiftKey ? 'redo' : 'undo').click();\n    }\n  });\n  window.addEventListener('keyup', function (event) { if (event.code === 'Space') space = false; });\n  document.getElementById('save').addEventListener('click', function () { void flush(); });\n  void boot().catch(function (caught) { setError(caught.message); });\n})();\n</script>\n</body>\n</html>\n";

/** Image slots, image-to-image connectors, undo/redo/fill-slot commands and host feature gating. */
function applyImageSlotPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch(
    '.port { display: none !important; }',
    [
      '.port { display: none !important; }',
      '.card .port.canvas-port { display: grid !important; place-items: center; position: absolute; top: 50%; width: 22px; height: 22px; margin-top: -11px; padding: 0; border: 0; border-radius: 50%; background: #e6b15c; color: #1a1d24; font: 600 16px/1 sans-serif; z-index: 6; cursor: crosshair; touch-action: none; }',
      '.card .port.canvas-port-output { right: 2px; left: auto; }',
      '.card .port.canvas-port-input { left: 2px; right: auto; }',
    ].join('\n')
  );
  patch(
    [
      "      if (node.type === 'image' && node.assetPath) {",
      "        const port = document.createElement('button');",
      "        port.type = 'button';",
      "        port.className = 'port';",
    ].join('\n'),
    [
      "      if (node.type === 'image' && canvasFeatureEnabled(host, 'connectors')) {",
      "        const inputPort = document.createElement('button');",
      "        inputPort.type = 'button';",
      "        inputPort.className = 'port canvas-port canvas-port-input';",
      "        inputPort.textContent = '+';",
      "        inputPort.title = '点击在左侧新建图片槽连入；拖到另一张图片：把它连为当前图片的参考图';",
      "        inputPort.setAttribute('aria-label', '连接参考图');",
      "        inputPort.addEventListener('pointerdown', function (event) { if (space || handMode() || event.button === 1) return; startWire(event, node.id, true); });",
      // Pointer clicks resolve on pointerup; detail 0 is a keyboard activation that never starts a wire.
      "        inputPort.addEventListener('click', function (event) { event.stopPropagation(); if (event.detail === 0) createLinkedSlot(node.id, true); });",
      '        card.append(inputPort);',
      '        if (!node.assetPath) {',
      "          const outputPort = document.createElement('button');",
      "          outputPort.type = 'button';",
      "          outputPort.className = 'port canvas-port canvas-port-output';",
      "          outputPort.textContent = '+';",
      "          outputPort.title = '点击在右侧新建图片槽；拖到另一张图片：生成或上传后作为它的参考图';",
      "          outputPort.setAttribute('aria-label', '连接到其他图片');",
      "          outputPort.addEventListener('pointerdown', function (event) { if (space || handMode() || event.button === 1) return; startWire(event, node.id); });",
      "          outputPort.addEventListener('click', function (event) { event.stopPropagation(); if (event.detail === 0) createLinkedSlot(node.id); });",
      '          card.append(outputPort);',
      '        }',
      '      }',
      "      if (node.type === 'image' && node.assetPath) {",
      "        const port = document.createElement('button');",
      "        port.type = 'button';",
      "        port.className = canvasFeatureEnabled(host, 'connectors') ? 'port canvas-port canvas-port-output' : 'port';",
    ].join('\n')
  );
  patch(
    "port.title = '点击创建图片变体；拖到视频输入卡可设置首帧';",
    "port.title = canvasFeatureEnabled(host, 'connectors') ? '点击在右侧新建图片槽；拖到另一张图片：把它连为参考图' : '点击创建图片变体；拖到视频输入卡可设置首帧';"
  );
  // Marks have no card menu button, so on Web delete must be visible beside the colours.
  patch(
    'chosen[0].mark.color = color; markDirty(); render(); }); actions.append(button); }',
    'chosen[0].mark.color = color; markDirty(); render(); }); actions.append(button); } if (canvasWeb) { const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "删除"; remove.addEventListener("click", function (event) { event.stopPropagation(); deleteSelected(); }); actions.append(canvasWebIconAction(remove, "trash")); }'
  );
  patch('  function startWire(event, id) {', '  function startWire(event, id, reverse) {');
  patch(
    "    drag = { kind: 'wire', id: id, x: event.clientX, y: event.clientY, moved: false };",
    "    drag = { kind: 'wire', id: id, x: event.clientX, y: event.clientY, moved: false, reverse: Boolean(reverse) };"
  );
  patch(
    '              event.stopPropagation();\n              createImageSlot(node);',
    // Connector clicks are handled on pointerup; keep the variant click only for the default host.
    "              event.stopPropagation();\n              if (!canvasFeatureEnabled(host, 'connectors')) createImageSlot(node);\n              else if (event.detail === 0) createLinkedSlot(node.id);"
  );
  patch(
    '      if (card) connect(drag.id, card.dataset.id);\n      else if (drag.moved) {',
    [
      "      if (card) { if (card.dataset.id !== drag.id) { if (drag.reverse) connect(card.dataset.id, drag.id); else connect(drag.id, card.dataset.id); } else if (!drag.moved && canvasFeatureEnabled(host, 'connectors')) createLinkedSlot(drag.id, drag.reverse); }",
      "      else if (drag.moved && canvasWeb && canvasFeatureEnabled(host, 'connectors')) { createLinkedSlot(drag.id, drag.reverse, true, worldPoint(event)); }",
      "      else if (drag.moved && !drag.reverse && canvasFeatureEnabled(host, 'video') && documentState.nodes.some(function (item) { return item.id === drag.id && item.assetPath; })) {",
    ].join('\n')
  );
  patch(
    [
      "    if (!from || !to || from.type !== 'image' || !from.assetPath || to.type !== 'video') {",
      "      setError('首帧线只能从已导入图片连到视频输入卡。');",
    ].join('\n'),
    [
      "    if (from && to && from.type === 'image' && to.type === 'image') { connectImages(from, to, shouldRemember); return; }",
      "    if (!from || !to || from.type !== 'image' || !from.assetPath || to.type !== 'video') {",
      "      setError(canvasFeatureEnabled(host, 'video') ? '首帧线只能从已导入图片连到视频输入卡。' : '连线只能连接两张图片。');",
    ].join('\n')
  );
  patch(
    '  function createImageSlot(source) {',
    [
      '  function createLinkedSlot(id, left) {',
      '    const card = documentState && documentState.nodes.find(function (node) { return node.id === id; });',
      "    if (!card || card.type !== 'image') return;",
      "    if (documentState.nodes.length >= 400) { setError('画布卡片已达到容量限制。'); return; }",
      '    const width = 220; const height = 150; const gap = 48;',
      '    const point = { x: left ? card.x - width - gap : card.x + card.width + gap, y: card.y };',
      '    for (let tries = 0; tries < 20 && documentState.nodes.some(function (node) { return node.type !== "section" && point.x < node.x + node.width + 24 && node.x < point.x + width + 24 && point.y < node.y + node.height + 24 && node.y < point.y + height + 24; }); tries++) point.y += height + 32;',
      "    add('image', point, true);",
      '    const slot = documentState.nodes[documentState.nodes.length - 1];',
      "    slot.title = '图片生成槽 · 待生成';",
      '    // Mivo branches keep the source settings so the next step starts from the same pills; the prompt is new work.',
      '    const inherited = generationUi && generationUi.imageParameters(card);',
      "    slot.generationDraft = inherited && Object.keys(inherited).length ? { operation: 'generate', parameters: inherited } : { operation: 'generate' };",
      '    if (left) connectImages(slot, card, false, true); else connectImages(card, slot, false, true);',
      '    if (documentState.edges.some(function (edge) { return edge.from === (left ? slot.id : card.id) && edge.to === (left ? card.id : slot.id); })) return;',
      '    // Connection was refused: drop the slot and its undo entry so the click leaves no trace.',
      '    const reason = error.textContent;',
      '    documentState.nodes = documentState.nodes.filter(function (node) { return node !== slot; });',
      '    past.pop(); selected.clear(); selected.add(card.id); markDirty(); render(); setError(reason);',
      '  }',
      '  function connectImages(from, to, shouldRemember, allowEmptySource) {',
      "    if (from.id === to.id) { setError('不能把图片连到自身。'); return; }",
      "    if (!from.assetPath && !allowEmptySource) { setError('请先生成或上传这张图片，再把它连为参考图。'); return; }",
      "    if (canvasNeedsProcessing(documentState, from)) { setError('请先完成参考图片的生成或处理。'); return; }",
      "    if ((generationUi && (generationUi.isNodeBusy(to.id) || generationUi.hasUnsettledResult(to.id))) || (groupQueue && groupQueue.protects(to.id))) { setError('目标图片正在生成或有未确认的任务，请稍后再连线。'); return; }",
      "    if (documentState.edges.some(function (edge) { return edge.from === from.id && edge.to === to.id; })) { setError(''); return; }",
      "    if (canvasDependents(documentState, to.id).some(function (node) { return node.id === from.id; })) { setError('连线会形成循环引用。'); return; }",
      "    const inputs = documentState.edges.filter(function (edge) { return edge.to === to.id && edge.kind === 'image-variant'; });",
      "    const implicit = !to.assetPath && to.generationDraft && to.generationDraft.sourceImageId !== from.id && !inputs.some(function (edge) { return edge.from === to.generationDraft.sourceImageId; }) && documentState.nodes.find(function (node) { return node.id === to.generationDraft.sourceImageId && node.type === 'image'; });",
      "    if (inputs.length + 1 + (implicit ? 1 : 0) + (to.referenceInput && to.referenceInput.includeSelf ? 1 : 0) > 14) { setError('参考图片最多支持 14 张。'); return; }",
      "    if (documentState.edges.length >= 799) { setError('画布连线已达到容量限制。'); return; }",
      '    if (shouldRemember !== false) remember();',
      '    if (!to.assetPath) {',
      '      // Explicit edges replace the single draft source, so every connected image is submitted in order.',
      "      if (implicit) documentState.edges.push({ id: crypto.randomUUID(), from: implicit.id, to: to.id, kind: 'image-variant' });",
      '      if (to.generationDraft) delete to.generationDraft.sourceImageId;',
      '      to.referenceInput = { includeSelf: false };',
      '    }',
      "    documentState.edges.push({ id: crypto.randomUUID(), from: from.id, to: to.id, kind: 'image-variant' });",
      '    if (to.sectionId) to.templatePending = true;',
      '    invalidateCanvasDependents(documentState, to.id);',
      "    setError('');",
      '    markDirty();',
      '    render();',
      '  }',
      '  function createImageSlot(source) {',
    ].join('\n')
  );
  patch(
    "  document.getElementById('redo').addEventListener('click', function () {\n",
    "  document.getElementById('redo').addEventListener('click', function () { redoEdit(); });\n  function redoEdit() {\n"
  );
  patch(
    '    documentState = next;\n    markDirty();\n    render();\n  });\n',
    '    documentState = next;\n    markDirty();\n    render();\n  }\n'
  );
  patch(
    "  document.getElementById('undo').addEventListener('click', function () {\n",
    "  document.getElementById('undo').addEventListener('click', function () { undoEdit(); });\n  function undoEdit() {\n"
  );
  patch(
    '    documentState = previous;\n    markDirty();\n    render();\n  });\n',
    '    documentState = previous;\n    markDirty();\n    render();\n  }\n'
  );
  patch(
    'group: createSection, connect: connect,',
    'group: createSection, connect: connect, undo: function () { const count = past.length; undoEdit(); return past.length < count; }, redo: function () { const count = future.length; redoEdit(); return future.length < count; }, fillSlot: fillImageSlot, replaceImage: function (id, assetPath) { return placeImageInCard(id, assetPath, true); }, disconnect: function (edge) { if (groupQueue && (groupQueue.protects(edge.from) || groupQueue.protects(edge.to))) return "引用卡片尚未就绪，请稍后再删除连线。"; remember(); unwireEdge(edge); },'
  );
  patch(
    '  const automation = createCanvasAutomationUi({',
    [
      '  function fillImageSlot(id, assetPath) { return placeImageInCard(id, assetPath, false); }',
      '  async function placeImageInCard(id, assetPath, replace) {',
      '    const current = documentState;',
      '    const slot = current && current.nodes.find(function (node) { return node.id === id; });',
      "    if (!slot) throw Object.assign(new Error('图片卡不存在。'), { code: 'NOT_FOUND' });",
      '    const previous = slot.assetPath;',
      "    if (slot.type !== 'image' || Boolean(previous) !== replace) throw Object.assign(new Error(replace ? '只能替换已有图片。' : '只能回填空图片槽。'), { code: 'INVALID_ARGS' });",
      "    const named = (assetPath.split('/').pop().replace(/\\.[^.]+$/, '') || '图片').slice(0, 80);",
      // Local canvas images are stored as canvas-<uuid>; that internal name is not a useful title.
      "    const title = /^canvas-[a-f0-9-]{36}$/i.test(named) ? '图片' : named;",
      '    // Nothing has changed yet, so host rejections and decode failures mean "not executed".',
      "    const rejected = function (error) { if (error && !error.code) error.code = 'INVALID_ARGS'; throw error; };",
      '    const versions = store.mediaVersions ? await store.mediaVersions([assetPath]).catch(rejected) : undefined;',
      "    const prepared = await prepareCanvasImportedNode(current.id, { assetPath: assetPath, kind: 'image', title: title }, store.mediaUrl).catch(rejected);",
      "    if (prepared.type !== 'image' || !prepared.assetPath) throw Object.assign(new Error('宿主没有返回图片素材。'), { code: 'INVALID_ARGS' });",
      '    await loadMedia(prepared.assetPath);',
      "    if (documentState !== current || !current.nodes.includes(slot) || slot.assetPath !== previous) throw Object.assign(new Error('画布或图片卡已变化，未写入。'), { code: 'NOT_FOUND' });",
      '    remember();',
      '    // In place: id, position, width and connections stay; height follows the image ratio.',
      '    if (!replace) slot.title = prepared.title || title;',
      '    slot.assetPath = prepared.assetPath;',
      '    if (prepared.imageInfo) slot.imageInfo = prepared.imageInfo; else delete slot.imageInfo;',
      '    if (versions && versions[prepared.assetPath]) slot.assetVersion = { path: prepared.assetPath, version: versions[prepared.assetPath] }; else delete slot.assetVersion;',
      '    delete slot.generationDraft;',
      '    delete slot.generation;',
      '    delete slot.sourceSnapshot;',
      '    delete slot.sourceSnapshots;',
      '    fitImageCard(slot);',
      '    canvasLogs.add((replace ? "替换图片：" : "回填图片：") + slot.title + " · " + prepared.assetPath, "info", current.id);',
      '  }',
      '  const automation = createCanvasAutomationUi({',
    ].join('\n')
  );
  patch(
    'query: generationState && generationState.canQuery && !nodeBusy ? function () { return generationUi.queryNode(node.id); } : undefined });',
    "query: generationState && generationState.canQuery && !nodeBusy ? function () { return generationUi.queryNode(node.id); } : undefined, retry: node.type === 'image' && generationState && generationState.canRetry && !nodeBusy && !templateWorkflow.isMember(node.id) ? function () { return generationUi.retryImage(node.id); } : undefined });"
  );
  patch(
    '  wireUi = createCanvasWireUi({',
    [
      '  function removeEdge(edge) {',
      '    if (!documentState || documentState.edges.indexOf(edge) < 0) return;',
      "    if (['first-frame', 'image-variant', 'workflow-step'].indexOf(edge.kind) < 0 && !(audioJobsUi && edge.kind === 'audio-source' && !audioJobsUi.isBusy(edge.to))) { setError('只能删除图片参考连线，派生产物来源请保留。'); return; }",
      "    if ((groupQueue && (groupQueue.protects(edge.from) || groupQueue.protects(edge.to))) || (generationUi && (generationUi.isNodeBusy(edge.to) || generationUi.hasUnsettledResult(edge.to)))) { setError('引用卡片尚未就绪，请稍后再删除连线。'); return; }",
      '    remember();',
      '    unwireEdge(edge);',
      "    setError('');",
      '    markDirty();',
      '    render();',
      '  }',
      // Shared by the wire UI and the Agent disconnect command so one host gives one result.
      '  function unwireEdge(edge) {',
      '    documentState.edges = documentState.edges.filter(function (item) { return item !== edge; });',
      "    if (edge.kind === 'workflow-step') return;",
      '    const target = documentState.nodes.find(function (node) { return node.id === edge.to; });',
      '    const unwired = target && !documentState.edges.some(function (item) { return item.from === edge.from && item.to === edge.to; });',
      // A draft source would otherwise re-add the deleted reference on the next generation.
      '    if (unwired && target.generationDraft) { if (target.generationDraft.sourceImageId === edge.from) delete target.generationDraft.sourceImageId; if (target.generationDraft.sourceImageIds) { target.generationDraft.sourceImageIds = target.generationDraft.sourceImageIds.filter(function (id) { return id !== edge.from; }); if (!target.generationDraft.sourceImageIds.length) delete target.generationDraft.sourceImageIds; } }',
      // Local template members (no draft) keep their original upstream input rule.
      "    if (unwired && !target.assetPath && target.type === 'image' && (canvasWeb || target.generationDraft)) target.referenceInput = target.referenceInput || { includeSelf: false };",
      '    if (canvasWeb) {',
      // An AI result regenerates from its recorded inputs only until a wire is cut; then the remaining wires are its inputs.
      "      if (unwired && target.type === 'image' && target.assetPath && target.generation && !target.referenceInput && !target.mergeIcons && !target.uiAtlasPrelayout && !documentState.nodes.some(function (item) { return item.id === target.sectionId && item.templateId; })) target.referenceInput = { includeSelf: false };",
      // Web wires are relationships: forget the source snapshot so the kept image and its dependents stay current.
      '      if (unwired && target.sourceSnapshots) { target.sourceSnapshots = target.sourceSnapshots.filter(function (item) { return item.nodeId !== edge.from; }); if (!target.sourceSnapshots.length) delete target.sourceSnapshots; }',
      '      if (unwired && target.sourceSnapshot && target.sourceSnapshot.nodeId === edge.from) { if (target.sourceSnapshots) target.sourceSnapshot = target.sourceSnapshots[0]; else delete target.sourceSnapshot; }',
      '    } else {',
      '      if (target && target.sectionId) target.templatePending = true;',
      '      invalidateCanvasDependents(documentState, edge.to);',
      '    }',
      '  }',
      '  wireUi = createCanvasWireUi({',
    ].join('\n')
  );
  patch(
    '    select: function () { selected.clear(); }, remember: remember, changed: markDirty, render: render });',
    "    select: function () { selected.clear(); }, remember: remember, changed: markDirty, render: render, remove: canvasFeatureEnabled(host, 'connectors') ? removeEdge : undefined });"
  );
  patch(
    '    templateUi.context(contextMenu);',
    "    if (canvasFeatureEnabled(host, 'templates')) templateUi.context(contextMenu);"
  );
  patch(
    'resourceExport.context(contextMenu, card && selected.size === 1 ? documentState.nodes.find(function (node) { return node.id === card.dataset.id; }) : undefined);',
    "resourceExport.context(contextMenu, card && selected.size === 1 ? documentState.nodes.find(function (node) { return node.id === card.dataset.id && ((node.type === 'image' && !canvasWeb) || canvasFeatureEnabled(host, 'resourceExport')); }) : undefined);"
  );
  patch(
    '  resourceExport = createCanvasResourceExport({ deliver: deliverResource,',
    "  resourceExport = createCanvasResourceExport({ uiEditor: canvasFeatureEnabled(host, 'uiEditor'), deliver: deliverResource,"
  );
  patch(
    '      if (modelUi) modelUi.render(card, node);',
    "      if (modelUi && canvasFeatureEnabled(host, 'model3d')) modelUi.render(card, node);"
  );
  patch(
    '  void boot().catch',
    [
      "  [['templates', ['add-template']], ['uiRecognition', ['add-ui-recognition']], ['video', ['add-video-source', 'add-video', 'video-history']], ['sections', ['create-section']]].forEach(function (entry) {",
      '    if (canvasFeatureEnabled(host, entry[0])) return;',
      '    entry[1].forEach(function (id) { const element = document.getElementById(id); if (element) { element.hidden = true; element.style.display = "none"; } });',
      '  });',
      "  if (!canvasFeatureEnabled(host, 'video')) contextMenu.querySelectorAll('[data-canvas-action=\"add-video\"]').forEach(function (item) { item.remove(); });",
      '  void boot().catch',
    ].join('\n')
  );
  return page;
}
/** Web-only interaction: four-corner resize, chat/cutout actions, blank menu, fit area, dock state. */
function applyWebInteractionPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch('  function startResize(event, id) {', '  function startResize(event, id, corner) {');
  // Keep trackpad panning while discrete mouse-wheel events zoom around the cursor.
  patch(
    '    const next = Math.min(4, Math.max(0.15, before * (event.deltaY > 0 ? 0.9 : 1.1)));',
    [
      '    const wheelUnit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;',
      "    if (canvasWeb && typeof hideContextMenu === 'function') hideContextMenu();",
      '    if (canvasWeb && canvasWheelInput(event, workspace ? workspace.wheelMode() : "auto") === "pan") {',
      // Shift+wheel on a mouse scrolls sideways; macOS already reports it as deltaX.
      '      const sideways = event.shiftKey && !event.deltaX;',
      '      documentState.viewport.x -= (sideways ? event.deltaY : event.deltaX) * wheelUnit;',
      '      documentState.viewport.y -= (sideways ? 0 : event.deltaY) * wheelUnit;',
      '      scheduleViewport();',
      '      return;',
      '    }',
      // Canvas pinch is a bit quicker than the UI editor's default rate.
      '    const wheelStep = canvasWeb ? canvasWheelZoomFactor(event, 0.008) : event.deltaY > 0 ? 0.9 : 1.1;',
      '    const next = Math.min(4, Math.max(0.15, before * wheelStep));',
    ].join('\n')
  );
  // Wheel, pinch and drag panning only move the view: a full render per event rebuilt every card,
  // wire and the composer. Paint transforms once per frame; render and save once the gesture idles.
  patch(
    "  board.addEventListener('wheel', function (event) {",
    [
      // var: render() may run before this point in the page script and reads viewportDrawn.
      '  var viewportFrame = 0;',
      '  var viewportSettle = 0;',
      '  var viewportDrawn = null;',
      '  function scheduleViewport() {',
      '    if (!canvasWeb) { markDirty(); render(); return; }',
      '    if (!viewportFrame) viewportFrame = requestAnimationFrame(paintViewport);',
      '    clearTimeout(viewportSettle);',
      '    viewportSettle = setTimeout(settleViewport, 160);',
      '  }',
      '  function paintViewport() {',
      '    viewportFrame = 0;',
      '    if (!documentState) return;',
      '    const view = documentState.viewport;',
      "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';",
      // Wires are drawn in board pixels for viewportDrawn; map them to the new view until settle.
      '    if (viewportDrawn) {',
      '      const k = view.scale / viewportDrawn.scale;',
      "      wires.style.transformOrigin = '0 0';",
      "      wires.style.overflow = 'visible';",
      "      wires.style.transform = 'translate(' + (view.x - viewportDrawn.x * k) + 'px,' + (view.y - viewportDrawn.y * k) + 'px) scale(' + k + ')';",
      '    }',
      // Selected-wire controls redraw on hover at the live view, so a mapping would apply twice;
      // hide them for the gesture and let the settle render bring them back.
      "    const wireControls = board.querySelector(':scope > .wire-controls');",
      "    if (wireControls) wireControls.style.visibility = 'hidden';",
      "    if (typeof positionSelectionToolbar === 'function') positionSelectionToolbar();",
      '  }',
      '  function settleViewport() {',
      '    viewportSettle = 0;',
      '    if (viewportFrame) { cancelAnimationFrame(viewportFrame); viewportFrame = 0; }',
      '    markDirty();',
      '    render();',
      '  }',
      "  board.addEventListener('wheel', function (event) {",
    ].join('\n')
  );
  patch(
    "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    ",
    "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    viewportDrawn = { x: view.x, y: view.y, scale: view.scale };\n    wires.style.transform = '';\n    const settledWireControls = board.querySelector(':scope > .wire-controls');\n    if (settledWireControls) settledWireControls.style.visibility = '';\n    "
  );
  patch(
    '    documentState.viewport.y = point.y - worldY * next;\n    markDirty();\n    render();\n  }, { passive: false });',
    '    documentState.viewport.y = point.y - worldY * next;\n    scheduleViewport();\n  }, { passive: false });'
  );
  patch(
    '      documentState.viewport.y = drag.oy + event.clientY - drag.y;\n      markDirty();\n      render();\n    }',
    '      documentState.viewport.y = drag.oy + event.clientY - drag.y;\n      scheduleViewport();\n    }'
  );
  // Web: lucide download (stroke 2) on the image download menu; the default page keeps its glyph.
  patch(
    'trigger.innerHTML = \'<svg width=18 height=18 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=1.8 aria-hidden=true><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>\';',
    'trigger.innerHTML = canvasWeb ? \'<svg width=16 height=16 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round aria-hidden=true><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg>\' : \'<svg width=18 height=18 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=1.8 aria-hidden=true><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>\';'
  );
  patch(
    "drag = { kind: 'resize', id: id, x: event.clientX, y: event.clientY, width: node.width, height: node.height, moved: false };",
    "drag = { kind: 'resize', id: id, x: event.clientX, y: event.clientY, width: node.width, height: node.height, left: node.x, top: node.y, corner: corner || 'se', moved: false };"
  );
  patch(
    [
      '        const widthDelta = dimensions && dimensions.height > 0 && Math.abs(dy) > Math.abs(dx) ? dy * dimensions.width / dimensions.height : dx;',
      '        const markSize = node.type === "mark";',
      '        node.width = Math.min(markSize ? 8000 : 2000, Math.max(markSize ? 8 : 120, drag.width + widthDelta));',
      '        node.height = Math.min(markSize ? 8000 : 2000, Math.max(markSize ? 8 : 100, drag.height + dy));',
    ].join('\n'),
    [
      "        const corner = drag.corner || 'se'; const sx = corner.indexOf('w') >= 0 ? -1 : 1; const sy = corner.indexOf('n') >= 0 ? -1 : 1;",
      '        const ex = dx * sx; const ey = dy * sy;',
      '        const widthDelta = dimensions && dimensions.height > 0 && Math.abs(ey) > Math.abs(ex) ? ey * dimensions.width / dimensions.height : ex;',
      '        const markSize = node.type === "mark";',
      '        node.width = Math.min(markSize ? 8000 : 2000, Math.max(markSize ? 8 : 120, drag.width + widthDelta));',
      '        node.height = Math.min(markSize ? 8000 : 2000, Math.max(markSize ? 8 : 100, drag.height + ey));',
      // West/north corners pin the opposite edge, so the ratio-fitted size must be known first.
      "        if (sx < 0 || sy < 0) { fitImageCard(node); if (node.type === 'video-source') fitVideoCard(node); if (sx < 0) node.x = drag.left + drag.width - node.width; if (sy < 0) node.y = drag.top + drag.height - node.height; }",
    ].join('\n')
  );
  patch(
    'upload: requestImageImport, busy:',
    'upload: requestImageImport, uploadAudio: { available: function (node) { return Boolean(document.getElementById("audio-file") && canvasFillableSlot(node)); }, pick: function (node, event) { requestWebAudioPicker(event, null, node); } }, resize: function (event, id, corner) { startResize(event, id, corner); }, busy:'
  );
  // Selection menu: optional chat hand-off and the cutout feature key.
  patch(
    "if (canvasFeatureEnabled(host, 'imageEditing')) actionButton('去纯色背景', function () { void openLocalImage(node, 'cutout'); });",
    // Web 抠图 is one click with the editor defaults; the default page keeps the full editor.
    "if (host.addToChat) { const chat = actionButton('加入对话', function () { void addSelectionToChat([node]); }); if (canvasWeb) canvasWebIconAction(chat, 'chat'); }\n        if (canvasFeatureEnabled(host, 'cutout')) { const cutout = actionButton(canvasWeb ? '抠图' : '去纯色背景', function () { if (canvasWeb) void quickCutout(node); else void openLocalImage(node, 'cutout'); }); if (canvasWeb) { canvasWebIconAction(cutout, 'cutout'); const adjust = actionButton('调整抠图', function () { void adjustCutout(node); }); adjust.classList.add('web-cutout-adjust'); canvasWebIconAction(adjust, 'chevron'); } }"
  );
  patch(
    'if (chosen.length !== 1 || !generationUi || ',
    "if (chosen.length > 1 && host.addToChat && chosen.some(function (item) { return item.type === 'image' && item.assetPath; })) { selectionToolbar.hidden = true; selectionMenu.hidden = false; const actions = document.createElement('div'); actions.className = 'selection-actions'; const button = document.createElement('button'); button.type = 'button'; button.textContent = '加入对话'; if (canvasWeb) canvasWebIconAction(button, 'chat'); button.addEventListener('click', function (event) { event.stopPropagation(); void addSelectionToChat(chosen); }); actions.append(button); selectionMenu.append(actions); positionSelectionToolbar(); return; }\n      if (chosen.length !== 1 || !generationUi || "
  );
  patch(
    [
      "    const card = world.querySelector('.card.selected');",
      '    if (!card) { selectionMenu.hidden = true; selectionToolbar.hidden = true; return; }',
      '    const bounds = board.getBoundingClientRect();',
      '    const anchor = card.getBoundingClientRect();',
    ].join('\n'),
    [
      "    const cards = Array.from(world.querySelectorAll('.card.selected'));",
      '    if (!cards.length) { selectionMenu.hidden = true; selectionToolbar.hidden = true; return; }',
      '    const bounds = board.getBoundingClientRect();',
      // A multi-selection menu centres over the whole group; one card yields its own rect.
      '    const rects = cards.map(function (item) { return item.getBoundingClientRect(); });',
      '    const anchorLeft = Math.min.apply(null, rects.map(function (rect) { return rect.left; })); const anchorTop = Math.min.apply(null, rects.map(function (rect) { return rect.top; }));',
      '    const anchorRight = Math.max.apply(null, rects.map(function (rect) { return rect.right; })); const anchorBottom = Math.max.apply(null, rects.map(function (rect) { return rect.bottom; }));',
      '    const anchor = { left: anchorLeft, top: anchorTop, right: anchorRight, bottom: anchorBottom, width: anchorRight - anchorLeft, height: anchorBottom - anchorTop };',
    ].join('\n')
  );
  patch(
    '  async function importProjectAsset(input, at) {',
    [
      '  async function addSelectionToChat(nodes) {',
      "    const items = nodes.filter(function (item) { return item.type === 'image' && item.assetPath && !(generationUi && generationUi.isNodeBusy(item.id)); }).map(function (item) { return { nodeId: item.id, assetPath: item.assetPath }; });",
      "    if (!items.length) { setError('请选择已有图片的卡片。'); return; }",
      "    try { await host.addToChat(items); setError('已加入对话：' + items.length + ' 张图片', 'info'); } catch (caught) { setError((caught && caught.message) || '加入对话失败'); }",
      '  }',
      '  async function addPickedProjectImages(point) {',
      '    if (!host.pickProjectImages || !documentState || host.readOnly) return;',
      '    const reason = hostEditBlocked(); if (reason) { setError(reason); return; }',
      '    const current = documentState;',
      '    let picked;',
      "    try { picked = await host.pickProjectImages(); } catch (caught) { setError((caught && caught.message) || '素材库读取失败'); return; }",
      '    if (documentState !== current || !Array.isArray(picked) || !picked.length) return;',
      '    let at = point || nextPlacement("image"); let added = 0;',
      '    pendingAssetImports++; publishDirty();',
      '    try {',
      '      for (const item of picked.slice(0, 20)) {',
      '        if (documentState !== current) break;',
      "        const named = typeof item.name === 'string' ? item.name.trim().replace(/\\.[^.]+$/, '') : '';",
      // Hosts may return project videos too; kind defaults by folder so older hosts keep working.
      "        const kind = item.kind === 'audio' ? 'audio' : item.kind === 'video' || (!item.kind && /^assets\\/video\\//.test(String(item.path || ''))) ? 'video' : 'image';",
      "        if (kind === 'audio' && !canvasProjectAudioEnabled()) continue;",
      "        if (kind === 'video' && !canvasFeatureEnabled(host, 'video')) continue;",
      "        const title = (named || String(item.path || '').split('/').pop().replace(/\\.[^.]+$/, '') || (kind === 'audio' ? '音频' : kind === 'video' ? '视频' : '图片')).slice(0, 80);",
      '        await importProjectAsset({ assetPath: item.path, kind: kind, title: title }, at);',
      '        const node = current.nodes[current.nodes.length - 1];',
      '        at = { x: node.x + node.width + 32, y: node.y }; added++;',
      '      }',
      "      setError('');",
      "    } catch (caught) { setError((added ? '已添加 ' + added + ' 个素材；' : '') + ((caught && caught.message) || '素材导入失败')); }",
      '    finally { finishAssetImport(); render(); }',
      '  }',
      '  async function importProjectAsset(input, at) {',
    ].join('\n')
  );
  // Web image-card menu mirrors the selection icons; hidden for other cards and the blank canvas.
  patch(
    '<button type="button" data-canvas-action="duplicate" data-menu-scope="card">复制卡片</button>',
    '<button type="button" data-canvas-action="add-to-chat" data-menu-scope="image" hidden>加入对话</button><button type="button" data-canvas-action="quick-cutout" data-menu-scope="image" hidden>抠图</button><button type="button" data-canvas-action="adjust-cutout" data-menu-scope="image" hidden>调整抠图</button><button type="button" data-canvas-action="download-image" data-menu-scope="image" hidden>下载</button><button type="button" data-canvas-action="duplicate" data-menu-scope="card">复制卡片</button>'
  );
  patch(
    '    cardActions.forEach(function (item) { item.hidden = !card; });',
    [
      '    cardActions.forEach(function (item) { item.hidden = !card; });',
      '    const menuNode = card && documentState && documentState.nodes.find(function (item) { return item.id === card.dataset.id; });',
      "    contextImage = canvasWeb && menuNode && menuNode.type === 'image' && menuNode.assetPath && !(generationUi && generationUi.isNodeBusy(menuNode.id)) ? menuNode : null;",
      "    contextMenu.querySelectorAll('[data-menu-scope=image]').forEach(function (item) { const kind = item.dataset.canvasAction; item.hidden = !contextImage || (kind === 'add-to-chat' && !host.addToChat) || ((kind === 'quick-cutout' || kind === 'adjust-cutout') && !canvasFeatureEnabled(host, 'cutout')); });",
    ].join('\n')
  );
  patch(
    '  function hideContextMenu() { contextMenu.hidden = true; }',
    '  let contextImage = null;\n  function hideContextMenu() { contextMenu.hidden = true; }'
  );
  patch(
    "    if (value === 'duplicate') { duplicateSelected(); return; }",
    [
      "    if (value === 'add-to-chat') { if (contextImage && host.addToChat) void addSelectionToChat([contextImage]); return; }",
      "    if (value === 'quick-cutout') { if (contextImage) void quickCutout(contextImage); return; }",
      "    if (value === 'adjust-cutout') { if (contextImage) void adjustCutout(contextImage); return; }",
      "    if (value === 'download-image' || value === 'download-image-jpg') { if (contextImage) void resourceExport.download(contextImage, value === 'download-image-jpg' ? 'jpg' : 'png'); return; }",
      "    if (value === 'duplicate') { duplicateSelected(); return; }",
    ].join('\n')
  );
  // Blank-canvas menu: click-point slot, local upload and the optional project-asset picker.
  patch(
    'data-canvas-action="add-generation" data-menu-scope="blank">新建图片卡片</button>',
    'data-canvas-action="add-generation" data-menu-scope="blank">新建图片卡片</button><button type="button" data-canvas-action="upload-image" data-menu-scope="blank">上传图片</button><button type="button" data-canvas-action="pick-project-images" data-menu-scope="blank">从素材库添加</button>'
  );
  patch(
    "if (value === 'add-generation') { createBlankImageSlot(); return; }",
    [
      "if (value === 'add-generation') { if (canvasWeb && pendingPlacement) createImageSlotAt(pendingPlacement); else createBlankImageSlot(); pendingPlacement = null; return; }",
      "    if (value === 'upload-image') { if (documentState) { pendingImageImport = { canvasId: documentState.id, create: true, point: pendingPlacement }; file.click(); } pendingPlacement = null; return; }",
      "    if (value === 'pick-project-images') { const point = pendingPlacement; pendingPlacement = null; void addPickedProjectImages(point); return; }",
    ].join('\n')
  );
  patch(
    "  function createBlankImageSlot() {\n    add('image', nextPlacement('image'), true);",
    "  function createBlankImageSlot() { createImageSlotAt(nextPlacement('image')); }\n  function createImageSlotAt(point) {\n    add('image', point, true);"
  );
  patch(
    'request.create && documentState && documentState.id === request.canvasId) { createBlankImageSlot();',
    'request.create && documentState && documentState.id === request.canvasId) { if (request.point) createImageSlotAt(request.point); else createBlankImageSlot();'
  );
  patch(
    "  if (!canvasFeatureEnabled(host, 'video')) contextMenu.querySelectorAll",
    [
      // Web blank menu: 新建 entries first, then a separator and the upload / library entries.
      '  if (canvasWeb) {',
      "    const blankItem = function (action) { return contextMenu.querySelector('[data-canvas-action=\"' + action + '\"][data-menu-scope=blank]'); };",
      "    const uploadVideo = blankItem('import-video'); if (uploadVideo) uploadVideo.textContent = '上传视频';",
      "    const first = blankItem('add-generation');",
      "    if (first) { const separator = document.createElement('div'); separator.className = 'canvas-menu-separator'; separator.setAttribute('role', 'separator'); separator.dataset.menuScope = 'blank';",
      "      const order = [blankItem('add-generation'), blankItem('add-video'), blankItem('generate-audio'), separator, blankItem('upload-image'), blankItem('import-video'), blankItem('upload-audio'), blankItem('pick-project-images')].filter(Boolean);",
      "      const anchor = document.createComment('blank-menu'); first.before(anchor); order.forEach(function (item) { anchor.before(item); }); anchor.remove(); }",
      '  }',
      '  if (!canvasWeb) contextMenu.querySelectorAll(\'[data-canvas-action="upload-image"]\').forEach(function (item) { item.remove(); });',
      '  if (!host.pickProjectImages) contextMenu.querySelectorAll(\'[data-canvas-action="pick-project-images"]\').forEach(function (item) { item.remove(); });',
      "  if (!canvasFeatureEnabled(host, 'video')) contextMenu.querySelectorAll",
    ].join('\n')
  );
  // Web slots render at a CSS min size above node.width/height, so fit must use the drawn size.
  patch(
    [
      '    const right = Math.max.apply(null, documentState.nodes.map(function (node) { return node.x + node.width; }));',
      '    const bottom = Math.max.apply(null, documentState.nodes.map(function (node) { return node.y + node.height; }));',
    ].join('\n'),
    [
      "    const drawn = function (node, key) { const card = world.querySelector('.card[data-id=\"' + node.id + '\"]'); return Math.max(node[key], canvasWeb && card ? (key === 'width' ? card.offsetWidth : card.offsetHeight) : 0); };",
      "    const right = Math.max.apply(null, documentState.nodes.map(function (node) { return node.x + drawn(node, 'width'); }));",
      "    const bottom = Math.max.apply(null, documentState.nodes.map(function (node) { return node.y + drawn(node, 'height'); }));",
    ].join('\n')
  );
  // Fit: both appearances float the tool dock (and the flow hint) over the board, so fit into
  // what stays visible with 32px margins; group bars are still reserved below.
  patch(
    [
      '    function place(bar) {',
      '      const scale = Math.min(4, Math.max(0.15, Math.min((board.clientWidth - 64) / width, (board.clientHeight - 64 - bar) / height)));',
      '      documentState.viewport.scale = scale;',
      '      documentState.viewport.x = (board.clientWidth - width * scale) / 2 - left * scale;',
      '      documentState.viewport.y = (board.clientHeight - bar - height * scale) / 2 - top * scale;',
    ].join('\n'),
    [
      '    const boardRect = board.getBoundingClientRect();',
      "    const area = canvasWebFitArea({ left: boardRect.left, top: boardRect.top, width: board.clientWidth, height: board.clientHeight }, Array.from(document.querySelectorAll('.workspace-toolbar, #template-flow:not([hidden])')).map(function (item) { return item.getBoundingClientRect(); }).filter(function (rect) { return rect.width > 0 && rect.height > 0; }), 32);",
      '    function place(bar) {',
      '      const scale = Math.min(4, Math.max(0.15, Math.min(area.width / width, (area.height - bar) / height)));',
      '      documentState.viewport.scale = scale;',
      '      documentState.viewport.x = area.x + (area.width - width * scale) / 2 - left * scale;',
      '      documentState.viewport.y = area.y + (area.height - bar - height * scale) / 2 - top * scale;',
    ].join('\n')
  );
  // Dock save button carries the save state; the separate status glyph is hidden in Web.
  patch(
    'function setStatus(text) { status.textContent = text;',
    [
      'var canvasSaveFailed = false;',
      '  function syncCanvasSaveState(text) {',
      "    const button = canvasWeb && document.getElementById('save'); if (!button) return;",
      "    const state = text === '保存中…' ? 'saving' : text === '已保存' ? 'saved' : canvasSaveFailed ? 'failed' : 'unsaved';",
      "    const label = { saving: '正在保存…', saved: '已保存', failed: '保存失败，点击重试', unsaved: '有未保存修改，点击保存' }[state];",
      "    const keys = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘S' : 'Ctrl+S';",
      "    button.dataset.saveState = state; button.title = label + '（' + keys + '）'; button.dataset.webTip = button.title; button.setAttribute('aria-label', '保存画布：' + label);",
      '  }',
      '  function setStatus(text) { syncCanvasSaveState(text); status.textContent = text;',
    ].join('\n')
  );
  patch(
    'saveFailed = false; setStatus(',
    'saveFailed = false; canvasSaveFailed = false; setStatus('
  );
  patch(
    "      setStatus('未保存');\n      saveFailed = true;",
    "      canvasSaveFailed = true; setStatus('未保存');\n      saveFailed = true;"
  );
  patch(
    "    if (space || event.button === 1) {\n      if (event.target.closest && event.target.closest('textarea, input, button')) return;\n",
    "    if (space || event.button === 1) {\n      if (event.target.closest && event.target.closest('textarea, input, button')) return;\n      if (canvasWeb) board.classList.add('grabbing');\n"
  );
  // The <details> menu is fixed-positioned, but the frosted menu's backdrop-filter re-anchors and clips it, so Web downloads PNG directly.
  patch(
    '        download.append(trigger, formats); actions.append(download);',
    "        if (canvasWeb) canvasWebIconAction(actionButton('下载图片', function () { void resourceExport.download(node, 'png'); }), 'download'); else { download.append(trigger, formats); actions.append(download); }"
  );
  return page;
}
/** Web-only video, sequence and group entries: icon actions, slot composer and group menus. */
function applyWebMediaPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  // The player selects without re-rendering (keeps playback), so Web chrome is redrawn in place.
  const decorate =
    '    if (canvasWeb) decorateCanvasWebCards({ world: world, doc: documentState, selected: selected, upload: requestImageImport, uploadAudio: { available: function (node) { return Boolean(document.getElementById("audio-file") && canvasFillableSlot(node)); }, pick: function (node, event) { requestWebAudioPicker(event, null, node); } }, resize: function (event, id, corner) { startResize(event, id, corner); }, busy: function (id) { return Boolean(generationUi && (generationUi.isNodeBusy(id) || generationUi.hasUnsettledResult(id))); } });';
  patch(decorate, '    decorateWebCards();');
  patch(
    '  function fitVideoCard(node) {',
    '  function decorateWebCards() {\n' + decorate + '\n  }\n  function fitVideoCard(node) {'
  );
  patch(
    "          card.classList.add('selected'); renderSelectionToolbar();",
    "          card.classList.add('selected'); decorateWebCards(); renderSelectionToolbar();"
  );
  // The log bar is collapsed in Web, so 视频历史 lives in the dock's ··· menu instead.
  patch(
    '  void boot().then(',
    "  if (canvasWeb && canvasFeatureEnabled(host, 'video')) { const moreMenu = document.querySelector('.workspace-more .workspace-menu-panel'); if (moreMenu) moreMenu.append(videoHistoryButton); }\n  if (canvasWeb) { installWebAudioPicker(); syncWebAudioHistory(); syncWebNewAudioCard(); }\n  void boot().then("
  );
  patch(
    "if (canvasWeb) document.documentElement.classList.add('canvas-appearance-web');",
    // Web names the entries after what they create, matching the right-click and selection labels.
    "if (canvasWeb) { document.documentElement.classList.add('canvas-appearance-web'); document.getElementById('add-video').textContent = '新建视频卡片'; document.getElementById('create-section').textContent = '分组'; }"
  );
  patch(
    "if (canvasFeatureEnabled(host, 'video')) actionButton('视频生成', function () { createVideoSlot(node); }, selectionAction === 'video');",
    // Web pairs 图片生成 with 视频生成; it creates the same connected slot as the side + 「图片卡片」.
    "if (canvasWeb) { const imageGenerate = actionButton('图片生成', function () { createLinkedSlot(node.id, false, true); }, false, canvasCapabilityReason(store, 'imageGeneration')); canvasWebIconAction(imageGenerate, 'image'); }\n        if (canvasFeatureEnabled(host, 'video')) { const video = actionButton('视频生成', function () { createVideoSlot(node); }, selectionAction === 'video'); if (canvasWeb) canvasWebIconAction(video, 'video'); }"
  );
  patch(
    "if (canvasFeatureEnabled(host, 'video')) actionButton(editingTemplateVideo ? '编辑视频' : '生成视频', function () { selectionAction = selectionAction === 'video' ? '' : 'video'; render(); }, selectionAction === 'video'); if (node.type === 'video-source' && node.assetPath && canvasFeatureEnabled(host, 'sequence')) actionButton('拆序列帧', function () { sequenceUi.createFromVideo(node.id); }); }",
    // Web video results open their composer on selection (like image results), so no separate 生成视频 button.
    "const generate = !canvasFeatureEnabled(host, 'video') || canvasWeb && node.type === 'video-source' ? null : actionButton(editingTemplateVideo ? '编辑视频' : '生成视频', function () { selectionAction = selectionAction === 'video' ? '' : 'video'; render(); }, selectionAction === 'video'); if (generate && canvasWeb) canvasWebIconAction(generate, 'video'); if (node.type === 'video-source' && node.assetPath && canvasFeatureEnabled(host, 'sequence')) { const split = actionButton('拆序列帧', function () { sequenceUi.createFromVideo(node.id); }); if (canvasWeb) canvasWebIconAction(split, 'sequence'); } }"
  );
  // An empty Web video slot behaves like an image slot: selecting it opens its composer directly.
  patch(
    '      selectionMenu.hidden = emptyImage || restricted;',
    "      const webVideoSlot = canvasWeb && node.type === 'video';\n      selectionMenu.hidden = emptyImage || restricted || webVideoSlot;"
  );
  // A generated Web video result works like an AI image result: selecting it shows its prompt composer.
  patch(
    '|| (canvasWeb && canvasWebSlot(node));',
    "|| (canvasWeb && canvasWebSlot(node)) || webVideoSlot || (canvasWeb && node.type === 'video-source' && Boolean(node.assetPath && node.generation));"
  );
  patch(
    'if (chosen.length > 1 && host.addToChat && chosen.some(',
    [
      "if (canvasWeb && chosen.length > 1 && canvasFeatureEnabled(host, 'sections') && chosen.some(function (item) { return item.type !== 'section'; })) {",
      "        selectionToolbar.hidden = true; selectionMenu.hidden = false; const actions = document.createElement('div'); actions.className = 'selection-actions';",
      "        const webAction = function (label, icon, action) { const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.addEventListener('click', function (event) { event.stopPropagation(); action(); }); actions.append(canvasWebIconAction(button, icon)); };",
      "        if (host.addToChat && chosen.some(function (item) { return item.type === 'image' && item.assetPath; })) webAction('加入对话', 'chat', function () { void addSelectionToChat(chosen); });",
      "        webAction('分组', 'group', createSection);",
      '        selectionMenu.append(actions); positionSelectionToolbar(); return;',
      '      }',
      '      if (chosen.length > 1 && host.addToChat && chosen.some(',
    ].join('\n')
  );
  patch(
    '      if (chosen.length === 1 && chosen[0].type === "mark") {',
    [
      "      if (canvasWeb && chosen.length===1 && chosen[0].uiSplitRole && uiSplitController) { const owner=documentState.nodes.find(function(n){return n.id===chosen[0].sectionId && n.uiSplit;}); if(owner){selectionToolbar.hidden=true;selectionMenu.hidden=false;const acts=document.createElement('div');acts.className='selection-actions';const b=document.createElement('button');b.type='button';b.textContent='整理与返修';b.onclick=function(){uiSplitController.openStudio(owner);};acts.append(canvasWebIconAction(b,'editor'));selectionMenu.append(acts);positionSelectionToolbar();return;} }",
      "      if (canvasWeb && chosen.length === 1 && chosen[0].type === 'section' && canvasFeatureEnabled(host, 'sections')) {",
      "        selectionToolbar.hidden = true; selectionMenu.hidden = false; const actions = document.createElement('div'); actions.className = 'selection-actions';",
      "        [['取消分组', 'ungroup', function () { ungroupSection(chosen[0].id); }], ['删除分组', 'trash', function () { deleteSection(chosen[0].id); }]].forEach(function (entry) { const button = document.createElement('button'); button.type = 'button'; button.textContent = entry[0]; button.disabled = Boolean(entry[3]); button.addEventListener('click', function (event) { event.stopPropagation(); if (button.disabled) return; entry[2](); }); actions.append(canvasWebIconAction(button, entry[1])); });",
      '        selectionMenu.append(actions); positionSelectionToolbar(); return;',
      '      }',
      '      if (chosen.length === 1 && chosen[0].type === "mark") {',
    ].join('\n')
  );
  patch(
    '  function duplicateSelected() {',
    [
      // Ungroup keeps the members where they are; removeNodes already clears their sectionId.
      '  function ungroupSection(id) {',
      "    const section = documentState && documentState.nodes.find(function (node) { return node.id === id && node.type === 'section'; });",
      '    if (!section) return;',
      '    if (groupQueue && groupQueue.isBusy) { setError("请先停止分组队列，再调整分组。"); return; }',
      '    if (protectTemplateSelection()) return;',
      '    const members = documentState.nodes.filter(function (node) { return node.sectionId === id; }).map(function (node) { return node.id; });',
      '    remember();',
      "    const splitGroup = section.uiSplit && section.uiSplit.layout === 'group';",
      '    if (splitGroup) documentState.nodes.forEach(function (node) {',
      '      if (node.sectionId !== id || !node.uiSplitRole) return;',
      "      node.type = 'section';",
      '      node.uiSplit = Object.assign({}, section.uiSplit, { layout: undefined, role: node.uiSplitRole });',
      '      delete node.uiSplitRole;',
      '      if (uiSplitController) uiSplitController.inheritView(section, node);',
      '    });',
      '    documentState = removeNodes(documentState, [id]);',
      '    selected.clear(); members.forEach(function (member) { selected.add(member); });',
      '    markDirty(); render();',
      '    if (splitGroup) void uiSplitSync(true);',
      '  }',
      // Deleting a group removes its members too, through the normal delete guards and undo.
      '  function deleteSection(id) {',
      '    if (!documentState) return;',
      '    selected.clear(); selected.add(id);',
      '    deleteSelected(true);',
      '  }',
      '  function duplicateSelected() {',
    ].join('\n')
  );
  patch(
    '<button type="button" data-canvas-action="duplicate" data-menu-scope="card">复制卡片</button>',
    '<button type="button" data-canvas-action="web-video" data-menu-scope="web" hidden>视频生成</button><button type="button" data-canvas-action="web-sequence" data-menu-scope="web" hidden>拆序列帧</button><button type="button" data-canvas-action="web-group" data-menu-scope="web" hidden>分组</button><button type="button" data-canvas-action="web-ungroup" data-menu-scope="web" hidden>取消分组</button><button type="button" data-canvas-action="web-delete-group" data-menu-scope="web" hidden>删除分组</button><button type="button" data-canvas-action="duplicate" data-menu-scope="card">复制卡片</button>'
  );
  patch(
    'data-canvas-action="add-video" data-menu-scope="blank">新建视频卡片</button>',
    'data-canvas-action="add-video" data-menu-scope="blank">新建视频卡片</button><button type="button" data-canvas-action="import-video" data-menu-scope="blank">导入视频</button><button type="button" data-canvas-action="generate-audio" data-menu-scope="blank" hidden>新建音频卡片</button><label data-canvas-action="upload-audio" data-menu-scope="blank" hidden>上传音频</label>'
  );
  patch(
    "  if (!canvasFeatureEnabled(host, 'video')) contextMenu.querySelectorAll",
    [
      '  if (!canvasWeb) contextMenu.querySelectorAll(\'[data-menu-scope=web], [data-canvas-action="import-video"], [data-canvas-action="generate-audio"], [data-canvas-action="upload-audio"]\').forEach(function (item) { item.remove(); });',
      '  if (!canvasFeatureEnabled(host, \'video\')) contextMenu.querySelectorAll(\'[data-canvas-action="web-video"], [data-canvas-action="import-video"]\').forEach(function (item) { item.remove(); });',
      "  if (!canvasFeatureEnabled(host, 'sequence')) contextMenu.querySelectorAll('[data-canvas-action=\"web-sequence\"]').forEach(function (item) { item.remove(); });",
      '  if (!canvasFeatureEnabled(host, \'sections\')) contextMenu.querySelectorAll(\'[data-canvas-action="web-group"], [data-canvas-action="web-ungroup"], [data-canvas-action="web-delete-group"]\').forEach(function (item) { item.remove(); });',
      "  if (!canvasFeatureEnabled(host, 'video')) contextMenu.querySelectorAll",
    ].join('\n')
  );
  patch(
    '    if (card && !selected.has(card.dataset.id)) selectNode(card.dataset.id, false);',
    [
      '    if (card && !selected.has(card.dataset.id)) selectNode(card.dataset.id, false);',
      '    contextNode = card && documentState ? documentState.nodes.find(function (item) { return item.id === card.dataset.id; }) : null;',
      '    if (canvasWeb) {',
      '      const one = contextNode && selected.size === 1 ? contextNode : null;',
      '      const busy = Boolean(one && generationUi && generationUi.isNodeBusy(one.id));',
      "      const shown = { 'web-video': Boolean(one && one.type === 'image' && one.assetPath && !busy), 'web-sequence': Boolean(one && one.type === 'video-source' && one.assetPath && !busy), 'web-group': Boolean(card && selected.size > 1), 'web-ungroup': Boolean(one && one.type === 'section'), 'web-delete-group': Boolean(one && one.type === 'section') };",
      "      contextMenu.querySelectorAll('[data-menu-scope=web]').forEach(function (item) { item.hidden = !shown[item.dataset.canvasAction]; });",
      // A group frame cannot be copied, and plain delete would only drop the frame; the group rows replace both.
      "      if (one && one.type === 'section') cardActions.forEach(function (item) { item.hidden = true; });",
      '    }',
    ].join('\n')
  );
  patch(
    '  function hideContextMenu() { contextMenu.hidden = true; }',
    '  let contextNode = null;\n  function hideContextMenu() { contextMenu.hidden = true; }'
  );
  patch(
    "    if (value === 'duplicate') { duplicateSelected(); return; }",
    [
      "    if (value === 'web-video') { if (contextNode) createVideoSlot(contextNode); return; }",
      "    if (value === 'web-sequence') { if (contextNode) sequenceUi.createFromVideo(contextNode.id); return; }",
      "    if (value === 'web-group') { createSection(); return; }",
      "    if (value === 'web-ungroup') { if (contextNode) ungroupSection(contextNode.id); return; }",
      "    if (value === 'web-delete-group') { if (contextNode) deleteSection(contextNode.id); return; }",
      "    if (value === 'generate-audio') { const point = pendingPlacement; pendingPlacement = null; if (audioJobsUi) audioJobsUi.generateFromText(point); return; }\n    if (value === 'upload-audio') { const point = pendingPlacement; pendingPlacement = null; requestWebAudioPicker(event, point); return; }\n    if (value === 'import-video') { if (documentState) { pendingVideoImport = { canvasId: documentState.id, point: pendingPlacement || nextPlacement('video-source') }; videoFile.click(); } pendingPlacement = null; return; }",
      "    if (value === 'duplicate') { duplicateSelected(); return; }",
    ].join('\n')
  );
  return page;
}
/** Shared: media elements survive re-renders (both appearances flashed because render rebuilt them). */
function applyMediaReusePatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch(
    '    animationCards.beginRender(documentState.nodes); world.replaceChildren();',
    [
      // Players not mounted by the previous pass belong to removed or hidden cards.
      '    videoPlayers.forEach(function (player, id) { if (!player.isConnected) videoPlayers.delete(id); });',
      // Detaching a focused reused control drops its focus; the Web video block puts it back.
      '    if (canvasCrop && (!documentState || canvasCrop.canvasId !== documentState.id || !documentState.nodes.some(function (node) { return node.id === canvasCrop.id && node.assetPath === canvasCrop.assetPath; }))) { finishCanvasCrop(false); return; }',
      '    focusBeforeRender = world.contains(document.activeElement) ? document.activeElement : null;',
      '    animationCards.beginRender(documentState.nodes); world.replaceChildren();',
    ].join('\n')
  );
  patch(
    '  function fitVideoCard(node) {',
    [
      // var: render() can run before this line is reached, and a let would throw there.
      '  var focusBeforeRender = null;',
      '  function syncVideoPlay(button, player) { canvasWebSyncVideoPlay(button, player); }',
      // Web: with one video card selected and nothing else focused, ←/→ seek it by 1s.
      "  window.addEventListener('keydown', function (event) {",
      "    if (!canvasWeb || event.defaultPrevented || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.metaKey || event.ctrlKey || event.altKey || selected.size !== 1) return;",
      '    const target = event.target;',
      '    if (target && target.closest && target.closest(\'input, textarea, select, button, [contenteditable="true"], [role="slider"], [role="menu"], dialog\')) return;',
      '    const player = videoPlayers.get(Array.from(selected)[0]);',
      '    if (player && player.isConnected && player.canvasWebKey && player.canvasWebKey(event)) event.preventDefault();',
      '  });',
      '  function fitVideoCard(node) {',
    ].join('\n')
  );
  patch(
    "  board.addEventListener('pointermove', function (event) {",
    "  function canvasDragToChat(event, phase) { if (!host.dragImagesToChat || !drag || drag.kind !== 'move') return false; const ids = drag.positions.map(function (item) { return item.id; }); const items = []; for (const node of documentState.nodes) { if (ids.indexOf(node.id) < 0) continue; let path; if (node.type === 'image' || node.type === 'video-source') path = node.assetPath; else if (canvasWeb && node.type === 'model' && modelUi) { const attempt = modelUi.state(node.id); if (attempt && attempt.status === 'completed') path = attempt.modelPath; } if (path) items.push({ nodeId: node.id, assetPath: path }); } if (!items.length) return false; return host.dragImagesToChat(items, { x: event.clientX, y: event.clientY }, phase); }\n  board.addEventListener('pointermove', function (event) {\n    if (drag && drag.kind === 'move') { const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y); if (drag.clickTarget && distance > 3) drag.previewMoved = true; if (drag.clickTarget && !drag.previewMoved) return; if (distance > 3 && canvasDragToChat(event, 'move')) return; }"
  );
  patch(
    "  board.addEventListener('pointerup', function (event) {",
    "  board.addEventListener('pointerup', function (event) {\n    if (drag && drag.kind === 'move' && drag.clickTarget && !drag.previewMoved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <= 3) { const target = drag.clickTarget; drag = null; target.click(); return; }\n    if (drag && drag.kind === 'move' && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3 && canvasDragToChat(event, 'drop')) { for (const position of drag.positions) { const node = documentState.nodes.find(function (item) { return item.id === position.id; }); if (node) { node.x = position.x; node.y = position.y; } } if (drag.moved) past.pop(); drag = null; if (board.hasPointerCapture(event.pointerId)) board.releasePointerCapture(event.pointerId); markDirty({ immediate: true }); render(); return; }"
  );
  patch(
    "  board.addEventListener('pointerdown', function (event) {",
    "  board.addEventListener('pointercancel', function (event) { canvasDragToChat(event, 'cancel'); if (drag && drag.kind === 'move') { drag = null; render(); } });\n  board.addEventListener('pointerdown', function (event) {"
  );
  return page;
}
/** Web-only card UX: draggable video cards, curved wires for every edge kind, side + chooser. */
function applyWebCardUxPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  // Web video cards have no native controls, so pressing the video selects and drags the card.
  patch(
    "event.target.closest('textarea, input, select, button, video, details')",
    "event.target.closest(canvasWeb ? 'textarea, input, select, button:not(.model-thumbnail), details' : 'textarea, input, select, button, video, details')"
  );
  // Pointer capture routes the release to the board; forward stationary releases back to preview.
  patch(
    '        startDrag(event, node.id);',
    [
      '        startDrag(event, node.id);',
      "        if (canvasWeb && drag && drag.kind === 'move') {",
      "          drag.clickTarget = event.target.closest('.model-thumbnail');",
      "          if (event.pointerType === 'mouse' && event.target.matches('.ui-split-result') &&",
      "              !event.composedPath().some(function (part) { return part.matches && part.matches('button,input,select,textarea,a,[role=button]'); })) {",
      '            drag.result = node; drag.resultPointer = event.pointerId;',
      '          }',
      '        }',
    ].join('\n')
  );
  patch(
    "      if (canvasWeb && edge.kind === 'image-variant') path.setAttribute('d', canvasWebWire(from, to, view).d);",
    "      if (canvasWeb) path.setAttribute('d', canvasWebWire(from, to, view).d);"
  );
  patch(
    [
      '  function createLinkedSlot(id, left) {',
      '    const card = documentState && documentState.nodes.find(function (node) { return node.id === id; });',
      "    if (!card || card.type !== 'image') return;",
    ].join('\n'),
    [
      '  function createLinkedSlot(id, left, direct, at) {',
      '    const card = documentState && documentState.nodes.find(function (node) { return node.id === id; });',
      "    if (!card || card.type !== 'image') return;",
      // Only a saved image can feed a video slot, so other + presses keep creating an image slot directly.
      "    if (canvasWeb && !left && !direct && card.assetPath && (canvasFeatureEnabled(host, 'video') || (audioJobsUi && audioJobsUi.canGenerateFromImage(card)))) { openSlotChooser(card.id); return; }",
    ].join('\n')
  );
  patch(
    '  function connectImages(from, to, shouldRemember, allowEmptySource) {',
    [
      '  function outputPort(id) {',
      "    return world.querySelector('.card[data-id=\"' + CSS.escape(id) + '\"] > .canvas-port-output');",
      '  }',
      '  function openSlotChooser(id) {',
      '    const port = outputPort(id);',
      '    if (!port) { createLinkedSlot(id, false, true); return; }',
      '    const sound = audioJobsUi && documentState.nodes.find(function (node) { return node.id === id && audioJobsUi.canGenerateFromImage(node); });',
      '    openCanvasWebSlotChooser({',
      '      anchor: port,',
      "      items: [{ label: '图片卡片', icon: 'image', run: function () { createLinkedSlot(id, false, true); } }].concat(canvasFeatureEnabled(host, 'video') ? [{ label: '视频卡片', icon: 'video', run: function () { createLinkedVideoSlot(id); } }] : [], sound ? [{ label: '音频卡片', icon: 'audio', run: function () { audioJobsUi.generateFromImage(sound); } }] : []),",
      '      restoreFocus: function () { const next = outputPort(id); if (next) next.focus(); },',
      '    });',
      '  }',
      // Empty video slot wired from the image as its first frame; nothing image-specific is carried over.
      '  function createLinkedVideoSlot(id) {',
      '    const card = documentState && documentState.nodes.find(function (node) { return node.id === id; });',
      "    if (!card || card.type !== 'image' || !card.assetPath) return;",
      "    if (documentState.nodes.length >= 400) { setError('画布卡片已达到容量限制。'); return; }",
      '    const width = 220; const height = 150; const gap = 48;',
      '    const point = { x: card.x + card.width + gap, y: card.y };',
      "    for (let tries = 0; tries < 20 && documentState.nodes.some(function (node) { return node.type !== 'section' && point.x < node.x + node.width + 24 && node.x < point.x + width + 24 && point.y < node.y + node.height + 24 && node.y < point.y + height + 24; }); tries++) point.y += height + 32;",
      "    add('video', point, true);",
      '    const slot = documentState.nodes[documentState.nodes.length - 1];',
      '    connect(card.id, slot.id, false);',
      '    if (documentState.edges.some(function (edge) { return edge.from === card.id && edge.to === slot.id; })) return;',
      '    const reason = error.textContent;',
      '    documentState.nodes = documentState.nodes.filter(function (node) { return node !== slot; });',
      '    past.pop(); selected.clear(); selected.add(card.id); markDirty(); render(); setError(reason);',
      '  }',
      '  function connectImages(from, to, shouldRemember, allowEmptySource) {',
    ].join('\n')
  );
  patch(
    '    const point = { x: left ? card.x - width - gap : card.x + card.width + gap, y: card.y };',
    '    const point = at ? { x: Math.round(at.x - width / 2), y: Math.round(at.y - height / 2) } : { x: left ? card.x - width - gap : card.x + card.width + gap, y: card.y };'
  );
  patch(
    'for (let tries = 0; tries < 20 && documentState.nodes.some(function (node) { return node.type !== "section"',
    'for (let tries = 0; !at && tries < 20 && documentState.nodes.some(function (node) { return node.type !== "section"'
  );
  return page;
}
/**
 * Shared (both appearances): an empty image slot's import and an empty video slot's 「导入视频」
 * accept images or videos; the chosen file's type decides what the card becomes, in place.
 */
function applySlotMediaPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch(
    '<input id="video-file" type="file" accept="video/mp4,video/webm,video/quicktime" hidden>',
    '<input id="video-file" type="file" accept="video/mp4,video/webm,video/quicktime" hidden>\n<input id="slot-file" type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime" hidden>'
  );
  patch(
    "  const videoFile = document.getElementById('video-file');",
    "  const videoFile = document.getElementById('video-file');\n  const slotFile = document.getElementById('slot-file');"
  );
  // Only an empty slot changes type; 替换图片 and other image imports stay image-only.
  patch(
    '    pendingImageImport = { canvasId: documentState.id, nodeId: nodeId };',
    [
      '    const slot = documentState.nodes.find(function (item) { return item.id === nodeId; });',
      "    if (slot && slot.type === 'image' && !slot.assetPath && canvasFeatureEnabled(host, 'video')) { pendingImageImport = { canvasId: documentState.id, nodeId: nodeId, slot: true }; slotFile.click(); return; }",
      '    pendingImageImport = { canvasId: documentState.id, nodeId: nodeId };',
    ].join('\n')
  );
  patch(
    '    pendingVideoImport = { canvasId: documentState.id, nodeId: nodeId };',
    [
      // The slot chooser reuses pendingImageImport so every existing "import pending" guard covers it.
      '    const slot = documentState.nodes.find(function (item) { return item.id === nodeId; });',
      "    if (slot && slot.type === 'video' && !slot.assetPath) { pendingImageImport = { canvasId: documentState.id, nodeId: nodeId, slot: true }; slotFile.click(); return; }",
      '    pendingVideoImport = { canvasId: documentState.id, nodeId: nodeId };',
    ].join('\n')
  );
  patch(
    '  function requestVideoImport(nodeId) {',
    [
      // Drops what only the old type used and the edges the new type cannot have; caller remembers.
      '  function convertSlotNode(node, type) {',
      '    if (generationUi) generationUi.resetDraft(node.id);',
      "    selectionAction = '';",
      '    const id = node.id;',
      '    node.type = type;',
      "    ['generationDraft', 'generation', 'sourceSnapshot', 'sourceSnapshots', 'videoInputMode', 'videoInfo', 'referenceInput', 'imageInfo', 'assetVersion'].forEach(function (key) { delete node[key]; });",
      "    const imageOutputs = ['image-variant', 'first-frame', 'frame-first', 'frame-last', 'image-to-video', 'character-views', 'image-assets'];",
      '    documentState.edges = documentState.edges.filter(function (edge) {',
      "      if (edge.to === id) return type === 'image' && edge.kind === 'image-variant';",
      "      if (edge.from === id) return type === 'image' ? imageOutputs.indexOf(edge.kind) >= 0 : edge.kind === 'sequence-source';",
      '      return true;',
      '    });',
      '  }',
      "  slotFile.addEventListener('cancel', function () { pendingImageImport = null; publishDirty(); });",
      "  slotFile.addEventListener('change', function () {",
      '    const chosen = slotFile.files && slotFile.files[0];',
      "    slotFile.value = '';",
      '    const request = pendingImageImport;',
      '    pendingImageImport = null;',
      '    publishDirty();',
      '    if (!chosen || !request || !documentState || documentState.id !== request.canvasId) return;',
      '    const slot = documentState.nodes.find(function (item) { return item.id === request.nodeId; });',
      '    const video = /^video\\//.test(chosen.type) || (!chosen.type && /\\.(mp4|mov|webm)$/i.test(chosen.name));',
      "    const route = { canvasId: request.canvasId, nodeId: request.nodeId, convert: Boolean(slot && slot.type !== (video ? 'video' : 'image')) };",
      '    if (video) void importVideoFile(chosen, route); else void importImageFile(chosen, route);',
      '  });',
      '  function requestVideoImport(nodeId) {',
    ].join('\n')
  );
  patch(
    '      let node = documentState.nodes.find(function (item) { return item.id === request.nodeId && item.type === "image"; });',
    '      let node = documentState.nodes.find(function (item) { return item.id === request.nodeId && (item.type === "image" || (request.convert && item.type === "video" && !item.assetPath)); });'
  );
  patch(
    '        node.title = (chosen.name.replace(/\\.[^.]+$/, "") || "图片").slice(0, 80);',
    '        if (node.type === "video") convertSlotNode(node, "image");\n        node.title = (chosen.name.replace(/\\.[^.]+$/, "") || "图片").slice(0, 80);'
  );
  patch(
    '      const target = request && request.nodeId ? documentState.nodes.find(function (item) { return item.id === request.nodeId && item.type === "video"; }) : null;',
    [
      '      const target = request && request.nodeId ? documentState.nodes.find(function (item) { return item.id === request.nodeId && (item.type === "video" || (request.convert && item.type === "image" && !item.assetPath)); }) : null;',
      "      if (request && request.convert && !target) { setError('卡片已被修改，导入结果未挂载。'); return; }",
    ].join('\n')
  );
  patch(
    "      node.type = 'video-source';",
    "      if (target && target.type === 'image') convertSlotNode(target, 'video-source');\n      node.type = 'video-source';"
  );
  return page;
}
/**
 * 素材丢失: a card whose file can't be read (moved, deleted) keeps its place and shows a status
 * overlay instead of a blank or broken image. Missing = the host returned no URL for the path, or
 * the card's <img>/<video> failed to load it; a later successful load clears the mark.
 */
function applyMissingMediaPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch(
    'img.src = media[node.assetPath];',
    'img.src = store.previewMediaUrl ? store.previewMediaUrl(node.assetPath) : media[node.assetPath];'
  );
  patch(
    '  const media = {};\n',
    [
      '  const media = {};',
      // var: sprite sync and render can run before a later let/const line would.
      '  var missingMedia = new Set();',
      "  const MEDIA_CARD_TYPES = ['image', 'video-source', 'sequence', 'animation'];",
      '  function mediaMissing(node) {',
      '    const path = node && node.assetPath;',
      '    if (!path || MEDIA_CARD_TYPES.indexOf(node.type) < 0) return false;',
      '    return missingMedia.has(path) || (Object.prototype.hasOwnProperty.call(media, path) && !media[path]);',
      '  }',
      '  function showMediaMissing(card) {',
      "    if (card.querySelector('.card-state-overlay')) return;",
      "    card.classList.add('media-missing');",
      "    renderCanvasCardStatus(card, 'missing');",
      '  }',
      '  function mediaCard(event) {',
      '    const element = event.target;',
      "    if (!element || (element.tagName !== 'IMG' && element.tagName !== 'VIDEO') || !element.closest) return null;",
      "    const card = element.closest('.card[data-id]');",
      '    const node = card && documentState && documentState.nodes.find(function (item) { return item.id === card.dataset.id; });',
      '    if (!node || !node.assetPath || MEDIA_CARD_TYPES.indexOf(node.type) < 0) return null;',
      // Only the card's own file counts; e.g. a first-frame preview of another card is ignored.
      "    const src = element.getAttribute('src');",
      '    if (!src || (src !== media[node.assetPath] && src !== store.mediaUrl(node.assetPath) && src !== (store.previewMediaUrl && store.previewMediaUrl(node.assetPath)))) return null;',
      '    return { card: card, node: node };',
      '  }',
      "  world.addEventListener('error', function (event) { const hit = mediaCard(event); if (!hit || missingMedia.has(hit.node.assetPath)) return; missingMedia.add(hit.node.assetPath); showMediaMissing(hit.card); }, true);",
      "  ['load', 'loadedmetadata'].forEach(function (name) { world.addEventListener(name, function (event) { const hit = mediaCard(event); if (hit && missingMedia.delete(hit.node.assetPath)) render(); }, true); });",
      '',
    ].join('\n')
  );
  patch(
    'media[assetPath] = mediaUrl(assetPath);',
    'missingMedia.delete(assetPath); media[assetPath] = mediaUrl(assetPath);'
  );
  patch(
    '      world.append(card);',
    '      if (mediaMissing(node)) showMediaMissing(card);\n      world.append(card);'
  );
  patch(
    '</style>',
    '.card.media-missing img, .card.media-missing video { visibility:hidden; }\n</style>'
  );
  return page;
}
/**
 * Web card menus: the selection icons and the right-click menu list the same actions, in the same
 * order and with the same names, grouped 生成 / 编辑 / 对话 / 导出; the right-click menu adds the
 * JPG download and group and card actions. Variants sit behind a chevron (抠图 ▸ 调整抠图).
 */
const CANVAS_CARD_ACTION_GROUPS = [
  ['图片生成', '视频生成', '生成精灵', '3D模型生成', '生成音效', '拆序列帧'],
  ['抠图', '调整抠图', '裁剪', '旋转 90°', '水平翻转', '垂直翻转'],
  ['加入对话'],
  ['下载 PNG'],
];
const CANVAS_CARD_MENU_ORDER = [
  ['web-image-generate', 'web-video', 'web-sprite-gen', 'web-model-generate', 'web-sequence'],
  ['quick-cutout', 'adjust-cutout', 'web-crop', 'web-rotate', 'web-flip-x', 'web-flip-y'],
  ['add-to-chat'],
  ['download-image', 'download-image-jpg'],
  ['web-tidy-sprite', 'web-rename-group', 'web-group', 'web-ungroup', 'web-delete-group'],
  ['duplicate', 'delete'],
];
function applyCardMenuPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch(
    "        if (canvasWeb) canvasWebIconAction(actionButton('下载图片', function () { void resourceExport.download(node, 'png'); }), 'download'); else {",
    "        if (canvasWeb) { canvasWebIconAction(actionButton('下载 PNG', function () { void resourceExport.download(node, 'png'); }), 'download'); } else {"
  );
  // Read-only mirrors keep 加入对话 / 下载; icons follow one order with dividers between groups; a
  // menu left with no action (e.g. a mirrored video) is hidden instead of showing an empty pill.
  patch(
    "      if (node.mirror) Array.from(actions.children).forEach(function (child) { if (['加入对话', '下载图片'].indexOf(child.getAttribute('aria-label') || child.textContent) < 0) child.remove(); });",
    [
      "      const actionLabel = function (child) { return child.getAttribute('aria-label') || child.textContent || ''; };",
      "      if (node.mirror) Array.from(actions.children).forEach(function (child) { if (['加入对话', '下载 PNG'].indexOf(actionLabel(child)) < 0) child.remove(); });",
      '      if (canvasWeb) {',
      '        const groupOf = function (child) { const label = actionLabel(child); for (let index = 0; index < CANVAS_CARD_ACTION_GROUPS.length; index++) { const at = CANVAS_CARD_ACTION_GROUPS[index].indexOf(label); if (at >= 0) return [index, at]; } return [CANVAS_CARD_ACTION_GROUPS.length, 0]; };',
      '        const ordered = Array.from(actions.children).map(function (child, index) { return { child: child, key: groupOf(child), index: index }; }).sort(function (a, b) { return a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.index - b.index; });',
      '        let group = -1;',
      "        ordered.forEach(function (item) { if (group >= 0 && item.key[0] !== group) { const divider = document.createElement('span'); divider.className = 'web-action-divider'; divider.setAttribute('aria-hidden', 'true'); actions.append(divider); } group = item.key[0]; actions.append(item.child); });",
      '      }',
      '      if (!actions.children.length) { actions.remove(); selectionMenu.hidden = true; }',
    ].join('\n')
  );
  patch(
    '<button type="button" data-canvas-action="download-image" data-menu-scope="image" hidden>下载</button>',
    '<button type="button" data-canvas-action="download-image" data-menu-scope="image" hidden>下载 PNG</button><button type="button" data-canvas-action="download-image-jpg" data-menu-scope="image" hidden>下载 JPG</button>'
  );
  patch(
    '<button type="button" data-canvas-action="web-video" data-menu-scope="web" hidden>视频生成</button>',
    '<button type="button" data-canvas-action="web-image-generate" data-menu-scope="web" hidden>图片生成</button><button type="button" data-canvas-action="web-video" data-menu-scope="web" hidden>视频生成</button><button type="button" data-canvas-action="web-sprite-gen" data-menu-scope="web" hidden>生成精灵</button><button type="button" data-canvas-action="web-model-generate" data-menu-scope="web" hidden>3D模型生成</button>'
  );
  patch(
    "      const shown = { 'web-video': Boolean(one && one.type === 'image' && one.assetPath && !busy), 'web-sequence': Boolean(one && one.type === 'video-source' && one.assetPath && !busy),",
    "      const editable = Boolean(one && one.assetPath && !busy && !one.mirror);\n      const shown = { 'web-image-generate': Boolean(editable && one.type === 'image' && !canvasCapabilityReason(store, 'imageGeneration')), 'web-sprite-gen': Boolean(editable && one.type === 'image' && canvasFeatureEnabled(host, 'spriteGen') && host.startSpriteGen), 'web-model-generate': Boolean(editable && one.type === 'image' && !host.readOnly && canvasFeatureEnabled(host, 'model3d') && !canvasCapabilityReason(store, 'model')), 'web-video': Boolean(editable && one.type === 'image'), 'web-sequence': Boolean(editable && one.type === 'video-source'),"
  );
  patch(
    "    if (value === 'web-video') {",
    "    if (value === 'web-image-generate') { if (contextNode) createLinkedSlot(contextNode.id, false, true); return; }\n    if (value === 'web-sprite-gen') { if (contextNode) openSpriteGen(contextNode); return; }\n    if (value === 'web-model-generate') { if (contextNode) createModelFlow(contextNode); return; }\n    if (value === 'web-video') {"
  );
  // One-time order of the card entries, with group separators (shown only between visible entries).
  patch(
    '  if (!host.pickProjectImages) contextMenu.querySelectorAll(\'[data-canvas-action="pick-project-images"]\').forEach(function (item) { item.remove(); });',
    [
      '  if (!host.pickProjectImages) contextMenu.querySelectorAll(\'[data-canvas-action="pick-project-images"]\').forEach(function (item) { item.remove(); });',
      '  if (canvasWeb) {',
      "    const cardItem = function (action) { return contextMenu.querySelector('[data-canvas-action=\"' + action + '\"]:not([data-menu-scope=blank])'); };",
      "    const tail = document.createComment('card-menu'); contextMenu.append(tail);",
      "    CANVAS_CARD_MENU_ORDER.forEach(function (group, index) { if (index) { const separator = document.createElement('div'); separator.className = 'canvas-menu-separator'; separator.setAttribute('role', 'separator'); separator.dataset.menuScope = 'card-group'; tail.before(separator); } group.forEach(function (action) { const item = cardItem(action); if (item) tail.before(item); }); });",
      '    tail.remove();',
      '  }',
      '  function tidyCardMenu() {',
      '    if (!canvasWeb) return;',
      // Read-only mirrors: no 抠图 on the right-click menu either.
      "    if (contextNode && contextNode.mirror) contextMenu.querySelectorAll('[data-canvas-action=quick-cutout], [data-canvas-action=adjust-cutout]').forEach(function (item) { item.hidden = true; });",
      "    const separators = contextMenu.querySelectorAll('.canvas-menu-separator[data-menu-scope=card-group], .canvas-menu-separator[data-menu-scope=model]');",
      '    separators.forEach(function (separator) {',
      // A visible entry anywhere on each side (empty groups in between are skipped).
      "      const visible = function (step) { let item = separator[step]; while (item) { if (!item.hidden && item.matches('button')) return true; item = item[step]; } return false; };",
      "      separator.hidden = !(visible('previousElementSibling') && visible('nextElementSibling'));",
      '    });',
      // Two separators in a row (an empty group between them): keep the first.
      '    let last = null; separators.forEach(function (separator) { if (separator.hidden) return; let item = separator.previousElementSibling; while (item && item.hidden) item = item.previousElementSibling; if (item && item === last) separator.hidden = true; else last = separator; });',
      '  }',
    ].join('\n')
  );
  patch(
    "      contextMenu.querySelectorAll('[data-menu-scope=web]').forEach(function (item) { item.hidden = !shown[item.dataset.canvasAction]; });",
    "      contextMenu.querySelectorAll('[data-menu-scope=web]').forEach(function (item) { item.hidden = !shown[item.dataset.canvasAction]; });\n      queueMicrotask(tidyCardMenu);"
  );
  patch(
    '</style>',
    '#selection-menu .web-action-divider { display: inline-block; flex: none; width: 1px; height: 18px; margin: 0 4px; background: var(--canvas-line, rgba(0,0,0,.12)); vertical-align: middle; }\n</style>'
  );
  // 复制为普通卡片: a mirrored image/video is copied into the canvas folder so the copy is an
  // ordinary card (every action works on it) placed just outside its sprite group.
  patch(
    '  function duplicateSelected() {',
    [
      '  async function copyMirrorsAsPlain(nodes) {',
      '    const canvasId = documentState && documentState.id; if (!canvasId) return;',
      "    pendingAssetImports++; publishDirty(); setError('');",
      '    const copies = [];',
      '    try {',
      '      for (const node of nodes) {',
      '        if (!node.mirror) { copies.push({ node: node, path: node.assetPath, plain: true }); continue; }',
      "        const blob = await host.readSource(node.assetPath, AbortSignal.timeout(60000), '素材读取失败，可能已被移动或删除。');",
      "        const image = node.type === 'image';",
      "        const type = blob.type || (image ? (/\\.jpe?g$/i.test(node.assetPath) ? 'image/jpeg' : /\\.webp$/i.test(node.assetPath) ? 'image/webp' : 'image/png') : (/\\.webm$/i.test(node.assetPath) ? 'video/webm' : /\\.mov$/i.test(node.assetPath) ? 'video/quicktime' : 'video/mp4'));",
      '        const saved = image ? await store.importImage(canvasId, await blob.arrayBuffer(), type) : await store.importVideo(canvasId, blob, type);',
      '        copies.push({ node: node, path: saved.relativePath });',
      '      }',
      "      if (!documentState || documentState.id !== canvasId) { setError('已离开原画布。素材已复制到项目，但没有放进其他画布。'); return; }",
      '      remember(); selected.clear();',
      '      for (const item of copies) {',
      '        const section = item.node.sectionId && documentState.nodes.find(function (other) { return other.id === item.node.sectionId; });',
      "        const copy = { id: crypto.randomUUID(), type: item.node.type, x: section ? section.x + section.width + 48 : item.node.x + 36, y: item.node.y, width: item.node.width, height: item.node.height, title: (item.node.title || '').replace(/ · 主参考图$/, ''), assetPath: item.path };",
      '        if (item.plain) { const original = JSON.parse(JSON.stringify(item.node)); resetImageFeatureCopy(original, false); original.id = copy.id; original.x += 36; original.y += 36; delete original.sectionId; delete original.templatePending; delete original.sourceSnapshot; delete original.sourceSnapshots; if (original.generation) original.generation = { prompt: original.generation.prompt, operation: "generate" }; if (original.assetPath && original.videoInputMode === "first_last_frame") delete original.videoInputMode; documentState.nodes.push(original); } else documentState.nodes.push(copy); selected.add(copy.id);',
      '        if (item.path) await loadMedia(item.path);',
      '      }',
      '      markDirty(); render();',
      "    } catch (caught) { setError((caught && caught.message) || '复制失败，请稍后重试。'); } finally { finishAssetImport(); }",
      '  }',
      '  function duplicateSelected() {',
      '    const mirrored = documentState ? documentState.nodes.filter(function (node) { return selected.has(node.id) && node.mirror; }) : [];',
      '    if (mirrored.length) {',
      "      const copyable = mirrored.filter(function (node) { return (node.type === 'image' || node.type === 'video-source') && node.assetPath; });",
      "      if (copyable.length !== mirrored.length) { setError('精灵的序列帧和动画卡片暂不支持复制，可以先下载再导入。'); return; }",
      '      if (protectTemplateSelection()) return;',
      "      void copyMirrorsAsPlain(documentState.nodes.filter(function (node) { return selected.has(node.id) && node.type !== 'section'; })); return;",
      '    }',
    ].join('\n')
  );
  // Menus offer the copy on mirrored images/videos under its own name (sequences/animations: none).
  patch(
    "      if (node.mirror) Array.from(actions.children).forEach(function (child) { if (['加入对话', '下载 PNG'].indexOf(actionLabel(child)) < 0) child.remove(); });",
    "      if (node.mirror) Array.from(actions.children).forEach(function (child) { if (['加入对话', '下载 PNG'].indexOf(actionLabel(child)) < 0) child.remove(); });\n      if (canvasWeb && node.mirror && (node.type === 'image' || node.type === 'video-source') && node.assetPath) { const copy = actionButton('复制为普通卡片', function () { selected.clear(); selected.add(node.id); duplicateSelected(); }); canvasWebIconAction(copy, 'copy'); }"
  );
  patch(
    "    if (contextNode && contextNode.mirror) contextMenu.querySelectorAll('[data-canvas-action=quick-cutout], [data-canvas-action=adjust-cutout]').forEach(function (item) { item.hidden = true; });",
    [
      "    if (contextNode && contextNode.mirror) contextMenu.querySelectorAll('[data-canvas-action=quick-cutout], [data-canvas-action=adjust-cutout]').forEach(function (item) { item.hidden = true; });",
      "    const duplicate = contextMenu.querySelector('[data-canvas-action=duplicate]');",
      "    if (duplicate) { const mirror = contextNode && contextNode.mirror; duplicate.textContent = mirror ? '复制为普通卡片' : '复制卡片'; if (mirror && !(contextNode.type === 'image' || contextNode.type === 'video-source')) duplicate.hidden = true; }",
    ].join('\n')
  );
  // 分组 with exactly one existing group selected: the other cards join that group (it grows to fit).
  patch(
    '  function createSection() {',
    [
      '  function joinSelectedSection() {',
      '    const chosen = documentState ? documentState.nodes.filter(function (node) { return selected.has(node.id); }) : [];',
      "    const sections = chosen.filter(function (node) { return node.type === 'section'; });",
      '    if (!sections.length) return false;',
      "    if (sections.length > 1) { setError('一次只能把卡片加入一个分组，请只选中一个分组。'); return true; }",
      '    const section = sections[0];',
      "    const members = chosen.filter(function (node) { return node.type !== 'section' && node.sectionId !== section.id; });",
      "    if (!members.length) { setError('请再选中要加入这个分组的卡片。'); return true; }",
      "    if (groupQueue && (groupQueue.isBusy || members.some(function (node) { return groupQueue.protects(node.id); }))) { setError('请先停止相关队列，再调整分组。'); return true; }",
      "    if (members.some(function (node) { return node.mirror; })) { setError('精灵镜像卡不能移动到其他分组，请先复制为普通卡片。'); return true; }",
      '    remember();',
      '    members.forEach(function (node) { node.sectionId = section.id; });',
      '    const all = documentState.nodes.filter(function (node) { return node.sectionId === section.id; });',
      '    const left = Math.min(section.x, Math.min.apply(null, all.map(function (node) { return node.x - 28; })));',
      '    const top = Math.min(section.y, Math.min.apply(null, all.map(function (node) { return node.y - 56; })));',
      '    const right = Math.max(section.x + section.width, Math.max.apply(null, all.map(function (node) { return node.x + node.width + 28; })));',
      '    const bottom = Math.max(section.y + section.height, Math.max.apply(null, all.map(function (node) { return node.y + node.height + 28; })));',
      '    section.x = left; section.y = top; section.width = right - left; section.height = bottom - top;',
      '    selected.clear(); selected.add(section.id); markDirty(); render();',
      '    return true;',
      '  }',
      '  function createSection() {',
      "    if (documentState && documentState.nodes.some(function (node) { return selected.has(node.id) && node.uiSplitRole; })) { setError('切分结果卡不能移入其他分组，请先取消原分组。'); return; }",
      '    if (joinSelectedSection()) return;',
    ].join('\n')
  );
  // ⌘/Ctrl+C remembers the selected cards, ⌘/Ctrl+V and ⌘/Ctrl+D duplicate them (sprite cards go
  // through 复制为普通卡片). The card ids stay in the page; the system clipboard only gets a marker
  // so the paste handler (applyMediaDropPatches) can tell "cards copied last" from "file copied
  // last". ⌘V is not prevented, so the browser still fires `paste`; the timer covers browsers that
  // fire no `paste` on a non-editable page.
  patch(
    "if (meta && event.key.toLowerCase() === 'z')",
    [
      "if (!host.readOnly && meta && !event.altKey && !event.shiftKey && (['c', 'v'].indexOf(event.key.toLowerCase()) >= 0 || (canvasWeb && event.key.toLowerCase() === 'd'))) {",
      '      const shortcut = event.key.toLowerCase();',
      "      const cards = documentState ? documentState.nodes.filter(function (node) { return selected.has(node.id) && node.type !== 'section'; }).map(function (node) { return node.id; }) : [];",
      "      if (shortcut === 'c') { if (cards.length && !(window.getSelection && String(window.getSelection()))) canvasClipboard = { canvasId: documentState.id, ids: cards }; return; }",
      "      if (shortcut === 'v') { clearTimeout(canvasCardPaste); canvasCardPaste = canvasClipboardCards().length ? setTimeout(function () { canvasCardPaste = 0; pasteCanvasCards(); }, 150) : 0; return; }",
      '      if (!cards.length) return;',
      '      event.preventDefault(); selected.clear(); cards.forEach(function (id) { selected.add(id); }); duplicateSelected(); return;',
      '    }',
      "    if (meta && event.key.toLowerCase() === 'z')",
    ].join('\n')
  );
  patch(
    '  async function copyMirrorsAsPlain(nodes) {',
    [
      '  var canvasClipboard = null;',
      '  var canvasCardPaste = 0;',
      '  function canvasClipboardCards() {',
      '    if (!canvasClipboard || !documentState || canvasClipboard.canvasId !== documentState.id) return [];',
      '    return canvasClipboard.ids.filter(function (id) { return documentState.nodes.some(function (node) { return node.id === id; }); });',
      '  }',
      '  function pasteCanvasCards() {',
      '    const source = canvasClipboardCards();',
      '    if (!source.length) return;',
      '    releaseCanvasPicker();',
      '    if (canvasDropBlocked()) return;',
      '    selected.clear(); source.forEach(function (id) { selected.add(id); }); duplicateSelected();',
      '  }',
      '  async function copyMirrorsAsPlain(nodes) {',
    ].join('\n')
  );
  // The copy lands outside the (possibly wide) sprite group: pan so it is in view.
  patch(
    '        if (item.path) await loadMedia(item.path);\n      }\n      markDirty(); render();',
    [
      '        if (item.path) await loadMedia(item.path);',
      '      }',
      '      const last = documentState.nodes.find(function (node) { return selected.has(node.id); });',
      '      if (last) {',
      '        const view = documentState.viewport; const width = board.clientWidth; const height = board.clientHeight;',
      '        const left = view.x + last.x * view.scale; const top = view.y + last.y * view.scale;',
      '        const right = left + last.width * view.scale; const bottom = top + last.height * view.scale;',
      '        if (left < 0 || top < 0 || right > width || bottom > height) { view.x = Math.round(width / 2 - (last.x + last.width / 2) * view.scale); view.y = Math.round(height / 2 - (last.y + last.height / 2) * view.scale); }',
      '      }',
      '      markDirty(); render();',
    ].join('\n')
  );
  // Dropping a card inside a group's frame makes it a member, and dragging it out leaves the
  // group; sprite cards always stay in their sprite group (sync would otherwise re-add them).
  patch(
    'templateModel.updateMembership(documentState, drag.positions.map(function (item) { return item.id; }));',
    'templateModel.updateMembership(documentState, drag.positions.map(function (item) { return item.id; }).filter(function (id) { const node = documentState.nodes.find(function (item) { return item.id === id; }); return !(node && node.mirror); }));'
  );
  // A copy has no incoming lines, so the original's source snapshots would mark it 待处理 for good
  // (missing source = stale). It becomes a standalone result; a finished first/last-frame video
  // likewise drops the frame-pair mode it can no longer satisfy.
  patch(
    "      if (copy.generation) copy.generation = { prompt: copy.generation.prompt, operation: 'generate' };",
    [
      "      if (copy.generation) copy.generation = { prompt: copy.generation.prompt, operation: 'generate' };",
      '      delete copy.sourceSnapshot; delete copy.sourceSnapshots;',
      "      if (copy.assetPath && copy.videoInputMode === 'first_last_frame') delete copy.videoInputMode;",
    ].join('\n')
  );
  return page;
}
function applyFilePickerPatches(page: string): string {
  page = page.replace(
    /pending(?:Image|Video)Import = (\{[^{}]+\});\s*(file|videoFile|slotFile)\.click\(\);/g,
    'openCanvasPicker($2, $1);'
  );
  page = replaceCanvasPageText(
    page,
    '  let pendingImageImport = null;\n  let pendingVideoImport = null;',
    '  let canvasPicker = null;\n  let canvasPickerTimer = 0;'
  );
  for (const input of ['file', 'videoFile', 'slotFile']) {
    const pending = input === 'videoFile' ? 'pendingVideoImport' : 'pendingImageImport';
    const cancel =
      input === 'slotFile'
        ? "  slotFile.addEventListener('cancel', function () { pendingImageImport = null; publishDirty(); });"
        : '  ' +
          input +
          '.addEventListener("cancel", function () {\n    ' +
          pending +
          ' = null;\n    publishDirty();\n  });';
    page = replaceCanvasPageText(
      page,
      cancel,
      '  ' +
        input +
        ".addEventListener('cancel', function () { if (takeCanvasPickerRequest(" +
        input +
        ')) publishDirty(); });'
    );
    page = replaceCanvasPageText(
      page,
      '    const chosen = ' + input + '.files && ' + input + '.files[0];',
      '    const request = takeCanvasPickerRequest(' +
        input +
        ');\n    const chosen = ' +
        input +
        '.files && ' +
        input +
        '.files[0];'
    );
    page = replaceCanvasPageText(
      page,
      '    const request = ' + pending + ';\n    ' + pending + ' = null;',
      '    if (!request) return;'
    );
  }
  page = page.replace(/pendingImageImport \|\| pendingVideoImport/g, 'canvasPickerIsBlocking()');
  return replaceCanvasPageText(
    page,
    '  function clearCanvasPickerRequest() { pendingImageImport = null; pendingVideoImport = null; }',
    [
      '  function canvasPickerIsBlocking() { return Boolean(canvasPicker && !canvasPicker.released); }',
      '  function releaseCanvasPicker() {',
      '    clearTimeout(canvasPickerTimer);',
      '    if (canvasPicker) canvasPicker.released = true;',
      '  }',
      '  function clearCanvasPickerRequest() { clearTimeout(canvasPickerTimer); canvasPicker = null; }',
      '  function openCanvasPicker(input, request) {',
      '    clearCanvasPickerRequest();',
      '    canvasPicker = { input: input, request: request };',
      '    input.click();',
      '  }',
      '  function takeCanvasPickerRequest(input) {',
      '    if (!canvasPicker || canvasPicker.input !== input) return null;',
      '    const request = canvasPicker.request;',
      '    clearCanvasPickerRequest();',
      '    return request;',
      '  }',
      // Older Chromium may return focus before it delivers the selected file's change event.
      '  function checkCanvasPickerOnReturn() {',
      '    const pending = canvasPicker;',
      '    if (!canvasPickerIsBlocking() || document.hidden) return;',
      '    clearTimeout(canvasPickerTimer);',
      '    canvasPickerTimer = setTimeout(function () {',
      '      if (canvasPicker !== pending || document.hidden || pending.input.files.length) return;',
      '      releaseCanvasPicker(); publishDirty();',
      '    }, 250);',
      '  }',
      "  window.addEventListener('focus', checkCanvasPickerOnReturn);",
      "  window.addEventListener('blur', function () { clearTimeout(canvasPickerTimer); });",
      "  document.addEventListener('visibilitychange', checkCanvasPickerOnReturn);",
      // Maker embeds this page in a same-origin iframe. The top-level browser window can regain
      // focus while the iframe itself stays blurred.
      '  if (window.parent !== window) {',
      '    try {',
      '      const hostWindow = window.parent;',
      "      hostWindow.addEventListener('focus', checkCanvasPickerOnReturn);",
      "      window.addEventListener('pagehide', function () { hostWindow.removeEventListener('focus', checkCanvasPickerOnReturn); }, { once: true });",
      '    } catch (error) { void error; }',
      '  }',
    ].join('\n')
  );
}

/**
 * Media drop and paste:
 * - desktop files (drop or ⌘/Ctrl+V) become image/video cards, one per file in a row, each showing
 *   上传中 until its upload is written; a failed upload removes its placeholder;
 * - a project asset dragged from the host (`application/x-asset`, e.g. the asset panel or a chat
 *   image) is referenced in place, without uploading;
 * - dropping onto an empty image/video slot fills that slot instead of adding a card.
 * The whole drop is one undo step.
 */
function applyMediaDropPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  // Dropped uploads share the drop's single undo step.
  patch(
    '      remember();\n      if (recognitionCard) {',
    '      if (!request.skipRemember) remember();\n      if (recognitionCard) {'
  );
  patch(
    "      remember();\n      if (target && target.type === 'image') convertSlotNode(target, 'video-source');",
    "      if (!(request && request.skipRemember)) remember();\n      if (target && target.type === 'image') convertSlotNode(target, 'video-source');"
  );
  patch(
    'canvasCardStatus({ busy: nodeBusy || sequenceUi.isNodeBusy(node.id)',
    'canvasCardStatus({ busy: nodeBusy || sequenceUi.isNodeBusy(node.id) || canvasUploadingCards.has(node.id)'
  );
  patch(
    'renderCanvasCardStatus(card, overlayState, { stopWaiting:',
    "renderCanvasCardStatus(card, overlayState, { title: canvasUploadingCards.has(node.id) ? '上传中' : undefined, hint: canvasUploadingCards.has(node.id) ? '上传完成后自动显示' : undefined, stopWaiting:"
  );
  patch(
    '  const editorHandle = {\n',
    [
      '  var canvasUploadingCards = new Set();',
      '  var canvasPointer = null;',
      "  function canvasAudioEnabled() { return canvasFeatureEnabled(host, 'audio'); }",
      '  function canvasAudioImportEnabled() { return Boolean(canvasAudioEnabled() && store.importAudio); }',
      "  function canvasProjectAudioEnabled() { return Boolean((host.platform ?? store.platform) === 'web' && canvasAudioEnabled() && store.audioAction); }",
      "  function canvasWebAudioFormats() { return store.audioFormats || ['mp3', 'ogg']; }",
      "  function canvasAudioContentType(name) { const ext = (name.split('.').pop() || '').toLowerCase(); if (!canvasWebAudioFormats().includes(ext) || !name.includes('.')) return ''; return ({ mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4' })[ext] || ''; }",
      '  function canvasAudioDropType(file) {',
      "    const type = (file.type || '').toLowerCase();",
      "    if ((host.platform ?? store.platform) !== 'web') return /^audio\\/(mpeg|mp3|wav|x-wav|wave|ogg|mp4|x-m4a)$/i.test(type) || (!type && /\\.(mp3|wav|ogg|m4a)$/i.test(file.name)) ? type || 'application/octet-stream' : '';",
      '    const canonical = canvasAudioContentType(file.name);',
      "    const accepted = { 'audio/mpeg': ['audio/mpeg', 'audio/mp3'], 'audio/ogg': ['audio/ogg', 'application/ogg'], 'audio/wav': ['audio/wav', 'audio/x-wav', 'audio/wave'], 'audio/mp4': ['audio/mp4', 'audio/x-m4a'] };",
      "    return canonical && (!type || type === 'application/octet-stream' || accepted[canonical].includes(type)) ? canonical : '';",
      '  }',
      "  function canvasImportedAudioInfo(saved, category) { return {category:category || 'sfx', mode:'import', duration:saved.duration || 0, probeWarning:saved.probeWarning, peaks:saved.peaks, sampleRate:saved.sampleRate, lufs:saved.lufs, segments:saved.segments}; }",
      '  function canReferenceProjectAudio(path) {',
      "    if (!canvasProjectAudioEnabled() || typeof path !== 'string' || path.length > 500 || path.includes(String.fromCharCode(0)) || path.includes(String.fromCharCode(92)) || path.split('/').some(function (part) { return !part || part === '.' || part === '..'; })) return false;",
      "    return store.isImportedMediaPath ? store.isImportedMediaPath(path, 'audio') : Boolean(canvasAudioContentType(path));",
      '  }',
      '  async function prepareProjectAudio(canvasId, input) {',
      '    const path = input.assetPath;',
      "    if (!canReferenceProjectAudio(path)) throw new Error('请选择当前项目内受支持的音频文件。');",
      "    const title = input.title === undefined ? (path.split('/').pop().replace(/\\.[^.]+$/, '') || '音频').slice(0, 80) : input.title;",
      "    if (typeof title !== 'string' || !title.trim() || title.length > 80) throw new Error('音频卡名称无效。');",
      "    const metadata = await store.audioAction(canvasId, 'probe', { assetPath: path }, AbortSignal.timeout(15000));",
      "    return { id: crypto.randomUUID(), type: 'audio', title: title, assetPath: path, x: 0, y: 0, width: 380, height: 240, audioInfo: canvasImportedAudioInfo(metadata) };",
      '  }',
      '  function canvasDropKind(file) {',
      "    const type = file.type || '';",
      "    if (['image/png', 'image/jpeg', 'image/webp'].indexOf(type) >= 0 || (!type && /\\.(png|jpe?g|webp)$/i.test(file.name))) return 'image';",
      "    if (canvasFeatureEnabled(host, 'video') && (['video/mp4', 'video/quicktime', 'video/webm'].indexOf(type) >= 0 || (!type && /\\.(mp4|mov|webm)$/i.test(file.name)))) return 'video';",
      "    if (canvasAudioImportEnabled() && canvasAudioDropType(file)) return 'audio';",
      "    return '';",
      '  }',
      '  function canvasDropBlocked() {',
      "    if (!documentState || canvasOpening) return '画布正在加载，请稍后再试。';",
      "    if (host.readOnly) return '当前画布为只读。';",
      "    if (pendingAssetImports || pendingImageImport || pendingVideoImport || drag || (wireUi && wireUi.isBusy) || canvasCrop) return '请先完成当前画布编辑或导入操作。';",
      '    if (peerReason) return peerReason;',
      "    if (canvasAutomationBusy) return 'AI 正在操作画布，请稍后再试。';",
      "    return '';",
      '  }',
      // Only an empty, idle, editable slot takes a drop; anything else gets a new card.
      '  function canvasDropSlot(target) {',
      "    const card = target && target.closest ? target.closest('.card[data-id]') : null;",
      '    return canvasFillableSlot(card && documentState && documentState.nodes.find(function (item) { return item.id === card.dataset.id; }));',
      '  }',
      '  function canvasFillableSlot(node) {',
      "    if (!node || (node.type !== 'image' && node.type !== 'video' && !(node.type === 'audio' && (canvasAudioImportEnabled() || canvasProjectAudioEnabled()))) || node.assetPath || node.mirror || canvasUploadingCards.has(node.id)) return null;",
      '    if (generationUi && (generationUi.isNodeBusy(node.id) || generationUi.hasUnsettledResult(node.id))) return null;',
      '    if (templateWorkflow && (templateWorkflow.locked(node.id) || templateWorkflow.isNodeLoading(node.id))) return null;',
      '    return node;',
      '  }',
      '  function canvasMarkDropSlot(node) {',
      "    world.querySelectorAll('.card.web-drop-target').forEach(function (card) { if (!node || card.dataset.id !== node.id) card.classList.remove('web-drop-target'); });",
      "    const card = node && world.querySelector('.card[data-id=\"' + node.id + '\"]');",
      "    if (card) card.classList.add('web-drop-target');",
      '  }',
      '  function canvasDropPoint(point, width, height) { return { x: Math.round(point.x - width / 2), y: Math.round(point.y - height / 2) }; }',
      '  function canvasDropIgnored(event) {',
      "    return !event.dataTransfer || !Array.from(event.dataTransfer.types || []).some(function (type) { return type === 'Files' || (canvasWeb && type === 'application/x-asset'); }) || Boolean(event.target && event.target.closest && event.target.closest('dialog, .group-queue'));",
      '  }',
      // Older Chromium closes file pickers without firing cancel. A new drop or paste
      // supersedes that picker request, while pendingAssetImports still protects uploads.
      '  function clearCanvasPickerRequest() { pendingImageImport = null; pendingVideoImport = null; }',
      '  function syncWebAudioHistory() {',
      "    const menu = document.querySelector('.workspace-more .workspace-menu-panel');",
      "    if (!menu || !audioJobsUi || !audioJobsUi.isAvailable() || menu.querySelector('#audio-task-history')) return;",
      "    const button = document.createElement('button'); button.type = 'button'; button.id = 'audio-task-history'; button.textContent = '音频任务历史';",
      "    button.onclick = function () { const root = button.closest('details'); if (root) root.open = false; audioJobsUi.showHistory(); };",
      "    const video = menu.querySelector('#video-history'); if (video) video.after(button); else menu.append(button);",
      '  }',
      '  function updateWebAudioMenu(card) {',
      "    const create = contextMenu.querySelector('[data-canvas-action=generate-audio]');",
      "    const upload = contextMenu.querySelector('[data-canvas-action=upload-audio]');",
      '    if (create) create.hidden = Boolean(card || !audioJobsUi || !audioJobsUi.isAvailable());',
      "    if (upload) upload.hidden = Boolean(card || !document.getElementById('audio-file'));",
      '  }',
      '  function syncWebNewAudioCard() {',
      "    const menu = document.querySelector('.workspace-add .workspace-menu-panel');",
      "    if (!menu || !audioJobsUi || !audioJobsUi.isAvailable() || menu.querySelector('#add-audio-card')) return;",
      "    const button = document.createElement('button'); button.type = 'button'; button.id = 'add-audio-card'; button.textContent = '新建音频卡片';",
      "    button.onclick = function () { const root = button.closest('details'); if (root) root.open = false; audioJobsUi.generateFromText(); };",
      "    const anchor = menu.querySelector('#add-video') || menu.querySelector('#add-generation'); if (anchor) anchor.after(button); else menu.prepend(button);",
      '  }',
      // Runs on a click of a file label; the browser then opens the input unless it is prevented.
      '  function requestWebAudioPicker(event, point, slot) {',
      "    const input = document.getElementById('audio-file'); if (!input || !canvasAudioImportEnabled()) { event.preventDefault(); return; }",
      '    const blocked = canvasDropBlocked(); if (blocked) { event.preventDefault(); setError(blocked); return; }',
      '    clearCanvasPickerRequest(); canvasPicker = { input: input, request: { document: documentState, point: point, slot: slot } };',
      '  }',
      '  function installWebAudioPicker() {',
      "    if ((host.platform ?? store.platform) !== 'web' || !canvasAudioImportEnabled() || host.readOnly) return;",
      "    const menu = document.querySelector('.workspace-add .workspace-menu-panel'); if (!menu) return;",
      "    const input = document.createElement('input'); input.id = 'audio-file'; input.type = 'file'; input.hidden = true; input.accept = /Android.*; wv\\)/i.test(navigator.userAgent) ? '*/*' : canvasWebAudioFormats().map(function (ext) { return '.' + ext; }).concat(canvasWebAudioFormats().map(function (ext) { return canvasAudioContentType('a.' + ext); })).join(','); document.body.append(input);",
      "    const button = document.createElement('label'); canvasWebFileLabel(button, input.id); button.id = 'add-audio-source'; button.textContent = '导入音频';",
      "    const upload = contextMenu.querySelector('[data-canvas-action=upload-audio]'); if (upload) canvasWebFileLabel(upload, input.id);",
      "    const video = menu.querySelector('#add-video-source'); if (video) video.after(button); else menu.append(button);",
      "    button.onclick = function (event) { const root = button.closest('details'); if (root) root.open = false; requestWebAudioPicker(event, null); };",
      "    input.addEventListener('cancel', function () { if (takeCanvasPickerRequest(input)) publishDirty(); });",
      "    input.addEventListener('change', function () {",
      "      const request = takeCanvasPickerRequest(input); const file = input.files && input.files[0]; input.value = '';",
      '      if (!request || request.document !== documentState || !file || host.readOnly) return;',
      "      if (canvasDropKind(file) !== 'audio') { setError('请选择受支持的 ' + canvasWebAudioFormats().join(' 或 ').toUpperCase() + ' 文件。'); return; }",
      '      void importCanvasFiles([file], request.point, canvasFillableSlot(request.slot && documentState.nodes.find(function (node) { return node.id === request.slot.id; })));',
      '    });',
      '  }',
      // An imported file was not made from the picture wired to its slot.
      '  function dropAudioReference(node) { documentState.edges = documentState.edges.filter(function (edge) { return edge.to !== node.id || edge.kind !== "audio-source"; }); }',
      '  async function importCanvasFiles(list, point, slot) {',
      '    const blocked = canvasDropBlocked(); if (blocked) { setError(blocked); return; }',
      '    const files = Array.from(list || []);',
      '    const accepted = files.filter(function (file) { return canvasDropKind(file); }).slice(0, 20);',
      "    if (!accepted.length) { setError(canvasAudioImportEnabled() ? '支持 PNG、JPEG、WebP 图片' + (canvasFeatureEnabled(host, 'video') ? '，MP4、MOV、WebM 视频' : '') + '及 ' + ((host.platform ?? store.platform) === 'web' ? canvasWebAudioFormats().join('、').toUpperCase() : 'MP3、WAV、OGG、M4A') + ' 音频。' : canvasFeatureEnabled(host, 'video') ? '只能添加 PNG、JPEG、WebP 图片或 MP4、MOV、WebM 视频。' : '只能添加 PNG、JPEG 或 WebP 图片。'); return; }",
      // A picture given to an empty audio slot is its reference, not a new card.
      "    if (slot && slot.type === 'audio' && accepted.length === 1 && canvasDropKind(accepted[0]) === 'image' && audioJobsUi && audioJobsUi.addImage(slot.id, accepted[0])) return;",
      "    if (slot && (slot.type === 'audio') !== (canvasDropKind(accepted[0]) === 'audio')) slot = null;",
      "    if (documentState.nodes.length + accepted.length - (slot && documentState.nodes.indexOf(slot) >= 0 ? 1 : 0) > 400) { setError('卡片已达到容量限制。'); return; }",
      '    const current = documentState;',
      '    remember();',
      '    let at = point || nextPlacement(canvasDropKind(accepted[0]));',
      '    const items = accepted.map(function (file, index) {',
      '      const kind = canvasDropKind(file);',
      '      let target = index === 0 && slot && current.nodes.indexOf(slot) >= 0 ? slot : null;',
      '      const created = !target;',
      "      if (!target) { const shape = kind === 'audio' ? {type:'audio', width:380, height:240, title:'音频', audioInfo:{category:'sfx', duration:0}} : {type:'image', width:220, height:150, title:'图片'}; target = Object.assign({id:crypto.randomUUID(), x:at.x, y:at.y},shape); current.nodes.push(target); selected.clear(); selected.add(target.id); at = { x: target.x + target.width + 32, y: target.y }; }",
      '      canvasUploadingCards.add(target.id);',
      "      return { file: file, kind: kind, id: target.id, created: created, route: { canvasId: current.id, nodeId: target.id, convert: target.type !== (kind === 'video' ? 'video' : 'image'), skipRemember: true } };",
      '    });',
      '    pendingAssetImports++; publishDirty();',
      '    try {',
      '      render();',
      '      const done = [];',
      '      let failed = 0;',
      '      for (const item of items) {',
      '        try {',
      "          if (item.kind === 'audio') {",
      '            const saved = await store.importAudio(current.id, item.file, canvasAudioDropType(item.file));',
      '            const target = documentState === current && current.nodes.find(node => node.id === item.id);',
      "            if (target && target.type === 'audio' && !target.assetPath) {",
      '              target.assetPath = saved.relativePath;',
      "              target.title = (item.file.name.replace(/\\.[^.]+$/, '') || '音频').slice(0, 80);",
      '              target.audioInfo = canvasImportedAudioInfo(saved, target.audioInfo?.category);',
      '              dropAudioReference(target);',
      '              markDirty();',
      '            }',
      "          } else if (item.kind === 'video') await importVideoFile(item.file, item.route); else await importImageFile(item.file, item.route);",
      "        } catch (error) { setError(error.message || '素材导入失败'); }",
      '        finally { canvasUploadingCards.delete(item.id); }',
      '        const node = current.nodes.find(function (entry) { return entry.id === item.id; });',
      '        if (node && node.assetPath) { done.push(node.id); continue; }',
      '        failed++;',
      '        if (node && item.created && documentState === current) {',
      '          current.nodes = current.nodes.filter(function (entry) { return entry !== node; });',
      '          current.edges = current.edges.filter(function (edge) { return edge.from !== node.id && edge.to !== node.id; });',
      '          selected.delete(node.id); markDirty();',
      '        }',
      '        render();',
      '      }',
      '      if (documentState === current && done.length) { selected.clear(); done.forEach(function (id) { selected.add(id); }); render(); }',
      "      if (!failed && files.length > accepted.length) setError('已添加 ' + done.length + ' 个文件；不支持的文件已跳过。', 'info');",
      '    } finally { finishAssetImport(); }',
      '  }',
      '  async function fillCanvasDropSlot(current, slot, path, kind, title, preparedNode, preparedVersions) {',
      "    if (kind === 'image' && slot.type === 'image') { await fillImageSlot(slot.id, path); return; }",
      "    const rejected = function (error) { if (error && !error.code) error.code = 'INVALID_ARGS'; throw error; };",
      '    let versions = preparedVersions;',
      '    if (!preparedNode && kind !== "audio" && store.mediaVersions) versions = await store.mediaVersions([path]).catch(rejected);',
      '    const prepared = preparedNode || await (kind === "audio" ? prepareProjectAudio(current.id, { assetPath: path, title: title }) : prepareCanvasImportedNode(current.id, { assetPath: path, kind: kind, title: title }, store.mediaUrl)).catch(rejected);',
      '    if (!preparedNode && kind === "audio" && store.mediaVersions) versions = await store.mediaVersions([prepared.assetPath]).catch(rejected);',
      "    if (kind === 'image') await loadMedia(prepared.assetPath);",
      "    if (documentState !== current || !canvasFillableSlot(slot) || current.nodes.indexOf(slot) < 0 || (slot.type === 'audio') !== (kind === 'audio')) throw new Error('画布或卡片已变化，素材没有回填。');",
      '    remember();',
      '    const id = slot.id, x = slot.x, y = slot.y, sectionId = slot.sectionId;',
      '    if (kind !== "audio") convertSlotNode(slot, prepared.type);',
      '    Object.assign(slot, prepared, { id: id, x: x, y: y });',
      '    if (kind === "audio") dropAudioReference(slot);',
      '    if (sectionId) slot.sectionId = sectionId;',
      '    if (versions && versions[slot.assetPath]) slot.assetVersion = { path: slot.assetPath, version: versions[slot.assetPath] };',
      '    selected.clear(); selected.add(id);',
      '  }',
      '  async function importCanvasAsset(raw, point, slot) {',
      '    let asset = null;',
      '    try { asset = JSON.parse(raw); } catch (caught) { return; }',
      "    const path = asset && typeof asset.path === 'string' ? asset.path.replace(/^\\/workspace\\//, '') : '';",
      "    const kind = asset && asset.type === 'audio' ? 'audio' : asset && asset.type === 'video' ? 'video' : asset && asset.type === 'image' ? 'image' : '';",
      "    if (!path || !kind || (kind === 'audio' && !canvasProjectAudioEnabled()) || (kind === 'video' && !canvasFeatureEnabled(host, 'video'))) { setError(canvasFeatureEnabled(host, 'video') ? '只能添加图片或视频素材。' : '只能添加图片素材。'); return; }",
      '    const blocked = canvasDropBlocked(); if (blocked) { setError(blocked); return; }',
      "    if (slot && slot.type === 'audio' && kind === 'image' && audioJobsUi && audioJobsUi.addImagePath(slot.id, path)) return;",
      "    const fileName = String((asset && asset.name) || path.split('/').pop() || '');",
      "    const title = (fileName.replace(/\\.[^.]+$/, '') || (kind === 'audio' ? '音频' : kind === 'video' ? '视频' : '图片')).slice(0, 80);",
      '    const current = documentState;',
      '    let copy = false;',
      '    pendingAssetImports++; publishDirty();',
      '    try {',
      '      if (slot && (slot.type === "audio") === (kind === "audio")) { await fillCanvasDropSlot(current, slot, path, kind, title); markDirty(); }',
      '      else await importProjectAsset({ assetPath: path, kind: kind, title: title }, canvasDropPoint(point, 240, 240));',
      "      setError('');",
      '    } catch (caught) {',
      // The host only references files it accepts as card media (e.g. not sprite-gen work
      // files shown in chat); an image it can still read is uploaded as a copy instead.
      "      copy = kind === 'image' && Boolean(caught && caught.code === 'INVALID_ARGS' && host.readSource);",
      "      if (!copy) setError((caught && caught.message) || '素材添加失败');",
      '    } finally { if (!copy) finishAssetImport(); render(); }',
      '    if (!copy) return;',
      '    let file;',
      '    try {',
      "      const blob = await host.readSource(path, undefined, '素材读取失败，无法添加到画布。');",
      "      const type = blob.type || ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' })[(path.split('.').pop() || '').toLowerCase()] || '';",
      '      if (documentState !== current) throw new Error("画布已切换，素材没有添加到其它画布。");',
      '      file = new File([blob], fileName || title, { type: type });',
      "    } catch (caught) { finishAssetImport(); setError((caught && caught.message) || '素材读取失败，无法添加到画布。'); return; }",
      '    finishAssetImport();',
      '    await importCanvasFiles([file], canvasDropPoint(point, 220, 150), slot && documentState && documentState.nodes.indexOf(slot) >= 0 ? slot : null);',
      '  }',
      "  board.addEventListener('pointermove', function (event) { canvasPointer = { clientX: event.clientX, clientY: event.clientY }; });",
      "  board.addEventListener('pointerleave', function () { canvasPointer = null; });",
      "  board.addEventListener('dragover', function (event) {",
      '    if (canvasDropIgnored(event)) return;',
      "    event.preventDefault(); event.dataTransfer.dropEffect = 'copy';",
      '    canvasMarkDropSlot(canvasDropSlot(event.target));',
      '  });',
      "  board.addEventListener('dragleave', function (event) { if (!event.relatedTarget || !board.contains(event.relatedTarget)) canvasMarkDropSlot(null); });",
      "  board.addEventListener('drop', function (event) {",
      '    if (canvasDropIgnored(event)) return;',
      '    event.preventDefault(); canvasMarkDropSlot(null);',
      '    if (!documentState) return;',
      '    releaseCanvasPicker();',
      '    const slot = canvasDropSlot(event.target);',
      '    const point = worldPoint(event);',
      // A project asset wins: dragging an <img> (chat image, asset card) also hands over the
      // picture as a File, which would upload a second copy.
      "    const raw = canvasWeb && event.dataTransfer.getData('application/x-asset');",
      '    if (raw) { void importCanvasAsset(raw, point, slot); return; }',
      '    const files = event.dataTransfer.files;',
      '    if (files && files.length) void importCanvasFiles(files, canvasDropPoint(point, 220, 150), slot);',
      '  });',
      "  document.addEventListener('copy', function (event) {",
      '    if (host.readOnly || !documentState || !event.clipboardData) return;',
      '    const target = event.target;',
      "    if (target && (target.isContentEditable || (target.closest && target.closest('textarea, input, select, [role=textbox]')))) return;",
      "    if (document.querySelector('dialog[open]') || (window.getSelection && String(window.getSelection()))) return;",
      "    const cards = documentState.nodes.filter(function (node) { return selected.has(node.id) && node.type !== 'section'; }).map(function (node) { return node.id; });",
      '    if (!cards.length) return;',
      '    canvasClipboard = { canvasId: documentState.id, ids: cards };',
      '    event.clipboardData.clearData();',
      "    event.clipboardData.setData('application/x-maker-canvas-cards', '1');",
      '    event.preventDefault();',
      '  });',
      "  document.addEventListener('paste', function (event) {",
      '    if (!documentState) return;',
      '    const target = event.target;',
      "    if (target && (target.isContentEditable || (target.closest && target.closest('textarea, input, select, [role=textbox]')))) return;",
      '    clearTimeout(canvasCardPaste); canvasCardPaste = 0;',
      "    if (document.querySelector('dialog[open]')) return;",
      '    const data = event.clipboardData;',
      "    if (data && Array.from(data.types || []).indexOf('application/x-maker-canvas-cards') >= 0) { event.preventDefault(); pasteCanvasCards(); return; }",
      '    if (!data || !data.files || !data.files.length) return;',
      '    event.preventDefault();',
      // A single selected empty slot takes the first pasted file, like a drop onto it.
      '    const only = selected.size === 1 ? documentState.nodes.find(function (node) { return selected.has(node.id); }) : null;',
      '    const slot = canvasFillableSlot(only);',
      '    releaseCanvasPicker();',
      '    void importCanvasFiles(data.files, slot ? { x: slot.x + slot.width + 32, y: slot.y } : canvasPointer ? canvasDropPoint(worldPoint(canvasPointer), 220, 150) : null, slot);',
      '  });',
      '  const editorHandle = {\n',
    ].join('\n')
  );
  patch(
    '</style>',
    '.card.web-drop-target { outline: 2px dashed var(--web-accent, var(--canvas-accent, #3b82f6)); outline-offset: 3px; }\n</style>'
  );
  // 资产 button (tab row): opens the host's asset panel (host.toggleAssetPanel); assets dragged from
  // it land through the drop handler above.
  patch(
    '  const editorHandle = {\n',
    [
      '  var assetPanelButton = null;',
      "  if (canvasWeb && typeof host.toggleAssetPanel === 'function') {",
      "    assetPanelButton = document.createElement('button');",
      "    assetPanelButton.type = 'button';",
      "    assetPanelButton.id = 'asset-panel';",
      "    assetPanelButton.setAttribute('aria-pressed', 'false');",
      "    assetPanelButton.title = '资产：拖入画布或空图片槽即可添加';",
      // lucide layers and the label 资产, as in the Maker shell's activity bar.
      '    assetPanelButton.innerHTML = \'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></svg><span>资产</span>\';',
      "    assetPanelButton.addEventListener('click', function () { host.toggleAssetPanel(); });",
      // Top-left, before the canvas tabs: the panel opens on that side.
      "    const tabsRow = document.querySelector('.workspace-tabs-row');",
      '    if (tabsRow) tabsRow.prepend(assetPanelButton); else document.body.prepend(assetPanelButton);',
      '  }',
      '  const editorHandle = {',
      '    open: function (id) { return workspace.activate(id); },',
      '    setView: function (view) { if (!documentState || !view || ![view.x, view.y, view.scale].every(Number.isFinite)) return; documentState.viewport = { x: view.x, y: view.y, scale: Math.max(.05, Math.min(4, view.scale)) }; if (host.readOnly) { const saved = JSON.parse(savedKey); saved.viewport = { x: documentState.viewport.x, y: documentState.viewport.y, scale: documentState.viewport.scale }; savedKey = JSON.stringify(saved); } render(); },',
      "    setAssetPanelOpen: function (open) { if (assetPanelButton) { assetPanelButton.setAttribute('aria-pressed', String(Boolean(open))); assetPanelButton.hidden = Boolean(open); } },\n",
    ].join('\n')
  );
  // The host saw the open canvas file change outside this page (e.g. an Agent wrote it): re-read
  // it when nothing local would be lost. Keeps the viewport and the still-present selection.
  patch(
    '    syncSprites: function () { return syncAllSprites(true); },',
    [
      '    reload: async function () {',
      '      if (!documentState || dirty() || hostEditBlocked() || peerReason) return false;',
      '      const id = documentState.id; const view = Object.assign({}, documentState.viewport); const keep = Array.from(selected);',
      '      await openDocument(id);',
      '      if (!documentState || documentState.id !== id || dirty()) return false;',
      '      documentState.viewport = view; savedKey = layout(documentState);',
      '      keep.forEach(function (nodeId) { if (documentState.nodes.some(function (node) { return node.id === nodeId; })) selected.add(nodeId); });',
      '      render();',
      '      return true;',
      '    },',
      '    syncSprites: function () { return syncAllSprites(true); },',
    ].join('\n')
  );
  patch(
    '</style>',
    ':root.canvas-appearance-web:not(#canvas-web-scope) .workspace-tabs-row > #asset-panel:not([hidden]) { display: inline-flex; flex: none; align-items: center; margin-right: 6px; padding: 0 10px 0 8px; } :root.canvas-appearance-web:not(#canvas-web-scope) .workspace-tabs-row > #asset-panel svg { flex: none; margin-right: 6px; } :root.canvas-appearance-web:not(#canvas-web-scope) .workspace-tabs-row > #asset-panel[aria-pressed="true"] { background: var(--web-wash); color: var(--web-text); } :root.canvas-appearance-web:not(#canvas-web-scope) .workspace-tabs-row > #asset-panel:not([hidden]) + * { margin-left: 0; padding-left: 8px; border-left: 1px solid var(--web-line); }\n</style>'
  );
  return page;
}
/**
 * Web card editing:
 * - group titles rename in place (double-click the title, or 「重命名分组」 in the menu);
 * - an image card can be cropped, turned 90° clockwise or flipped. Each result is a new PNG in the
 *   project; the original file is kept and one undo reverts the edit. A crop becomes a new card to
 *   the right of the source, linked to it (like 抠图); rotation and flips replace the card's image
 *   in place (id, position, width, lines and generation info stay; height follows the new ratio).
 */
function applyWebEditPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch(
    '      world.append(card);',
    // After append: focus() needs the input in the document.
    "      world.append(card);\n      if (canvasWeb && ['section', 'note'].indexOf(node.type) >= 0 && sectionRename && sectionRename.id === node.id) mountSectionRename(card);\n      if (canvasWeb && canvasCrop && canvasCrop.id === node.id) mountCanvasCrop(card, node);"
  );
  patch(
    '<button type="button" data-canvas-action="web-ungroup" data-menu-scope="web" hidden>取消分组</button>',
    '<button type="button" data-canvas-action="web-rename-group" data-menu-scope="web" hidden>重命名</button><button type="button" data-canvas-action="web-ungroup" data-menu-scope="web" hidden>取消分组</button>'
  );
  patch(
    "'web-ungroup': Boolean(one && one.type === 'section'),",
    "'web-rename-group': Boolean(one && ['section', 'note'].indexOf(one.type) >= 0), 'web-ungroup': Boolean(one && one.type === 'section'),"
  );
  patch(
    "    if (value === 'web-tidy-sprite') {",
    "    if (value === 'web-rename-group') { if (contextNode) startSectionRename(contextNode.id); return; }\n    if (value === 'web-tidy-sprite') {"
  );
  patch(
    "adjust.classList.add('web-cutout-adjust'); canvasWebIconAction(adjust, 'chevron'); } }",
    "adjust.classList.add('web-cutout-adjust'); canvasWebIconAction(adjust, 'chevron'); } }\n        if (canvasWeb && canvasFeatureEnabled(host, 'imageTools') && !node.mirror) { [['裁剪', 'crop', 'crop'], ['旋转 90°', 'rotate', 'rotate'], ['水平翻转', 'flipX', 'flip-x'], ['垂直翻转', 'flipY', 'flip-y']].forEach(function (entry) { canvasWebIconAction(actionButton(entry[0], function () { if (entry[2] === 'crop') void startCanvasCrop(node); else void transformCanvasImage(node, { type: entry[2] }); }), entry[1]); }); }"
  );
  patch(
    '<button type="button" data-canvas-action="adjust-cutout" data-menu-scope="image" hidden>调整抠图</button>',
    '<button type="button" data-canvas-action="adjust-cutout" data-menu-scope="image" hidden>调整抠图</button><button type="button" data-canvas-action="web-crop" data-menu-scope="image" hidden>裁剪</button><button type="button" data-canvas-action="web-rotate" data-menu-scope="image" hidden>旋转 90°</button><button type="button" data-canvas-action="web-flip-x" data-menu-scope="image" hidden>水平翻转</button><button type="button" data-canvas-action="web-flip-y" data-menu-scope="image" hidden>垂直翻转</button>'
  );
  patch(
    "contextMenu.querySelectorAll('[data-canvas-action=quick-cutout], [data-canvas-action=adjust-cutout]').forEach(function (item) { item.hidden = true; });",
    "contextMenu.querySelectorAll('[data-canvas-action=quick-cutout], [data-canvas-action=adjust-cutout], [data-canvas-action=web-crop], [data-canvas-action=web-rotate], [data-canvas-action=web-flip-x], [data-canvas-action=web-flip-y]').forEach(function (item) { item.hidden = true; }); if (!canvasFeatureEnabled(host, 'imageTools')) contextMenu.querySelectorAll('[data-canvas-action=web-crop], [data-canvas-action=web-rotate], [data-canvas-action=web-flip-x], [data-canvas-action=web-flip-y]').forEach(function (item) { item.hidden = true; });"
  );
  patch(
    "    if (value === 'quick-cutout') { if (contextImage) void quickCutout(contextImage); return; }",
    [
      "    const imageTool = { 'web-crop': 'crop', 'web-rotate': 'rotate', 'web-flip-x': 'flip-x', 'web-flip-y': 'flip-y' }[value];",
      "    if (imageTool) { if (contextImage) { if (imageTool === 'crop') void startCanvasCrop(contextImage); else void transformCanvasImage(contextImage, { type: imageTool }); } return; }",
      "    if (value === 'quick-cutout') { if (contextImage) void quickCutout(contextImage); return; }",
    ].join('\n')
  );
  patch(
    '  var canvasCutoutBusy = new Set();',
    [
      '  var canvasCutoutBusy = new Set();',
      '  var sectionRename = null;',
      '  function startSectionRename(id) {',
      "    const node = documentState && documentState.nodes.find(function (item) { return item.id === id && ['section', 'note'].indexOf(item.type) >= 0; });",
      '    if (!node || peerReason || (templateWorkflow && templateWorkflow.locked(node.id))) return;',
      "    sectionRename = { id: node.id, value: node.title || '', kind: node.type, input: null, focused: false };",
      '    render();',
      '  }',
      '  function finishSectionRename(commit) {',
      '    const edit = sectionRename; sectionRename = null;',
      '    if (!edit) return;',
      "    const node = documentState && documentState.nodes.find(function (item) { return item.id === edit.id && ['section', 'note'].indexOf(item.type) >= 0; });",
      '    const value = edit.value.trim().slice(0, 80);',
      '    if (commit && node && value && value !== node.title) { remember(); node.title = value; markDirty(); }',
      '    render();',
      '  }',
      // One input per edit, moved into each re-rendered card so typing and focus survive renders.
      '  function mountSectionRename(card) {',
      "    const title = card.querySelector('.canvas-card-title'); if (!title) return;",
      '    const edit = sectionRename;',
      '    let input = edit.input;',
      '    if (!input) {',
      "      input = document.createElement('input');",
      "      input.className = 'web-section-rename'; input.value = edit.value; input.maxLength = 80;",
      "      input.setAttribute('aria-label', edit.kind === 'note' ? '便签名称' : '分组名称');",
      "      ['pointerdown', 'click', 'dblclick', 'wheel', 'contextmenu'].forEach(function (name) { input.addEventListener(name, function (event) { event.stopPropagation(); }); });",
      "      input.addEventListener('input', function () { if (sectionRename === edit) edit.value = input.value; });",
      "      input.addEventListener('keydown', function (event) {",
      '        event.stopPropagation();',
      "        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finishSectionRename(true); }",
      "        else if (event.key === 'Escape') { event.preventDefault(); finishSectionRename(false); }",
      '      });',
      // A re-render blurs it for a moment and mount refocuses it; only a real blur commits.
      "      input.addEventListener('blur', function () { setTimeout(function () { if (sectionRename === edit && document.activeElement !== input) finishSectionRename(true); }, 0); });",
      '      edit.input = input;',
      '    }',
      '    title.replaceWith(input);',
      '    input.focus();',
      '    if (!edit.focused) { edit.focused = true; input.select(); }',
      '  }',
      // Double-press on a group title: the first press re-renders the card, so a native dblclick
      // would land on a replaced node; two presses on the same title within 450 ms count instead.
      '  var sectionTitlePress = null;',
      "  world.addEventListener('pointerdown', function (event) {",
      '    if (!canvasWeb || !documentState || event.button !== 0 || !event.target || !event.target.closest) return;',
      "    const title = event.target.closest('.card.section .canvas-card-title, .card.note .canvas-card-title');",
      "    const card = title && title.closest('.card[data-id]');",
      '    if (!card) { sectionTitlePress = null; return; }',
      '    const now = Date.now();',
      '    if (sectionTitlePress && sectionTitlePress.id === card.dataset.id && now - sectionTitlePress.at < 450) {',
      '      sectionTitlePress = null; event.preventDefault(); event.stopPropagation(); startSectionRename(card.dataset.id); return;',
      '    }',
      '    sectionTitlePress = { id: card.dataset.id, at: now };',
      '  }, true);',
      // In-place crop: the box sits on the card's image; the bar under it picks a ratio, 完成 or 取消.
      // The rect is in fractions of the image so it follows zoom, pan and re-renders.
      '  var canvasCrop = null;',
      '  async function startCanvasCrop(node) {',
      '    const blocked = canvasImageEditBlocked(node);',
      "    if (blocked) { if (blocked !== 'busy') setError(blocked); return; }",
      '    let size = node.imageInfo && node.imageInfo.width && node.imageInfo.height ? { width: node.imageInfo.width, height: node.imageInfo.height } : null;',
      '    if (!size) {',
      '      const url = media[node.assetPath] || store.mediaUrl(node.assetPath);',
      '      size = await new Promise(function (resolve) { const image = new Image(); image.onload = function () { resolve({ width: image.naturalWidth, height: image.naturalHeight }); }; image.onerror = function () { resolve(null); }; image.src = url; });',
      "      if (!size || !size.width) { setError('图片无法解码，不能裁剪。'); return; }",
      '    }',
      "    selected.clear(); selected.add(node.id); selectionAction = '';",
      '    canvasCrop = { canvasId: documentState.id, id: node.id, assetPath: node.assetPath, width: size.width, height: size.height, rect: { x: 0, y: 0, w: 1, h: 1 }, ratio: 0 };',
      '    render();',
      '  }',
      '  function finishCanvasCrop(apply) {',
      '    const crop = canvasCrop; canvasCrop = null;',
      "    board.querySelectorAll('.web-crop-bar').forEach(function (bar) { bar.remove(); });",
      "    board.classList.remove('web-cropping');",
      '    if (!crop) return;',
      '    const node = documentState && documentState.nodes.find(function (item) { return item.id === crop.id; });',
      '    const r = crop.rect;',
      '    const rect = { x: Math.round(r.x * crop.width), y: Math.round(r.y * crop.height), width: Math.round(r.w * crop.width), height: Math.round(r.h * crop.height) };',
      '    if (apply && node && node.assetPath === crop.assetPath && (rect.width < crop.width || rect.height < crop.height))',
      "      void transformCanvasImage(node, { type: 'crop', x: rect.x, y: rect.y, width: Math.max(1, rect.width), height: Math.max(1, rect.height) });",
      '    else render();',
      '  }',
      '  function setCanvasCropRatio(ratio) {',
      '    if (!canvasCrop) return;',
      '    canvasCrop.ratio = ratio;',
      '    if (ratio) canvasCrop.rect = canvasCropRatioRect(canvasCrop.rect, ratio, canvasCrop.width, canvasCrop.height);',
      '    render();',
      '  }',
      '  function mountCanvasCrop(card, node) {',
      '    const crop = canvasCrop;',
      '    if (!selected.has(node.id) || node.assetPath !== crop.assetPath) { setTimeout(function () { if (canvasCrop === crop) finishCanvasCrop(false); }, 0); return; }',
      "    const image = card.querySelector('.canvas-card-content img'); if (!image) return;",
      '    const zoom = documentState.viewport.scale || 1;',
      '    const cardBox = card.getBoundingClientRect(); const box = image.getBoundingClientRect();',
      // object-fit: contain inside the img element.
      '    const fit = Math.min(box.width / crop.width, box.height / crop.height);',
      '    const shownWidth = crop.width * fit; const shownHeight = crop.height * fit;',
      '    const left = (box.left - cardBox.left + (box.width - shownWidth) / 2) / zoom;',
      '    const top = (box.top - cardBox.top + (box.height - shownHeight) / 2) / zoom;',
      "    const layer = document.createElement('div'); layer.className = 'web-crop-layer';",
      "    layer.style.left = left + 'px'; layer.style.top = top + 'px'; layer.style.width = shownWidth / zoom + 'px'; layer.style.height = shownHeight / zoom + 'px';",
      "    const frame = document.createElement('div'); frame.className = 'web-crop-box'; frame.setAttribute('aria-label', '裁剪区域');",
      "    ['nw', 'ne', 'sw', 'se'].forEach(function (corner) { const handle = document.createElement('span'); handle.className = 'web-crop-handle web-crop-' + corner; handle.dataset.corner = corner; frame.append(handle); });",
      "    function place() { const r = crop.rect; frame.style.left = r.x * 100 + '%'; frame.style.top = r.y * 100 + '%'; frame.style.width = r.w * 100 + '%'; frame.style.height = r.h * 100 + '%'; }",
      '    place(); layer.append(frame); card.append(layer);',
      "    ['click', 'dblclick', 'contextmenu', 'wheel'].forEach(function (name) { layer.addEventListener(name, function (event) { event.stopPropagation(); if (name === 'contextmenu') event.preventDefault(); }); });",
      '    let drag = null;',
      "    layer.addEventListener('pointerdown', function (event) {",
      '      event.stopPropagation(); event.preventDefault();',
      "      if (event.button !== 0 || !event.target.closest('.web-crop-box')) return;",
      '      const area = layer.getBoundingClientRect();',
      "      drag = { id: event.pointerId, corner: event.target.dataset.corner || '', x: event.clientX, y: event.clientY, width: area.width, height: area.height, start: Object.assign({}, crop.rect) };",
      '      layer.setPointerCapture(event.pointerId);',
      '    });',
      "    layer.addEventListener('pointermove', function (event) {",
      '      if (!drag || drag.id !== event.pointerId) return;',
      '      const dx = (event.clientX - drag.x) / drag.width; const dy = (event.clientY - drag.y) / drag.height; const s = drag.start;',
      '      const min = Math.min(0.5, 12 / Math.max(1, drag.width), 12 / Math.max(1, drag.height));',
      '      if (!drag.corner) { crop.rect = { x: Math.max(0, Math.min(1 - s.w, s.x + dx)), y: Math.max(0, Math.min(1 - s.h, s.y + dy)), w: s.w, h: s.h }; place(); return; }',
      "      const west = drag.corner.indexOf('w') >= 0; const north = drag.corner.indexOf('n') >= 0;",
      '      let x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h;',
      '      if (west) x0 = Math.max(0, Math.min(x1 - min, x0 + dx)); else x1 = Math.min(1, Math.max(x0 + min, x1 + dx));',
      '      if (north) y0 = Math.max(0, Math.min(y1 - min, y0 + dy)); else y1 = Math.min(1, Math.max(y0 + min, y1 + dy));',
      '      if (crop.ratio) {',
      // Keep the ratio from the width; shrink both when the height would leave the image.
      '        let w = x1 - x0; let h = w * crop.width / (crop.height * crop.ratio);',
      '        const room = north ? s.y + s.h : 1 - s.y;',
      '        if (h > room) { h = room; w = h * crop.height * crop.ratio / crop.width; }',
      '        if (west) x0 = x1 - w; else x1 = x0 + w;',
      '        if (north) { y1 = s.y + s.h; y0 = y1 - h; } else { y0 = s.y; y1 = y0 + h; }',
      '      }',
      '      crop.rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; place();',
      '    });',
      '    const release = function (event) { if (drag && drag.id === event.pointerId) { drag = null; render(); } };',
      "    layer.addEventListener('pointerup', release); layer.addEventListener('pointercancel', release);",
      "    board.classList.add('web-cropping');",
      "    board.querySelectorAll('.web-crop-bar').forEach(function (bar) { bar.remove(); });",
      "    const bar = document.createElement('div'); bar.className = 'web-crop-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', '裁剪');",
      "    [['自由', 0], ['1:1', 1], ['4:3', 4 / 3], ['16:9', 16 / 9]].forEach(function (entry) { const button = document.createElement('button'); button.type = 'button'; button.textContent = entry[0]; button.setAttribute('aria-pressed', String(crop.ratio === entry[1])); button.addEventListener('click', function () { setCanvasCropRatio(entry[1]); }); bar.append(button); });",
      "    const divider = document.createElement('span'); divider.className = 'web-crop-divider'; divider.setAttribute('aria-hidden', 'true'); bar.append(divider);",
      "    const done = document.createElement('button'); done.type = 'button'; done.className = 'web-crop-done'; done.textContent = '完成'; done.addEventListener('click', function () { finishCanvasCrop(true); });",
      "    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消'; cancel.addEventListener('click', function () { finishCanvasCrop(false); });",
      '    bar.append(done, cancel);',
      "    ['pointerdown', 'dblclick', 'contextmenu', 'wheel'].forEach(function (name) { bar.addEventListener(name, function (event) { event.stopPropagation(); }); });",
      '    board.append(bar);',
      '    const boardBox = board.getBoundingClientRect(); const shown = layer.getBoundingClientRect();',
      '    const below = shown.bottom - boardBox.top + 12;',
      '    const barTop = below + bar.offsetHeight > board.clientHeight - 8 ? Math.max(8, shown.top - boardBox.top - bar.offsetHeight - 12) : below;',
      "    bar.style.top = barTop + 'px';",
      "    bar.style.left = Math.max(8, Math.min(board.clientWidth - bar.offsetWidth - 8, shown.left - boardBox.left + shown.width / 2 - bar.offsetWidth / 2)) + 'px';",
      '  }',
      "  window.addEventListener('keydown', function (event) {",
      '    if (!canvasCrop || event.isComposing) return;',
      "    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finishCanvasCrop(false); }",
      "    else if (event.key === 'Enter') { event.preventDefault(); event.stopImmediatePropagation(); finishCanvasCrop(true); }",
      '  }, true);',
      // Why an image card cannot be edited right now, or '' when it can.
      '  function canvasImageEditBlocked(node) {',
      "    if ((imageEditing && imageEditing.isBusy) || pendingAssetImports || canvasCutoutBusy.size || !documentState) return 'busy';",
      "    if (node.type !== 'image' || !node.assetPath || node.mirror) return '请选择已有图片。';",
      "    if (generationUi && (generationUi.isNodeBusy(node.id) || generationUi.hasUnsettledResult(node.id))) return '图片仍在生成中，请稍后再编辑。';",
      '    const decision = templateWorkflow && templateWorkflow.resolveTarget(node.id, "image", node.id);',
      '    if (decision && decision.kind === "blocked") return decision.message;',
      "    return '';",
      '  }',
      '  async function transformCanvasImage(node, operation) {',
      '    const blocked = canvasImageEditBlocked(node);',
      "    if (blocked) { if (blocked !== 'busy') setError(blocked); return; }",
      '    canvasCrop = null;',
      '    const current = documentState; const id = node.id; const sourcePath = node.assetPath;',
      "    const live = function () { const item = current.nodes.find(function (entry) { return entry.id === id; }); if (documentState !== current || !item || item.assetPath !== sourcePath) throw new Error('图片已变化，编辑结果没有写入。'); return item; };",
      "    pendingAssetImports++; canvasCutoutBusy.add(id); publishDirty(); setError(''); render();",
      '    try {',
      "      const blob = await host.readSource(sourcePath, AbortSignal.timeout(60000), '图片读取失败');",
      '      live();',
      '      const bitmap = await createImageBitmap(blob);',
      '      const canvas = canvasTransformedImage(bitmap, operation); if (bitmap.close) bitmap.close();',
      "      const png = await new Promise(function (resolve, reject) { canvas.toBlob(function (out) { if (out) resolve(out); else reject(new Error('图片编码失败')); }, 'image/png'); });",
      '      live();',
      "      const saved = await store.importImage(current.id, await png.arrayBuffer(), 'image/png');",
      "      const prepared = await prepareCanvasImportedNode(current.id, { assetPath: saved.relativePath, kind: 'image', title: (live().title || '图片').slice(0, 80) }, store.mediaUrl);",
      '      await loadMedia(prepared.assetPath);',
      '      const item = live();',
      "      if (operation.type === 'crop') {",
      // A crop keeps the original: the result is a new card to the right, linked like 抠图.
      "        if (current.nodes.length >= 400 || current.edges.length >= 800) throw new Error('画布卡片已达到容量限制。');",
      '        remember();',
      '        const cropped = applyLocalImageResult(current, item, prepared.assetPath, undefined, function () { return crypto.randomUUID(); });',
      "        cropped.title = ((item.title || '图片') + ' · 裁剪').slice(0, 80);",
      '        if (prepared.imageInfo) cropped.imageInfo = prepared.imageInfo;',
      '        fitImageCard(cropped);',
      '        invalidateCanvasDependents(current, cropped.id);',
      "        selected.clear(); selected.add(cropped.id); selectionAction = '';",
      '        markDirty();',
      '        return;',
      '      }',
      '      remember();',
      '      item.assetPath = prepared.assetPath;',
      '      if (prepared.imageInfo) item.imageInfo = prepared.imageInfo; else delete item.imageInfo;',
      '      delete item.assetVersion;',
      '      fitImageCard(item);',
      '      markDirty();',
      "    } catch (caught) { setError('图片编辑失败：' + ((caught && caught.message) || '处理出错')); }",
      '    finally { canvasCutoutBusy.delete(id); finishAssetImport(); render(); }',
      '  }',
    ].join('\n')
  );
  patch(
    '</style>',
    '.canvas-appearance-web .card.section .web-section-rename { box-sizing: border-box; width: 100%; min-width: 0; height: 22px; padding: 0 6px; border: 1px solid var(--web-accent, #3b82f6); border-radius: 6px; background: var(--web-panel, #2a2828); color: var(--web-text, #d4d4d4); font: inherit; font-size: 13px; font-weight: 500; outline: none; }\n</style>'
  );
  return page;
}
/**
 * Native #world markup layer (0-frame-lag pan/zoom, native toolbar z-order and pan/wheel gestures)
 * and host-driven Agent busy card overlay (reusing .card-state-overlay.card-state-loading).
 */
function applyNativeMarkupAndAgentBusyPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch(
    'canvasCardStatus({ busy: nodeBusy || sequenceUi.isNodeBusy(node.id) || canvasUploadingCards.has(node.id)',
    'canvasCardStatus({ busy: nodeBusy || sequenceUi.isNodeBusy(node.id) || canvasUploadingCards.has(node.id) || canvasAgentBusyCards.has(node.id)'
  );
  patch(
    'if (templateStatus === "loading" || nodeBusy) card.classList.add("template-loading");',
    'if (templateStatus === "loading" || nodeBusy || canvasAgentBusyCards.has(node.id)) card.classList.add("template-loading");'
  );
  patch(
    "title: canvasUploadingCards.has(node.id) ? '上传中' : undefined, hint: canvasUploadingCards.has(node.id) ? '上传完成后自动显示' : undefined,",
    "title: canvasUploadingCards.has(node.id) ? '上传中' : canvasAgentBusyCards.has(node.id) ? '生成中' : undefined, hint: canvasUploadingCards.has(node.id) ? '上传完成后自动显示' : canvasAgentBusyCards.has(node.id) ? '正在生成，请稍候' : undefined,"
  );
  patch(
    "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    reportViewport();",
    "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    if (typeof syncMarkupWorldTransform === 'function') syncMarkupWorldTransform(view);\n    reportViewport();"
  );
  patch(
    "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    viewportDrawn = { x: view.x, y: view.y, scale: view.scale };",
    "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    if (typeof syncMarkupWorldTransform === 'function') syncMarkupWorldTransform(view);\n    viewportDrawn = { x: view.x, y: view.y, scale: view.scale };"
  );
  patch(
    '  const editorHandle = {\n',
    [
      '  var canvasAgentBusyCards = new Set();',
      '  var displacedAgentBusyOverlays = new Map();',
      '  var markupWorld = document.createElement("div");',
      '  markupWorld.id = "canvas-markup-world";',
      '  markupWorld.className = "canvas-markup-world";',
      '  var markupSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");',
      '  markupSvg.setAttribute("class", "canvas-markup-svg");',
      '  markupSvg.setAttribute("aria-hidden", "true");',
      '  var markupBadges = document.createElement("div");',
      '  markupBadges.className = "canvas-markup-badges";',
      '  markupWorld.append(markupSvg, markupBadges);',
      '  world.after(markupWorld);',
      '  var markupOverlayState = { active: false, marks: [], pending: null };',
      '  var markupOverlayCallbacks = null;',
      '  var markupLiveDrag = null;',
      '  function syncMarkupWorldTransform(view) {',
      '    if (!view) return;',
      '    markupWorld.style.transform = "translate(" + view.x + "px," + view.y + "px) scale(" + view.scale + ")";',
      '    markupWorld.style.setProperty("--canvas-world-inv", String(1 / (view.scale || 1)));',
      '  }',
      '  function markupWorldSvgPath(points) {',
      '    if (!points || !points.length) return "";',
      '    if (points.length === 1) return "M " + points[0].x + " " + points[0].y + " l 0.01 0";',
      '    var d = "M " + points[0].x + " " + points[0].y;',
      '    for (var i = 1; i < points.length; i++) {',
      '      var prev = points[i - 1];',
      '      var cur = points[i];',
      '      var mx = (prev.x + cur.x) / 2;',
      '      var my = (prev.y + cur.y) / 2;',
      '      d += " Q " + prev.x + " " + prev.y + " " + mx + " " + my;',
      '    }',
      '    var last = points[points.length - 1];',
      '    return d + " L " + last.x + " " + last.y;',
      '  }',
      '  function appendMarkupPath(parent, d, width) {',
      '    if (!d) return;',
      '    var g = document.createElementNS("http://www.w3.org/2000/svg", "g");',
      '    g.setAttribute("fill", "none");',
      '    g.setAttribute("stroke-linecap", "round");',
      '    g.setAttribute("stroke-linejoin", "round");',
      '    var halo = document.createElementNS("http://www.w3.org/2000/svg", "path");',
      '    halo.setAttribute("d", d);',
      '    halo.setAttribute("stroke", "rgba(0,0,0,0.45)");',
      '    halo.setAttribute("stroke-width", String(width + 2));',
      '    halo.setAttribute("vector-effect", "non-scaling-stroke");',
      '    var stroke = document.createElementNS("http://www.w3.org/2000/svg", "path");',
      '    stroke.setAttribute("d", d);',
      '    stroke.setAttribute("stroke", "#ffffff");',
      '    stroke.setAttribute("stroke-width", String(width));',
      '    stroke.setAttribute("vector-effect", "non-scaling-stroke");',
      '    g.append(halo, stroke);',
      '    parent.append(g);',
      '  }',
      '  function renderMarkupOverlay() {',
      '    board.classList.toggle("canvas-markup-active", Boolean(markupOverlayState.active));',
      '    markupSvg.replaceChildren();',
      '    markupBadges.replaceChildren();',
      '    if (!markupOverlayState.active) return;',
      '    if (documentState && documentState.viewport) syncMarkupWorldTransform(documentState.viewport);',
      '    var marks = markupOverlayState.marks || [];',
      '    for (var i = 0; i < marks.length; i++) {',
      '      var mark = marks[i];',
      '      if (mark.kind !== "pin" && mark.points && mark.points.length) {',
      '        var wrap = document.createElementNS("http://www.w3.org/2000/svg", "g");',
      '        wrap.setAttribute("data-canvas-markup-mark", String(mark.number));',
      '        appendMarkupPath(wrap, markupWorldSvgPath(mark.points), mark.emphasized ? 4 : 3);',
      '        markupSvg.append(wrap);',
      '      }',
      '      if (mark.bbox) {',
      '        var badge = document.createElement("button");',
      '        badge.type = "button";',
      '        badge.className = "canvas-markup-badge";',
      '        badge.setAttribute("aria-label", "编辑第 " + String(mark.number) + " 处标注");',
      '        badge.textContent = String(mark.number);',
      '        badge.style.left = (mark.bbox.x + mark.bbox.width) + "px";',
      '        badge.style.top = mark.bbox.y + "px";',
      '        (function (markId) {',
      '          badge.addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });',
      '          badge.addEventListener("click", function (ev) {',
      '            ev.stopPropagation();',
      '            if (markupOverlayCallbacks && typeof markupOverlayCallbacks.onSelect === "function") {',
      '              markupOverlayCallbacks.onSelect(markId);',
      '            }',
      '          });',
      '        })(mark.id);',
      '        markupBadges.append(badge);',
      '      }',
      '    }',
      '    var pending = markupOverlayState.pending;',
      '    if (pending && pending.kind !== "pin" && pending.points && pending.points.length) {',
      '      var pWrap = document.createElementNS("http://www.w3.org/2000/svg", "g");',
      '      pWrap.setAttribute("data-canvas-markup-mark", String(pending.number));',
      '      appendMarkupPath(pWrap, markupWorldSvgPath(pending.points), 4);',
      '      markupSvg.append(pWrap);',
      '    }',
      '    if (markupLiveDrag && markupLiveDrag.points.length) {',
      '      appendMarkupPath(markupSvg, markupWorldSvgPath(markupLiveDrag.points), 3);',
      '    }',
      '  }',
      '  function isMarkupPassThroughTarget(target) {',
      '    if (!target || !target.closest) return false;',
      '    return Boolean(target.closest(".web-dock, .canvas-markup-badge, header, .workspace-tabs-row, dialog, .web-context-menu, .web-slot-chooser, input, textarea, [contenteditable=\\"true\\"]"));',
      '  }',
      '  document.addEventListener("pointerdown", function (event) {',
      '    if (!markupOverlayState.active) return;',
      '    if (!event.target || !board.contains(event.target)) return;',
      '    if (isMarkupPassThroughTarget(event.target)) return;',
      '    if (event.button === 1 || (event.button === 0 && space)) return;',
      '    if (event.button !== 0) return;',
      '    event.preventDefault();',
      '    event.stopImmediatePropagation();',
      '    event.stopPropagation();',
      '    var pt = worldPoint(event);',
      '    if (!pt) return;',
      '    if (markupOverlayCallbacks && typeof markupOverlayCallbacks.onPointerStart === "function") {',
      '      markupOverlayCallbacks.onPointerStart();',
      '    }',
      '    try { board.setPointerCapture(event.pointerId); } catch (_err) {}',
      '    markupLiveDrag = { pointerId: event.pointerId, points: [pt], startX: event.clientX, startY: event.clientY, maxDistance: 0 };',
      '    renderMarkupOverlay();',
      '  }, true);',
      '  window.addEventListener("pointermove", function (event) {',
      '    if (!markupLiveDrag || markupLiveDrag.pointerId !== event.pointerId) return;',
      '    var dist = Math.hypot(event.clientX - markupLiveDrag.startX, event.clientY - markupLiveDrag.startY);',
      '    if (dist > markupLiveDrag.maxDistance) markupLiveDrag.maxDistance = dist;',
      '    if (markupLiveDrag.maxDistance < 8) return;',
      '    var pt = worldPoint(event);',
      '    if (!pt) return;',
      '    var last = markupLiveDrag.points[markupLiveDrag.points.length - 1];',
      '    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 2) return;',
      '    markupLiveDrag.points.push(pt);',
      '    renderMarkupOverlay();',
      '  }, true);',
      '  function finishMarkupLiveDrag(event, cancelled) {',
      '    if (!markupLiveDrag || markupLiveDrag.pointerId !== event.pointerId) return;',
      '    var current = markupLiveDrag;',
      '    markupLiveDrag = null;',
      '    renderMarkupOverlay();',
      '    if (cancelled) return;',
      '    var endDist = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);',
      '    var maxDist = Math.max(current.maxDistance, endDist);',
      '    var kind = maxDist < 8 ? "pin" : "lasso";',
      '    var finalPoints = current.points.slice();',
      '    if (kind === "pin") {',
      '      finalPoints = [current.points[0]];',
      '    } else {',
      '      var endPt = worldPoint(event);',
      '      var lastPt = finalPoints[finalPoints.length - 1];',
      '      if (endPt && (!lastPt || Math.hypot(endPt.x - lastPt.x, endPt.y - lastPt.y) >= 2)) {',
      '        finalPoints.push(endPt);',
      '      }',
      '    }',
      '    if (markupOverlayCallbacks && typeof markupOverlayCallbacks.onStroke === "function") {',
      '      markupOverlayCallbacks.onStroke({ kind: kind, points: finalPoints });',
      '    }',
      '  }',
      '  window.addEventListener("pointerup", function (event) { finishMarkupLiveDrag(event, false); }, true);',
      '  window.addEventListener("pointercancel", function (event) { finishMarkupLiveDrag(event, true); }, true);',
      '  function syncAgentBusyCardOverlays(changedIds) {',
      '    if (!documentState) return;',
      '    var focusedEl = document.activeElement;',
      '    var editingNote = Boolean(focusedEl && world.contains(focusedEl) && (focusedEl.tagName === "TEXTAREA" || focusedEl.tagName === "INPUT"));',
      '    if (!editingNote) { displacedAgentBusyOverlays.clear(); render(); return; }',
      '    changedIds.forEach(function (nodeId) {',
      '      var card = world.querySelector(".card[data-id=\\"" + CSS.escape(nodeId) + "\\"]");',
      '      var node = documentState.nodes.find(function (item) { return item.id === nodeId; });',
      '      if (!card || !node || node.type === "section" || node.type === "mark" || node.type === "model" || node.type === "model-views") return;',
      '      var isBusyNow = canvasAgentBusyCards.has(nodeId);',
      '      var existing = card.querySelector(".card-state-overlay");',
      '      if (isBusyNow) {',
      '        card.classList.add("template-loading");',
      '        if (existing && !existing.classList.contains("card-state-loading")) {',
      '          displacedAgentBusyOverlays.set(nodeId, existing);',
      '          existing.remove();',
      '          existing = null;',
      '        }',
      '        if (!existing) {',
      '          renderCanvasCardStatus(card, "loading", { title: "生成中", hint: "正在生成，请稍候" });',
      '          var addedOverlay = card.querySelector(".card-state-overlay");',
      '          if (addedOverlay) addedOverlay.dataset.agentBusy = "true";',
      '        }',
      '      } else if (existing && existing.classList.contains("card-state-loading") && !(generationUi && generationUi.isNodeBusy(nodeId)) && !(templateWorkflow && templateWorkflow.isNodeLoading(nodeId)) && !(canvasCutoutBusy && canvasCutoutBusy.has(nodeId)) && !sequenceUi.isNodeBusy(nodeId) && !canvasUploadingCards.has(nodeId)) {',
      '        existing.remove();',
      '        card.classList.remove("template-loading");',
      '        card.removeAttribute("aria-busy");',
      '        var restored = displacedAgentBusyOverlays.get(nodeId);',
      '        displacedAgentBusyOverlays.delete(nodeId);',
      '        if (restored) {',
      '          card.append(restored);',
      '        } else if (!(templateWorkflow && templateWorkflow.locked(nodeId))) {',
      '          card.classList.remove("template-locked");',
      '          if (!host.readOnly) {',
      '            card.querySelectorAll("button,input,select,textarea").forEach(function (control) { control.disabled = false; });',
      '          }',
      '        }',
      '      }',
      '    });',
      '  }',
      '  const editorHandle = {\n',
      '    setAgentBusyNodes: function (ids) {',
      '      var next = new Set(Array.isArray(ids) ? ids.filter(function (id) { return typeof id === "string" && id; }) : []);',
      '      var changedIds = [];',
      '      next.forEach(function (id) { if (!canvasAgentBusyCards.has(id)) changedIds.push(id); });',
      '      canvasAgentBusyCards.forEach(function (id) { if (!next.has(id)) changedIds.push(id); });',
      '      if (!changedIds.length) return;',
      '      canvasAgentBusyCards = next;',
      '      syncAgentBusyCardOverlays(changedIds);',
      '    },',
      '    setMarkupOverlay: function (state, callbacks) {',
      '      markupOverlayState = state && typeof state === "object" ? state : { active: false, marks: [], pending: null };',
      '      markupOverlayCallbacks = callbacks || null;',
      '      if (!markupOverlayState.active) markupLiveDrag = null;',
      '      renderMarkupOverlay();',
      '    },\n',
    ].join('\n')
  );
  patch(
    '</style>',
    [
      '.canvas-markup-world { position: absolute; inset: 0; transform-origin: 0 0; pointer-events: none; z-index: 8; }',
      '.canvas-markup-svg { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; }',
      '.canvas-markup-badges { position: absolute; left: 0; top: 0; width: 0; height: 0; pointer-events: none; }',
      '.canvas-markup-badge { position: absolute; pointer-events: auto; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; width: 20px; height: 20px; min-height: 20px; margin: 0; padding: 0; border: 1px solid rgba(0, 0, 0, 0.3); border-radius: 9999px; background: #ffffff; color: #000000; font: 600 11px/1 system-ui, -apple-system, sans-serif; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.18), 0 2px 4px -2px rgba(0, 0, 0, 0.12); cursor: pointer; -webkit-transform: translate(-50%, calc(-100% - 4px)) scale(var(--canvas-world-inv, 1)); transform: translate(-50%, calc(-100% - 4px)) scale(var(--canvas-world-inv, 1)); -webkit-transform-origin: center bottom; transform-origin: center bottom; }',
      '#board.canvas-markup-active { cursor: crosshair; }',
      '#board.canvas-markup-active.grabbing { cursor: grabbing; }',
      '</style>',
    ].join('\n')
  );
  return page;
}
/**
 * Web 图生精灵: 「生成精灵」 creates the group and hands off to the host chat; a page-owned sync
 * mirrors sprite-gen's files into read-only cards (features/spriteMirror.ts). Sync edits are not
 * undo steps and never write sprite-gen's trees.
 */
function applySpriteGenPatches(source: string): string {
  let page = source;
  const patch = (search: string, replacement: string) => {
    page = replaceCanvasPageText(page, search, replacement);
  };
  patch(
    '  function decorateWebCards() {',
    [
      createCanvasPollReads.toString(),
      // var: render() and loadCanvasDocument can reach these before a let/const line would run.
      '  var spriteReads = createCanvasPollReads(); var spriteStopped = new Map(); var spriteStarting = new Set();',
      '  var spriteMediaTimeoutMs = 75000;',
      '  function canvasPollVisible() { return !canvasPanelHidden && !document.hidden; }',
      '  var spriteStatus = new Map(); var spriteFiles = new Map(); var spriteSeen = new Map(); var spriteRuns = new Map(); var spriteTimer = 0; var canvasPanelHidden = false; var spriteTidy = new Set();',
      // 重新整理: one undo step, then a forced sync that rebuilds lines and layout (applySpriteMirror tidy).
      '  function tidySpriteSection(id) {',
      "    const section = documentState && documentState.nodes.find(function (node) { return node.id === id && node.type === 'section' && node.spriteGen; });",
      '    if (!section || !spriteSyncEnabled()) return;',
      '    remember(); spriteTidy.add(id);',
      "    return syncSpriteSection(id, true).catch(function (caught) { spriteTidy.delete(id); setError((caught && caught.message) || '重新整理失败，请稍后重试。'); });",
      '  }',
      "  function spriteSyncEnabled() { return canvasWeb && canvasFeatureEnabled(host, 'spriteGen') && typeof store.readProjectJson === 'function'; }",
      "  function spriteSections() { return documentState ? documentState.nodes.filter(function (node) { return node.type === 'section' && node.spriteGen && isCanvasSpriteName(node.spriteGen.name); }) : []; }",
      '  async function readSpriteJson(path, readOptions) {',
      '    try { return { value: await spriteReads.read(path, function () { return store.readProjectJson(path); }, readOptions) }; }',
      '    catch (caught) { return caught && caught.status === 404 ? { missing: true } : { error: caught }; }',
      '  }',
      '  async function matchSpriteReady(readyPath, candidates, active, readOptions, refresh) {',
      // ready.png has no card of its own once merged, so read it here (fresh: it changes on selection).
      '    if (!active() || !candidates.length) return undefined;',
      '    if (store.prepareMedia && (refresh || !store.mediaUrl(readyPath))) await spriteReads.read(readyPath, function () { return store.prepareMedia(readyPath, true, spriteMediaTimeoutMs); }, readOptions);',
      '    if (!active()) return undefined;',
      '    const readyUrl = store.mediaUrl(readyPath); if (!readyUrl) return undefined;',
      '    const readBlob = function (url) { return spriteReads.read(url, async function () {',
      '      const controller = new AbortController();',
      '      const timer = setTimeout(function () { controller.abort(); }, spriteMediaTimeoutMs);',
      '      try {',
      '        const response = await fetch(url, { signal: controller.signal });',
      '        if (!response.ok) throw Object.assign(new Error("Reading sprite media failed"), { status: response.status });',
      '        return await response.blob();',
      '      } finally { clearTimeout(timer); }',
      '    }, readOptions); };',
      '    const ready = await readBlob(readyUrl); let bytes = null;',
      '    for (const path of candidates) {',
      '      if (!active()) return undefined;',
      '      const url = store.mediaUrl(path); if (!url) continue;',
      '      const blob = await readBlob(url); if (blob.size !== ready.size) continue;',
      '      bytes = bytes || new Uint8Array(await ready.arrayBuffer()); const other = new Uint8Array(await blob.arrayBuffer());',
      '      let same = true; for (let index = 0; index < bytes.length; index++) if (bytes[index] !== other[index]) { same = false; break; }',
      '      if (same) return path;',
      '    }',
      '    return undefined;',
      '  }',
      '  function spriteDocKey(doc, sectionId) {',
      '    const section = doc.nodes.find(function (node) { return node.id === sectionId; });',
      '    return JSON.stringify([section && section.spriteGen && section.spriteGen.chatId, section && section.spriteGen && section.spriteGen.dismissed, doc.nodes.filter(function (node) { return node.mirror && node.sectionId === sectionId; }).map(function (node) { return [node.mirror.key, node.assetPath]; })]);',
      '  }',
      '  async function syncSpriteOnce(sectionId, force) {',
      '    const doc = documentState;',
      "    const section = doc && doc.nodes.find(function (node) { return node.id === sectionId && node.type === 'section' && node.spriteGen; });",
      '    if (!section || !isCanvasSpriteName(section.spriteGen.name)) return;',
      "    const name = section.spriteGen.name; const output = 'assets/sprites/' + name + '/'; const base = '.build/sprite-gen/' + name + '/';",
      '    const active = function () { return canvasPollVisible() && documentState && documentState.id === doc.id; };',
      '    if (!active()) return;',
      "    const progress = await readSpriteJson(base + '_progress.json', { retryMissing: force });",
      '    if (!active()) return;',
      '    const noChat = !section.spriteGen.chatId && !spriteStarting.has(sectionId);',
      "    const terminal = (progress.missing && noChat) || (progress.value && progress.value.schema_version === 3 && progress.value.context && progress.value.state === 'done');",
      '    const readOptions = { stopOnMissing: terminal, retryMissing: force };',
      '    let retry = Boolean(progress.error || (progress.missing && !terminal));',
      '    async function readOutput(path) {',
      '      const result = await readSpriteJson(path, readOptions);',
      '      if (result.error || (result.missing && !terminal)) retry = true;',
      '      return result.value;',
      '    }',
      "    const sprite = await readOutput(output + 'sprite.json');",
      '    const sheets = Object.create(null);',
      '    for (const id of canvasSpriteSheetIds(progress.value, sprite)) {',
      '      if (!active()) return;',
      "      const sheet = await readOutput(output + id + '/spritesheet.json'); if (sheet === undefined) continue;",
      '      sheets[id] = sheet;',
      '      const pages = sheet && sheet.meta && sheet.meta.relatedMultiPacks;',
      '      if (!Array.isArray(pages)) continue;',
      '      for (const page of pages.slice(0, 31)) {',
      '        if (!active()) return;',
      "        if (typeof page !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}\\.json$/.test(page)) continue;",
      "        sheets[id + '/' + page] = await readOutput(output + id + '/' + page);",
      '      }',
      '    }',
      '    if (!active()) return;',
      "    const signature = JSON.stringify([progress.missing ? 404 : progress.error ? 'error' : progress.value, sprite, sheets]);",
      '    const filesChanged = signature !== spriteFiles.get(sectionId);',
      "    if (!retry && !force && signature + '\\n' + spriteDocKey(doc, sectionId) === spriteSeen.get(sectionId)) { if (terminal) spriteStopped.set(sectionId, spriteDocKey(doc, sectionId)); return; }",
      '    const input = { name: name, progress: progress.value, progressError: Boolean(progress.error), sprite: sprite, sheets: sheets, dismissed: section.spriteGen.dismissed };',
      '    const missing = [];',
      // Cards only appear once the host can serve their file; known files re-read after a change.
      '    const cards = reconcileSpriteMirror(input).cards;',
      '    for (const card of cards) {',
      '      if (!store.prepareMedia) continue;',
      '      for (const path of (card.frameSetInfo && card.frameSetInfo.atlasPaths || [card.assetPath])) {',
      '        if (!active()) return;',
      '        if (media[path] && !missingMedia.has(path) && !filesChanged && !force) continue;',
      '        try { await spriteReads.read(path, function () { return store.prepareMedia(path, Boolean(media[path]), spriteMediaTimeoutMs); }, readOptions); media[path] = store.mediaUrl(path); if (!media[path]) missing.push(path); else missingMedia.delete(path); }',
      '        catch (caught) { missing.push(path); if (!terminal || !caught || caught.status !== 404) retry = true; }',
      '      }',
      '    }',
      '    missing.forEach(function (path) { missingMedia.add(path); });',
      // sprite-gen copies the chosen viewpoint onto ready.png; find it by bytes to draw 候选 → 主参考图.
      "    const readyPath = base + '_gen_images/ready.png';",
      '    try {',
      "      if (!missing.includes(readyPath)) input.readyFrom = await matchSpriteReady(readyPath, cards.filter(function (card) { return card.key.indexOf('viewpoint:') === 0; }).map(function (card) { return card.assetPath; }), active, readOptions, (filesChanged || force) && !cards.some(function (card) { return card.assetPath === readyPath; }));",
      '    } catch (caught) { if (!terminal || !caught || caught.status !== 404) retry = true; }',
      '    const current = documentState;',
      // A drag or canvas switch wins; spriteSeen stays stale so the next sync applies it.
      '    if (!active() || drag || canvasOpening) return;',
      "    const live = current.nodes.find(function (node) { return node.id === sectionId && node.type === 'section' && node.spriteGen && node.spriteGen.name === name; });",
      '    if (!live) return;',
      // Cards already on the canvas stay when their file goes missing and show 素材丢失.
      "    const existing = current.nodes.filter(function (node) { return node.mirror && node.mirror.source === 'sprite-gen' && node.mirror.name === name && node.sectionId === sectionId; }).map(function (node) { return node.mirror.key; });",
      '    const plan = reconcileSpriteMirror(Object.assign({}, input, { missing: missing, existing: existing, dismissed: live.spriteGen.dismissed }));',
      '    const tidy = spriteTidy.delete(sectionId);',
      '    const edited = applySpriteMirror(current, sectionId, plan, function () { return crypto.randomUUID(); }, { tidy: tidy });',
      '    current.nodes.forEach(function (node) { if (node.mirror && node.sectionId === sectionId && node.assetPath) media[node.assetPath] = store.mediaUrl(node.assetPath); });',
      "    spriteStatus.set(sectionId, plan.stage); spriteFiles.set(sectionId, signature); if (retry) spriteSeen.delete(sectionId); else spriteSeen.set(sectionId, signature + '\\n' + spriteDocKey(current, sectionId));",
      '    if (terminal && !retry) spriteStopped.set(sectionId, spriteDocKey(current, sectionId)); else spriteStopped.delete(sectionId);',
      '    if (edited) markDirty();',
      '    render(true, edited ? sectionId : undefined);',
      '  }',
      // Single flight per group; a request during a run queues one more pass.
      '  function syncSpriteSection(sectionId, force) {',
      '    if (!canvasPollVisible()) return Promise.resolve();',
      '    const running = spriteRuns.get(sectionId);',
      '    if (running) { if (force) { running.again = true; running.force = true; } return running.promise; }',
      '    const run = { again: false, force: force, promise: null };',
      '    spriteRuns.set(sectionId, run);',
      '    run.promise = (async function () {',
      '      try { do { const pass = run.force; run.again = false; run.force = false;',
      '        await syncSpriteOnce(sectionId, pass);',
      '      } while (run.again && canvasPollVisible()); }',
      "      catch (caught) { setError((caught && caught.message) || '同步精灵进度失败。'); }",
      '      finally { spriteRuns.delete(sectionId); }',
      '    })();',
      '    return run.promise;',
      '  }',
      '  function spriteNeedsPoll(section) { return spriteStopped.get(section.id) !== spriteDocKey(documentState, section.id); }',
      '  function syncAllSprites(force) {',
      '    if (!spriteSyncEnabled() || !canvasPollVisible()) return Promise.resolve();',
      '    const running = spriteSections().filter(function (section) { return force || spriteNeedsPoll(section); }).map(function (section) { return syncSpriteSection(section.id, force); });',
      '    scheduleSpritePoll();',
      '    return Promise.all(running);',
      '  }',
      // Polls only while visible and some sprite group is not done.
      '  function scheduleSpritePoll() {',
      '    if (spriteTimer || !spriteSyncEnabled() || !canvasPollVisible() || !spriteSections().some(spriteNeedsPoll)) return;',
      '    spriteTimer = setTimeout(function () { spriteTimer = 0; void syncAllSprites(false); }, 10000);',
      '  }',
      "  document.addEventListener('visibilitychange', function () { if (document.hidden) { clearTimeout(spriteTimer); spriteTimer = 0; } });",
      // Waking from sleep or regaining the network: catch up now rather than on the next poll.
      "  window.addEventListener('online', function () { void syncAllSprites(false); });",
      '  function refreshSpriteHeaders() {',
      '    spriteSections().forEach(function (section) {',
      "      const badge = world.querySelector('.card[data-id=\"' + CSS.escape(section.id) + '\"] .canvas-group-state');",
      '      if (!badge) return;',
      "      const stage = spriteStatus.get(section.id) || (spriteSyncEnabled() ? { label: '同步中', state: 'loading' } : { label: '精灵分组', state: 'empty' });",
      "      const openChat = host.openSpriteChat && section.spriteGen.chatId ? function () { const current = documentState && documentState.nodes.find(function (item) { return item.id === section.id && item.spriteGen; }); if (current && current.spriteGen.chatId) void Promise.resolve(host.openSpriteChat(current.spriteGen.chatId)).catch(function (caught) { setError((caught && caught.message) || '未能打开生成对话。'); }); } : undefined;",
      "      renderCanvasTaskHeader(badge, stage, '精灵 ' + section.spriteGen.name + '：' + stage.label + (stage.gate ? '，请在对话中确认' : ''), '打开生成对话', openChat, canvasWeb ? canvasWebIconAction : undefined);",
      '    });',
      '  }',
      '  function openSpriteGen(node) {',
      '    if (!host.startSpriteGen || !documentState) return;',
      "    const suggested = (node.title || '').replace(/[^\\p{L}\\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40);",
      '    openCanvasSpriteGenDialog({ defaultName: suggested, start: function (input) { return startSpriteGen(node.id, input.name, input.type); } });',
      '  }',
      // Same sprite name on this canvas reuses its group (and its source/type) and asks again.
      '  async function startSpriteGen(nodeId, name, type) {',
      "    if (!isCanvasSpriteName(name)) return '精灵名只能包含中英文、数字、_ 或 -，最多 40 个字符。';",
      "    if (!documentState) return '画布尚未加载。';",
      "    let section = documentState.nodes.find(function (item) { return item.type === 'section' && item.spriteGen && item.spriteGen.name === name; });",
      '    if (!section) {',
      "      const picked = documentState.nodes.find(function (item) { return item.id === nodeId && item.type === 'image' && item.assetPath; });",
      "      if (!picked) return '图片卡已被修改，请重新选择图片。';",
      "      if (documentState.nodes.length >= 400) return '画布卡片已达到容量限制。';",
      '      remember();',
      '      section = createSpriteSection(documentState, picked.id, name, type, crypto.randomUUID(), Date.now());',
      "      if (!section) { past.pop(); return '无法创建精灵分组。'; }",
      "      selected.clear(); selected.add(section.id); selectionAction = ''; markDirty(); render();",
      '    }',
      '    const canvasId = documentState.id;',
      "    if (!(await flush())) return '画布保存失败，未开始生成精灵；请保存后重试。';",
      '    const source = documentState.nodes.find(function (item) { return item.id === section.spriteGen.sourceId && item.assetPath; }) || documentState.nodes.find(function (item) { return item.id === nodeId && item.assetPath; });',
      "    if (!source) return '精灵分组的来源图片已删除，请重新选择图片。';",
      // The host resolves once the new chat exists (the user may still be picking an agent), so
      // the dialog closes right away and the chat id lands on the group later.
      '    spriteStarting.add(section.id); spriteStopped.delete(section.id);',
      "    spriteReads.reset('.build/sprite-gen/' + name + '/_progress.json');",
      '    void Promise.resolve().then(function () { return host.startSpriteGen({ canvasId: canvasId, nodeId: source.id, spriteName: name, spriteType: section.spriteGen.type, sourcePath: source.assetPath }); }).then(function (started) {',
      // The chat id is a host handle (no undo entry); keep the latest run's chat on the group.
      "      const chatId = started && typeof started.chatId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(started.chatId) ? started.chatId : '';",
      '      const live = documentState && documentState.id === canvasId && documentState.nodes.find(function (item) { return item.id === section.id && item.spriteGen; });',
      '      if (chatId && live && live.spriteGen.chatId !== chatId) { live.spriteGen.chatId = chatId; markDirty(); render(); }',
      "    }, function (caught) { setError((caught && caught.message) || '未能打开精灵对话。'); }).finally(function () { spriteStarting.delete(section.id); });",
      '    void syncSpriteSection(section.id, true); scheduleSpritePoll();',
      '    return undefined;',
      '  }',
      '  function decorateWebCards() {',
    ].join('\n')
  );
  patch(
    '    refreshCanvasGroupHeaders(world, documentState.nodes, function (id) { return ui015Workflow && ui015Workflow.isActive(id) ? "running" : groupQueue && groupQueue.view(id)?.phase; });',
    '    refreshCanvasGroupHeaders(world, documentState.nodes, function (id) { return ui015Workflow && ui015Workflow.isActive(id) ? "running" : groupQueue && groupQueue.view(id)?.phase; });\n    refreshSpriteHeaders();'
  );
  // Sprite groups follow their mirror cards as images load and change size: a card is laid out at
  // its default size and resized to the image ratio once loaded, which would move its centre off
  // the line. A size change re-applies the last plan (layout only; no file reads).
  patch(
    '    const orderedNodes = documentState.nodes.filter(',
    "    documentState.nodes.forEach(function (item) { if (item.type === 'section' && item.spriteGen && (relayoutSpriteSection(item) || growSpriteSection(documentState, item.id))) markDirty(); });\n    const orderedNodes = documentState.nodes.filter("
  );
  patch(
    '  function spriteDocKey(doc, sectionId) {',
    [
      '  var spritePlans = new Map(); var spriteSizes = new Map();',
      '  function spriteSizeKey(doc, sectionId) { return doc.nodes.filter(function (node) { return node.mirror && node.sectionId === sectionId; }).map(function (node) { return node.id + ":" + node.width + "x" + node.height; }).join(","); }',
      '  function relayoutSpriteSection(section) {',
      '    const plan = spritePlans.get(section.id);',
      '    if (!plan || drag) return false;',
      '    const key = spriteSizeKey(documentState, section.id);',
      '    if (key === spriteSizes.get(section.id)) return false;',
      // Leave out cards deleted since the plan was made so they are not added back.
      '    const dismissed = section.spriteGen.dismissed || [];',
      '    const present = Object.create(null);',
      '    documentState.nodes.forEach(function (node) { if (node.mirror && node.sectionId === section.id) present[node.mirror.key] = true; });',
      // Relayout only moves cards already on the canvas. Re-adding the plan after undo can exceed
      // capacity after the canvas has been cleared, which would leave the page blank.
      '    const live = Object.assign({}, plan, { cards: plan.cards.filter(function (card) { return dismissed.indexOf(card.key) < 0 && present[card.key]; }) });',
      '    let edited = false;',
      '    try { edited = applySpriteMirror(documentState, section.id, live, function () { return crypto.randomUUID(); }); } catch (caught) { if (!caught || String(caught.message || "").indexOf("容量不足") < 0) throw caught; return false; }',
      '    spriteSizes.set(section.id, spriteSizeKey(documentState, section.id));',
      '    return edited;',
      '  }',
      '  function spriteDocKey(doc, sectionId) {',
    ].join('\n')
  );
  patch(
    '    spriteStatus.set(sectionId, plan.stage); spriteFiles.set(sectionId, signature);',
    '    spritePlans.set(sectionId, plan); spriteSizes.set(sectionId, spriteSizeKey(current, sectionId));\n    spriteStatus.set(sectionId, plan.stage); spriteFiles.set(sectionId, signature);'
  );
  patch(
    "        if (canvasFeatureEnabled(host, 'video')) { const video = actionButton('视频生成', function () { createVideoSlot(node); }, selectionAction === 'video'); if (canvasWeb) canvasWebIconAction(video, 'video'); }",
    [
      "        if (canvasFeatureEnabled(host, 'video')) { const video = actionButton('视频生成', function () { createVideoSlot(node); }, selectionAction === 'video'); if (canvasWeb) canvasWebIconAction(video, 'video'); }",
      "        if (canvasWeb && canvasFeatureEnabled(host, 'spriteGen') && host.startSpriteGen && !node.mirror) { const sprite = actionButton('生成精灵', function () { openSpriteGen(node); }); canvasWebIconAction(sprite, 'sprite'); }",
    ].join('\n')
  );
  // Mirror cards are read-only: only 加入对话 and 下载 remain on the selection menu.
  patch(
    '      const composerKey = panelOpen',
    "      if (node.mirror) Array.from(actions.children).forEach(function (child) { if (['加入对话', '下载图片'].indexOf(child.getAttribute('aria-label') || child.textContent) < 0) child.remove(); });\n      const composerKey = panelOpen"
  );
  patch(
    "      if (node.type === 'image' && canvasFeatureEnabled(host, 'connectors')) {",
    "      if (node.type === 'image' && !node.mirror && canvasFeatureEnabled(host, 'connectors')) {"
  );
  patch(
    "      if (node.type === 'image' && node.assetPath) {\n        const port",
    "      if (node.type === 'image' && node.assetPath && !node.mirror) {\n        const port"
  );
  patch(
    '        sequenceUi.renderCard(card, node, sourceVideo);',
    "        sequenceUi.renderCard(card, node, sourceVideo);\n        if (node.mirror) card.querySelectorAll('.sequence-edit-button, .sequence-animation-button').forEach(function (item) { item.remove(); });"
  );
  patch(
    "      if (one && one.type === 'section') cardActions.forEach(function (item) { item.hidden = true; });",
    '      if (one && one.type === \'section\') cardActions.forEach(function (item) { item.hidden = true; });\n      if (one && one.mirror) contextMenu.querySelectorAll(\'[data-canvas-action="web-video"], [data-canvas-action="web-sequence"], [data-canvas-action="quick-cutout"], [data-canvas-action="adjust-cutout"]\').forEach(function (item) { item.hidden = true; });'
  );
  // A copy is a plain card; leaving mirror on it would let sync claim it.
  patch(
    'copy.id = crypto.randomUUID(); copy.x += 36; copy.y += 36; delete copy.sectionId;',
    'copy.id = crypto.randomUUID(); copy.x += 36; copy.y += 36; delete copy.mirror; delete copy.sectionId;'
  );
  patch(
    '    execute: automation.execute,\n',
    '    hasInputDraft: function () { return Boolean(generationUi && generationUi.hasInputDraft()); },\n' +
      '    syncSprites: function () { return syncAllSprites(true); },\n' +
      // Host panel closed/opened (the iframe is only hidden with CSS, so document.hidden stays false):
      // pause polling, animation frames and playing videos; catch up on reopen.
      '    setPanelVisible: function (visible) { const hidden = !visible; if (hidden === canvasPanelHidden) return; canvasPanelHidden = hidden; animationCards.setPaused(hidden); if (hidden) { clearTimeout(spriteTimer); spriteTimer = 0; stopUiSplitPoll(); world.querySelectorAll("video").forEach(function (video) { video.pause(); }); } else void syncAllSprites(false); },\n    execute: automation.execute,\n'
  );
  patch(
    '    void persistActiveCanvas(id).catch(function (caught) { if (opening === token) setError(caught.message); });\n    render();',
    '    void persistActiveCanvas(id).catch(function (caught) { if (opening === token) setError(caught.message); });\n    render();\n    spriteStatus.clear(); spriteFiles.clear(); spriteSeen.clear(); spriteStopped.clear(); void syncAllSprites(true);'
  );
  // Undo/redo can restore a document from before a sync; re-check so mirrors come back.
  patch(
    '    documentState = previous;\n    markDirty();\n    render();',
    '    documentState = previous;\n    markDirty();\n    render();\n    void syncAllSprites(false);'
  );
  patch(
    '    documentState = next;\n    markDirty();\n    render();',
    '    documentState = next;\n    markDirty();\n    render();\n    void syncAllSprites(false);'
  );
  // 重新整理 on sprite groups: selection menu and right-click / header ··· menu.
  patch(
    "[['取消分组', 'ungroup', function () { ungroupSection(chosen[0].id); }], ['删除分组', 'trash', function () { deleteSection(chosen[0].id); }]].forEach(",
    "uiSplitSectionEntries(chosen[0]).concat(chosen[0].spriteGen && spriteSyncEnabled() ? [['重新整理', 'tidy', function () { void tidySpriteSection(chosen[0].id); }]] : []).concat([['取消分组', 'ungroup', function () { ungroupSection(chosen[0].id); }], ['删除分组', 'trash', function () { deleteSection(chosen[0].id); }]]).forEach("
  );
  patch(
    '<button type="button" data-canvas-action="web-ungroup" data-menu-scope="web" hidden>取消分组</button>',
    '<button type="button" data-canvas-action="web-tidy-sprite" data-menu-scope="web" hidden>重新整理</button><button type="button" data-canvas-action="web-ungroup" data-menu-scope="web" hidden>取消分组</button>'
  );
  patch(
    "'web-ungroup': Boolean(one && one.type === 'section'),",
    "'web-tidy-sprite': Boolean(one && one.type === 'section' && one.spriteGen && spriteSyncEnabled()), 'web-ungroup': Boolean(one && one.type === 'section'),"
  );
  patch(
    "    if (value === 'web-ungroup') {",
    "    if (value === 'web-tidy-sprite') { if (contextNode) void tidySpriteSection(contextNode.id); return; }\n    if (value === 'web-ungroup') {"
  );
  return page;
}
export interface CanvasPageIntegration {
  /** Generation target. Existing Web embedders omit this field. */
  platform?: CanvasPlatform;
  /** Trusted host adapter code defining createCanvasHost(): CanvasPageHost. */
  hostScript: string;
  themeScript?: string;
}

export function getCanvasPageHtml(integration: CanvasPageIntegration): string {
  const helpers = [
    createCanvasAudioJobsUi.toString(),
    installCanvasPolyfills.toString(),
    'installCanvasPolyfills();',
    'const CANVAS_SEQUENCE_SETTING_FIELDS = ' +
      JSON.stringify(CANVAS_SEQUENCE_SETTING_FIELDS) +
      ';',
    'const CANVAS_COMMAND_ACTIONS = ' + JSON.stringify(CANVAS_COMMAND_ACTIONS) + ';',
    prepareCanvasNodeUpdatesWithValidation.toString(),
    canvasNodeGeometryValue.toString(),
    createCanvasAutomationUiWithHost.toString(),
    executeDocumentCommand.toString(),
    canvasCommandInputFields.toString(),
    canvasDocumentCommandActions.toString(),
    canvasNewNode.toString(),
    canvasFallbackPlacement.toString(),
    canvasDeleteNodes.toString(),
    canvasDuplicateRefusal.toString(),
    canvasDuplicateNodes.toString(),
    canvasGroupNodes.toString(),
    canvasConnectImages.toString(),
    canvasConnectNodes.toString(),
    canvasUnwireEdge.toString(),
    canvasImageSlotTitle.toString(),
    canvasPlaceImage.toString(),
    canvasEnsureRecognitionNote.toString(),
    canvasRecordAgentGeneration.toString(),
    canvasDocumentSnapshot.toString(),
    canvasReplaceDocument.toString(),
    canvasMarkPlacement.toString(),
    canvasAppendSequence.toString(),
    canvasDocumentLayout.toString(),
    canvasAppendModelNode.toString(),
    canvasThumbHashEncode.toString(),
    canvasThumbHashDecode.toString(),
    canvasThumbHashAspectRatio.toString(),
    isCanvasThumbHash.toString(),
    canvasThumbHashFromImage.toString(),
    canvasThumbHashDataUrl.toString(),
    canvasMediaPriority.toString(),
    validateResourceBundleStructure.toString(),
    encodeCanvasImage.toString(),
    deliverCanvasImage.toString(),
    canvasEditorLayout.toString(),
    restoreCanvasEditorDraft.toString(),
    validateImportedFrameSet.toString(),
    prepareCanvasImportedNodeFromMedia.toString(),
    importedCanvasMediaPatch.toString(),
    detectUiCutoutColorFromReader.toString(),
    uiDataHash.toString(),
    uiBundleManifestWithValidation.toString(),
    resourceBundleEntriesFromReader.toString(),
    createResourceBundleZipWithHost.toString(),
    downloadCanvasResourceWithHost.toString(),
    canvasMediaSources.toString(),
    refreshCanvasMedia.toString(),
    nextCanvasExportCode.toString(),
    validateCanvasPlatforms.toString(),
    canvasSupportsPlatform.toString(),
    canvasCapabilityReason.toString(),
    'const CANVAS_FEATURE_PLATFORMS = ' + JSON.stringify(CANVAS_FEATURE_PLATFORMS) + ';',
    canvasFeatureEnabled.toString(),
    integration.hostScript,
    'const IMAGE_FEATURES = ' + JSON.stringify(IMAGE_FEATURES) + ';',
    imageFeatures.toString(),
    hasImageFeature.toString(),
    imageAllowsOutpaint.toString(),
    resetImageFeatureCopy.toString(),
    uiRecognitionInputs.toString(),
    uiRecognitionPreview.toString(),
    uiRecognitionControlTarget.toString(),
    openUiBboxPreview.toString(),
    'const UI_CUT_TYPES = ' + JSON.stringify(UI_CUT_TYPES) + ';',
    validateImageAssetsInfoStructure.toString(),
    imageAssetsBindingPlanStructure.toString(),
    applyImageAssetsToDocument.toString(),
    collectImageAssetEntriesFromReader.toString(),
    validateBboxImageStructure.toString(),
    parseUiSceneType.toString(),
    parseUiScreenName.toString(),
    validateUiBboxStructure.toString(),
    validateUiRecognitionStructure.toString(),
    validateUiAtlasPlanStructure.toString(),
    validateBboxRect.toString(),
    validateCutElements.toString(),
    validateBboxTexts.toString(),
    scaleCutElements.toString(),
    bboxRecognitionElements.toString(),
    'const UI_ELEMENT_CATEGORIES = ' + JSON.stringify(UI_ELEMENT_CATEGORIES) + ';',
    validateUiElements.toString(),
    selectedUiRecognition.toString(),
    uiRecognitionSceneError.toString(),
    uiRecognitionSource.toString(),
    uiRecognitionNote.toString(),
    uiRecognitionStatus.toString(),
    uiExtractionPlan.toString(),
    selectedUiExtraction.toString(),
    setUiRecognitionMode.toString(),
    drawUiRecognition.toString(),
    createUiRecognitionUiWithHost.toString(),
    canvasWireGeometry.toString(),
    canvasWirePath.toString(),
    createCanvasWireUi.toString(),
    canvasWebCurve.toString(),
    canvasWebBox.toString(),
    canvasWebWire.toString(),
    createCanvasWebChrome.toString(),
    canvasWebSlot.toString(),
    canvasComposerKey.toString(),
    canvasWebIconAction.toString(),
    canvasTransformedImage.toString(),
    canvasCropRatioRect.toString(),
    installCanvasWebTooltips.toString(),
    installCanvasWebSelects.toString(),
    installCanvasWebMentions.toString(),
    canvasWebPlayIcon.toString(),
    canvasWebFileLabel.toString(),
    canvasWebSyncVideoPlay.toString(),
    canvasWebVideoBar.toString(),
    canvasWebSendOnEnter.toString(),
    openCanvasWebSlotChooser.toString(),
    canvasCachedImage.toString(),
    canvasWhenImageReady.toString(),
    decorateCanvasWebCards.toString(),
    canvasWebFitArea.toString(),
    canvasWebPlacePopover.toString(),
    framePairSources.toString(),
    videoFramePair.toString(),
    validateFramePairVideo.toString(),
    validateFramePairGraph.toString(),
    setFramePairSource.toString(),
    createCanvasModelUiWithHost.toString(),
    canvasModelInput.toString(),
    canvasModelIsCurrent.toString(),
    canvasModelGroup.toString(),
    appendCanvasModelNode.toString(),
    canvasGenerationParameterChoices.toString(),
    canvasParameterSchema.toString(),
    selectCanvasSnapshot.toString(),
    canvasAutomationSnapshot.toString(),
    validateCanvasCommand.toString(),
    'const UI_ATLAS_GROUP_LABELS = ' + JSON.stringify(UI_ATLAS_GROUP_LABELS) + ';',
    syncUiBboxWorkflow.toString(),
    layoutUiWorkflowGroup.toString(),
    createUi015Workflow.toString(),
    designPngData.toString(),
    prepareCanvasReferences.toString(),
    applyCanvasReferences.toString(),
    decorateCanvasCard.toString(),
    decorateCanvasFlowCard.toString(),
    syncCanvasFlowEffects.toString(),
    refreshCanvasGroupHeaders.toString(),
    canvasGroupState.toString(),
    'const CANVAS_MARK_COLORS = ' + JSON.stringify(CANVAS_MARK_COLORS) + ';',
    'const CANVAS_MARK_MIN = ' + CANVAS_MARK_MIN + ';',
    'const CANVAS_MARK_MAX = ' + CANVAS_MARK_MAX + ';',
    'const MARK_POINTS = ' + JSON.stringify(MARK_POINTS) + ';',
    'const MARK_DIRECTIONS = ' + JSON.stringify(MARK_DIRECTIONS) + ';',
    optionalMarkPoint.toString(),
    markNumber.toString(),
    validateCanvasMark.toString(),
    canvasMarkEnds.toString(),
    canvasMarkMoveEndpoint.toString(),
    canvasMarkResizeEdge.toString(),
    canvasMarkFromInput.toString(),
    renderCanvasMark.toString(),
    drawCanvasMark.toString(),
    createCanvasReferenceImages.toString(),
    canvasPngPlan.toString(),
    canvasPngStill.toString(),
    createCanvasMarks.toString(),
    installWebToolbarDrag.toString(),
    installWebToolbarIndicator.toString(),
    createCanvasWorkspace.toString(),
    createCanvasWheelInput.toString(),
    canvasWheelZoomFactor.toString(),
    createCanvasLog.toString(),
    canvasLogLevel.toString(),
    canvasCardStatus.toString(),
    renderCanvasCardStatus.toString(),
    'const CANVAS_CARD_ACTION_GROUPS = ' + JSON.stringify(CANVAS_CARD_ACTION_GROUPS) + ';',
    'const CANVAS_CARD_MENU_ORDER = ' + JSON.stringify(CANVAS_CARD_MENU_ORDER) + ';',
    createCanvasTemplateModel.toString(),
    'const builtinPresetDescriptions = ' + JSON.stringify(builtinPresetDescriptions) + ';',
    'const templateCategories = ' + JSON.stringify(templateCategories) + ';',
    templatePresentation.toString(),
    isBuiltinCanvasTemplate.toString(),
    createCanvasTemplateUiWithHost.toString(),
    openCanvasTemplatePreview.toString(),
    mountTemplateReader.toString(),
    templateCoverFrame.toString(),
    createTemplateCovers.toString(),
    'const DEFAULT_SEQUENCE_FPS = ' + DEFAULT_SEQUENCE_FPS + ';',
    'const DEFAULT_SEQUENCE_DURATION = ' + DEFAULT_SEQUENCE_DURATION + ';',
    applyFrameOperations.toString(),
    openFrameEditor.toString(),
    'const CANVAS_BACKGROUND_DEFAULTS = ' + JSON.stringify(CANVAS_BACKGROUND_DEFAULTS) + ';',
    createBackgroundRemoval.toString(),
    openBackgroundEditor.toString(),
    createFrameCollection.toString(),
    'function __name(target) { return target; }',
    'const MAX_SEQUENCE_FRAMES = ' + MAX_SEQUENCE_FRAMES + ';',
    'const MAX_SEQUENCE_SIDE = ' + MAX_SEQUENCE_SIDE + ';',
    'const MAX_SEQUENCE_SOURCE_SIDE = ' + MAX_SEQUENCE_SOURCE_SIDE + ';',
    'const MAX_SEQUENCE_PIXEL_BUDGET = ' + MAX_SEQUENCE_PIXEL_BUDGET + ';',
    'const MAX_ATLAS_SIDE = ' + MAX_ATLAS_SIDE + ';',
    'const DEFAULT_SEQUENCE_SIDE = ' + DEFAULT_SEQUENCE_SIDE + ';',
    estimateSequenceFrameCount.toString(),
    maxSequenceFrameCount.toString(),
    maxSequenceInputFrameCount.toString(),
    signatureSimilarity.toString(),
    duplicateIndicesFromSignatures.toString(),
    defaultSequenceSettings.toString(),
    sequenceActionsForCard.toString(),
    removeConnectedBackgroundPixels.toString(),
    removeChromaBackgroundPixels.toString(),
    hasOpaqueBoundary.toString(),
    backgroundColorsDiffer.toString(),
    stableBackgroundColor.toString(),
    createSequenceProcessor.toString(),
    renderSequenceResult.toString(),
    createSequenceEditor.toString(),
    appendAnimation.toString(),
    refreshAnimationFromSource.toString(),
    createAnimationCards.toString(),
    isCanvasSpriteName.toString(),
    canvasSpriteMediaPath.toString(),
    canvasSpriteStage.toString(),
    canvasSpriteFrameSet.toString(),
    canvasSpriteSheetIds.toString(),
    reconcileSpriteMirror.toString(),
    canvasTaskSectionBounds.toString(),
    createSpriteSection.toString(),
    dismissSpriteMirrors.toString(),
    growSpriteSection.toString(),
    applySpriteMirror.toString(),
    renderCanvasTaskHeader.toString(),
    openCanvasSpriteGenDialog.toString(),
    renderGenerationResult.toString(),
    videoCardSize.toString(),
    formatBuiltinPrompt.toString(),
    createPromptEditor.toString(),
    gptCutoutPrompt.toString(),
    createCanvasGenerationUiWithHost.toString(),
    canvasImageTool.toString(),
    imageEditSources.toString(),
    createTemplateWorkflow.toString(),
    createCanvasZip.toString(),
    sequenceExportManifest.toString(),
    sequenceExportLua.toString(),
    sequenceExportInstructions.toString(),
    createSequenceExportFromReader.toString(),
    imageAtlasRegions.toString(),
    imageAtlasManifest.toString(),
    imageAtlasInstructions.toString(),
    createImageAtlasExport.toString(),
    openImageAtlasDialogWithHost.toString(),
    drawImageAtlasPreview.toString(),
    validateMergeIcons.toString(),
    mergeIconPrompt.toString(),
    mergeIconGrid.toString(),
    mergeIconNeedsGeneration.toString(),
    configureMergeIcons.toString(),
    editMergeIcons.toString(),
    splitImageAtlas.toString(),
    prepareImageAtlas.toString(),
    encodeImageAtlasRegions.toString(),
    findAtlasContentRegions.toString(),
    validateAtlasCrops.toString(),
    alignAtlasCells.toString(),
    alignNativeAtlasRegions.toString(),
    findNativeAtlasComponents.toString(),
    assignAtlasCellsByCenter.toString(),
    atlasLayoutError.toString(),
    selectedUiAtlasPlan.toString(),
    validateUiAtlasGroup.toString(),
    uiAtlasElementGroup.toString(),
    uiAtlasElementSlots.toString(),
    uiAtlasSheet.toString(),
    cloneUiAtlasBatch.toString(),
    `const UI_ATLAS_MAX_EDGE = ${UI_ATLAS_MAX_EDGE}; const UI_ATLAS_MAX_CELLS = ${UI_ATLAS_MAX_CELLS};`,
    uiBatchAtlasPlan.toString(),
    uiBatchAtlasPlans.toString(),
    uiNativeAtlasPlans.toString(),
    uiNativeArtTextPlan.toString(),
    uiNativeSlotPlans.toString(),
    uiNativeAtlasPrompt.toString(),
    uiWorkflowAtlasPlans.toString(),
    ensureUiAtlasBatchCards.toString(),
    uiBatchAtlasPrompt.toString(),
    uiAtlasOrderPrompt.toString(),
    uiBindingContentRect.toString(),
    validateUiNativeRegions.toString(),
    resourceBundleMembers.toString(),
    resourceBundleOwner.toString(),
    configureBundleGallery.toString(),
    renderResourceBundle.toString(),
    addResourceBundle.toString(),
    createImageAssetsUiWithHost.toString(),
    canvasExportFormats.toString(),
    canvasExportFilename.toString(),
    canvasExportIdentity.toString(),
    createCanvasResourceExportWithHost.toString(),
    isGameUiResource.toString(),
    'const IMAGE_OUTPUT_RATIOS = ' + JSON.stringify(IMAGE_OUTPUT_RATIOS) + ';',
    'const IMAGE_COMMON_RATIOS = ' + JSON.stringify(IMAGE_COMMON_RATIOS) + ';',
    imageRatioInfo.toString(),
    nearestOutputRatio.toString(),
    resolveImageSize.toString(),
    canvasOriginalImage.toString(),
    preservesUiDesignPixels.toString(),
    imageResultWarning.toString(),
    imageCardSize.toString(),
    fitImageCard.toString(),
    imageSizeLabel.toString(),
    renderImageInfo.toString(),
    createImageEditing.toString(),
    applyLocalImageResult.toString(),
    fnv1a128.toString(),
    cutoutTargetVersion.toString(),
    matchesCutoutTargetVersion.toString(),
    createVideoHistoryUi.toString(),
    createVideoPrompts.toString(),
    videoTaskTiming.toString(),
    createCanvasGroupQueue.toString(),
    canvasFlowDuration.toString(),
    formatCanvasWorkDuration.toString(),
    renderCanvasWorkTiming.toString(),
    createCanvasGroupQueueUi.toString(),
    metadataVersion.toString(),
    canvasNodeVersion.toString(),
    isCanvasNodeStale.toString(),
    isCanvasSourceCurrent.toString(),
    snapshotCanvasSource.toString(),
    canvasReferences.toString(),
    canvasDependents.toString(),
    canvasImageHasRegeneratePath.toString(),
    canvasNeedsProcessing.toString(),
    videoInputSources.toString(),
    videoAttemptMatchesSources.toString(),
    invalidateCanvasDependents.toString(),
    createSequenceUiControllerWithMedia.toString(),
    withCanvasTimeout.toString(),
    isUiCutoutSource.toString(),
    uiCutoutRgb.toString(),
    chooseUiCutoutColor.toString(),
    uiCutoutPrompt.toString(),
    dispatchCanvasStoreRequest.toString(),
    saveAcknowledgement.toString(),
    createCanvasSaveScheduler.toString(),
    canvasStructureKey.toString(),
    nodesInMarquee.toString(),
    selectionDeletionIds.toString(),
    dismissUiSplitMembers.toString(),
    removeNodes.toString(),
  ].join('\n');
  let page = template;
  page = replaceCanvasPageText(
    page,
    '  <button id="add-image" type="button">导入图片</button>',
    '  <button id="add-image" type="button">导入图片</button>\n  <button id="add-video-source" type="button">导入视频</button>'
  );
  page = replaceCanvasPageText(
    page,
    '<input id="file" type="file" accept="image/png,image/jpeg,image/webp" hidden>',
    '<input id="file" type="file" accept="image/png,image/jpeg,image/webp" hidden>\n<input id="video-file" type="file" accept="video/mp4,video/webm,video/quicktime" hidden>\n<video id="sequence-source" hidden playsinline></video>'
  );
  page = replaceCanvasPageText(
    page,
    '<strong>创作画布</strong>',
    '<span class="canvas-heading"><strong id="canvas-title">创作画布</strong><button id="rename-canvas" type="button" title="修改画布名称" aria-label="修改画布名称"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m14 5 5 5"/></svg></button></span>'
  );
  page = replaceCanvasPageText(
    page,
    '  <button id="new-canvas" type="button">新建</button>',
    '  <button id="new-canvas" type="button">新建</button>\n  <button id="add-generation" type="button">图片生成卡</button>\n  <button id="add-ui-recognition" type="button">导入 UI 设计稿</button>\n  <button id="refresh-media" type="button">刷新素材</button><button id="fit-canvas" type="button">适配内容</button>\n  <button id="create-section" type="button">新建分区</button>\n  <button id="duplicate-selected" type="button">复制选中</button>\n  <button id="delete-selected" type="button">删除选中</button>\n  <button id="export-canvas" type="button">导出 PNG</button>'
  );
  page = replaceCanvasPageText(
    page,
    '.card p { margin: 8px 0 0; color: #b7b1a6; font-size: 13px; }',
    '.card p { margin: 8px 0 0; color: #b7b1a6; font-size: 13px; }\n.card textarea { box-sizing: border-box; width: 100%; height: calc(100% - 28px); resize: none; border: 0; background: transparent; color: inherit; font: inherit; }\n.card.video img { height: 72px; object-fit: cover; }\n.card.video-source { padding: 0; }\n.video-source-preview { display: block; width: 100%; height: 100%; object-fit: contain; background: #090a0c; }\n.card.sequence { display: flex; flex-direction: column; padding: 12px; overflow: auto; }\n.sequence-content { display: flex; flex-direction: column; gap: 8px; height: 100%; }\n.sequence-heading, .sequence-progress, .sequence-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n.sequence-status, .sequence-info { color: #b7b1a6; font-size: 12px; }\n.sequence-steps { display: flex; flex-wrap: wrap; gap: 5px; }\n.sequence-step { padding: 3px 6px; border-radius: 10px; background: #262a33; color: #aaa; font-size: 11px; }\n.sequence-step.active { background: #604c2b; color: #ffe2a5; }\n.sequence-step.complete { background: #254a3c; color: #b9f0d3; }\n.sequence-fields { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 6px; max-height: 108px; overflow: auto; }\n.sequence-field { display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: #bbb; }\n.sequence-field input, .sequence-field select { min-width: 0; width: 100%; box-sizing: border-box; }\n.sequence-check { font-size: 11px; display: flex; align-items: center; gap: 4px; }\n.sequence-thumbnails, .sequence-candidates { display: flex; flex-wrap: wrap; gap: 5px; }\n.sequence-thumbnails canvas, .sequence-candidates canvas { width: 64px; height: 48px; object-fit: contain; background: #090a0c; }\n.sequence-candidates label { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; }\n.sequence-atlas { max-width: 100%; max-height: 140px; object-fit: contain; }\n.sequence-error { color: #ff9c8a; }\n.sequence-actions button { background: #1c1f26; color: inherit; border: 1px solid #3a3f4a; border-radius: 6px; padding: 5px 8px; }\n.sequence-progress { font-size: 12px; }\n.sequence-progress progress { flex: 1; }\n.resize-handle { position: absolute; right: 2px; bottom: 2px; width: 14px; height: 14px; padding: 0; border: 0; background: #e6b15c; cursor: nwse-resize; }\n#board.drop-target { outline: 2px solid #e6b15c; outline-offset: -4px; }'
  );
  page = replaceCanvasPageText(
    page,
    '  const store = host.store;',
    [
      '  const store = host.store;',
      '  const { createCanvasTemplateUi, createUiRecognitionUi, createCanvasAutomationUi, createCanvasModelUi, prepareCanvasImportedNode, createSequenceUiController, createCanvasGenerationUi, createImageAssetsUi, downloadCanvasResource, createCanvasResourceExport, validateUiAtlasPlan } = host;',
      '  let pendingExports = 0; let resourceExport;',
      '  async function refreshSources(node) { const current = documentState; if (!current) return; const changed = await refreshCanvasMedia(current, store, canvasMediaSources(current, node)); if (current !== documentState) throw new Error("画布已切换。"); for (const node of current.nodes) if (node.assetPath) media[node.assetPath] = store.mediaUrl(node.assetPath); if (changed) markDirty(); render(); }',
      '  async function deliverExport(request) { pendingExports++; publishDirty(); try { return await host.deliverExport(request); } finally { pendingExports--; publishDirty(); } }',
      '  function deliverResource(request, node) { const current = documentState; const identities = function () { return JSON.stringify(current && canvasMediaSources(current, node).map(function (node) { return [node.id, node.assetPath, node.assetVersion]; })); }; const before = identities(); return deliverExport({ ...request, produce: async function () { await refreshSources(node); if (current !== documentState || before !== identities()) throw new Error("素材内容或引用已变化，请核对画布后重新导出。"); return request.produce(); } }); }',
      '  const backgroundRemoval = createBackgroundRemoval(); const frameCollection = createFrameCollection();',
      '  const sequenceProcessor = createSequenceProcessor({ backgroundRemoval, maxSourceSide: MAX_SEQUENCE_SOURCE_SIDE, maxOutputSide: MAX_SEQUENCE_SIDE, maxAtlasSide: MAX_ATLAS_SIDE, estimateFrameCount: estimateSequenceFrameCount, maxAtlasFrameCount: maxSequenceFrameCount, duplicateFrameIndices: duplicateIndicesFromSignatures });',
      '  let sequenceUi = null; let generationUi = null;',
      "  const selectionToolbar = document.getElementById('selection-toolbar');",
      "  const selectionMenu = document.getElementById('selection-menu');",
      "  let selectionAction = '';",
      '  [selectionToolbar, selectionMenu].forEach(function (surface) {',
      "    surface.addEventListener('pointerdown', function (event) { event.stopPropagation(); });",
      "    surface.addEventListener('wheel', function (event) { event.stopPropagation(); }, { passive: true });",
      "    surface.addEventListener('contextmenu', function (event) { event.stopPropagation(); });",
      '  });',
      '  function positionSelectionToolbar() {',
      '    if (selectionMenu.hidden && selectionToolbar.hidden) return;',
      "    const card = world.querySelector('.card.selected');",
      '    if (!card) { selectionMenu.hidden = true; selectionToolbar.hidden = true; return; }',
      '    const bounds = board.getBoundingClientRect();',
      '    const anchor = card.getBoundingClientRect();',
      '    const gap = 12;',
      '    const cardLeft = anchor.left - bounds.left;',
      '    const cardTop = anchor.top - bounds.top;',
      '    selectionMenu.style.maxWidth = Math.max(0, bounds.width - gap * 2) + "px";',
      '    const menuWidth = selectionMenu.offsetWidth;',
      '    const menuHeight = selectionMenu.offsetHeight;',
      '    const menuTop = Math.max(gap, cardTop - menuHeight - gap);',
      '    const rail = document.querySelector(".workspace-toolbar")?.getBoundingClientRect();',
      '    const menuMinLeft = rail && menuTop < rail.bottom - bounds.top && menuTop + menuHeight > rail.top - bounds.top ? Math.max(gap, rail.right - bounds.left + gap) : gap;',
      '    selectionMenu.style.maxWidth = Math.max(0, bounds.width - menuMinLeft - gap) + "px";',
      '    const menuLeft = cardLeft + (anchor.width - menuWidth) / 2;',
      '    selectionMenu.style.left = Math.max(menuMinLeft, Math.min(menuLeft, bounds.width - menuWidth - gap)) + "px";',
      '    selectionMenu.style.top = menuTop + "px";',
      '    if (selectionToolbar.hidden) return;',
      // Web: a left-docked rail narrows the usable board, so the composer never spills past the right edge.
      '    const dockInset = canvasWeb && rail && rail.left - bounds.left < bounds.width / 2 ? Math.max(0, rail.right - bounds.left) : 0;',
      '    selectionToolbar.style.width = Math.min(canvasWeb ? Math.max(640, anchor.width + 80) : 440, Math.max(0, bounds.width - dockInset - gap * 2)) + "px";',
      '    selectionToolbar.style.maxHeight = Math.max(0, bounds.height - gap * 2) + "px";',
      '    const width = selectionToolbar.offsetWidth;',
      '    const height = selectionToolbar.offsetHeight;',
      '    let left = canvasWeb ? cardLeft + (anchor.width - width) / 2 : cardLeft;',
      '    let top = anchor.bottom - bounds.top + gap;',
      '    if (canvasWeb && top + height > bounds.height - gap) {',
      '      top = cardTop - (selectionMenu.hidden ? 0 : menuHeight + gap) - gap - height;',
      '      const minLeft = Math.max(gap, dockInset + gap);',
      '      selectionToolbar.style.left = Math.max(minLeft, Math.min(left, bounds.width - width - gap)) + "px";',
      '      selectionToolbar.style.top = Math.max(gap, Math.min(top, bounds.height - height - gap)) + "px";',
      '      canvasWebPlacePopover(selectionToolbar, bounds, gap);',
      '      return;',
      '    }',
      '    if (top + height > bounds.height - gap) {',
      '      if (anchor.right - bounds.left + gap + width <= bounds.width - gap) {',
      '        left = anchor.right - bounds.left + gap; top = cardTop;',
      '      } else if (cardLeft - gap - width >= gap) {',
      '        left = cardLeft - gap - width; top = cardTop;',
      '      } else { top = cardTop - menuHeight - gap * 2 - height; }',
      '    }',
      '    // The wide Web composer must clear the floating tool rail, as the selection menu does.',
      '    const toolbarMinLeft = canvasWeb && rail && top < rail.bottom - bounds.top && top + height > rail.top - bounds.top ? Math.max(gap, rail.right - bounds.left + gap) : gap;',
      '    selectionToolbar.style.left = Math.max(toolbarMinLeft, Math.min(left, bounds.width - width - gap)) + "px";',
      '    selectionToolbar.style.top = Math.max(gap, Math.min(top, bounds.height - height - gap)) + "px";',
      '    if (canvasWeb) canvasWebPlacePopover(selectionToolbar, bounds, gap);',
      '  }',
      '  const selectionResize = new ResizeObserver(positionSelectionToolbar);',
      "  selectionResize.observe(document.getElementById('board'));",
      '  selectionResize.observe(selectionToolbar);',
      '  selectionResize.observe(selectionMenu);',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "  const file = document.getElementById('file');",
    "  const file = document.getElementById('file');\n  const videoFile = document.getElementById('video-file');\n  const sequenceVideo = document.getElementById('sequence-source');"
  );
  page = replaceCanvasPageText(
    page,
    '  const selected = new Set();',
    '  const selected = new Set();\n  const videoDimensions = new Map();\n  const videoPlayers = new Map();\n  let pendingAssetImports = 0;\n  let pendingImageImport = null;\n  let pendingVideoImport = null;\n  const pendingImportWaiters = [];\n  host.publishActivity(false);'
  );
  page = replaceCanvasPageText(
    page,
    '  let opening = null;',
    [
      '  let opening = null;',
      '  let activeCanvasWrite = Promise.resolve();',
      '  function persistActiveCanvas(id) {',
      '    const next = activeCanvasWrite.catch(function () {}).then(function () { return store.setActiveCanvasId(id); });',
      '    activeCanvasWrite = next;',
      '    return next;',
      '  }',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    [
      "      if (node.type === 'note') {",
      "        const text = document.createElement('p');",
      "        text.textContent = node.text || '便签';",
      '        card.append(text);',
      '      }',
    ].join('\n'),
    [
      "      if (node.type === 'note') {",
      "        const editor = document.createElement('textarea');",
      "        editor.value = node.text || '便签';",
      "        editor.setAttribute('aria-label', '便签内容');",
      "        editor.addEventListener('focus', function () { editor.dataset.historyRecorded = ''; editor.dataset.originalValue = node.text || '便签'; });",
      "        editor.addEventListener('input', function () {",
      '          if (editor.value === node.text) return;',
      "          if (!editor.dataset.historyRecorded && editor.value !== editor.dataset.originalValue) { remember(); editor.dataset.historyRecorded = 'true'; }",
      '          node.text = editor.value;',
      '          markDirty();',
      '        });',
      "        editor.addEventListener('pointerdown', function (event) { event.stopPropagation(); });",
      '        card.append(editor);',
      '      }',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    [
      "      if (node.type === 'video') {",
      "        const hint = document.createElement('p');",
      "        hint.textContent = '视频输入卡。生视频将在下一阶段接入。';",
      '        card.append(hint);',
      '      }',
    ].join('\n'),
    [
      "      if (node.type === 'video') {",
      '        const edge = documentState.edges.find(function (item) { return item.to === node.id; });',
      '        const source = edge && documentState.nodes.find(function (item) { return item.id === edge.from; });',
      '        if (source && source.assetPath && media[source.assetPath]) {',
      "          const preview = document.createElement('img');",
      "          preview.alt = '首帧来源：' + source.title;",
      '          preview.src = media[source.assetPath];',
      '          card.append(preview);',
      '        }',
      "        const hint = document.createElement('p');",
      "        hint.textContent = source ? '首帧：' + source.title : '拖入已导入图片作为首帧，然后在卡片内生成视频。';",
      '        card.append(hint);',
      '        if (edge) {',
      "          const disconnect = document.createElement('button');",
      "          disconnect.type = 'button';",
      "          disconnect.textContent = '断开首帧';",
      "          disconnect.addEventListener('click', function (event) { event.stopPropagation(); remember(); documentState.edges = documentState.edges.filter(function (item) { return item.id !== edge.id; }); markDirty(); render(); });",
      '          card.append(disconnect);',
      '        }',
      '      }',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "      if (node.type === 'image' && node.assetPath) {\n        const port = document.createElement('button');",
    [
      "      if (node.type === 'video-source' && node.assetPath) {",
      '        const playerUrl = media[node.assetPath] || store.mediaUrl(node.assetPath);',
      // A new <video> per render reloaded the clip and reset playback, so cards flashed on every click or pan.
      '        let player = videoPlayers.get(node.id);',
      '        if (!player || player.dataset.src !== playerUrl) {',
      "          player = document.createElement('video');",
      '          const owned = player;',
      "          player.className = 'video-source-preview';",
      '          player.controls = !canvasWeb;',
      "          player.preload = 'metadata';",
      '          player.playsInline = true;',
      "          player.addEventListener('pointerdown', function (event) {",
      '            const node = owned.canvasBinding.node; const card = owned.canvasBinding.card; const renderSelectionToolbar = owned.canvasBinding.toolbar;',
      '            if (canvasWeb || handMode() || event.button !== 0 || selected.has(node.id) || generationUi && generationUi.isNodeBusy(node.id) || templateWorkflow && templateWorkflow.locked(node.id)) return;',
      "            selected.clear(); selected.add(node.id); selectionAction = '';",
      '            queueHostCardState();',
      "            world.querySelectorAll('.card.selected').forEach(function (item) { item.classList.remove('selected'); });",
      "          card.classList.add('selected'); renderSelectionToolbar();",
      '          });',
      '          player.dataset.src = playerUrl;',
      '          player.src = playerUrl;',
      "          player.addEventListener('loadedmetadata', function () {",
      '            const node = owned.canvasBinding.node; const card = owned.canvasBinding.card;',
      '            if (!card.isConnected || !documentState.nodes.includes(node)) return;',
      '            videoDimensions.set(node.assetPath, { width: owned.videoWidth, height: owned.videoHeight });',
      '            if (fitVideoCard(node)) render();',
      '          });',
      "          ['play', 'pause', 'ended'].forEach(function (name) { owned.addEventListener(name, function () { if (owned.canvasBinding.play) syncVideoPlay(owned.canvasBinding.play, owned); }); });",
      '          videoPlayers.set(node.id, player);',
      '        }',
      '        player.canvasBinding = { node: node, card: card, toolbar: renderSelectionToolbar };',
      '        card.append(player);',
      // Web cards drag like images, so playback starts only from this explicit control, never a card click.
      '        if (canvasWeb) {',
      // Reused with the player (like the bar) so a re-render keeps keyboard focus on it.
      '          let play = player.canvasWebPlay;',
      '          if (!play) {',
      "            play = document.createElement('button');",
      "            play.type = 'button';",
      "            play.className = 'web-video-play';",
      '            const target = player;',
      "            play.addEventListener('pointerdown', function (event) { event.stopPropagation(); });",
      "            play.addEventListener('dblclick', function (event) { event.stopPropagation(); });",
      "            play.addEventListener('click', function (event) { event.stopPropagation(); if (target.paused || target.ended) void target.play().catch(function () {}); else target.pause(); });",
      "            play.addEventListener('keydown', function (event) { if (target.canvasWebKey && target.canvasWebKey(event)) { event.preventDefault(); event.stopPropagation(); } });",
      '            player.canvasWebPlay = play;',
      '          }',
      '          player.canvasBinding.play = play;',
      '          syncVideoPlay(play, player);',
      '          const bar = canvasWebVideoBar(player);',
      // These controls outlive the card, so a busy pass that locked them must not leave them disabled.
      '          play.disabled = false;',
      "          bar.querySelectorAll('button').forEach(function (control) { control.disabled = false; });",
      '          card.append(play, bar);',
      // The card joins the world later in this pass, and focus() on a detached node is a no-op.
      '          const refocus = focusBeforeRender && (play === focusBeforeRender || bar.contains(focusBeforeRender)) ? focusBeforeRender : null;',
      '          if (refocus) requestAnimationFrame(function () { if (refocus.isConnected && (!document.activeElement || document.activeElement === document.body)) refocus.focus({ preventScroll: true }); });',
      '        }',
      '      }',
      "      if (node.type === 'sequence') {",
      '        const sourceVideo = documentState.nodes.find(function (item) { return item.id === node.sourceVideoId; });',
      '        sequenceUi.renderCard(card, node, sourceVideo);',
      '      }',
      "      if (node.type === 'image' && node.assetPath) {",
      "        const port = document.createElement('button');",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "        port.addEventListener('pointerdown', function (event) { startWire(event, node.id); });",
    [
      "        port.addEventListener('pointerdown', function (event) { startWire(event, node.id); });",
      "            port.addEventListener('click', function (event) {",
      '              event.stopPropagation();',
      '              createImageSlot(node);',
      '            });',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "      card.addEventListener('pointerdown', function (event) {",
    [
      "      if (node.type !== 'mark' || node.mark?.shape === 'ellipse') {",
      "      const resizeHandle = document.createElement('button');",
      "      resizeHandle.type = 'button';",
      "      resizeHandle.className = 'resize-handle';",
      "      resizeHandle.setAttribute('aria-label', '调整卡片大小');",
      "      resizeHandle.addEventListener('pointerdown', function (event) { startResize(event, node.id); });",
      '      card.append(resizeHandle); }',
      "      card.addEventListener('pointerdown', function (event) {",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "        if (event.target.classList.contains('port')) return;",
    "        if (event.target.closest('textarea, input, select, button, video')) return;"
  );
  page = replaceCanvasPageText(
    page,
    [
      '    if (!shift) selected.clear();',
      '    if (selected.has(id) && shift) selected.delete(id);',
      '    else selected.add(id);',
    ].join('\n'),
    [
      '    if (shift && selected.has(id)) selected.delete(id);',
      '    else {',
      '      if (!shift && !selected.has(id)) selected.clear();',
      '      selected.add(id);',
      '    }',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "    const node = documentState.nodes.find(function (item) { return item.id === id; });\n    drag = { kind: 'move', id: id, x: event.clientX, y: event.clientY, ox: node.x, oy: node.y, moved: false };",
    [
      '    const dragged = documentState.nodes.find(function (item) { return item.id === id; });',
      "    const dragIds = dragged && dragged.type === 'section' ? documentState.nodes.filter(function (item) { return item.sectionId === id || item.id === id; }).map(function (item) { return item.id; }) : Array.from(selected);",
      '    const positions = documentState.nodes.filter(function (item) { return dragIds.indexOf(item.id) >= 0; }).map(function (item) { return { id: item.id, x: item.x, y: item.y }; });',
      '    if (!positions.some(function (item) { return item.id === id; })) return;',
      "    drag = { kind: 'move', x: event.clientX, y: event.clientY, positions: positions, moved: false };",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  function startWire(event, id) {',
    [
      '  function startResize(event, id) {',
      '    if (handMode()) return;',
      '    event.stopPropagation();',
      '    const node = documentState.nodes.find(function (item) { return item.id === id; });',
      "    drag = { kind: 'resize', id: id, x: event.clientX, y: event.clientY, width: node.width, height: node.height, moved: false };",
      '    board.setPointerCapture(event.pointerId);',
      '  }',
      '  function startWire(event, id) {',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "    drag = { kind: 'wire', id: id };",
    "    drag = { kind: 'wire', id: id, x: event.clientX, y: event.clientY, moved: false };"
  );
  page = replaceCanvasPageText(
    page,
    [
      '      const node = documentState.nodes.find(function (item) { return item.id === drag.id; });',
      '      node.x = drag.ox + dx;',
      '      node.y = drag.oy + dy;',
      '      markDirty();',
      '      render();',
    ].join('\n'),
    [
      '      for (const position of drag.positions) {',
      '        const node = documentState.nodes.find(function (item) { return item.id === position.id; });',
      '        if (node) { node.x = position.x + dx; node.y = position.y + dy; }',
      '      }',
      '      markDirty();',
      '      if (uiSplitController && world.querySelector(".ui-split-result")) renderMovingCards(); else render();',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "    } else if (drag.kind === 'marquee') {",
    [
      "    } else if (drag.kind === 'resize') {",
      '      const dx = (event.clientX - drag.x) / documentState.viewport.scale;',
      '      const dy = (event.clientY - drag.y) / documentState.viewport.scale;',
      '      if (!drag.moved && Math.hypot(dx, dy) > 2) { remember(); drag.moved = true; }',
      '      if (drag.moved) {',
      '        const node = documentState.nodes.find(function (item) { return item.id === drag.id; });',
      "        const dimensions = node.type === 'image' && node.assetPath ? node.imageInfo : node.type === 'video-source' && (videoDimensions.get(node.assetPath) || node.videoInfo);",
      '        const widthDelta = dimensions && dimensions.height > 0 && Math.abs(dy) > Math.abs(dx) ? dy * dimensions.width / dimensions.height : dx;',
      '        const markSize = node.type === "mark";',
      '        node.width = Math.min(markSize ? 8000 : 2000, Math.max(markSize ? 8 : 120, drag.width + widthDelta));',
      '        node.height = Math.min(markSize ? 8000 : 2000, Math.max(markSize ? 8 : 100, drag.height + dy));',
      '        markDirty();',
      '        render();',
      '      }',
      "    } else if (drag.kind === 'wire') {",
      '      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3) drag.moved = true;',
      "    } else if (drag.kind === 'marquee') {",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  function connect(fromId, toId) {',
    '  function connect(fromId, toId, shouldRemember) {'
  );
  page = replaceCanvasPageText(
    page,
    '    remember();\n    documentState.edges = documentState.edges.filter(function (edge) { return edge.to !== toId; });',
    [
      "    if (documentState.edges.some(function (edge) { return edge.to === toId && edge.from === fromId; })) { setError(''); return; }",
      '    if (shouldRemember !== false) remember();',
      '    documentState.edges = documentState.edges.filter(function (edge) { return !(edge.to === toId && edge.from === fromId); });',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  function add(type, point) {\n    remember();',
    [
      '  function createImageSlot(source) {',
      "    add('image', { x: source.x + source.width + 48, y: source.y }, true);",
      '    const slot = documentState.nodes.find(function (item) { return selected.has(item.id); });',
      '    if (!slot) return;',
      "    slot.title = '图片变体 · 待生成';",
      "    slot.generationDraft = { operation: 'variant', sourceImageId: source.id };",
      "    setError('已创建图片生成槽：填写提示词后点击“生成”。');",
      '    render();',
      '  }',
      '  function createVideoSlot(source) {',
      "    if (!documentState || !source || !source.assetPath) { setError('请先选择一张已保存的图片。'); return; }",
      "    selectionAction = selectionAction === 'video' ? '' : 'video'; render();",
      '  }',
      '  function createBlankImageSlot() {',
      "    add('image', nextPlacement('image'), true);",
      '    const slot = documentState.nodes.find(function (item) { return selected.has(item.id); });',
      '    if (!slot) return;',
      "    slot.title = '图片生成槽 · 待生成';",
      "    slot.generationDraft = { operation: 'generate' };",
      '    render();',
      '  }',
      '  function nextPlacement(type) {',
      "    const width = type === 'audio' ? 380 : type === 'sequence' ? 480 : type === 'note' ? 180 : type === 'video' ? 220 : 240;",
      "    const height = type === 'audio' ? 240 : type === 'sequence' ? 300 : type === 'note' ? 120 : type === 'video' ? 150 : type === 'video-source' ? 210 : 190;",
      '    const view = documentState.viewport;',
      '    const centerX = (board.clientWidth / 2 - view.x) / view.scale - width / 2;',
      '    const centerY = (board.clientHeight / 2 - view.y) / view.scale - height / 2;',
      '    const minimumX = (24 - view.x) / view.scale;',
      '    const maximumX = (board.clientWidth - 24 - view.x) / view.scale - width;',
      '    const minimumY = (24 - view.y) / view.scale;',
      '    const maximumY = (board.clientHeight - 24 - view.y) / view.scale - height;',
      '    const offsets = [0, -1, 1, -2, 2, -3, 3, -4, 4];',
      '    for (let row = 0; row < 12; row++) {',
      '      const y = centerY + row * (height + 32);',
      '      if (y < minimumY || y > maximumY) continue;',
      '      for (const offset of offsets) {',
      '        const candidate = { x: centerX + offset * (width + 32), y: y };',
      '        if (candidate.x < minimumX || candidate.x > maximumX) continue;',
      '        const free = documentState.nodes.every(function (node) { return candidate.x + width + 24 <= node.x || node.x + node.width + 24 <= candidate.x || candidate.y + height + 24 <= node.y || node.y + node.height + 24 <= candidate.y; });',
      '        if (free) return candidate;',
      '      }',
      '    }',
      '    const bottom = Math.max(centerY, ...documentState.nodes.map(function (node) { return node.y + node.height; }));',
      '    return { x: centerX, y: bottom + 32 };',
      '  }',
      '  function add(type, point, shouldRemember) {',
      '    if (shouldRemember !== false) remember();',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "  document.getElementById('add-note').addEventListener('click', function () { add('note', { x: 80, y: 80 }); });",
    "  document.getElementById('add-note').addEventListener('click', function () { add('note', nextPlacement('note')); });"
  );
  page = replaceCanvasPageText(
    page,
    "  document.getElementById('add-video').addEventListener('click', function () { add('video', { x: 360, y: 80 }); });",
    "  document.getElementById('add-video').addEventListener('click', function () { add('video', nextPlacement('video')); });"
  );
  page = replaceCanvasPageText(
    page,
    [
      "    if (drag.kind === 'wire') {",
      '      const hit = document.elementFromPoint(event.clientX, event.clientY);',
      "      const card = hit && hit.closest ? hit.closest('[data-id]') : null;",
      '      if (card) connect(drag.id, card.dataset.id);',
      '    }',
    ].join('\n'),
    [
      "    if (drag.kind === 'wire') {",
      '      const hit = document.elementFromPoint(event.clientX, event.clientY);',
      "      const card = hit && hit.closest ? hit.closest('[data-id]') : null;",
      '      if (card) connect(drag.id, card.dataset.id);',
      '      else if (drag.moved) {',
      '        const point = localPoint(event);',
      '        const x = (point.x - documentState.viewport.x) / documentState.viewport.scale;',
      '        const y = (point.y - documentState.viewport.y) / documentState.viewport.scale;',
      "        add('video', { x: x, y: y }, true);",
      '        connect(drag.id, selected.values().next().value, false);',
      '      }',
      '    }',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  function publishDirty() {\n    host.publishUnsaved(dirty());\n  }',
    [
      '  function publishDirty() {',
      '    const sequenceRunning = Boolean((groupQueue && groupQueue.isBusy) || (imageEditing && imageEditing.isBusy) || (videoHistory && videoHistory.isBusy) || (sequenceUi && sequenceUi.isBusy) || (templateWorkflow && templateWorkflow.isBusy) || (generationUi && generationUi.isBusy));',
      '    const pendingFrames = Boolean(sequenceUi && sequenceUi.hasUnsavedFrames);',
      '    host.publishActivity(sequenceRunning, pendingAssetImports > 0 || sequenceRunning);',
      '    host.publishUnsaved(dirty() || pendingAssetImports > 0 || sequenceRunning || pendingFrames);',
      '    queueHostCardState();',
      '  }',
      '  function waitForPendingAssets() {',
      '    if (!pendingAssetImports) return Promise.resolve();',
      '    return new Promise(function (resolve) { pendingImportWaiters.push(resolve); });',
      '  }',
      '  function finishAssetImport() {',
      '    pendingAssetImports -= 1;',
      '    publishDirty();',
      '    if (!pendingAssetImports) pendingImportWaiters.splice(0).forEach(function (resolve) { resolve(); });',
      '  }',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  async function saveOnce() {',
    [
      '  function deleteSelected(deleteGroup) {',
      '    if (!documentState || !selected.size) return;',
      '    const targets = selectionDeletionIds(documentState, selected, deleteGroup === true);',
      '    const ids = Array.from(targets);',
      '    const queued = Boolean(groupQueue && ids.some(function (id) { return groupQueue.protects(id); }));',
      '    if (queued && !confirm("所选卡片正在执行，删除后将停止相关后续并忽略迟到结果，已提交远端任务不会取消。继续删除？")) return;',
      '    if (protectTemplateSelection(targets)) return;',
      "    if (!sequenceUi.deleteNodes(ids)) { setError('拆帧任务运行中，请先取消后再删除。'); return; }",
      '    if (groupQueue) groupQueue.remove(ids);',
      '    remember();',
      '    documentState = canvasDeleteNodes(documentState, ids);',
      '    selected.clear();',
      '    markDirty();',
      '    render();',
      '  }',
      '  function createSection() {',
      "    const members = documentState && documentState.nodes.filter(function (node) { return selected.has(node.id) && node.type !== 'section'; });",
      "    if (!members || !members.length) { setError('请先选择要放入分区的卡片。'); return; }",
      '    if (ui015Workflow && members.some(function (node) { return node.sectionId && ui015Workflow.isActive(node.sectionId); })) { setError("Bbox 流程正在执行，请等待本轮流程结束后再调整分组。"); return; }',
      '    if (groupQueue && members.some(function (node) { return groupQueue.protects(node.id); })) { setError("请先停止相关队列，再调整分组。"); return; }',
      '    const padding = 28;',
      '    const left = Math.min.apply(null, members.map(function (node) { return node.x; })) - padding;',
      '    const top = Math.min.apply(null, members.map(function (node) { return node.y; })) - padding - 28;',
      '    const right = Math.max.apply(null, members.map(function (node) { return node.x + node.width; })) + padding;',
      '    const bottom = Math.max.apply(null, members.map(function (node) { return node.y + ((node.type === "audio" && (host.platform ?? store.platform) === "web" && canvasFeatureEnabled(host, "audio")) ? 82 : node.height); })) + padding;',
      '    remember();',
      "    const section = { id: crypto.randomUUID(), type: 'section', x: left, y: top, width: Math.max(240, right - left), height: Math.max(160, bottom - top), title: '新分区' };",
      '    documentState.nodes.push(section);',
      '    members.forEach(function (node) { node.sectionId = section.id; });',
      '    selected.clear(); selected.add(section.id); markDirty(); render();',
      '  }',
      '  function duplicateSelected() {',
      '    if (protectTemplateSelection()) return;',
      "    if (!documentState || !selected.size) { setError('请先选择要复制的卡片。'); return; }",
      "    const copies = documentState.nodes.filter(function (node) { return selected.has(node.id) && node.type !== 'section'; }).map(function (node) {",
      '      const copy = JSON.parse(JSON.stringify(node));',
      '      resetImageFeatureCopy(copy, false);',
      '      copy.id = crypto.randomUUID(); copy.x += 36; copy.y += 36; delete copy.sectionId; delete copy.templatePending;',
      "      if (copy.generation) copy.generation = { prompt: copy.generation.prompt, operation: 'generate' };",
      '      return copy;',
      '    });',
      "    if (!copies.length) { setError('当前选择没有可复制的卡片。'); return; }",
      '    remember(); documentState.nodes.push.apply(documentState.nodes, copies); selected.clear(); copies.forEach(function (node) { selected.add(node.id); }); markDirty(); render();',
      '  }',
      '  async function exportCanvasPng() {',
      '    if (!documentState) return;',
      '    const snapshot = structuredClone(documentState);',
      // Bounds follow the wires as drawn: Web draws every edge as a curve and ignores saved elbow routes.
      '    const plan = canvasPngPlan(snapshot, function (edge, from, to) { return canvasWeb ? canvasWebWire(from, to, { x: 0, y: 0, scale: 1 }).points : canvasWireGeometry(from, to, snapshot.nodes, snapshot.edges, edge.route).points; });',
      "    if (!plan) { setError('画布没有可导出的内容。'); return; }",
      '    return deliverResource({ filename: (snapshot.title || "canvas") + ".png", mime: "image/png", produce: async function () {',
      '    const left = plan.left; const top = plan.top; const scale = plan.scale;',
      "    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(plan.width * scale)); canvas.height = Math.max(1, Math.round(plan.height * scale));",
      "    const context = canvas.getContext('2d'); context.fillStyle = '#101114'; context.fillRect(0, 0, canvas.width, canvas.height); context.font = '14px sans-serif';",
      '    function box(node) { return { x: (node.x - left) * scale, y: (node.y - top) * scale, width: node.width * scale, height: node.height * scale }; }',
      '    function drawFit(source, sourceWidth, sourceHeight, area, crop) {',
      '      const ratio = Math.min((area.width - 16 * scale) / sourceWidth, (area.height - 32 * scale) / sourceHeight); const drawWidth = sourceWidth * ratio; const drawHeight = sourceHeight * ratio;',
      '      const dx = area.x + (area.width - drawWidth) / 2; const dy = area.y + 24 * scale + (area.height - 24 * scale - drawHeight) / 2;',
      '      if (crop) context.drawImage(source, crop.x, crop.y, crop.width, crop.height, dx, dy, drawWidth, drawHeight); else context.drawImage(source, dx, dy, drawWidth, drawHeight);',
      '    }',
      '    function loadImage(url) { return new Promise(function (resolve) { const image = new Image(); image.onload = function () { resolve(image); }; image.onerror = function () { resolve(null); }; image.src = url; }); }',
      '    // One still per video, copied through a scratch canvas so a cross-origin video falls back to its label instead of failing the export.',
      '    function videoStill(url) { return new Promise(function (resolve) {',
      "      const video = document.createElement('video'); let settled = false;",
      '      function finish(ok) {',
      '        if (settled) return; settled = true; clearTimeout(timer); let still = null;',
      "        if (ok && video.videoWidth && video.videoHeight) { const frame = document.createElement('canvas'); frame.width = video.videoWidth; frame.height = video.videoHeight; const frameContext = frame.getContext('2d'); frameContext.drawImage(video, 0, 0); try { frameContext.getImageData(0, 0, 1, 1); still = frame; } catch (caught) { still = null; } }",
      "        video.removeAttribute('src'); video.load(); resolve(still);",
      '      }',
      '      const timer = setTimeout(function () { finish(false); }, 10000);',
      "      video.muted = true; video.preload = 'auto';",
      "      video.addEventListener('loadedmetadata', function () { if (isFinite(video.duration) && video.duration > 0) video.currentTime = Math.min(0.1, video.duration / 2); });",
      "      video.addEventListener('seeked', function () { finish(true); });",
      "      video.addEventListener('loadeddata', function () { if (!(isFinite(video.duration) && video.duration > 0)) finish(true); });",
      "      video.addEventListener('error', function () { finish(false); });",
      '      video.src = url;',
      '    }); }',
      '    for (const node of plan.sections) {',
      '      const area = box(node);',
      "      context.fillStyle = 'rgba(32,37,40,.45)'; context.strokeStyle = '#475256'; context.lineWidth = Math.max(1, scale); context.fillRect(area.x, area.y, area.width, area.height); context.strokeRect(area.x, area.y, area.width, area.height);",
      "      context.fillStyle = '#1d2225'; context.fillRect(area.x, area.y, area.width, Math.min(area.height, 40 * scale));",
      "      context.fillStyle = '#f1d18f'; context.fillText(node.title || '分组', area.x + 10 * scale, area.y + 24 * scale);",
      '    }',
      '    const view = { x: -left * scale, y: -top * scale, scale: scale };',
      "    context.save(); context.strokeStyle = 'rgba(215,181,109,.8)'; context.lineWidth = 2 * scale; context.lineJoin = 'round'; context.lineCap = 'round';",
      '    for (const edge of plan.edges) {',
      '      const from = snapshot.nodes.find(function (node) { return node.id === edge.from; }); const to = snapshot.nodes.find(function (node) { return node.id === edge.to; });',
      '      const curved = canvasWeb;',
      '      context.stroke(new Path2D(curved ? canvasWebWire(from, to, view).d : canvasWirePath(from, to, snapshot.nodes, view, snapshot.edges, edge.route)));',
      '      if (curved) continue;',
      '      const points = canvasWireGeometry(from, to, snapshot.nodes, snapshot.edges, edge.route).points; const end = points[points.length - 1]; const before = points[points.length - 2];',
      '      if (!before) continue;',
      '      const angle = Math.atan2(end.y - before.y, end.x - before.x); const tipX = view.x + end.x * scale; const tipY = view.y + end.y * scale; const size = 8 * scale;',
      '      context.beginPath(); context.moveTo(tipX - Math.cos(angle - 0.5) * size, tipY - Math.sin(angle - 0.5) * size); context.lineTo(tipX, tipY); context.lineTo(tipX - Math.cos(angle + 0.5) * size, tipY - Math.sin(angle + 0.5) * size); context.stroke();',
      '    }',
      '    context.restore();',
      '    for (const node of plan.cards) {',
      '      const area = box(node);',
      "      context.fillStyle = '#1a1d24'; context.strokeStyle = '#3d4250'; context.lineWidth = Math.max(1, scale); context.fillRect(area.x, area.y, area.width, area.height); context.strokeRect(area.x, area.y, area.width, area.height);",
      "      context.fillStyle = '#f4f1ea'; context.fillText(node.title || '未命名', area.x + 8 * scale, area.y + 18 * scale);",
      '      const url = node.assetPath && (media[node.assetPath] || mediaUrl(node.assetPath));',
      '      let drawn = false;',
      "      if (url && (node.type === 'image' || node.type === 'sequence' || node.type === 'animation')) {",
      '        const image = await loadImage(url); const crop = canvasPngStill(node);',
      '        if (image) { if (crop) drawFit(image, crop.width, crop.height, area, crop); else drawFit(image, image.naturalWidth, image.naturalHeight, area); drawn = true; }',
      "      } else if (url && node.type === 'video-source') {",
      '        const still = await videoStill(url);',
      '        if (still) { drawFit(still, still.width, still.height, area); drawn = true; }',
      '      }',
      "      if (!drawn) { context.fillStyle = '#b7b1a6'; context.fillText(node.type === 'video-source' ? '视频结果' : node.type === 'animation' ? '序列帧动画' : node.text || '', area.x + 8 * scale, area.y + 42 * scale); }",
      '    }',
      '    for (const node of plan.marks) { const area = box(node); drawCanvasMark(context, node, area.x, area.y, area.width, area.height); }',
      '    return new Promise(function (resolve, reject) { canvas.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error("画布截图编码失败。")); }, "image/png"); });',
      '    } });',
      '  }',
      '  async function saveOnce() {',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  function markDirty() {',
    [
      '  function fitAll() {',
      '    if (!documentState) return;',
      '    if (!documentState.nodes.length) { documentState.viewport = { x: 0, y: 0, scale: 1 }; markDirty(); render(); return; }',
      '    const left = Math.min.apply(null, documentState.nodes.map(function (node) { return node.x; }));',
      '    const top = Math.min.apply(null, documentState.nodes.map(function (node) { return node.y; }));',
      '    const right = Math.max.apply(null, documentState.nodes.map(function (node) { return node.x + node.width; }));',
      '    const bottom = Math.max.apply(null, documentState.nodes.map(function (node) { return node.y + node.height; }));',
      '    const width = Math.max(1, right - left);',
      '    const height = Math.max(1, bottom - top);',
      '    // Group bars hang below their group at screen size and get taller when the zoom narrows',
      '    // them: place, measure at the new zoom, and place again until the bar fits (a few rounds).',
      '    function barHeight() { return Math.max.apply(null, [0].concat(Array.from(world.querySelectorAll(".group-queue")).map(function (item) { return item.offsetHeight + 12; }))); }',
      '    function place(bar) {',
      '      const scale = Math.min(4, Math.max(0.15, Math.min((board.clientWidth - 64) / width, (board.clientHeight - 64 - bar) / height)));',
      '      documentState.viewport.scale = scale;',
      '      documentState.viewport.x = (board.clientWidth - width * scale) / 2 - left * scale;',
      '      documentState.viewport.y = (board.clientHeight - bar - height * scale) / 2 - top * scale;',
      '      markDirty();',
      '      render();',
      '    }',
      '    let reserved = barHeight();',
      '    place(reserved);',
      '    for (let round = 0; round < 4 && barHeight() > reserved + 1; round++) { reserved = barHeight(); place(reserved); }',
      '  }',
      '  function markDirty() {',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '    documentState = loaded;',
    [
      '    const recovered = host.recoverDraft ? await host.recoverDraft(structuredClone(loaded)) : null;',
      '    if (opening !== token) return;',
      '    const restored = restoreCanvasEditorDraft(loaded, recovered);',
      '    sequenceUi.clear();',
      '    documentState = restored.document;',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '    select.value = id;',
    "    if (!Array.from(select.options).some(function (option) { return option.value === id; })) { const option = document.createElement('option'); option.value = id; select.append(option); }\n    select.value = id;\n    document.getElementById('canvas-title').textContent = documentState.title;\n    select.options[select.selectedIndex].textContent = documentState.title;"
  );
  page = replaceCanvasPageText(
    page,
    "    setError('');\n    render();\n  }\n  async function leaveCurrent(options) {",
    "    if (generationUi && !dirty()) await generationUi.restore().catch(function () {});\n    setError(dirty() ? '已恢复未保存编辑，请手动保存；版本冲突时请先保留草稿。' : '');\n    void persistActiveCanvas(id).catch(function (caught) { if (opening === token) setError(caught.message); });\n    render();\n  }\n  async function leaveCurrent(options) {"
  );
  page = replaceCanvasPageText(
    page,
    '    const id = documentState && documentState.id;\n    const ok = await flush();',
    [
      '    const id = documentState && documentState.id;',
      '    if (generationUi && generationUi.isBusy) { setError("生成任务正在运行，请等待完成后再切换画布。"); return false; }',
      '    if (groupQueue && groupQueue.isBusy) { setError("请先停止分组队列，再切换画布。"); return false; }',
      '    if (imageEditing && imageEditing.isBusy || videoHistory && videoHistory.isBusy) { setError("请先完成或关闭当前编辑／查询。"); return false; }',
      "    if (templateWorkflow && templateWorkflow.isBusy) { setError('模板流程正在运行，请等待本轮完成。'); return false; }",
      "    if (sequenceUi.isBusy) { setError('拆帧正在运行，请先等待或取消当前步骤。'); return false; }",
      "    if (sequenceUi.hasUnsavedFrames) { setError('帧集尚未保存，请先保存帧集或放弃本次处理。'); return false; }",
      '    if (!options || !options.skipPendingAssets) await waitForPendingAssets();',
      '    const ok = await flush();',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "  document.getElementById('new-canvas').addEventListener('click', function () {",
    [
      "  document.getElementById('rename-canvas').addEventListener('click', function () {",
      '    if (!documentState) return;',
      "    const value = window.prompt('画布名称', documentState.title);",
      '    if (value === null) return;',
      '    const title = value.trim().slice(0, 80);',
      "    if (!title) { setError('画布名称不能为空。'); return; }",
      '    if (title === documentState.title) return;',
      '    remember();',
      '    documentState.title = title;',
      '    select.options[select.selectedIndex].textContent = title;',
      "    document.getElementById('canvas-title').textContent = title;",
      "    setError('');",
      '    markDirty();',
      '  });',
      "  document.getElementById('fit-canvas').addEventListener('click', fitAll);",
      "  document.getElementById('add-generation').addEventListener('click', createBlankImageSlot);",
      "  document.getElementById('create-section').addEventListener('click', createSection);",
      "  document.getElementById('duplicate-selected').addEventListener('click', duplicateSelected);",
      "  document.getElementById('delete-selected').addEventListener('click', deleteSelected);",
      "  document.getElementById('export-canvas').addEventListener('click', function () { void exportCanvasPng().catch(function (caught) { setError(caught.message); }); });",
      "  document.getElementById('new-canvas').addEventListener('click', function () {",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "  window.addEventListener('keydown', function (event) {\n    if (event.code === 'Space') space = true;",
    [
      '  function setCanvasSpace(value) {',
      '    space = value;',
      '    if (canvasMarks) canvasMarks.preview(value);',
      '  }',
      "  window.addEventListener('keydown', function (event) {",
      '    if (event.defaultPrevented || event.isComposing) return;',
      "    if (event.composedPath && event.composedPath().some(function (target) { return target && target.id === 'maker-winter'; })) return;",
      '    const key = event.key.toLowerCase();',
      "    const save = (event.metaKey || event.ctrlKey) && key === 's';",
      '    if (save) event.preventDefault();',
      "    if (!documentState || document.querySelector('dialog[open]')) return;",
      '    if (save) { void flush(); return; }',
      "    if (event.target.isContentEditable || event.target.closest && event.target.closest('textarea, input, select, [role=textbox]')) return;",
      "    if (event.code === 'Space' && !event.metaKey && !event.ctrlKey && !event.altKey) {",
      "      if (event.target.closest && event.target.closest('button, summary') && !event.target.closest('.workspace-actions')) return;",
      '      event.preventDefault(); setCanvasSpace(true); return;',
      '    }',
      "    if (event.target.closest && event.target.closest('button, summary, a') && !event.target.closest('.workspace-actions')) return;",
      "    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); return; }",
      '    if ((event.metaKey || event.ctrlKey) && !event.altKey) {',
      "      if (key === 'y') { event.preventDefault(); document.getElementById('redo').click(); return; }",
      "      if (key === 'd') { event.preventDefault(); if (!event.repeat) duplicateSelected(); return; }",
      "      if (key === 'g' && !event.shiftKey) { event.preventDefault(); if (!event.repeat) createSection(); return; }",
      "      if (key === 'a') { event.preventDefault(); selected.clear(); documentState.nodes.forEach(function (node) { selected.add(node.id); }); render(); return; }",
      '    }',
      "    if (event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && event.code === 'Digit1') { event.preventDefault(); fitAll(); return; }",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "  window.addEventListener('keyup', function (event) { if (event.code === 'Space') space = false; });",
    [
      "  window.addEventListener('keyup', function (event) { if (event.code !== 'Space') return; if (space) event.preventDefault(); setCanvasSpace(false); }, true);",
      '  function resetCanvasPan() {',
      '    setCanvasSpace(false);',
      "    if (drag && drag.kind === 'pan') drag = null;",
      "    board.classList.remove('grabbing');",
      '  }',
      "  window.addEventListener('blur', resetCanvasPan);",
      "  document.addEventListener('visibilitychange', function () { if (document.hidden) resetCanvasPan(); });",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "if (meta && event.key === 'z')",
    "if (meta && event.key.toLowerCase() === 'z')"
  );
  page = page.replace(
    'header { display: flex; gap: 8px;',
    'header { display: flex; flex-wrap: wrap; gap: 8px;'
  );
  page = page.replace(
    '</style>',
    [
      '.sequence-sampling { display: flex; align-items: center; gap: 8px; color: #d6d0c4; font-size: 12px; }',
      '.sequence-sampler { max-width: 55%; max-height: 96px; width: auto; height: auto; border: 1px solid #6a707e; object-fit: contain; cursor: crosshair; }',
      '.sequence-thumbnails { flex-wrap: nowrap; overflow-x: auto; min-height: 76px; }',
      '.sequence-frame-tile { flex: 0 0 auto; margin: 0; text-align: center; color: #a8a399; font-size: 10px; }',
      '.sequence-frame-tile figcaption { line-height: 1.2; }',
      '.sequence-candidates { max-height: 90px; overflow: auto; align-content: flex-start; }',
      '.card img.sequence-atlas { display: block; width: auto; height: auto; max-width: 100%; max-height: 88px; object-fit: contain; }',
      '.sequence-output-frames { display: flex; flex-wrap: nowrap; gap: 4px; overflow-x: auto; min-height: 58px; }',
      '.sequence-output-frames canvas { width: 48px; height: 48px; background: #090a0c; object-fit: contain; }',
      '.sequence-content { min-height: 0; }',
      '.generation-panel { display: flex; flex-direction: column; gap: 5px; margin-top: 8px; }',
      '.generation-prompt { width: 100%; box-sizing: border-box; background: #11141a; color: inherit; border: 1px solid #3a3f4a; border-radius: 5px; padding: 5px 6px; }',
      '.generation-mode { width: 100%; box-sizing: border-box; background: #11141a; color: inherit; border: 1px solid #3a3f4a; border-radius: 5px; padding: 5px 6px; }',
      '.generation-actions { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; }',
      '.generation-action { min-width: 0; background: #20242d; color: #e8e3d8; border: 1px solid #414957; border-radius: 7px; padding: 6px 5px; font-size: 11px; cursor: pointer; }',
      '.generation-action:hover { background: #2b313d; border-color: #d1a75e; }',
      '.generation-action-primary { background: #5b4728; border-color: #c99649; color: #fff1cf; }',
      '.generation-action:disabled { cursor: wait; opacity: .55; }',
      '.generation-status { color: #b7b1a6; font-size: 12px; }',
      '.generation-credits { position:absolute; top:8px; right:8px; max-width:calc(100% - 16px); box-sizing:border-box; padding:3px 7px; border-radius:5px; background:#171b24dc; color:#e5dfd2; font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }',
      '.image-size-info { position:absolute; left:6px; bottom:6px; max-width:calc(100% - 24px); padding:3px 6px; border-radius:4px; background:#171b24dc; color:#d8d4ca; font-size:10px; pointer-events:none; }',
      '.generation-status-failed, .generation-status-unknown { color: #ff9c8a; }',
      '.generation-status-succeeded { color: #b9f0d3; }',
      '.generation-status-running { color: #f1d18f; }',
      '.generation-error { color: #ffb2a5; font-size: 11px; line-height: 1.35; overflow-wrap: anywhere; }',
      '.card.section { background: rgba(92,76,43,.18); border: 1px dashed #b58c4a; z-index: 0; }',
      '.card.section strong { color: #f1d18f; }',
      '.card.section p { color: #c5b58e; }',
      '.resource-bundle-list { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); align-items:start; gap:12px; padding:12px 0; max-height:300px; overflow-y:auto; overscroll-behavior:contain; touch-action:pan-y; } .resource-bundle-category.large { grid-column:1/-1; } .resource-bundle-category summary { cursor:pointer; margin-top:6px; font-size:12px; } .resource-bundle-category { background:#ffffff08; border:1px solid #ffffff12; border-radius:8px; padding:10px; } .resource-bundle-category strong { font-size:14px; } .resource-bundle-category span { float:right; font-size:12px; color:#b7b1a6; } .resource-bundle-previews { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:4px; margin-top:8px; } .card .resource-bundle-previews img { width:100%; height:60px; object-fit:contain; } .card .resource-bundle-category.large img { height:100px; }',
      '</style>',
    ].join(String.fromCharCode(10))
  );
  page = replaceCanvasPageText(
    page,
    '  function localPoint(event) {',
    [
      '  function worldPoint(event) {',
      '    const point = localPoint(event);',
      '    return { x: (point.x - documentState.viewport.x) / documentState.viewport.scale, y: (point.y - documentState.viewport.y) / documentState.viewport.scale };',
      '  }',
      '  function localPoint(event) {',
    ].join('\n')
  );

  page = replaceCanvasPageText(
    page,
    [
      '    if (event.target !== board && event.target !== world) return;',
      '    if (space || event.button === 1) {',
      "      drag = { kind: 'pan', x: event.clientX, y: event.clientY, ox: documentState.viewport.x, oy: documentState.viewport.y };",
      '      return;',
      '    }',
    ].join('\n'),
    [
      '    if (handMode() && event.button === 0) {',
      '      if (drag) return;',
      "      drag = { kind: 'pan', x: event.clientX, y: event.clientY, ox: documentState.viewport.x, oy: documentState.viewport.y };",
      '      board.setPointerCapture(event.pointerId);',
      '      return;',
      '    }',
      '    if (space || event.button === 1) {',
      "      if (event.target.closest && event.target.closest('textarea, input, button')) return;",
      "      drag = { kind: 'pan', x: event.clientX, y: event.clientY, ox: documentState.viewport.x, oy: documentState.viewport.y };",
      '      board.setPointerCapture(event.pointerId);',
      '      return;',
      '    }',
      '    if (event.target !== board && event.target !== world) return;',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    [
      '    const point = localPoint(event);',
      "    drag = { kind: 'marquee', x: point.x, y: point.y };",
      '    selected.clear();',
      '    render();',
    ].join('\n'),
    [
      '    const point = localPoint(event);',
      '    const additive = event.shiftKey || event.metaKey || event.ctrlKey;',
      "    drag = { kind: 'marquee', x: point.x, y: point.y, additive: additive };",
      '    if (!additive) selected.clear();',
      '    render();',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '      selected.clear();\n      for (const id of nodesInMarquee',
    '      if (!drag.additive) selected.clear();\n      for (const id of nodesInMarquee'
  );
  page = replaceCanvasPageText(
    page,
    [
      "        if (event.target.closest('textarea, input, select, button, video')) return;",
      '        selectNode(node.id, event.shiftKey);',
      '        startDrag(event, node.id);',
    ].join('\n'),
    [
      "        if (event.target.closest('textarea, input, select, button, video')) return;",
      '        if (space || handMode() || event.button !== 0) return;',
      '        selectNode(node.id, event.shiftKey || event.metaKey || event.ctrlKey);',
      '        startDrag(event, node.id);',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "port.addEventListener('pointerdown', function (event) { startWire(event, node.id); });",
    "port.addEventListener('pointerdown', function (event) { if (space || handMode() || event.button === 1) return; startWire(event, node.id); });"
  );
  page = replaceCanvasPageText(
    page,
    '    previous.revision = documentState.revision;\n    documentState = previous;',
    '    previous.revision = documentState.revision;\n    previous.viewport = { ...documentState.viewport };\n    documentState = previous;'
  );
  page = replaceCanvasPageText(
    page,
    '    next.revision = documentState.revision;\n    documentState = next;',
    '    next.revision = documentState.revision;\n    next.viewport = { ...documentState.viewport };\n    documentState = next;'
  );
  page = page.replace(
    "if (meta && event.key === 'z')",
    "if (meta && event.key.toLowerCase() === 'z')"
  );

  page = page.replace(
    'await openDocument(list[0].id);',
    [
      'const activeId = workspace.restore() || await store.getActiveCanvasId();',
      'const selectedId = list.some(function (item) { return item.id === activeId; }) ? activeId : list[0].id;',
      'await openDocument(selectedId);',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "  document.getElementById('save').addEventListener('click', function () { void flush(); });",
    [
      '  sequenceUi = createSequenceUiController({',
      '    store: store,',
      '    processor: sequenceProcessor,',
      '    renderCard: function (card, node, source, run, url, onSetting, onAction) { renderSequenceResult(card, node, source, run, url, onSetting, onAction, store.mediaUrl); },',
      '    onOpen: function (id) { sequenceEditor.open(id); },',
      '    resolveTarget: function (id, type, targetId) { return templateWorkflow.resolveTarget(id, type, targetId); },',
      '    onSaved: function (id) { return templateWorkflow.nodeChanged(id); },',
      '    onChange: function (id) { sequenceEditor.refresh(id); },',
      '    onAnimation: async function (id) {',
      '      const source = documentState.nodes.find(function (node) { return node.id === id; });',
      '      if (!source || !source.frameSetInfo || !source.assetPath) return;',
      '      const decision = templateWorkflow.resolveTarget(id, "animation");',
      '      if (decision && decision.kind === "blocked") { setError(decision.message); return; }',
      '      remember();',
      '      const node = appendAnimation(documentState, id, crypto.randomUUID(), crypto.randomUUID(), decision && decision.kind === "reuse" ? decision.nodeId : undefined);',
      '      if (!node) { setError("动画来源或目标已变化，请重新打开卡片。"); return; }',
      '      selected.clear(); selected.add(node.id); markDirty(); render();',
      '      await templateWorkflow.nodeChanged(node.id);',
      '    },',
      '    getDocument: function () { return documentState; },',
      '    createId: function () { return crypto.randomUUID(); },',
      '    nextPlacement: nextPlacement,',
      '    video: sequenceVideo,',
      '    remember: remember,',
      '    markDirty: markDirty,',
      '    flush: flush,',
      '    render: render,',
      '    refreshCard: function () { render(); },',
      '    publishState: publishDirty,',
      '    setError: setError,',
      '    defaultSettings: defaultSequenceSettings,',
      '    estimateFrameCount: estimateSequenceFrameCount,',
      '    maxFrameCount: maxSequenceFrameCount,',
      '    maxInputFrameCount: maxSequenceInputFrameCount,',
      '  });',
      '  generationUi = createCanvasGenerationUi({',
      '    web: canvasWeb,',
      '    videoPrompts: createVideoPrompts(),',
      '    referencesBlocked: function () { return canvasAutomationBusy || generationUi.isBusy || groupQueue.isBusy; },',
      '    store: store,',
      '    getDocument: function () { return documentState; },',
      '    getSelected: function () { return selected; },',
      '    remember: remember,',
      '    markDirty: markDirty,',
      '    flush: flush,',
      '    render: render,',
      '    nextPlacement: nextPlacement,',
      '    loadMedia: loadMedia,',
      '    requestImageImport: requestImageImport,',
      '    requestVideoImport: requestVideoImport,',
      '    pickProjectImages: host.pickProjectImages ? function () { return host.pickProjectImages(); } : undefined,',
      '    setError: setError,',
      '    log: function (message, level, canvasId) { canvasLogs.add(message, level, canvasId); },',
      '    createId: function () { return crypto.randomUUID(); },',
      '    resolveTarget: function (id, type, targetId) { return templateWorkflow.resolveTarget(id, type, targetId); },',
      '    onVideoCreated: function (id) { selected.clear(); selected.add(id); selectionAction = ""; },',
      '    onGenerateStart: function () { selectionAction = ""; },',
      '    onGenerated: async function (id, kind) { selectionAction = ""; selected.clear(); selected.add(id); render(); if (kind === "image") await templateWorkflow.headChanged(id); if (kind === "video") await templateWorkflow.videoChanged(id); },',
      '  });',
      '  if (canvasFeatureEnabled(host, "winter")) queueMicrotask(function () {',
      '    const preference = (' + createWinterPreference.toString() + ')();',
      '    if (preference.expired) return;',
      winterSource.replace(/^/gm, '    '),
      '    const layer = document.createElement("div");',
      '    layer.id = "maker-winter";',
      '    layer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:3";',
      '    const disposers = [];',
      '    const cleanup = fn => disposers.push(fn);',
      '    const listen = (target, type, handler, settings) => {',
      '      target.addEventListener(type, handler, settings);',
      '      cleanup(() => target.removeEventListener(type, handler, settings));',
      '    };',
      '    const observe = (observer, target, settings) => {',
      '      observer.observe(target, settings);',
      '      cleanup(() => observer.disconnect());',
      '    };',
      '    const dispose = () => {',
      '      winterLayer = undefined;',
      '      for (const fn of disposers.splice(0)) fn();',
      '      layer.remove();',
      '    };',
      '    const scene = () => ({ doc: documentState,',
      '      panning: space || handMode(),',
      '      moving: drag?.kind === "move" && drag.positions.length === 1 ? drag.positions[0].id : null,',
      '      tasks: () => generationUi?.taskFeedback?.(documentState.id) });',
      '    try {',
      '      board.append(layer);',
      '      winterLayer = mountWinter(board, scene, layer, listen, observe, cleanup, preference);',
      '      cleanup(preference.watch(() => {',
      '        winterLayer.setEnabled(preference.enabled);',
      '        if (preference.expired) dispose();',
      '      }));',
      '      listen(window, "pagehide", event => { if (!event.persisted) dispose(); });',
      '    } catch (error) { dispose(); console.warn("雪景初始化失败"); }',
      '  });',
      '  templateWorkflow = createTemplateWorkflow({',
      '    getDocument: function () { return documentState; }, save: flush, changed: markDirty, render: render, error: setError,',
      '    confirm: function (message) { return window.confirm(message); },',
      '    isNodeBusy: function (id) { return generationUi.isNodeBusy(id) || sequenceUi.isNodeBusy(id); },',
      '    hasUnsettledResult: function (id) { return generationUi.hasUnsettledResult(id); },',
      '    isQueued: function (id) { return Boolean(groupQueue && groupQueue.protects(id)); },',
      '    hasFailure: function (id) { return Boolean(generationUi.nodeState(id)) || sequenceUi.view(id).run?.status === "failed"; },',
      '    failure: function (id) { return generationUi.failure(id); },',
      '    completed: function (id) { if (groupQueue) groupQueue.completed(id); },',
      '    video: function (id, duration, confirmed) { return generationUi.runTemplateVideo(id, duration, confirmed || canvasAutomationBusy, canvasAutomationBusy); }, sequence: sequenceUi.runTemplate, importImage: requestImageImport,',
      '    image: function (id, automatic) { return uiRecognitionUi.runImage(id, function () { return generationUi.runTemplateImage(id); }, Boolean((groupQueue && groupQueue.isBusy) || canvasAutomationBusy), automatic); },',
      '    assets: function (id) { return uiRecognitionUi.runAssets(id, function () { return imageAssetsUi.runSavedGrid(id); }); },',
      '    refreshAnimation: function (id) { if (!refreshAnimationFromSource(documentState, id)) throw new Error("动画来源图集或连线尚未就绪。"); markDirty(); },',
      '    select: function (id) { selected.clear(); selected.add(id); render(); },',
      '    animation: function (flow) {',
      '      past = []; future = [];',
      '      const node = appendAnimation(documentState, flow.sequenceId, crypto.randomUUID(), crypto.randomUUID(), flow.animationId);',
      '      if (!node) throw new Error("动画来源图集或连线尚未就绪。");',
      '      flow.animationId = node.id;',
      '      markDirty();',
      '    }',
      '  });',
      "  document.getElementById('save').addEventListener('click', function () { void flush(); });",
    ].join(String.fromCharCode(10))
  );
  page = replaceCanvasPageText(
    page,
    '  let sequenceUi = null; let generationUi = null;',
    '  let sequenceUi = null; let generationUi = null; let sequenceEditor; let templateWorkflow = null; let imageEditing = null; let videoHistory = null; let groupQueue = null; let groupQueueUi = null; let modelUi = null; let imageAssetsUi = null; let canvasAutomationBusy = false; let canvasOpening = 0;'
  );
  page = replaceCanvasPageText(
    page,
    '  async function saveOnce() {',
    [
      '  let pendingSave = null;',
      '  let inFlightSnapshot = null;',
      '  let saveFailed = false;',
      '  let saveConflict = false;',
      '  let saveOverwrite = false;',
      '  function saveOnce() {',
      '    if (!pendingSave) pendingSave = saveSnapshot().finally(function () { pendingSave = null; inFlightSnapshot = null; });',
      '    return pendingSave;',
      '  }',
      '  async function saveSnapshot() {',
      '    if (saveConflict) return false;',
      '    if (groupQueue) groupQueue.checkpoint();',
      '    const peer = peerBlock();',
      '    if (peer) { setStatus("未保存"); setError(peer); return false; }',
    ].join(String.fromCharCode(10))
  );
  page = replaceCanvasPageText(page, '      return !ack.pending;', '      return true;');
  page = page.replace(
    '  void boot().catch',
    '  sequenceEditor = createSequenceEditor({ maxFrames: MAX_SEQUENCE_FRAMES, controller: sequenceUi, frameCollection, backgroundRemoval, openBackgroundEditor, openFrameEditor, mediaUrl: store.mediaUrl, actions: sequenceActionsForCard }); void boot().catch'
  );
  page = page.replace(
    "window.addEventListener('keydown', function (event) {",
    "window.addEventListener('keydown', function (event) { if (sequenceEditor && sequenceEditor.isOpen) return;"
  );
  page = page.replace(
    '</style>',
    SEQUENCE_EDITOR_STYLES +
      '.sequence-editor[aria-label="本地图片编辑"] { width: min(560px, calc(100vw - 32px)); height: auto; padding: 20px; box-sizing: border-box; }' +
      '#peer-block { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 60; display: flex; gap: 12px; align-items: center; max-width: min(760px, calc(100% - 32px)); box-sizing: border-box; padding: 10px 14px; border-radius: 8px; background: #8a2c1c; color: #fff4ea; font-size: 13px; line-height: 1.5; box-shadow: 0 6px 18px rgba(0,0,0,.35); }' +
      '#peer-block[hidden] { display: none; }' +
      '#board[data-peer-blocked] #world { pointer-events: none; opacity: .6; }' +
      '#peer-block button { flex: none; border: 1px solid #ffd2c2; border-radius: 6px; background: transparent; color: inherit; padding: 4px 10px; cursor: pointer; }' +
      '</style>'
  );
  page = replaceCanvasPageText(
    page,
    '  const store = host.store;',
    [
      '  const store = host.store;',
      '  const animationCards = createAnimationCards(store.mediaUrl, function (animationId) {',
      '    if (!documentState) return;',
      '    remember();',
      "    if (!refreshAnimationFromSource(documentState, animationId)) { setError('序列帧来源不存在，无法刷新动画。'); return; }",
      '    markDirty();',
      '    render();',
      '  });',
    ].join(String.fromCharCode(10))
  );
  page = replaceCanvasPageText(
    page,
    '    world.replaceChildren();',
    '    animationCards.beginRender(documentState.nodes); world.replaceChildren();'
  );
  page = replaceCanvasPageText(
    page,
    "      if (node.type === 'sequence') {",
    "      if (node.type === 'animation') animationCards.render(card, node, documentState.nodes.find(function (source) { return documentState.edges.some(function (edge) { return edge.kind === 'sequence-animation' && edge.from === source.id && edge.to === node.id; }) && source.type === 'sequence'; }));\n      if (node.type === 'sequence') {"
  );
  page = replaceCanvasPageText(
    page,
    '    for (const node of documentState.nodes) {',
    "    const orderedNodes = documentState.nodes.filter(function (node) { return !resourceBundleOwner(documentState, node.id) || selected.has(node.id); }).sort(function (left, right) { return (left.type === 'section' ? -1 : 0) - (right.type === 'section' ? -1 : 0); });\n    for (const node of orderedNodes) {\n      if (node.type === 'video-source') fitVideoCard(node);\n      if (!(node.mirror && node.mirror.source === \"ui-split\") && fitImageCard(node)) { markDirty(); if (node.sectionId && layoutUiWorkflowGroup(documentState, node.sectionId)) requestAnimationFrame(render); }"
  );
  page = replaceCanvasPageText(
    page,
    '  function render() {',
    [
      '  function fitVideoCard(node) {',
      '    const dimensions = videoDimensions.get(node.assetPath) || node.videoInfo;',
      '    if (!dimensions) return false;',
      '    const size = videoCardSize(node.width, dimensions.width, dimensions.height);',
      '    if (!size || Math.abs(size.width - node.width) < .01 && Math.abs(size.height - node.height) < .01) return false;',
      '    node.width = size.width; node.height = size.height;',
      '    markDirty();',
      '    return true;',
      '  }',
      '  function render() {',
    ].join('\n')
  );
  // The browser page receives helper functions through `toString()`.  When
  // tsx transpiles a helper, references to imported modules are emitted as
  // `import_<module>.<export>`, but those module namespaces do not exist in
  // the standalone browser script.  Every referenced export is injected into
  // the same helper scope above, so strip only the generated namespace prefix
  // before embedding the source.
  const helperSource = helpers.replace(/\bimport_[A-Za-z0-9_$]+\./g, '');
  page = replaceCanvasPageText(
    page,
    "      path.setAttribute('d', 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + 40) + ' ' + y1 + ', ' + (x2 - 40) + ' ' + y2 + ', ' + x2 + ' ' + y2);",
    "      path.setAttribute('d', canvasWirePath(from, to, documentState.nodes, view, documentState.edges, edge.route));"
  );
  page = replaceCanvasPageText(
    page,
    '      const to = documentState.nodes.find(function (node) { return node.id === edge.to; });',
    '      if (resourceBundleOwner(documentState, edge.from) && !selected.has(edge.from)) continue; const to = (!selected.has(edge.to) && resourceBundleOwner(documentState, edge.to)) || documentState.nodes.find(function (node) { return node.id === edge.to; });'
  );
  page = replaceCanvasPageText(
    page,
    '    wires.replaceChildren();',
    [
      '    wires.replaceChildren();',
      "    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');",
      `    defs.innerHTML = '<marker id="canvas-wire-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="context-stroke" stroke-width="2" /></marker>';`,
      '    wires.append(defs);',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "      path.setAttribute('class', 'wire');",
    [
      '      const related = selected.has(from.id) || selected.has(to.id) || selected.has(from.sectionId) || selected.has(to.sectionId);',
      "      path.setAttribute('class', 'wire' + (selected.size ? (related ? ' wire-focused' : ' wire-muted') : ''));",
      '      path.dataset.from = from.id; path.dataset.to = to.id;',
      "      path.setAttribute('marker-end', 'url(#canvas-wire-arrow)');",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '.wire { fill: none; stroke: #d7b56d; stroke-width: 2; }',
    '.wire { fill: none; stroke: #d7b56d; stroke-width: 2; stroke-linejoin: round; opacity: .65; } .wire-focused { stroke: #ffe0a0; stroke-width: 3; opacity: 1; } .wire-muted { opacity: .12; }'
  );
  page = replaceCanvasPageText(
    page,
    '      card.append(title);',
    "      if (node.type !== 'image' || !node.assetPath) card.append(title); if (node.type === 'section') { const info = document.createElement('p'); info.textContent = documentState.nodes.filter(function (item) { return item.sectionId === node.id; }).length + ' 个节点'; card.append(info); } if (node.type === 'image' && !node.assetPath) { const empty = document.createElement('button'); empty.type = 'button'; empty.className = 'image-empty'; empty.setAttribute('aria-label', '导入图片'); empty.innerHTML = '<span>＋</span><small>图片</small>'; empty.addEventListener('click', function (event) { event.stopPropagation(); selectNode(node.id, false); requestImageImport(node.id); }); card.append(empty); }"
  );
  page = replaceCanvasPageText(
    page,
    '      world.append(card);\n    }\n    wires.setAttribute',
    [
      '      world.append(card);',
      '      if (node.type === "image" && node.assetPath) renderImageInfo(card, generationUi.imageTarget(node), node, function () {',
      '        if (!card.isConnected || !documentState || !documentState.nodes.includes(node)) return;',
      '        if (!(node.mirror && node.mirror.source === "ui-split") && fitImageCard(node)) { markDirty(); if (node.sectionId) layoutUiWorkflowGroup(documentState, node.sectionId); requestAnimationFrame(render); }',
      '      });',
      '    }',
      '    function renderSelectionToolbar() {',
      '      selectionToolbar.replaceChildren();',
      '      selectionMenu.replaceChildren();',
      '      const chosen = documentState.nodes.filter(function (item) { return selected.has(item.id); });',
      '      if (chosen.length === 1 && ["section", "resource-bundle"].includes(chosen[0].type) && canvasFeatureEnabled(host, "resourceExport") && resourceBundleMembers(documentState, chosen[0].id).length) { selectionToolbar.hidden = true; selectionMenu.hidden = false; const actions = document.createElement("div"); actions.className = "selection-actions"; const button = document.createElement("button"); button.type = "button"; button.textContent = chosen[0].type === "resource-bundle" ? "导出已完成素材" : "导出资源包"; button.onclick = function () { void resourceExport.download(chosen[0], "bundle"); }; actions.append(button); if (chosen[0].type === "section" && !resourceBundleMembers(documentState, chosen[0].id).some(function (member) { return resourceBundleOwner(documentState, member.id); })) { const merge = document.createElement("button"); merge.type = "button"; merge.textContent = "汇总资源"; merge.onclick = function () { remember(); const bundle = addResourceBundle(documentState, chosen[0].id); selected.clear(); selected.add(bundle.id); markDirty(); render(); }; actions.append(merge); } selectionMenu.append(actions); positionSelectionToolbar(); return; }',
      '      if (chosen.length === 1 && chosen[0].type === "mark") { selectionToolbar.hidden = true; selectionMenu.hidden = false; const actions = document.createElement("div"); actions.className = "selection-actions"; const label = document.createElement("span"); label.className = "selection-label"; label.textContent = "颜色"; actions.append(label); for (const color of CANVAS_MARK_COLORS) { const button = document.createElement("button"); button.type = "button"; button.className = "mark-color"; button.title = color; button.setAttribute("aria-label", "标注颜色 " + color); button.setAttribute("aria-pressed", String(chosen[0].mark && chosen[0].mark.color === color)); button.style.background = color; button.addEventListener("click", function (event) { event.stopPropagation(); if (!chosen[0].mark || chosen[0].mark.color === color) return; remember(); chosen[0].mark.color = color; markDirty(); render(); }); actions.append(button); } selectionMenu.append(actions); positionSelectionToolbar(); return; }',
      "      if (chosen.length !== 1 || !generationUi || !['image', 'video', 'video-source'].includes(chosen[0].type)) { selectionMenu.hidden = true; selectionToolbar.hidden = true; return; }",
      '      const node = chosen[0];',
      '      const nodeBusy = Boolean((modelUi && modelUi.protects(node.id)) || (generationUi && generationUi.isNodeBusy(node.id)) || (templateWorkflow && templateWorkflow.isNodeLoading(node.id)) || (canvasCutoutBusy && canvasCutoutBusy.has(node.id)));',
      '      const remoteState = generationUi.nodeState(node.id);',
      '      const workflowMember = templateWorkflow.isMember(node.id);',
      '      const restricted = workflowMember && (templateWorkflow.status(node.id) === "pending" || remoteState && ["failed", "unknown", "canceled", "timedout"].includes(remoteState.status));',
      '      const adjusting = selectionAction === "workflow" && templateWorkflow.canAdjust(node.id);',
      '      if (nodeBusy || (canvasUploadingCards && canvasUploadingCards.has(node.id)) || node.type === "image" && remoteState && ["running", "pending", "unknown", "canceled"].includes(remoteState.status) || templateWorkflow.locked(node.id) && !adjusting) { selectionMenu.hidden = true; selectionToolbar.hidden = true; return; }',
      "      const emptyImage = node.type === 'image' && !node.assetPath;",
      '      selectionMenu.hidden = emptyImage || restricted;',
      '      const panelOpen = restricted ? adjusting : emptyImage || Boolean(selectionAction);',
      '      selectionToolbar.hidden = !panelOpen;',
      "      const actions = document.createElement('div'); actions.className = 'selection-actions';",
      "      function actionButton(text, action, active, unavailable) { const button = document.createElement('button'); button.type = 'button'; button.textContent = text; if (active) button.className = 'active'; if (unavailable) { button.disabled = true; button.title = unavailable; } button.addEventListener('click', function (event) { event.stopPropagation(); action(); }); actions.append(button); return button; }",
      "      if (node.type === 'image' && !emptyImage) {",
      '        const ui015Section = node.sectionId && documentState.nodes.find(function (item) { return item.id === node.sectionId && item.type === "section"; });',
      '        const ui015 = Boolean(ui015Section && (ui015Section.templateId === "7e1cb6ad-732f-4dc3-a951-000000000015" || ui015Section.templateCliOnly && ui015Section.templateSkills && ui015Section.templateSkills.includes("maker-ui-bbox-workflow")));',
      '        const has015Work = Boolean(ui015 && documentState.nodes.some(function (item) { return item.sectionId === node.sectionId && item.uiRecognition && item.uiRecognition.inputRole === "work-image"; }));',
      '        const recognitionTarget = uiRecognitionControlTarget(documentState, node);',
      '        const showRecognition = !ui015 || (has015Work ? node.uiRecognition && node.uiRecognition.inputRole === "work-image" : node.uiRecognition && node.uiRecognition.inputRole === "text-free");',
      '        const annotationPreview = uiRecognitionPreview(documentState, node);',
      '        let annotationButtonAdded = false;',
      '        for (const feature of canvasFeatureEnabled(host, "uiRecognition") ? imageFeatures(node) : []) for (const action of feature.actions) {',
      '          if (action === "recognize-ui" && showRecognition && recognitionTarget) { const button = actionButton(recognitionTarget.uiRecognition?.pendingId ? "查询识图" : recognitionTarget.uiRecognition?.optional ? "生成 / 重试 Bbox" : "识别 UI", function () { void uiRecognitionUi.runRecognition(recognitionTarget).catch(function (error) { setError(error.message); }); }, false, (!recognitionTarget.uiRecognition?.pendingId && canvasCapabilityReason(store, "recognition")) || (uiRecognitionUi.isBusy ? "识图进行中" : undefined)); if (!recognitionTarget.uiRecognition?.optional && !recognitionTarget.uiRecognition?.pendingId && !canvasCapabilityReason(store, "recognition")) { button.hidden = true; if (store.recognitionModels) void store.recognitionModels().then(function (models) { if (!button.isConnected) return; button.hidden = !models.some(function (model) { return model.source === "custom" || model.source === "server"; }); positionSelectionToolbar(); }).catch(function (error) { if (button.isConnected) setError(error.message); }); } }',
      '          if (action === "view-bbox" && annotationPreview) { actionButton("查看标注", function () { void uiRecognitionUi.openPreview(node).catch(function (error) { setError(error.message); }); }); annotationButtonAdded = true; }',
      '        }',
      '        if (canvasFeatureEnabled(host, "uiRecognition") && annotationPreview && !annotationButtonAdded) actionButton("查看标注", function () { void uiRecognitionUi.openPreview(node).catch(function (error) { setError(error.message); }); });',
      "        if (templateWorkflow.canEditImage(node.id)) actionButton('替换图片', function () { requestImageImport(node.id); });",
      "        if (canvasFeatureEnabled(host, 'imageEditing')) actionButton('快速编辑', function () { selectionAction = selectionAction === 'image' ? '' : 'image'; render(); }, selectionAction === 'image');",
      "        if (canvasFeatureEnabled(host, 'video')) actionButton('视频生成', function () { createVideoSlot(node); }, selectionAction === 'video');",
      "        if (canvasFeatureEnabled(host, 'imageEditing')) actionButton('去纯色背景', function () { void openLocalImage(node, 'cutout'); });",
      "        if (canvasFeatureEnabled(host, 'imageEditing') && imageAllowsOutpaint(node)) actionButton('扩展画面（AI）', function () { selectionAction = selectionAction === 'outpaint' ? '' : 'outpaint'; render(); }, selectionAction === 'outpaint');",
      "        if (canvasFeatureEnabled(host, 'imageEditing')) actionButton('本地编辑', function () { void openLocalImage(node, 'edit'); });",
      "        const download = document.createElement('details'); download.className = 'image-download';",
      "        const trigger = document.createElement('summary'); trigger.setAttribute('aria-label', '下载图片'); trigger.title = '下载图片'; trigger.innerHTML = '<svg width=18 height=18 viewBox=\"0 0 24 24\" fill=none stroke=currentColor stroke-width=1.8 aria-hidden=true><path d=\"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5\"/></svg>';",
      "        const formats = document.createElement('div'); formats.className = 'image-download-options';",
      "        ['png', 'jpg'].forEach(function (format) {",
      "          const item = document.createElement('button'); item.type = 'button'; item.textContent = '导出为 ' + format.toUpperCase();",
      "          item.addEventListener('click', function () { download.open = false; void resourceExport.download(node, format); });",
      '          formats.append(item);',
      '        });',
      "        download.addEventListener('toggle', function () { if (!download.open) return; const rect = trigger.getBoundingClientRect(); formats.style.left = Math.max(8, rect.right - 144) + 'px'; formats.style.top = rect.bottom + 6 + 'px'; });",
      '        download.append(trigger, formats); actions.append(download);',
      '      }',
      "      else if (node.type !== 'image') { const editingTemplateVideo = node.type === 'video-source' && templateWorkflow && templateWorkflow.canEditVideo(node.id); if (canvasFeatureEnabled(host, 'video')) actionButton(editingTemplateVideo ? '编辑视频' : '生成视频', function () { selectionAction = selectionAction === 'video' ? '' : 'video'; render(); }, selectionAction === 'video'); if (node.type === 'video-source' && node.assetPath && canvasFeatureEnabled(host, 'sequence')) actionButton('拆序列帧', function () { sequenceUi.createFromVideo(node.id); }); }",
      '      selectionMenu.append(actions);',
      "      if (panelOpen) { const panel = document.createElement('div'); panel.className = 'selection-panel'; const panelNode = node.type === 'image' && selectionAction === 'video' ? { id: 'video-draft:' + node.id, type: 'video', draftSourceId: node.id } : node; const workflowEdit = workflowMember && panelNode === node ? { canSubmit: !templateWorkflow.waitingForSource(node.id), submit: function (execute) { return templateWorkflow.runFrom(node.id, execute); } } : undefined; generationUi.render(panel, panelNode, documentState.nodes, selectionAction === 'outpaint' ? 'outpaint' : undefined, workflowEdit); selectionToolbar.append(panel); }",
      '      positionSelectionToolbar();',
      '    }',
      '    renderSelectionToolbar();',
      '    wires.setAttribute',
    ].join('\n')
  );
  page = page
    .split("event.target.closest('textarea, input, select, button, video')")
    .join("event.target.closest('textarea, input, select, button, video, details')");
  page = page.replace(
    '  <button id="new-canvas" type="button">新建</button>',
    '  <select id="new-canvas" aria-label="新建画布"><option value="">新建画布…</option><option value="empty">新建空白画布</option></select>'
  );
  page = page.replace(
    '<div id="board"><svg id="wires"></svg><div id="world"></div><div id="marquee" hidden></div></div>',
    '<div id="board"><div id="selection-menu" role="toolbar" aria-label="卡片功能菜单" hidden></div><div id="selection-toolbar" role="region" aria-label="卡片生成面板" hidden></div><svg id="wires"></svg><div id="world"></div><div id="marquee" hidden></div></div>\n<div id="canvas-context-menu" hidden role="menu"><button type="button" data-canvas-action="add-generation" data-menu-scope="blank">新建图片卡片</button><button type="button" data-canvas-action="add-video" data-menu-scope="blank">新建视频卡片</button><button type="button" data-canvas-action="duplicate" data-menu-scope="card">复制卡片</button><button type="button" data-canvas-action="delete" data-menu-scope="card">删除卡片</button></div>'
  );
  page = page.replace(
    '</style>',
    '.canvas-heading { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: min(280px, 100%); }\n#canvas-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n#rename-canvas { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 30px; width: 30px; height: 30px; padding: 0; border-color: transparent; background: transparent; color: #b7b1a6; cursor: pointer; }\n#rename-canvas:hover { background: #2c333e; color: #e6b15c; }\n#rename-canvas:focus-visible { outline: 2px solid #e6b15c; outline-offset: 2px; }\n#canvas-context-menu { position: fixed; z-index: 30; min-width: 168px; padding: 6px; border: 1px solid #4a5260; border-radius: 10px; background: #171a20; box-shadow: 0 12px 32px rgba(0,0,0,.38); }\n#canvas-context-menu button { display: block; width: 100%; padding: 8px 10px; border: 0; border-radius: 6px; background: transparent; color: inherit; text-align: left; cursor: pointer; }\n#canvas-context-menu button:hover { background: #2c333e; }\n.card { cursor: grab; user-select: none; }\n.card:active { cursor: grabbing; }\n.card img { user-select: none; -webkit-user-drag: none; }\n</style>'
  );
  page = page.replace(
    '</style>',
    '#selection-toolbar { position: absolute; z-index: 20; box-sizing: border-box; display: flex; flex-direction: column; align-items: stretch; gap: 10px; padding: 12px; border: 1px solid #414957; border-radius: 12px; background: #17191f; box-shadow: 0 12px 32px rgba(0,0,0,.4); overflow: auto; overscroll-behavior: contain; }\n#selection-menu { position: absolute; z-index: 21; box-sizing: border-box; width: max-content; padding: 6px; border: 1px solid #414957; border-radius: 10px; background: #202228; box-shadow: 0 6px 20px rgba(0,0,0,.35); overflow-x: auto; overscroll-behavior: contain; }\n#selection-menu .selection-actions { flex-wrap: nowrap; }\n#selection-menu button { white-space: nowrap; border-color: transparent; background: transparent; font-weight: 600; }\n#selection-menu button:hover, #selection-menu button.active { background: #5b4728; border-color: #c99649; }\n#selection-menu button:disabled { opacity: .4; cursor: not-allowed; background: transparent; border-color: transparent; }\n.image-download summary { display: flex; align-items: center; justify-content: center; width: 34px; height: 32px; cursor: pointer; border-left: 1px solid #414957; list-style: none; }\n.image-download summary::-webkit-details-marker { display: none; }\n.image-download-options { position: fixed; z-index: 40; width: 144px; padding: 5px; box-sizing: border-box; border: 1px solid #414957; border-radius: 8px; background: #202228; box-shadow: 0 8px 24px rgba(0,0,0,.4); }\n.image-download-options button { display: block; width: 100%; text-align: left; }\n#selection-menu[hidden], #selection-toolbar[hidden] { display: none; }\n.selection-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n.selection-actions button { background: #20242d; color: #e8e3d8; border: 1px solid #414957; border-radius: 7px; padding: 7px 10px; cursor: pointer; }\n.selection-actions button:hover, .selection-actions button.active { background: #5b4728; border-color: #c99649; color: #fff1cf; }\n.selection-label { color: #b7b1a6; font-size: 12px; margin-right: 4px; }\n.selection-panel { min-width: 0; }\n.image-empty { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 84px; height: 84px; border-radius: 12px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; border: 0; background: #1a1d24; color: #aaa79f; cursor: pointer; }\n.image-empty:hover { background: #232832; color: #e6b15c; }\n.image-empty span { font-size: 30px; line-height: 1; }\n.image-empty small { font-size: 12px; }\n.card.image { padding: 0; min-width: 280px; min-height: 220px; }\n.card.image > img { display: block; width: 100%; height: 100%; object-fit: contain; }\n.card.image > strong, .card.video > strong, .card.video-source > strong { display: none; }\n.port { display: none !important; }\n.generation-panel { margin-top: 0; display: grid; grid-template-columns: minmax(0,1fr); align-items: end; gap: 8px; }\n.generation-panel > .generation-prompt { min-height: 96px; resize: vertical; font: inherit; font-size: 13px; line-height: 1.5; padding: 10px; }\n.generation-references { display: flex; align-items: flex-start; gap: 10px; flex-wrap: nowrap; overflow-x: auto; min-width: 0; max-width: 100%; padding: 6px 6px 4px; box-sizing: border-box; overscroll-behavior-x: contain; scrollbar-width: thin; }\n.generation-references:empty { display: none; }\n.generation-reference { position: relative; flex: 0 0 68px; width: 68px; display: flex; flex-direction: column; gap: 4px; text-align: center; }\n.generation-reference img { display: block; width: 68px; height: 60px; object-fit: contain; border: 1px solid #414957; border-radius: 6px; background: #101114; }\n.generation-reference small { font-size: 10px; color: #b7b1a6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.generation-reference-remove { position: absolute; top: -5px; right: -5px; width: 20px; height: 20px; padding: 0; border-radius: 50%; border: 1px solid #616875; background: #303640; color: white; cursor: pointer; }\n.generation-reference-add { flex: 0 0 68px; height: 62px; display: grid; place-items: center; padding: 0; border: 1px dashed #616875; border-radius: 6px; background: #161a21; color: #aeb8cb; font-size: 28px; cursor: pointer; } .generation-reference-add:hover:not(:disabled), .generation-reference-add:focus-visible { border-color: #e6b15c; color: #e6b15c; background: #252320; } .generation-reference-add:disabled { opacity: .45; cursor: not-allowed; } .generation-reference-hint { color: #aaa79f; font-size: 11px; }\n.generation-reference-remove:disabled { opacity: .4; cursor: wait; }\n.generation-fields { display: grid; grid-template-columns: repeat(3,minmax(80px,1fr)); gap: 6px; }\n.generation-field { display: flex; flex-direction: column; gap: 3px; color: #aaa79f; font-size: 11px; }\n.generation-field .generation-mode { width: 100%; }\n.generation-actions { display: flex; justify-content: flex-end; gap: 6px; }\n.generation-actions .generation-action { white-space: nowrap; }\n@media (max-width: 760px) { .generation-panel { grid-template-columns: 1fr; } .generation-fields { grid-template-columns: repeat(2,minmax(80px,1fr)); } }\n</style>'
  );
  page = page.replace(
    '        card.append(img);',
    "        img.draggable = false; img.addEventListener('dragstart', function (event) { event.preventDefault(); });\n        card.append(img);"
  );
  page = page.replace(
    "      card.addEventListener('pointerdown', function (event) {",
    "      card.addEventListener('dragstart', function (event) { event.preventDefault(); });\n      card.addEventListener('pointerdown', function (event) { if (event.button !== 2 && ((templateWorkflow && templateWorkflow.locked(node.id)) || (templateWorkflow && templateWorkflow.isNodeLoading(node.id)) || (generationUi && generationUi.isNodeBusy(node.id)))) { event.preventDefault(); event.stopPropagation(); return; }"
  );
  page = page.replace(
    "port.title = '拖到视频输入卡，保存为首帧';",
    "port.title = '点击创建图片变体；拖到视频输入卡可设置首帧';"
  );
  page = page.replace(
    'if (chosen) void importVideoFile(chosen);',
    'if (chosen) void importVideoFile(chosen, pendingPlacement || undefined); pendingPlacement = null;'
  );
  page = page.replace(
    / {2}document\.getElementById\('new-canvas'\)\.addEventListener\('click', function \(\) \{[\s\S]*?\n {2}\}\);\n {2}document\.getElementById\('add-note'\)/,
    [
      "  document.getElementById('new-canvas').addEventListener('change', function (event) {",
      '    const template = event.target.value;',
      "    event.target.value = '';",
      '    if (!template) return;',
      '    void leaveCurrent().then(async function (ok) {',
      '      if (!ok || (documentState && dirty())) return;',
      "      const title = template === 'sequence' ? '序列帧模板画布' : '空白画布';",
      "      const created = await request('/canvases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: title, template: template }) });",
      "      const option = document.createElement('option');",
      '      option.value = created.id; option.textContent = created.title; select.append(option);',
      '      await openDocument(created.id);',
      "    }).catch(function (caught) { setError(caught.message || '新建画布失败。'); });",
      '  });',
      "  document.getElementById('add-note')",
    ].join('\n')
  );
  page = page.replace(
    "  document.getElementById('add-note').addEventListener('click', function () { add('note', nextPlacement('note')); });",
    [
      '  let pendingPlacement = null;',
      "  const contextMenu = document.getElementById('canvas-context-menu');",
      '  imageAssetsUi = createImageAssetsUi({ deliver: deliverExport, current: function () { return documentState; }, store: store, remember: remember, changed: markDirty, save: flush, render: render, select: function (id) { selected.clear(); selected.add(id); }, blocked: function (id) { return generationUi.isNodeBusy(id) || generationUi.hasUnsettledResult(id) || generationUi.hasInputDraft() || sequenceUi.hasUnsavedFrames; }, resolve: function (id) { return templateWorkflow.resolveTarget(id, "image-assets"); }, error: setError, log: function (message, level) { canvasLogs.add(message, level); } });',
      '  resourceExport = createCanvasResourceExport({ deliver: deliverResource, onBusyChange: publishDirty, getDocument: function () { return documentState; }, mediaUrl: function (path) { return store.mediaUrl(path); }, error: setError, progress: function (message) { setError(message, "info"); }, assets: imageAssetsUi, model: { ready: function (id) { const state = modelUi && modelUi.state(id); return state && state.status === "completed" && !state.stale; }, download: function (id) { return modelUi.download(id); } } });',
      '  function hideContextMenu() { contextMenu.hidden = true; }',
      '  function showContextMenu(event) {',
      '    if (handMode()) { event.preventDefault(); return; }',
      '    event.preventDefault();',
      "    const anchor = event.type === 'click' && event.target.closest('.canvas-card-menu');",
      '    const bounds = anchor && anchor.getBoundingClientRect();',
      '    const position = bounds ? { clientX: bounds.left, clientY: bounds.bottom } : event;',
      "    const card = event.target.closest && event.target.closest('.card[data-id]');",
      "    const blankActions = contextMenu.querySelectorAll('[data-menu-scope=blank]');",
      "    const cardActions = contextMenu.querySelectorAll('[data-menu-scope=card]');",
      '    blankActions.forEach(function (item) { item.hidden = Boolean(card); });',
      '    updateWebAudioMenu(card);',
      '    cardActions.forEach(function (item) { item.hidden = !card; });',
      '    if (card && !selected.has(card.dataset.id)) selectNode(card.dataset.id, false);',
      '    if (!card && selected.size < 2) { selected.clear(); render(); }',
      '    templateUi.context(contextMenu);',
      '    resourceExport.context(contextMenu, card && selected.size === 1 ? documentState.nodes.find(function (node) { return node.id === card.dataset.id; }) : undefined);',
      '    pendingPlacement = documentState ? worldPoint(event) : null;',
      '    if (modelUi) modelUi.contextMenu(contextMenu, card && selected.size === 1 ? card : null);',
      `    if (card && documentState.nodes.some(function (node) { return selected.has(node.id) && ["model", "model-views"].includes(node.type); })) contextMenu.querySelectorAll('[data-canvas-action="duplicate"]').forEach(function (item) { item.hidden = true; });`,
      '    contextMenu.hidden = false;',
      "    contextMenu.style.left = Math.min(position.clientX, window.innerWidth - 190) + 'px';",
      "    contextMenu.style.top = Math.min(position.clientY, window.innerHeight - 300) + 'px';",
      '  }',
      "  board.addEventListener('contextmenu', showContextMenu);",
      "  contextMenu.addEventListener('click', function (event) {",
      "    const action = event.target.closest && event.target.closest('[data-canvas-action]');",
      '    if (!action) return;',
      '    const value = action.dataset.canvasAction;',
      '    hideContextMenu();',
      "    if (value === 'add-video') { add('video', pendingPlacement || nextPlacement('video')); pendingPlacement = null; return; }",
      "    if (value === 'add-generation') { createBlankImageSlot(); return; }",
      "    if (value === 'duplicate') { duplicateSelected(); return; }",
      "    if (value === 'delete') deleteSelected();",
      '  });',
      "  document.addEventListener('pointerdown', function (event) { if (!contextMenu.hidden && !contextMenu.contains(event.target)) hideContextMenu(); });",
      "  document.getElementById('add-note').addEventListener('click', function () { add('note', nextPlacement('note')); });",
    ].join('\n')
  );
  page = page.replace('</header><div id="template-flow" hidden></div>', '</header>');
  page = page.replace(
    '<div id="marquee" hidden></div></div>\n<div id="canvas-context-menu"',
    '<div id="marquee" hidden></div><div id="template-flow" hidden></div></div>\n<div id="canvas-context-menu"'
  );
  page = replaceCanvasPageText(
    page,
    '</style>',
    '#canvas-context-menu button[hidden] { display: none; }</style>'
  );
  page = replaceCanvasPageText(
    page,
    "  board.addEventListener('pointerdown', function (event) {",
    "  board.addEventListener('pointerdown', function (event) {\n    if (event.button === 2) return;"
  );
  page = replaceCanvasPageText(
    page,
    '</style>',
    '#template-flow:not([hidden]) { position:absolute; z-index:25; left:50%; bottom:24px; transform:translateX(-50%); display:flex; align-items:center; gap:14px; box-sizing:border-box; width:min(560px, calc(100% - 32px)); padding:12px 14px; border:1px solid #6d5b3b; border-radius:12px; background:#25251fee; color:#e6c18a; font-size:13px; box-shadow:0 10px 28px rgba(0,0,0,.34); } #template-flow span { flex:1; line-height:1.45; } #template-flow:not(:has(button)) { pointer-events:none; } #template-flow button { flex:0 0 auto; } #template-flow button:disabled { opacity:.55; cursor:wait; } .template-locked button, .template-locked input, .template-locked select, .template-locked textarea { pointer-events:none; opacity:.35; } .template-example { position:absolute; top:8px; left:8px; padding:3px 7px; background:#222c; color:#ddd; border-radius:4px; font-size:11px; pointer-events:none; } .card.template-pending { border-color:#6d5b3b; opacity:.72; } .card.template-loading { border-color:#e6b15c; box-shadow:0 0 0 2px rgba(230,177,92,.3), 0 0 24px rgba(230,177,92,.18); animation:template-card-pulse 1.4s ease-in-out infinite; } .card.template-loading button, .card.template-loading input, .card.template-loading select, .card.template-loading textarea { pointer-events:none; opacity:.45; } @keyframes template-card-pulse { 50% { box-shadow:0 0 0 4px rgba(230,177,92,.18), 0 0 30px rgba(230,177,92,.28); } }</style>'
  );
  page = replaceCanvasPageText(
    page,
    '  function render() {\n    if (!documentState) return;',
    [
      '  function protectTemplateSelection(targets = selected) {',
      '    const flow = documentState && documentState.templateFlow;',
      '    if (!flow || flow.stage === "complete") return false;',
      '    if (![flow.imageId, flow.videoId, flow.sequenceId, flow.animationId].some(function (id) { return targets.has(id); })) return false;',
      '    setError("模板流程完成前请保留流程卡片；首图可快速编辑或替换。"); return true;',
      '  }',
      '  function render() {',
      '    if (!documentState) return;',
      '    if (templateWorkflow) templateWorkflow.render(document.getElementById("template-flow"));',
      '    publishDirty();',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '      world.append(card);',
    [
      '      if (modelUi) modelUi.render(card, node);',
      '      if (node.type === "mark") renderCanvasMark(card, node); else decorateCanvasCard(card, node, title, showContextMenu);',
      '      if (node.type === "image-assets" && imageAssetsUi) { card.querySelector(".canvas-card-content")?.remove(); imageAssetsUi.render(card, node); }',
      '      if (node.type === "resource-bundle") { card.querySelector(".canvas-card-content")?.remove(); renderResourceBundle(card, node, documentState, store.previewMediaUrl || store.mediaUrl); }',
      '      const templateStatus = templateWorkflow && templateWorkflow.status(node.id);',
      '      const creditsLabel = generationUi && generationUi.creditsLabel(node); if (creditsLabel) { const credits = document.createElement("small"); credits.className = "generation-credits"; credits.textContent = creditsLabel; credits.title = "当前结果的 MCP 返回积分，不是累计消耗或余额；未返回表示暂无数据。"; card.append(credits); }',
      '      const nodeBusy = Boolean((generationUi && generationUi.isNodeBusy(node.id)) || (templateWorkflow && templateWorkflow.isNodeLoading(node.id)) || (canvasCutoutBusy && canvasCutoutBusy.has(node.id)));',
      '      const generationState = generationUi && generationUi.nodeState(node.id);',
      '      const sequenceState = node.type === "sequence" && sequenceUi.view(node.id).run;',
      '      const overlayState = node.type !== "section" && node.type !== "mark" ? canvasCardStatus({ busy: nodeBusy || sequenceUi.isNodeBusy(node.id), generation: generationState && generationState.status || (templateStatus === "pending" && templateWorkflow.failure(node.id) ? "failed" : undefined), sequence: sequenceState && sequenceState.status, template: templateStatus }) : undefined;',
      '      if (templateStatus === "pending") card.classList.add("template-pending");',
      '      if (templateStatus === "loading" || nodeBusy) card.classList.add("template-loading");',
      '      if (node.type !== "section" && node.type !== "mark" && (templateWorkflow && templateWorkflow.locked(node.id) || nodeBusy || templateWorkflow.isMember(node.id) && overlayState)) {',
      '        card.classList.add("template-locked");',
      '        card.querySelectorAll("button,input,select,textarea").forEach(function (control) { control.disabled = true; });',
      '        card.addEventListener("dblclick", function (event) { event.stopImmediatePropagation(); }, true);',
      '      }',
      '      renderCanvasCardStatus(card, overlayState, { stopWaiting: generationUi.canStopWaiting(node.id) ? function () { generationUi.stopWaiting(node.id); } : undefined, waitingForSource: templateWorkflow.waitingForSource(node.id), adjust: (templateWorkflow.canAdjust(node.id) || node.type === "sequence" && !nodeBusy && !sequenceUi.isNodeBusy(node.id)) ? function () { selected.clear(); selected.add(node.id); if (node.type === "sequence") { sequenceUi.beginEdit(node.id); sequenceEditor.open(node.id); } else if (node.type === "image-assets") { void imageAssetsUi.run(node.id).catch(function (caught) { setError(caught.message); }); } else { selectionAction = "workflow"; render(); } } : undefined, waitTimedOut: generationState && generationState.status === "timedout", resume: (!generationState || generationState.status !== "timedout") && templateWorkflow.canContinue(node.id) ? function () { selectionAction = ""; return templateWorkflow.runFrom(node.id); } : undefined, detail: templateWorkflow.failure(node.id) || sequenceState && sequenceState.error, stoppedWaiting: generationState && generationState.status === "canceled", query: generationState && generationState.canQuery && !nodeBusy ? function () { return generationUi.queryNode(node.id); } : undefined });',
      '      world.append(card);',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  function selectNode(id, shift) {',
    '  function selectNode(id, shift) {\n    if (!selected.has(id)) selectionAction = "";'
  );
  page = replaceCanvasPageText(
    page,
    '    if (event.target !== board && event.target !== world) return;',
    "    if (event.target !== board && event.target !== world) return;\n    selectionAction = ''; "
  );
  page = replaceCanvasPageText(
    page,
    '    const previous = past.pop();',
    '    if (documentState && documentState.templateFlow && documentState.templateFlow.stage !== "complete") { setError("模板流程中暂不撤销，以免回退已提交的生成任务。"); return; }\n    const previous = past.pop();'
  );
  page = replaceCanvasPageText(
    page,
    '    const next = future.shift();',
    '    if (documentState && documentState.templateFlow && documentState.templateFlow.stage !== "complete") return;\n    const next = future.shift();'
  );
  page = replaceCanvasPageText(
    page,
    '<button id="create-section"',
    '<button id="add-template" type="button">添加模板</button><button id="create-section"'
  );
  page = replaceCanvasPageText(page, '</style>', TEMPLATE_LIBRARY_STYLES + '</style>');
  page = replaceCanvasPageText(
    page,
    'void boot().catch(function (caught) { setError(caught.message); });',
    [
      '  const templateModel = createCanvasTemplateModel();',
      '  const templateUi = createCanvasTemplateUi({ deliver: deliverExport, platform: store.platform,',
      '    store: store.templates, exchangeUnavailableReason: canvasCapabilityReason(store, "templateExchange"), model: templateModel, getDocument: function () { return documentState; }, selected: selected,',
      '    remember: remember, changed: markDirty, render: render, save: flush, error: setError,',
      '    busy: function (id) { return pendingAssetImports > 0 || Boolean(groupQueue && groupQueue.protects(id)) || sequenceUi.isBusy || generationUi.isNodeBusy(id) || generationUi.hasUnsettledResult(id) || templateWorkflow.isNodeLoading(id); },',
      '    placement: function () { const nodes = documentState.nodes; return nodes.length ? { x: Math.max.apply(null, nodes.map(function (node) { return node.x + node.width; })) + 80, y: Math.min.apply(null, nodes.map(function (node) { return node.y; })) + 56 } : { x: 80, y: 80 }; },',
      '    deleteSelected: deleteSelected, loadMedia: loadMedia,',
      '    reveal: function (group) { const scale = Math.min(1, Math.max(.15, Math.min((board.clientWidth - 100) / group.width, (board.clientHeight - 100) / group.height))); documentState.viewport = { scale: scale, x: (board.clientWidth - group.width * scale) / 2 - group.x * scale, y: (board.clientHeight - group.height * scale) / 2 - group.y * scale }; },',
      '  });',
      '  document.getElementById("add-template").addEventListener("click", function () { void templateUi.library(); });',
      '  videoHistory = createVideoHistoryUi({ store: store, deliver: deliverExport, readSource: function (path) { return host.readSource(path, AbortSignal.timeout(60000), "视频读取失败。"); }, onBusyChange: publishDirty, recover: function (attempt) { return generationUi.recoverVideo(attempt); } });',
      '  document.getElementById("video-history").addEventListener("click", function () { void videoHistory.open(); });',
      '  let videoTimingState;',
      '  setInterval(function () { if (!documentState || !generationUi) return; const next = documentState.id + documentState.nodes.filter(function (node) { return node.type === "video" || node.type === "video-source"; }).map(function (node) { const state = generationUi.nodeState(node.id); return node.id + (state ? state.status + state.canQuery : ""); }).join("|"); const changed = videoTimingState && videoTimingState.doc === documentState && videoTimingState.signature !== next; videoTimingState = { doc: documentState, signature: next }; if (changed) render(); }, 1000);',
      '  async function openLocalImage(node, action) {',
      '    if (imageEditing && imageEditing.isBusy) return;',
      '    if (node.mergeIcons && (node.templatePending || mergeIconNeedsGeneration(node))) { setError("阶段设置或参考已变更，请先生成新图集，不能处理旧图。"); return; }',
      '    const current = documentState;',
      '    const derive = action === "cutout" && !node.mergeIcons;',
      '    const decision = templateWorkflow.resolveTarget(node.id, "image", derive ? undefined : node.id, derive ? "derive" : undefined);',
      '    if (decision && decision.kind === "blocked") { setError(decision.message); return; }',
      '    const targetId = node.mergeIcons ? node.id : decision && decision.kind === "reuse" ? decision.nodeId : undefined;',
      '    imageEditing = createImageEditing({',
      '      prepareSource: async function (source, signal) {',
      '        const live = current.nodes.find(function (item) { return item.id === source.id; });',
      '        if (documentState !== current || !live || live.assetPath !== source.assetPath) throw new Error("图片来源已变化，请重新打开编辑器。");',
      '        if (await refreshCanvasMedia(current, store, [live], true)) markDirty();',
      '        signal.throwIfAborted();',
      '        if (documentState !== current) throw new Error("画布已切换。");',
      '        return structuredClone(live);',
      '      },',
      '      load: async function (source, signal) { return host.readSource(source.assetPath, signal, "图片读取失败"); },',
      '      save: async function (blob) { if (documentState !== current) throw new Error("画布已切换"); return store.importImage(current.id, await blob.arrayBuffer(), "image/png"); },',
      '      onSaved: async function (result, source) {',
      '        if (documentState !== current) throw new Error("画布已切换，未覆盖原卡片");',
      '        if (!(await flush())) throw new Error("请先解决画布保存错误，再重试");',
      // Cards only draw an <img> once media[] knows the path; without this the result stays blank until reload.
      '        await loadMedia(result.relativePath);',
      '        if (documentState !== current) throw new Error("画布已切换，未覆盖原卡片");',
      '        const previous = { nodes: structuredClone(current.nodes), edges: structuredClone(current.edges) };',
      '        let applied;',
      '        try { applied = applyLocalImageResult(current, source, result.relativePath, targetId, function () { return crypto.randomUUID(); }); invalidateCanvasDependents(current, applied.id); if (!(await flush())) throw new Error("画布保存失败，原结果仍保留，可重试保存"); }',
      '        catch (caught) { Object.assign(current, previous); render(); throw caught; }',
      '        const committed = { nodes: current.nodes, edges: current.edges }; Object.assign(current, previous); remember(); Object.assign(current, committed);',
      '        selected.clear(); selected.add(applied.id); selectionAction = ""; render();',
      '      },',
      '      onBusyChange: publishDirty, backgroundRemoval: backgroundRemoval, openBackgroundEditor: openBackgroundEditor, openFrameEditor: openFrameEditor,',
      '      initialCutoutMode: inferCutoutMode(node),',
      '      gptCutout: canRunGptCutout() ? function (sourceNode) { return runGptCutout(sourceNode, targetId); } : undefined,',
      '    });',
      '    try { await imageEditing.open(node, action); } catch (caught) { setError(caught.message); }',
      '  }',
      '  function canRunGptCutout() {',
      '    return !canvasWeb && host.platform !== "web" && store.platform !== "web" && Boolean(store.generateImage) && !canvasCapabilityReason(store, "imageGeneration") && !canvasCapabilityReason(host, "imageGeneration");',
      '  }',
      '  function inferCutoutMode(node) {',
      '    const text = [node && node.title, node && node.generation && node.generation.prompt].filter(Boolean).join(" ");',
      '    if (/像素|精灵堆叠|正交四视图|体素|切片|pixel|voxel/i.test(text)) return "pixel-crisp";',
      '    if (/火焰|刀光|雷电|特效|光效|黑底施放|黑底视频|vfx/i.test(text)) return "black-unpremultiply";',
      '    if (/水墨|白底烟雾/i.test(text)) return "white-unpremultiply";',
      '    return "smart-matte";',
      '  }',
      '  async function runGptCutout(node, targetId) {',
      '    if (!documentState || !node || !node.assetPath) { setError("请选择已有图片。"); return; }',
      '    if (!store.generateImage) { setError("当前环境暂不支持 GPT 智能精抠。"); return; }',
      '    if (canvasCutoutBusy.has(node.id)) return;',
      '    const current = documentState;',
      '    const sourceId = node.id; const sourcePath = node.assetPath;',
      '    const live = canvasCutoutSource(node, targetId);',
      '    pendingAssetImports++; canvasCutoutBusy.add(sourceId); publishDirty(); setError(""); render();',
      '    try {',
      '      if (await refreshCanvasMedia(documentState, store, [live()], true)) markDirty(); live.pin();',
      '      const discovered = store.imageModels ? await store.imageModels("generate_image") : undefined;',
      '      if (discovered && discovered.provider && discovered.provider.source === "local") {',
      '        throw new Error("当前生图来源为本地 CLI 模式，无法直接调用 GPT 智能精抠；请在设置中切换为 Maker MCP 后重试。");',
      '      }',
      '      const gptChoice = discovered && Array.isArray(discovered.models) ? discovered.models.find(function (m) { return m.id === "gpt" || /gpt/i.test(m.id); }) : undefined;',
      '      if (discovered && discovered.provider && discovered.provider.source === "maker" && !gptChoice) {',
      '        throw new Error("当前 Maker MCP 未开放 GPT 图片模型，暂无法执行 GPT 智能精抠。");',
      '      }',
      '      canvasLogs.add("正在使用 GPT 智能精抠：" + node.title + "（消耗少量积分）", "info", current.id);',
      '      if (!(await flush())) throw new Error("请先保存画布，再执行 GPT 智能精抠。");',
      '      live();',
      '      const attempt = await store.generateImage(current.id, {',
      '        prompt: gptCutoutPrompt(),',
      '        cutoutColor: "transparent",',
      '        operation: "variant",',
      '        provider: discovered && discovered.provider,',
      '        model: gptChoice ? gptChoice.id : "gpt",',
      '        resolution: "1K",',
      '        aspectRatio: "source",',
      '        referenceImagePaths: [],',
      '        sourceImageId: sourceId,',
      '        sourceImagePath: sourcePath,',
      '        sourceImageIds: [sourceId],',
      '        sourceImagePaths: [sourcePath],',
      '        ...(targetId ? { targetNodeId: targetId } : {}),',
      '        ...(live.targetVersion ? { cutoutTargetVersion: live.targetVersion } : {}),',
      '      });',
      '      if (!documentState || documentState.id !== current.id) return;',
      '      if (!attempt || attempt.status !== "succeeded") {',
      '        throw new Error((attempt && attempt.error) || "GPT 智能精抠未返回结果，请在任务记录检查后决定是否重试。");',
      '      }',
      // A central backfill publishes its own card through the document stream, without a local path.
      '      if (attempt.backfill) {',
      '        setError(attempt.backfill === "skipped" ? "精抠图片已生成，但未写入卡片，请检查任务记录。" : "精抠图片已生成，暂未确认卡片更新，请勿重复生成。", "warning");',
      '        return;',
      '      }',
      '      if (!attempt.resultAssetPath) {',
      '        if (!attempt.taskId) throw new Error("未返回图片路径，请检查任务记录。");',
      '        canvasLogs.add("GPT 智能精抠完成：" + node.title, "info", current.id);',
      '        return;',
      '      }',
      '      const latestSource = live();',
      '      const applied = generationUi.applyCutoutAttempt(attempt, targetId, latestSource, live.targetVersion);',
      '      if (!applied) return;',
      '      selected.clear(); selected.add(applied.id); selectionAction = "";',
      '      if (!(await flush())) {',
      '        setError("GPT 智能精抠结果已生成到画布，但画布保存失败；请先解决保存冲突或点击「保存」重试，无需重新生成。");',
      '        return;',
      '      }',
      '      canvasLogs.add("GPT 智能精抠完成：" + applied.title, "info", current.id);',
      '    } catch (caught) {',
      '      setError("GPT 智能精抠失败：" + ((caught && caught.message) || "处理出错"));',
      '    } finally {',
      '      canvasCutoutBusy.delete(sourceId); finishAssetImport(); render();',
      '    }',
      '  }',
      // var: render() reads it for the busy overlay and may run before this line is reached.
      '  var canvasCutoutBusy = new Set();',
      // Realtime echoes replace documentState with a copy; follow the source card, not the document object.
      '  function canvasCutoutSource(node, targetId) {',
      '    const canvasId = documentState.id; const sourceId = node.id; const sourcePath = node.assetPath;',
      '    const find = function (current, id) { return current && current.id === canvasId ? current.nodes.find(function (entry) { return entry.id === id; }) : undefined; };',
      '    const targetKey = function (current, target) { return target && cutoutTargetVersion(current, target); };',
      // A reused template target filled by another writer meanwhile keeps their image.
      '    const otherTarget = targetId && targetId !== sourceId ? targetId : undefined; const targetBefore = otherTarget ? targetKey(documentState, find(documentState, otherTarget)) : undefined;',
      // Same-path overwrites sync a new content version; stage changes mark the card pending.
      '    const sourceKey = function (item) { return JSON.stringify([item.assetPath, item.assetVersion && item.assetVersion.path === item.assetPath ? item.assetVersion.version : "", item.templatePending]); };',
      '    let sourceBefore = sourceKey(node);',
      '    const live = function () { const current = documentState; const item = find(current, sourceId); if (!item || item.assetPath !== sourcePath || sourceKey(item) !== sourceBefore) throw new Error("来源图片已变化，未创建抠图结果。"); if (item.mergeIcons && (item.templatePending || mergeIconNeedsGeneration(item))) throw new Error("阶段设置或参考已变更，未覆盖图集。"); if (otherTarget && (!targetBefore || targetKey(current, find(current, otherTarget)) !== targetBefore)) throw new Error("目标图片卡已被更新，未覆盖抠图结果。"); return item; };',
      // Called after refreshCanvasMedia, which may record the version of the bytes about to be read.
      '    live.pin = function () { const current = documentState; const item = find(current, sourceId); if (item) sourceBefore = sourceKey(item); return live(); };',
      '    live.targetVersion = targetBefore;',
      '    return live;',
      '  }',
      '  async function quickCutout(node) {',
      '    if ((imageEditing && imageEditing.isBusy) || pendingAssetImports || canvasCutoutBusy.size || !documentState) return;',
      '    if (node.type !== "image" || !node.assetPath) { setError("请选择已有图片。"); return; }',
      '    if (generationUi && (generationUi.isNodeBusy(node.id) || generationUi.hasUnsettledResult(node.id))) { setError("图片仍在生成中，请稍后再抠图。"); return; }',
      '    if (node.mergeIcons && (node.templatePending || mergeIconNeedsGeneration(node))) { setError("阶段设置或参考已变更，请先生成新图集，不能处理旧图。"); return; }',
      '    const decision = templateWorkflow.resolveTarget(node.id, "image", node.mergeIcons ? node.id : undefined, node.mergeIcons ? undefined : "derive");',
      '    if (decision && decision.kind === "blocked") { setError(decision.message); return; }',
      '    const targetId = node.mergeIcons ? node.id : decision && decision.kind === "reuse" ? decision.nodeId : undefined;',
      '    const sourceId = node.id; const sourcePath = node.assetPath; const live = canvasCutoutSource(node, targetId);',
      // Shares the import counter so every existing busy/blocked check also waits for the cutout.
      '    pendingAssetImports++; canvasCutoutBusy.add(sourceId); publishDirty(); setError(""); render();',
      '    try {',
      '      if (await refreshCanvasMedia(documentState, store, [live()], true)) markDirty(); live.pin();',
      '      const blob = await host.readSource(sourcePath, AbortSignal.timeout(60000), "图片读取失败");',
      '      const inferredMode = inferCutoutMode(node);',
      '      const isUnpremult = inferredMode === "black-unpremultiply" || inferredMode === "white-unpremultiply";',
      '      const detected = isUnpremult ? undefined : await backgroundRemoval.identify(blob);',
      '      if (!isUnpremult && !detected) throw new Error("未识别到纯色背景，可用「调整抠图」手动取色");',
      '      const cut = await backgroundRemoval.apply(blob, Object.assign({}, CANVAS_BACKGROUND_DEFAULTS, { mode: inferredMode, automatic: false, ...(detected ? { color: detected.color } : {}) }));',
      '      await commitCanvasCutout(live, cut.blob, targetId);',
      '    } catch (caught) {',
      '      setError("抠图失败：" + ((caught && caught.message) || "处理出错"));',
      '    } finally {',
      '      canvasCutoutBusy.delete(sourceId); finishAssetImport(); render();',
      '    }',
      '  }',
      '  async function commitCanvasCutout(live, blob, targetId) {',
      '    live();',
      // New results need capacity; filling an existing template target does not add a card.
      "    if (!targetId && (documentState.nodes.length >= 400 || documentState.edges.length >= 800)) throw new Error('画布卡片已达到容量限制。');",
      '    const saved = await store.importImage(documentState.id, await blob.arrayBuffer(), "image/png");',
      '    await loadMedia(saved.relativePath);',
      '    const source = live(); const current = documentState;',
      // Cards may have been added while the image was imported.
      "    if (!targetId && (current.nodes.length >= 400 || current.edges.length >= 800)) throw new Error('画布卡片已达到容量限制。');",
      '    remember();',
      '    const applied = applyLocalImageResult(current, source, saved.relativePath, targetId, function () { return crypto.randomUUID(); });',
      '    applied.title = (source.title + " · 抠图").slice(0, 80);',
      '    invalidateCanvasDependents(current, applied.id);',
      '    selected.clear(); selected.add(applied.id); selectionAction = ""; markDirty();',
      '  }',
      // Web 调整抠图: only the 去背景 dialog; 保存 commits like one-click 抠图 instead of the two-step local editor.
      '  async function adjustCutout(node) {',
      '    if ((imageEditing && imageEditing.isBusy) || pendingAssetImports || canvasCutoutBusy.size || !documentState) return;',
      '    if (node.type !== "image" || !node.assetPath) { setError("请选择已有图片。"); return; }',
      '    if (generationUi && (generationUi.isNodeBusy(node.id) || generationUi.hasUnsettledResult(node.id))) { setError("图片仍在生成中，请稍后再抠图。"); return; }',
      '    if (node.mergeIcons && (node.templatePending || mergeIconNeedsGeneration(node))) { setError("阶段设置或参考已变更，请先生成新图集，不能处理旧图。"); return; }',
      '    const decision = templateWorkflow.resolveTarget(node.id, "image", node.mergeIcons ? node.id : undefined, node.mergeIcons ? undefined : "derive");',
      '    if (decision && decision.kind === "blocked") { setError(decision.message); return; }',
      '    const targetId = node.mergeIcons ? node.id : decision && decision.kind === "reuse" ? decision.nodeId : undefined;',
      '    const sourceId = node.id; const sourcePath = node.assetPath; const live = canvasCutoutSource(node, targetId);',
      '    const hold = function () { pendingAssetImports++; canvasCutoutBusy.add(sourceId); publishDirty(); render(); };',
      '    const release = function () { canvasCutoutBusy.delete(sourceId); finishAssetImport(); render(); };',
      '    let blob;',
      '    hold(); setError("");',
      '    try { if (await refreshCanvasMedia(documentState, store, [live()], true)) markDirty(); live.pin(); blob = await host.readSource(sourcePath, AbortSignal.timeout(60000), "图片读取失败"); live(); }',
      '    catch (caught) { setError("抠图失败：" + ((caught && caught.message) || "处理出错")); return; }',
      '    finally { release(); }',
      '    try {',
      '      const gptAllowed = canRunGptCutout();',
      '      await openBackgroundEditor({ frames: [{ time: 0, blob: blob }], index: 0, removal: backgroundRemoval,',
      '        initialMode: inferCutoutMode(node),',
      '        gptCutout: gptAllowed ? { run: function () { return runGptCutout(node, targetId); } } : undefined,',
      '        confirm: { label: "保存", hint: gptAllowed ? "按素材类型自动选择本地零积分方案（纯色幕布 / 发光特效反混合 / 像素硬边）；不满意可切换 GPT 智能精抠（消耗少量积分）。保存后在右侧新建抠图卡片，原图保留。" : "按素材类型自动选择本地零积分方案（纯色幕布 / 发光特效反混合 / 像素硬边）。保存后在右侧新建抠图卡片，原图保留。" },',
      '        apply: async function (frames) { hold(); try { await commitCanvasCutout(live, frames[0].blob, targetId); } finally { release(); } } });',
      '    } catch (caught) { setError("抠图失败：" + ((caught && caught.message) || "处理出错")); }',
      '  }',
      '  void boot().catch(function (caught) { setError(caught.message); });',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "  board.addEventListener('pointerup', function (event) {",
    [
      // Pointer capture prevents native dblclick. Count only completed board
      // clicks, using the same movement threshold and cancellation as dragging.
      '  var lastResultClick;',
      "  document.addEventListener('pointercancel', function () { lastResultClick = null; }, true);",
      "  document.addEventListener('pointerup', function (event) {",
      '    const previous = lastResultClick;',
      '    lastResultClick = null;',
      "    if (!drag || drag.kind !== 'move' || !drag.result || drag.resultPointer !== event.pointerId || drag.moved || !uiSplitController ||",
      '        space || handMode() || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3) return;',
      '    const node = drag.result;',
      '    if (!documentState || !documentState.nodes.includes(node)) return;',
      '    if (!previous || previous.node !== node || event.timeStamp - previous.at >= 450 ||',
      '        Math.hypot(event.clientX - previous.x, event.clientY - previous.y) > 4) {',
      '      lastResultClick = { node: node, at: event.timeStamp, x: event.clientX, y: event.clientY };',
      '      return;',
      '    }',
      "    const owner = node.uiSplitRole ? documentState.nodes.find(function (n) { return n.id === node.sectionId && n.uiSplit && n.uiSplit.layout === 'group'; }) : node;",
      '    if (owner && owner.uiSplit) uiSplitController.openStudio(owner, true);',
      '  }, true);',
      "  board.addEventListener('pointerup', function (event) {",
      "    if (drag && drag.kind === 'move' && drag.moved) { templateModel.updateMembership(documentState, drag.positions.map(function (item) { return item.id; })); markDirty({ immediate: true }); render(); }",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '      world.append(card);',
    '      if (node.type === "section" && node.templateId) title.textContent += " · 模板";\n      world.append(card);'
  );
  page = replaceCanvasPageText(
    page,
    '<p id="error"></p>',
    '<p id="error" hidden aria-hidden="true"></p><section id="canvas-log" aria-label="运行日志"></section>'
  );
  page = replaceCanvasPageText(
    page,
    "  const error = document.getElementById('error');",
    [
      "  const error = document.getElementById('error');",
      "  const videoHistoryButton = document.createElement('button');",
      "  videoHistoryButton.id = 'video-history'; videoHistoryButton.type = 'button'; videoHistoryButton.textContent = '视频历史';",
      "  const canvasLogs = createCanvasLog(document.getElementById('canvas-log'), [videoHistoryButton], { read: host.readLogs, write: host.writeLogs });",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "  function setError(text) { error.textContent = text || ''; }",
    "  function setError(text, level) { error.textContent = text || ''; canvasLogs.add(text || '', level); }"
  );
  page = replaceCanvasPageText(
    page,
    '    const view = documentState.viewport;',
    '    canvasLogs.setContext(documentState.id);\n    const view = documentState.viewport;'
  );
  page = replaceCanvasPageText(
    page,
    '</style>',
    CANVAS_CARD_STATUS_STYLES + CANVAS_LOG_STYLES + GROUP_QUEUE_STYLES + '</style>'
  );
  page = replaceCanvasPageText(
    page,
    '    const previous = past.pop();',
    '    if (groupQueue && groupQueue.isBusy) { setError("请先停止队列并等待当前步骤结束，再撤销。"); return; }\n    const previous = past.pop();'
  );
  page = replaceCanvasPageText(
    page,
    '    const next = future.shift();',
    '    if (groupQueue && groupQueue.isBusy) { setError("请先停止队列并等待当前步骤结束，再重做。"); return; }\n    const next = future.shift();'
  );
  page = replaceCanvasPageText(
    page,
    '  function connect(fromId, toId, shouldRemember) {',
    '  function connect(fromId, toId, shouldRemember) {\n    if (groupQueue && (groupQueue.protects(fromId) || groupQueue.protects(toId))) { setError("请先停止相关队列，再修改引用连线。"); return; }'
  );
  page = replaceCanvasPageText(
    page,
    '      world.append(card);',
    '      if (node.type === "section" && node.templateId && groupQueueUi && !canvasModelGroup(documentState, node.id)) groupQueueUi.render(card, node);\n      world.append(card);'
  );
  page = replaceCanvasPageText(
    page,
    "  document.getElementById('save').addEventListener",
    [
      '  groupQueue = createCanvasGroupQueue({',
      '    getDocument: function () { return documentState; },',
      '    needs: function (id) { return templateWorkflow.status(id) === "pending"; },',
      '    parallel: function (id) { const node = documentState && documentState.nodes.find(function (item) { return item.id === id; }); const group = node && documentState.nodes.find(function (item) { return item.id === node.sectionId; }); return Boolean(group && (["7e1cb6ad-732f-4dc3-a951-000000000013", "7e1cb6ad-732f-4dc3-a951-000000000015"].includes(group.templateId) || (group.templateCliOnly && group.templateSkills?.includes("maker-ui-bbox-workflow"))) && node.type === "image" && (!node.uiRecognition || node.uiRecognition.optional) && !node.uiAtlasPrelayout && canvasReferences(documentState, id).length); },',
      // Each image request holds one of the browser's 6 connections to the console until the
      // picture is done; 4 leaves room for saves, media and the CLI heartbeat (else ~30 s stall).
      '    imageConcurrency: function () { return 4; },',
      '    save: flush,',
      '    problem: function (id) { if (sequenceUi.hasDraft(id)) return "此卡片有未保存的帧处理，请先保存或放弃后再继续队列。"; return generationUi.queueBlockReason(id); },',
      '    busy: function () { return templateWorkflow.isBusy || generationUi.isBusy || imageAssetsUi.isBusy || sequenceUi.isBusy || Boolean(sequenceEditor && sequenceEditor.isOpen) || Boolean(imageEditing && imageEditing.isBusy) || Boolean(videoHistory && videoHistory.isBusy) || pendingAssetImports > 0; },',
      '    stopActive: function (id) { generationUi.stopWaiting(id); },',
      '    retryTarget: function (id) { return generationUi.retryableImage(id) ? id : undefined; },',
      '    prepareRetry: function (id) { const node = documentState.nodes.find(function (item) { return item.id === id; }); if (!node) return; node.templatePending = true; invalidateCanvasDependents(documentState, id); markDirty(); canvasLogs.add(node.title + "：重新生图（每次分组运行最多2次），其余分支保留", "warning"); },',
      '    run: async function (id) { const ok = await templateWorkflow.runQueued(id); if (ok) return true; throw new Error(templateWorkflow.failure(id) || "步骤未完成，已暂停。请查看此卡片状态和运行日志。"); },',
      '    confirm: function (message) { return window.confirm(message); }, error: setError,',
      '    haltReason: function () { return saveFailed ? "画布结果尚未保存，已停止后续生成；请先保存再继续。" : peerBlock() || undefined; },',
      '    blocked: function () { return peerBlock() || undefined; },',
      '    expand: function (id) { if (documentState && ensureUiAtlasBatchCards(documentState, id)) markDirty(); },',
      '    settled: function (id, phase) { if (ui015Workflow) ui015Workflow.settled(id, phase); },',
      '    changed: function () { if (dirty()) markDirty(); if (groupQueueUi) groupQueueUi.refresh(); if (documentState) refreshCanvasGroupHeaders(world, documentState.nodes, function (id) { return ui015Workflow && ui015Workflow.isActive(id) ? "running" : groupQueue && groupQueue.view(id)?.phase; }); publishDirty(); },',
      '  });',
      '  groupQueueUi = createCanvasGroupQueueUi({ queue: groupQueue, node: function (id) { return documentState && documentState.nodes.find(function (node) { return node.id === id; }); }, scale: function () { return documentState && documentState.viewport.scale || 1; }, workflow: { view: function (id) { return ui015Workflow ? ui015Workflow.view(id) : undefined; } }, notice: function () { return peerReason; },',
      '    focus: function (id) { const node = documentState && documentState.nodes.find(function (node) { return node.id === id; }); if (!node) return; const view = documentState.viewport; view.x = board.clientWidth / 2 - (node.x + node.width / 2) * view.scale; view.y = board.clientHeight / 2 - (node.y + (node.height || 200) / 2) * view.scale; selected.clear(); selected.add(id); selectionAction = ""; render(); },',
      '  });',
      '  setInterval(function () { groupQueueUi.tick(); }, 1000);',
      "  document.getElementById('save').addEventListener",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '</style>',
    CANVAS_WORKSPACE_STYLES + CANVAS_CARD_UI_STYLES + CANVAS_MARK_STYLES + '</style>'
  );
  page = replaceCanvasPageText(
    page,
    '    function renderSelectionToolbar() {',
    '    refreshCanvasGroupHeaders(world, documentState.nodes, function (id) { return ui015Workflow && ui015Workflow.isActive(id) ? "running" : groupQueue && groupQueue.view(id)?.phase; });\n    function renderSelectionToolbar() {'
  );
  page = replaceCanvasPageText(
    page,
    "  document.getElementById('add-image').addEventListener('click', function () { file.click(); });",
    "  document.getElementById('add-image').addEventListener('click', function () { if (!documentState) return; pendingImageImport = { canvasId: documentState.id, create: true }; file.click(); });\n  document.getElementById('add-ui-recognition').addEventListener('click', function () { if (!documentState) return; pendingImageImport = { canvasId: documentState.id, createUiRecognition: true }; file.click(); });\n  document.getElementById('add-video-source').addEventListener('click', function () { if (!documentState) return; pendingVideoImport = { canvasId: documentState.id, point: nextPlacement('video-source') }; videoFile.click(); });"
  );
  page = replaceCanvasPageText(
    page,
    '    if (chosen) void importImageFile(chosen, request);',
    '    if (canvasWeb && chosen && request && request.create && documentState && documentState.id === request.canvasId) { void importCanvasFiles([chosen], request.point || nextPlacement("image"), null); return; }\n    if (chosen && request && request.create && documentState && documentState.id === request.canvasId) { createBlankImageSlot(); request.nodeId = Array.from(selected)[0]; }\n    if (chosen) void importImageFile(chosen, request);'
  );
  page = replaceCanvasPageText(
    page,
    "  const sequenceVideo = document.getElementById('sequence-source');",
    "  const sequenceVideo = document.getElementById('sequence-source');\n  let workspace = null;\n  let canvasMarks = null;"
  );
  page = replaceCanvasPageText(
    page,
    '  function render() {\n    if (!documentState) return;',
    '  function render() {\n    if (!documentState) return;\n    if (workspace) workspace.sync();'
  );
  page = replaceCanvasPageText(
    page,
    '  function setStatus(text) { status.textContent = text; publishDirty(); }',
    '  function setStatus(text) { status.textContent = text; status.dataset.state = text === "已保存" ? "saved" : text.includes("失败") ? "error" : "pending"; publishDirty(); if (workspace) workspace.sync(); }'
  );
  const switchStart = page.indexOf("  select.addEventListener('change', function () {");
  const switchEnd = page.indexOf("  document.getElementById('rename-canvas')", switchStart);
  if (switchStart < 0 || switchEnd < 0) throw new Error('Canvas switch binding is missing');
  page =
    page.slice(0, switchStart) +
    "  select.addEventListener('change', function () { void workspace.activate(select.value); });\n" +
    page.slice(switchEnd);
  const newStart = page.indexOf("  document.getElementById('new-canvas').addEventListener");
  const newEnd = page.indexOf('  let pendingPlacement = null;', newStart);
  if (newStart < 0 || newEnd < 0) throw new Error('Canvas creation binding is missing');
  page = page.slice(0, newStart) + page.slice(newEnd);
  page = replaceCanvasPageText(
    page,
    '  void boot().catch',
    [
      '  workspace = createCanvasWorkspace({',
      '    getState: host.getWorkspaceState, saveState: host.setWorkspaceState,',
      '    getWheelMode: host.getWheelMode, setWheelMode: host.setWheelMode,',
      '    current: function () { return documentState; },',
      '    activate: async function (id) {',
      '      if (!documentState || documentState.id === id) return true;',
      '      if (!(await leaveCurrent())) return false;',
      '      await openDocument(id); return documentState.id === id;',
      '    },',
      '    create: async function (title) {',
      '      if (!(await leaveCurrent())) return false;',
      '      const name = String(title || "").trim().slice(0, 80);',
      '      if (!name) return false;',
      '      const created = await request("/canvases", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: name, template: "empty" }) });',
      '      const option = document.createElement("option"); option.value = created.id; option.textContent = created.title; select.append(option);',
      '      await openDocument(created.id); return documentState.id === created.id;',
      '    },',
      '    zoom: function (factor) {',
      '      if (!documentState) return;',
      '      const view = documentState.viewport; const scale = Math.max(0.15, Math.min(4, view.scale * factor));',
      '      const centerX = board.clientWidth / 2; const centerY = board.clientHeight / 2;',
      '      view.x = centerX - (centerX - view.x) * scale / view.scale;',
      '      view.y = centerY - (centerY - view.y) * scale / view.scale;',
      '      view.scale = scale; markDirty(); render();',
      '    },',
      '    error: setError',
      '  });',
      '  workspace.sync();',
      '  void boot().catch',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  void boot().catch',
    [
      '  function createModelFlow(source) {',
      '    if (host.readOnly || !source || source.type !== "image" || !source.assetPath || source.mirror || localCanvasBusy() || modelUi.isBusy || generationUi.hasInputDraft()) { setError("请先完成当前编辑并选择已有图片。"); return; }',
      '    if (documentState.nodes.length >= 400) { setError("画布卡片已达到容量限制。"); return; }',
      '    remember(); const views = appendCanvasModelNode(documentState, "model-views", source.id);',
      '    selected.clear(); selected.add(views.id); markDirty();',
      '    void modelUi.execute(views.id, "start").catch(function (error) { setError(error.message); render(); });',
      '  }',
      '  function ensureModelOutput(viewsId) {',
      '    const existing = documentState.nodes.find(function (node) { return node.type === "model" && documentState.edges.some(function (edge) { return edge.kind === "views-model" && edge.from === viewsId && edge.to === node.id; }); });',
      '    if (!existing && documentState.nodes.length >= 400) throw new Error("画布卡片已达到容量限制。");',
      '    if (!existing) remember();',
      '    const model = existing || appendCanvasModelNode(documentState, "model", viewsId);',
      '    selected.clear(); selected.add(model.id); if (!existing) markDirty(); return model.id;',
      '  }',
      '  modelUi = createCanvasModelUi({ deliver: deliverExport, current: function () { return documentState; }, store: store, save: flush, render: render, error: setError, remember: remember, changed: markDirty, createModel: canvasWeb ? ensureModelOutput : undefined,',
      '    blocked: function () { return canvasOpening || generationUi.isBusy || sequenceUi.isBusy || templateWorkflow.isBusy || groupQueue.isBusy || pendingAssetImports || Boolean(imageEditing && imageEditing.isBusy); },',
      '    sourceBlocked: function (id) { return generationUi.isNodeBusy(id) || generationUi.hasUnsettledResult(id) || generationUi.hasInputDraft() || sequenceUi.hasUnsavedFrames; } });',
      '  async function importProjectAsset(input, at) {',
      '      const current = documentState;',
      '      if (!current || (!input.targetId && current.nodes.length >= 400)) throw new Error("画布未就绪或卡片已达到容量限制。");',
      '      // Nothing has changed yet, so host rejections and decode failures mean "not executed".',
      '      const rejected = function (error) { if (error && !error.code) error.code = "INVALID_ARGS"; throw error; };',
      '      let versions = input.kind !== "audio" && store.mediaVersions && typeof input.assetPath === "string" ? await store.mediaVersions([input.assetPath]).catch(rejected) : undefined;',
      '      const node = await (input.kind === "audio" ? prepareProjectAudio(current.id, input) : prepareCanvasImportedNode(current.id, input, store.mediaUrl)).catch(rejected);',
      '      if (input.kind === "audio" && store.mediaVersions) versions = await store.mediaVersions([node.assetPath]).catch(rejected);',
      '      if (versions && versions[node.assetPath]) node.assetVersion = { path: node.assetPath, version: versions[node.assetPath] };',
      '      if (documentState !== current) throw new Error("画布已切换，素材没有添加到其它画布。");',
      '      if (input.targetId !== undefined) {',
      '        const target = current.nodes.find(function (item) { return item.id === input.targetId; });',
      '        if (!target) throw new Error("原卡片已不存在，素材没有替换。");',
      '        if (node.type === "audio") { await fillCanvasDropSlot(current, target, node.assetPath, "audio", node.title, node, versions); markDirty(); return; }',
      '        const patch = importedCanvasMediaPatch(current, target, node);',
      '        remember(); Object.assign(target, patch); selected.clear(); selected.add(target.id); markDirty(); return;',
      '      }',
      '      const point = at || nextPlacement(node.type); node.x = point.x; node.y = point.y;',
      '      if (node.type === "image") await loadMedia(node.assetPath);',
      '      remember(); current.nodes.push(node); selected.clear(); selected.add(node.id); markDirty();',
      '      canvasLogs.add((input.kind === "audio" ? "导入音频：" : input.kind === "video" ? "导入视频：" : "导入图片：") + node.title + " · " + node.assetPath, "info", current.id);',
      '  }',
      '  function nodeBlocked(id) {',
      '    return generationUi.isNodeBusy(id) || generationUi.hasUnsettledResult(id) || Boolean(generationUi.queueBlockReason(id)) || sequenceUi.hasDraft(id) || templateWorkflow.locked(id);',
      '  }',
      '  const automation = createCanvasAutomationUi({',
      '    capabilities: store.capabilities, platform: store.platform,',
      '    checkRecognition: function (node) { return uiRecognitionUi.checkRecognition(node); },',
      '    ensureRecognitionNote: function (node) { uiRecognitionUi.ensureNote(node); },',
      '    recognizeUi: function (node, recover, attemptId) { return uiRecognitionUi.runRecognition(node, true, recover, attemptId); },',
      '    current: function () { return documentState; },',
      '    blocked: function (allowUnsaved) {',
      '      if (pendingExports || (resourceExport && resourceExport.isBusy)) return "资源正在导出，请等待完成。";',
      '      if (canvasOpening) return "画布正在加载，请稍后重新 inspect。";',
      '      const peer = peerBlock(); if (peer) return peer;',
      '      if (modelUi.isBusy) return "模型请求等待中，可停止本地等待后查询原任务。";',
      '      if (!allowUnsaved && (dirty() || pendingSave)) return "画布有未保存修改，请等待保存完成后重试。";',
      '      if (generationUi.hasInputDraft()) return "存在尚未提交的人工生成参数草稿；请先手动完成生成，或刷新页面明确放弃草稿。关闭面板不会丢弃草稿。";',
      '      if (drag || pendingAssetImports || pendingImageImport || pendingVideoImport || document.querySelector("dialog[open]") || selectionAction || sequenceUi.hasUnsavedFrames) return "请先完成或关闭正在编辑的面板、草稿和导入操作。";',
      '      if (generationUi.isBusy || sequenceUi.isBusy || templateWorkflow.isBusy || groupQueue.isBusy || (imageEditing && imageEditing.isBusy) || (videoHistory && videoHistory.isBusy)) return "当前画布任务执行中，请等待完成。";',
      '    },',
      '    nodeStatus: function (id) { const run = sequenceUi.view(id).run; const saved = documentState.nodes.find(function (node) { return node.id === id; })?.frameSetInfo; return { imageSizing: generationUi.imageSizing(id), imageAssets: imageAssetsUi.reviewState(id), model: modelUi.state(id), workflow: templateWorkflow.status(id), generation: generationUi.nodeState(id), sequence: run && { status: run.status, stage: run.stage, error: run.error, frameCount: run.status === "complete" && saved ? saved.frameCount : run.frames.length }, canStop: generationUi.canStopWaiting(id) || modelUi.canStop(id) }; },',
      '    nodeBlocked: nodeBlocked,',
      '    remember: remember, changed: markDirty, render: render, save: flush,',
      '    beginDocumentCommand: beginDocumentCommand,',
      '    select: function (ids) { selected.clear(); ids.forEach(function (id) { selected.add(id); }); }, selected: function () { return Array.from(selected); },',
      '    open: openDocument,',
      '    create: async function (title) { const created = await store.create(title, "empty"); const option = document.createElement("option"); option.value = created.id; option.textContent = created.title; select.append(option); await openDocument(created.id); },',
      '    add: function (type) { if (type === "image") createBlankImageSlot(); else add(type, nextPlacement(type)); },',
      '    placeMark: function (shape) {',
      '      const width = shape === "arrow" ? 180 : 140;',
      '      const height = shape === "arrow" ? 80 : 100;',
      '      const view = documentState.viewport;',
      '      return { x: (board.clientWidth / 2 - view.x) / view.scale - width / 2, y: (board.clientHeight / 2 - view.y) / view.scale - height / 2, width: width, height: height };',
      '    },',
      '    addDerived: function (type, sourceId) {',
      '      let id;',
      '      if (type === "model" || type === "model-views") { remember(); id = appendCanvasModelNode(documentState, type, sourceId).id; }',
      '      else if (type === "sequence") id = sequenceUi.createFromVideo(sourceId, false);',
      '      else {',
      '        const decision = templateWorkflow.resolveTarget(sourceId, "animation");',
      '        if (decision && decision.kind === "blocked") throw new Error(decision.message);',
      '        remember();',
      '        const created = appendAnimation(documentState, sourceId, crypto.randomUUID(), crypto.randomUUID(), decision && decision.kind === "reuse" ? decision.nodeId : undefined);',
      '        id = created && created.id;',
      '      }',
      '      if (!id) throw new Error(error.textContent || "来源尚未就绪，未创建派生卡片。");',
      '      selected.clear(); selected.add(id); markDirty();',
      '    },',
      '    importAsset: importProjectAsset,',
      '    exportAsset: async function (command, node) {',
      '      await refreshSources(node);',
      '      if (node.type !== "model" && canvasNeedsProcessing(documentState, node)) throw new Error("来源或参数已变化，请先完成处理再导出。");',
      '      const saved = structuredClone(node); let exported;',
      '      const download = saved.type === "model" ? function (node, format, media, progress, identity, loop, sink) { if (format !== "model") throw new Error("模型导出格式必须为 model。"); return modelUi.download(node.id, sink); } : downloadCanvasResource;',
      '      await download(saved, command.input.format, store.mediaUrl, undefined, canvasExportIdentity(documentState, saved), command.input.loop !== false, async function (blob, filename) {',
      '        const delivery = await host.deliverAutomationExport(command, blob, filename);',
      '        exported = { ...(delivery && typeof delivery.path === "string" ? { path: delivery.path } : {}), filename: filename, size: blob.size, format: command.input.format, frameCount: saved.frameSetInfo && saved.frameSetInfo.frameCount, width: saved.frameSetInfo && saved.frameSetInfo.width, height: saved.frameSetInfo && saved.frameSetInfo.height };',
      '      }, documentState);',
      '      const nextStep = isGameUiResource(documentState, saved) ? host.gameUiNextStep(command.canvasId) : undefined;',
      '      return { export: exported, canvasId: documentState.id, nodeId: node.id, revision: documentState.revision, ...(nextStep ? { nextStep: nextStep } : {}) };',
      '    },',
      '    addTemplate: templateUi.addById, deleteSelected: deleteSelected, duplicate: duplicateSelected, group: createSection, connect: connect,',
      '    resetDraft: function (id) { generationUi.resetDraft(id); sequenceUi.discardEdit(id); }, stop: function (id) { if (modelUi.canStop(id)) modelUi.stop(id); else generationUi.stopWaiting(id); }, canStop: function (id) { return modelUi.canStop(id) || generationUi.canStopWaiting(id); },',
      '    confirmModel: function (id, reviewId) { return modelUi.execute(id, "confirm", reviewId); },',
      '    previewModel: function (id) { return modelUi.preview(id); },',
      '    previewImageAssets: function (id, grid, cut) { return imageAssetsUi.preview(id, grid, cut); },',
      '    confirmImageAssets: function (id, reviewId) { return imageAssetsUi.confirm(id, reviewId); },',
      '    retryChangedImageOnce: function (id) { return uiRecognitionUi.runImage(id, function () { return generationUi.retryChangedImageOnce(id); }, true); },',
      '    run: async function (id) {',
      '      const modelNode = documentState.nodes.find(function (item) { return item.id === id; });',
      '      if (modelNode && modelNode.type === "model") throw new Error("请展示全部多视图并取得用户确认后使用 confirm-model，不允许直接 run 模型。");',
      '      if (modelNode && modelNode.type === "model-views") { await modelUi.execute(id, "start"); return true; }',
      '      if (templateWorkflow.isMember(id)) return templateWorkflow.runQueued(id);',
      '      const node = documentState.nodes.find(function (item) { return item.id === id; });',
      '      if (!node || generationUi.queueBlockReason(id)) throw new Error("请先处理原任务，不会重复生成。");',
      '      let ok = false;',
      '      if (node.type === "image") ok = await uiRecognitionUi.runImage(id, function () { return generationUi.runTemplateImage(id); }, true);',
      '      else if (node.type === "video" || node.type === "video-source") ok = await generationUi.runTemplateVideo(id, node.generation?.parameters?.duration || 4, true, true);',
      '      else if (node.type === "sequence") { await sequenceUi.runTemplate(id); ok = true; }',
      '      else if (node.type === "animation") ok = refreshAnimationFromSource(documentState, id);',
      '      if (ok) { invalidateCanvasDependents(documentState, id); markDirty(); render(); }',
      '      return ok;',
      '    },',
      '    query: async function (id) { const node = documentState.nodes.find(function (item) { return item.id === id; }); if (node && node.uiRecognition?.pendingId) await uiRecognitionUi.query(id); else if (node && ["model", "model-views"].includes(node.type)) await modelUi.execute(id, "query"); else await generationUi.queryNode(id, true); },',
      '    error: function () { return error.textContent; }, clearError: function () { error.textContent = ""; }, queue: groupQueue,',
      '    ui015: { isWorkflowGroup: function (id) { return ui015Workflow.isWorkflowGroup(id); }, advance: function (id, input) { return ui015Workflow.advance(id, input || {}); }, inspect: function (id) { const view = ui015Workflow.inspect(id); return view && { stage: view.stage, message: view.message }; }, active: function (id) { return ui015Workflow.isActive(id); }, stop: function (id) { ui015Workflow.stop(id); }, outcome: function (id) { return ui015Workflow.outcome(id); } },',
      '    busyChanged: function (busy) { canvasAutomationBusy = busy; publishDirty(); }',
      '  });',
      '  document.getElementById("refresh-media").addEventListener("click", function () { const reason = hostEditBlocked(); if (reason) { setError(reason); return; } pendingExports++; publishDirty(); void refreshSources().then(function () { const unknown = documentState.nodes.some(function (node) { return node.assetPath && !node.assetVersion; }); setError(unknown ? "素材已刷新；旧结果未记录内容版本，来源待核实，不会自动重新生成。" : "素材已刷新，来源变化的结果需要重新处理。", "info"); }).catch(function (caught) { setError(caught.message); }).finally(function () { pendingExports--; publishDirty(); }); });',
      '  let canvasPeers = { canvasId: "", revision: 0, busyPeers: 0 };',
      '  let peerReason = "";',
      '  const peerBanner = document.createElement("div");',
      '  peerBanner.id = "peer-block"; peerBanner.hidden = true; peerBanner.setAttribute("role", "alert");',
      '  board.append(peerBanner);',
      '  function localCanvasBusy() { return Boolean((groupQueue && groupQueue.isBusy) || (ui015Workflow && ui015Workflow.active) || (templateWorkflow && templateWorkflow.isBusy) || (generationUi && generationUi.isBusy) || (uiRecognitionUi && uiRecognitionUi.isBusy) || (imageAssetsUi && imageAssetsUi.isBusy)); }',
      '  /** Another page on this canvas saved newer content or is executing: this page must not save or run. */',
      '  function peerBlock() {',
      '    if (!documentState || canvasPeers.canvasId !== documentState.id) return "";',
      '    if (canvasPeers.revision > documentState.revision) return "此画布已在另一个页面保存了更新内容，本页显示的是旧版本，不会保存也不能执行。请刷新本页查看最新状态，或关闭本页。";',
      '    if (canvasPeers.busyPeers && !localCanvasBusy()) return "此画布正在另一个页面执行任务。本页只读，进度以执行中的页面为准；该页面完成后请刷新本页。";',
      '    return "";',
      '  }',
      '  function updatePeerBlock() {',
      '    const reason = peerBlock();',
      '    if (reason === peerReason) return;',
      '    peerReason = reason;',
      '    peerBanner.replaceChildren();',
      '    peerBanner.hidden = !reason;',
      '    board.toggleAttribute("data-peer-blocked", Boolean(reason));',
      '    if (reason) { const text = document.createElement("span"); text.textContent = reason; const reload = document.createElement("button"); reload.type = "button"; reload.textContent = "刷新本页"; reload.addEventListener("click", function () { location.reload(); }); peerBanner.append(text, reload); canvasLogs.add(reason, "warning"); }',
      '    if (groupQueueUi) groupQueueUi.refresh();',
      '  }',
      '  host.connectAutomation({ current: function () { return documentState; }, execute: automation.execute, error: setError, busy: localCanvasBusy, peers: function (info) { canvasPeers = info; updatePeerBlock(); } });',
      '  const editorHandle = {',
      '    current: function () { return documentState ? structuredClone(documentState) : null; },',
      '    draft: function () { return dirty() ? { document: structuredClone(documentState), savedLayout: savedKey } : null; },',
      '    save: flush,',
      '    prepareLeave: async function () {',
      '      const reason = hostEditBlocked(); if (reason) { setError(reason); return false; }',
      '      const leaving = documentState; const leavingOpening = opening;',
      '      if (!(await leaveCurrent())) return false;',
      '      const blocked = hostEditBlocked(); if (blocked) { setError(blocked); return false; }',
      '      if (documentState !== leaving || opening !== leavingOpening || dirty()) { setError("画布在保存期间发生变化，请确认当前编辑后再离开。"); return false; }',
      '      return true;',
      '    },',
      '    execute: automation.execute,',
      '    importProjectAsset: async function (input) {',
      '      if (host.readOnly) throw new Error("当前画布为只读。");',
      '      const reason = hostEditBlocked(); if (reason) throw new Error(reason);',
      '      pendingAssetImports++; publishDirty();',
      '      try { await importProjectAsset(input); render(); } finally { finishAssetImport(); }',
      '      if (!(await flush())) throw new Error("素材已添加，但画布保存失败，请手动保存。");',
      '    }',
      '  };',
      '  function hostEditBlocked() {',
      '    if (pendingExports || (resourceExport && resourceExport.isBusy)) return "请等待资源导出完成。";',
      '    if (!documentState || canvasOpening) return "画布正在加载，请稍后再试。";',
      '    if (canvasAutomationBusy || pendingAssetImports || pendingImageImport || pendingVideoImport || drag || (wireUi && wireUi.isBusy) || document.querySelector("dialog[open]") || selectionAction || generationUi.hasInputDraft() || sequenceUi.hasUnsavedFrames) return "请先完成或关闭当前编辑、草稿和导入操作。";',
      '    if (generationUi.isBusy || sequenceUi.isBusy || modelUi.isBusy || imageAssetsUi.isBusy || uiRecognitionUi.isBusy || templateWorkflow.isBusy || groupQueue.isBusy || (imageEditing && imageEditing.isBusy) || (videoHistory && videoHistory.isBusy)) return "当前画布任务执行中，请等待完成。";',
      '  }',
      '  void boot().catch',
    ].join(String.fromCharCode(10))
  );
  page = replaceCanvasPageText(
    page,
    'const sequenceRunning = Boolean(',
    'const sequenceRunning = Boolean(pendingExports > 0 || (resourceExport && resourceExport.isBusy) || canvasAutomationBusy || (imageAssetsUi && imageAssetsUi.isBusy) || (modelUi && modelUi.isBusy) || '
  );
  page = replaceCanvasPageText(
    page,
    '    media[assetPath] = mediaUrl(assetPath);',
    '    if (store.mediaVersions) { const current = documentState; const matching = current ? current.nodes.filter(function (node) { return node.assetPath === assetPath; }) : []; if (current) { try { await refreshCanvasMedia(current, store, matching); } catch (caught) { setError(caught.message); } } } media[assetPath] = mediaUrl(assetPath);'
  );
  page = replaceCanvasPageText(
    page,
    '  async function openDocument(id) {',
    [
      '  async function openDocument(id) { canvasOpening++; try { await loadCanvasDocument(id); } finally { canvasOpening--; } }',
      '  async function loadCanvasDocument(id) {',
    ].join(String.fromCharCode(10))
  );
  page = replaceCanvasPageText(
    page,
    '</style>',
    CANVAS_MODEL_STYLES + IMAGE_ASSETS_STYLES + '</style>'
  );
  page = replaceCanvasPageText(
    page,
    '    canvasLogs.setContext(documentState.id);',
    '    if (modelUi) modelUi.sync();\n    canvasLogs.setContext(documentState.id);'
  );
  page = replaceCanvasPageText(
    page,
    '      renderCanvasCardStatus(card, overlayState,',
    '      if (!["model", "model-views"].includes(node.type)) renderCanvasCardStatus(card, overlayState,'
  );
  page = replaceCanvasPageText(
    page,
    '  function protectTemplateSelection(targets = selected) {',
    '  function protectTemplateSelection(targets = selected) {\n    if (pendingExports || (resourceExport && resourceExport.isBusy)) { setError("请等待资源导出完成。"); return true; }\n    if (imageAssetsUi && imageAssetsUi.isBusy) { setError("请等待游戏资产保存完成，再修改卡片。"); return true; }\n    if (modelUi && modelUi.isBusy) { setError("请先停止模型的本地等待，再修改卡片。"); return true; }'
  );
  page = replaceCanvasPageText(
    page,
    '  async function leaveCurrent(options) {',
    '  async function leaveCurrent(options) {\n    if (pendingExports || (resourceExport && resourceExport.isBusy)) { setError("请等待资源导出完成，再切换画布。"); return false; }\n    if (imageAssetsUi && imageAssetsUi.isBusy) { setError("请等待游戏资产保存完成，再切换画布。"); return false; }\n    if (modelUi && modelUi.isBusy) { setError("请先停止模型的本地等待，再切换画布。"); return false; }'
  );
  page = replaceCanvasPageText(
    page,
    '  function requestImageImport(nodeId) {',
    '  function requestImageImport(nodeId) {\n    if (modelUi && modelUi.isBusy) { setError("请先停止模型的本地等待，再替换角色图片。"); return; }'
  );
  page = replaceCanvasPageText(
    page,
    '    const previous = past.pop();',
    '    if (imageAssetsUi && imageAssetsUi.isBusy) { setError("请等待游戏资产保存完成，再撤销。"); return; }\n    if (modelUi && modelUi.isBusy) { setError("请先停止模型的本地等待，再撤销。"); return; }\n    const previous = past.pop();'
  );
  page = replaceCanvasPageText(
    page,
    '    const next = future.shift();',
    '    if (imageAssetsUi && imageAssetsUi.isBusy) { setError("请等待游戏资产保存完成，再重做。"); return; }\n    if (modelUi && modelUi.isBusy) { setError("请先停止模型的本地等待，再重做。"); return; }\n    const next = future.shift();'
  );
  page = replaceCanvasPageText(page, '</style>', CANVAS_WIRE_STYLES + '</style>');
  page = replaceCanvasPageText(
    page,
    '  void boot().catch',
    [
      '  wireUi = createCanvasWireUi({ board: board, current: function () { return documentState; },',
      '    panning: function () { return space || handMode(); },',
      '    blocked: function () { return canvasOpening || canvasAutomationBusy || drag || pendingAssetImports || pendingImageImport || pendingVideoImport || selectionAction || document.querySelector("dialog[open]") || generationUi.isBusy || sequenceUi.isBusy || templateWorkflow.isBusy || groupQueue.isBusy || modelUi.isBusy || imageAssetsUi.isBusy || (imageEditing && imageEditing.isBusy); },',
      '    select: function () { selected.clear(); }, remember: remember, changed: markDirty, render: render });',
      '  canvasMarks = createCanvasMarks({',
      '    board: function () { return board; },',
      '    document: function () { return documentState; },',
      '    worldPoint: worldPoint,',
      '    navigation: function () { return space || handMode(); },',
      '    blocked: function () { return Boolean(canvasOpening || canvasAutomationBusy || drag || document.querySelector("dialog[open]")); },',
      '    remember: remember,',
      '    changed: function () { markDirty(); },',
      '    render: render,',
      '    select: function (id) { selected.clear(); selected.add(id); selectionAction = ""; },',
      '    place: function (shape) {',
      '      if (!documentState) { setError("请先打开画布。"); return; }',
      '      if (documentState.nodes.length >= 400) { setError("画布卡片已达到容量限制。"); return; }',
      '      var arrow = shape === "arrow";',
      '      var placed = workspace.placeMark(shape);',
      '      if (!placed) return;',
      '      remember();',
      '      var node = { id: crypto.randomUUID(), type: "mark", x: placed.x, y: placed.y, width: placed.width, height: placed.height, title: arrow ? "箭头" : "标注框", mark: { shape: arrow ? "arrow" : "ellipse", color: "#ff4d4f", stroke: 4 } };',
      '      if (arrow) { node.mark.point = "se"; node.mark.from = { x: placed.width * .1, y: placed.height / 2 }; node.mark.to = { x: placed.width * .9, y: placed.height / 2 }; }',
      '      documentState.nodes.push(node);',
      '      selected.clear(); selected.add(node.id); selectionAction = "";',
      '      setError(""); markDirty(); render();',
      '    },',
      '    beginPan: function (event) {',
      '      if (!documentState || drag) return;',
      "      drag = { kind: 'pan', x: event.clientX, y: event.clientY, ox: documentState.viewport.x, oy: documentState.viewport.y };",
      '      if (board.setPointerCapture) board.setPointerCapture(event.pointerId);',
      '    },',
      '  });',
      '  void boot().catch',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  function render() {',
    '  var wireUi;\n  function render() {'
  );
  page = replaceCanvasPageText(
    page,
    '    if (layout(documentState) === savedKey)',
    '    if (wireUi) wireUi.sync();\n    syncCanvasFlowEffects(board);\n    rememberCanvasStructure();\n    if (layout(documentState) === savedKey)'
  );
  page = replaceCanvasPageText(
    page,
    'const sequenceRunning = Boolean(',
    'const sequenceRunning = Boolean((wireUi && wireUi.isBusy) || '
  );
  page = replaceCanvasPageText(
    page,
    '      if (drag || pendingAssetImports',
    '      if ((wireUi && wireUi.isBusy) || drag || pendingAssetImports'
  );
  page = replaceCanvasPageText(
    page,
    '  async function leaveCurrent(options) {',
    '  async function leaveCurrent(options) { if (wireUi && wireUi.isBusy) return false;'
  );
  page = replaceCanvasPageText(
    page,
    '  let sequenceUi = null;',
    '  let ui015Workflow = null; let uiRecognitionUi = null; let sequenceUi = null;'
  );
  page = replaceCanvasPageText(
    page,
    '  groupQueue = createCanvasGroupQueue({',
    [
      '  uiRecognitionUi = createUiRecognitionUi({ current: function () { return documentState; }, store: store, save: flush, remember: remember, changed: markDirty, render: render, error: setError, loadMedia: loadMedia,',
      '    blocked: function () { return Boolean(groupQueue && groupQueue.isBusy) || generationUi.isBusy || sequenceUi.isBusy || pendingAssetImports > 0; },',
      '    autoRunning: function (node) { return Boolean(ui015Workflow && node.sectionId && ui015Workflow.isActive(node.sectionId)); },',
      '    focus: function (id) { const node = documentState.nodes.find(function (item) { return item.id === id; }); if (!node) return; const view = documentState.viewport; view.x = board.clientWidth / 2 - (node.x + node.width / 2) * view.scale; view.y = board.clientHeight / 2 - (node.y + node.height / 2) * view.scale; selected.clear(); selected.add(id); selectionAction = ""; markDirty(); render(); },',
      '    openCanvas: async function (id) { const saved = await store.load(id); const option = document.createElement("option"); option.value = id; option.textContent = saved.title; select.append(option); await openDocument(id); },',
      '  });',
      '  ui015Workflow = createUi015Workflow({ current: function () { return documentState; }, store: store,',
      '    needs: function (id) { return templateWorkflow.status(id) === "pending"; }, problem: function (id) { return generationUi.queueBlockReason(id); },',
      '    runImage: function (id, shouldContinue) { return uiRecognitionUi.runImage(id, function () { return generationUi.runTemplateImage(id); }, true, true, shouldContinue); },',
      '    recognize: function (id, recover) { const node = documentState.nodes.find(function (item) { return item.id === id; }); return node ? uiRecognitionUi.runRecognition(node, true, recover) : Promise.resolve(false); },',
      '    recoverImage: function (id, force) { return generationUi.recoverForRetry(id, force); },',
      '    recoverRecognition: function (id, force) { return uiRecognitionUi.recoverForRetry(id, force); },',
      '    chooseDesign: requestImageImport, sync: syncUiBboxWorkflow,',
      '    queue: { start: function (id, confirmed) { return groupQueue.start(id, confirmed); }, spendRetry: function (id, nodeId) { return groupQueue.spendRetry(id, nodeId); }, view: function (id) { return groupQueue.view(id); }, remaining: function (id) { return groupQueue.remaining(id); } },',
      '    focus: function (id) { const node = documentState && documentState.nodes.find(function (item) { return item.id === id; }); if (!node) return; const view = documentState.viewport; view.x = board.clientWidth / 2 - (node.x + node.width / 2) * view.scale; view.y = board.clientHeight / 2 - (node.y + (node.height || 200) / 2) * view.scale; selected.clear(); selected.add(id); selectionAction = ""; render(); },',
      '    log: function (message, level) { canvasLogs.add(message, level || "info"); }, failure: function () { return error.textContent; },',
      '    remember: remember, save: flush, changed: markDirty, render: render, error: setError, blocked: peerBlock',
      '  });',
      '  groupQueue = createCanvasGroupQueue({',
    ].join(String.fromCharCode(10))
  );
  page = replaceCanvasPageText(
    page,
    '      world.append(card);',
    '      if (uiRecognitionUi) uiRecognitionUi.render(card, node);' +
      String.fromCharCode(10) +
      '      world.append(card);'
  );
  page = replaceCanvasPageText(
    page,
    'const sequenceRunning = Boolean(',
    'const sequenceRunning = Boolean((uiRecognitionUi && uiRecognitionUi.isBusy) || '
  );
  page = replaceCanvasPageText(
    page,
    '    busy: function () { return templateWorkflow.isBusy',
    '    busy: function () { return (uiRecognitionUi && uiRecognitionUi.isBusy) || templateWorkflow.isBusy'
  );
  page = replaceCanvasPageText(
    page,
    '  async function leaveCurrent(options) {',
    '  async function leaveCurrent(options) { if (uiRecognitionUi && uiRecognitionUi.isBusy) { setError("识图仍在执行，请等待结果保存后再切换画布。"); return false; }'
  );
  page = applyImageSlotPatches(page);
  page = replaceCanvasPageText(page, '<script>', '<script>' + (integration.themeScript || ''));
  page = replaceCanvasPageText(
    page,
    '      if (generationUi.isBusy || sequenceUi.isBusy || templateWorkflow.isBusy || groupQueue.isBusy',
    '      if ((uiRecognitionUi && uiRecognitionUi.isBusy) || generationUi.isBusy || sequenceUi.isBusy || templateWorkflow.isBusy || groupQueue.isBusy'
  );
  page = replaceCanvasPageText(
    page,
    '    referencesBlocked: function () { return canvasAutomationBusy ||',
    '    referencesBlocked: function () { return (uiRecognitionUi && uiRecognitionUi.isBusy) || canvasAutomationBusy ||'
  );
  page = replaceCanvasPageText(page, '</style>', CANVAS_THEME_STYLES + '</style>');
  page = replaceCanvasPageText(page, '</style>', CANVAS_WEB_STYLES + '</style>');
  page = replaceCanvasPageText(
    page,
    '  const host = createCanvasHost();',
    "  const host = createCanvasHost();\n  const canvasWeb = host.appearance === 'web';\n  const canvasWheelInput = createCanvasWheelInput();\n  if (canvasWeb) document.documentElement.classList.add('canvas-appearance-web');"
  );
  // Web draws image references as side-to-side curves without arrowheads.
  page = replaceCanvasPageText(
    page,
    "      path.setAttribute('marker-end', 'url(#canvas-wire-arrow)');",
    "      if (canvasWeb && edge.kind === 'image-variant') path.setAttribute('d', canvasWebWire(from, to, view).d); else path.setAttribute('marker-end', 'url(#canvas-wire-arrow)');"
  );
  // Web opens the composer for AI slots (empty or generated); plain imported images only get the menu.
  page = replaceCanvasPageText(
    page,
    '      const panelOpen = restricted ? adjusting : emptyImage || Boolean(selectionAction);',
    '      const panelOpen = restricted ? adjusting : emptyImage || Boolean(selectionAction) || (canvasWeb && canvasWebSlot(node));'
  );
  // Bug fix (all appearances): drags re-render per pointermove, which rebuilt the open composer and reset its selects.
  page = replaceCanvasPageText(
    page,
    '    function renderSelectionToolbar() {\n      selectionToolbar.replaceChildren();',
    "    function renderSelectionToolbar() {\n      const openComposer = selectionToolbar.querySelector(':scope > .selection-panel');\n      const composerFocus = openComposer && openComposer.contains(document.activeElement) ? document.activeElement : null;\n      const previousComposer = composerHold || composerFocus || (drag && drag.moved && ['move', 'resize', 'pan'].includes(drag.kind)) ? openComposer : null;\n      if (composerFocus) Array.from(selectionToolbar.childNodes).forEach(function (child) { if (child !== openComposer) child.remove(); });\n      else selectionToolbar.replaceChildren();"
  );
  // Pressing the already-selected card starts a drag; its selection render must not rebuild the composer either.
  page = replaceCanvasPageText(
    page,
    '        selectNode(node.id, event.shiftKey || event.metaKey || event.ctrlKey);\n        startDrag(event, node.id);',
    '        composerHold = !(event.shiftKey || event.metaKey || event.ctrlKey) && selected.size === 1 && selected.has(node.id);\n        try { selectNode(node.id, event.shiftKey || event.metaKey || event.ctrlKey); } finally { composerHold = false; }\n        startDrag(event, node.id);'
  );
  page = replaceCanvasPageText(
    page,
    '  let drag = null;',
    [
      '  let drag = null;',
      '  let composerHold = false;',
      // A rebuild mid-IME drops the uncommitted text into the field, so wait for compositionend.
      '  let composerComposing = false;',
      '  let composerRenderPending = false;',
      "  document.addEventListener('compositionstart', function (event) { if (selectionToolbar.contains(event.target)) composerComposing = true; }, true);",
      "  document.addEventListener('compositionend', function () { if (!composerComposing) return; composerComposing = false; if (!composerRenderPending) return; composerRenderPending = false; setTimeout(render, 0); }, true);",
      '  function restoreComposerFocus(panel, previous) {',
      "    if (!previous.matches || !previous.matches('textarea, input, .generation-asset-constraints, .generation-asset-switch, .generation-asset-reset') || !previous.classList.length) return;",
      '    const selector = previous.tagName.toLowerCase() + "." + previous.classList[0];',
      "    const assetPopover = previous.closest('.generation-asset-popover');",
      '    const start = previous.selectionStart;',
      '    const end = previous.selectionEnd;',
      // After the frame: the web mention wrapper moves new prompt fields in a MutationObserver.
      '    requestAnimationFrame(function () {',
      '      if (!panel.isConnected || (document.activeElement && document.activeElement !== document.body)) return;',
      "      const next = panel.querySelector(selector) || (assetPopover && panel.querySelector('.generation-asset-constraints'));",
      '      if (!next || next.disabled) return;',
      '      next.focus({ preventScroll: true });',
      "      if (typeof start === 'number' && typeof end === 'number') { try { next.setSelectionRange(Math.min(start, next.value.length), Math.min(end, next.value.length)); } catch (error) { void error; } }",
      '    });',
      '  }',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    "      if (panelOpen) { const panel = document.createElement('div');",
    "      const composerExtras = function (target) { return [selectionAction, remoteState && remoteState.status, generationUi.isNodeBusy(target.id), restricted, adjusting, generationUi.composerViewKey(), generationUi.composerSourceKey(target.id)]; };\n      const composerKey = panelOpen ? canvasComposerKey(documentState, node, composerExtras(node)) : '';\n      const draftModel = previousComposer && previousComposer.querySelector('[data-draft-model]');\n      const sameComposer = previousComposer && previousComposer.dataset.composerKey === composerKey && (!draftModel || draftModel.dataset.draftModel === (node.generationDraft?.parameters?.model || ''));\n      if (panelOpen && previousComposer && (sameComposer || (composerFocus && composerComposing))) { if (!sameComposer) composerRenderPending = true; if (previousComposer.parentNode !== selectionToolbar) selectionToolbar.append(previousComposer); positionSelectionToolbar(); return; }\n      if (composerFocus) openComposer.remove();\n      if (panelOpen) { const panel = document.createElement('div'); panel.dataset.composerKey = composerKey; function updateComposerKey(event) { if (!event.target || !event.target.matches || !event.target.matches('select.generation-mode, textarea.generation-prompt') || !documentState) return; const live = documentState.nodes.find(function (item) { return item.id === node.id; }); if (live) panel.dataset.composerKey = canvasComposerKey(documentState, live, composerExtras(live)); } panel.addEventListener('change', updateComposerKey); panel.addEventListener('input', updateComposerKey);"
  );
  page = replaceCanvasPageText(
    page,
    'workflowEdit); selectionToolbar.append(panel); }',
    'workflowEdit); selectionToolbar.append(panel); if (composerFocus) restoreComposerFocus(panel, composerFocus); }'
  );
  page = replaceCanvasPageText(
    page,
    '    renderSelectionToolbar();\n    wires.setAttribute',
    '    if (canvasWeb) decorateCanvasWebCards({ world: world, doc: documentState, selected: selected, upload: requestImageImport, busy: function (id) { return Boolean(generationUi && (generationUi.isNodeBusy(id) || generationUi.hasUnsettledResult(id))); } });\n    renderSelectionToolbar();\n    wires.setAttribute'
  );
  page = replaceCanvasPageText(
    page,
    '    select: function () { selected.clear(); }, remember: remember, changed: markDirty, render: render, remove:',
    '    web: canvasWeb, select: function () { selected.clear(); }, remember: remember, changed: markDirty, render: render, remove:'
  );
  page = replaceCanvasPageText(
    page,
    '  canvasMarks = createCanvasMarks({',
    '  var webChrome = canvasWeb ? createCanvasWebChrome({ board: board, current: function () { return documentState; } }) : null;\n  canvasMarks = createCanvasMarks({'
  );
  page = replaceCanvasPageText(
    page,
    "    } else if (drag.kind === 'wire') {\n      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3) drag.moved = true;",
    "    } else if (drag.kind === 'wire') {\n      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3) drag.moved = true;\n      if (webChrome && drag.moved) webChrome.preview(drag, event);"
  );
  page = replaceCanvasPageText(
    page,
    "      setStatus(ack.pending ? '未保存' : '已保存');",
    "      saveFailed = false; setStatus(ack.pending ? '未保存' : '已保存');"
  );
  page = replaceCanvasPageText(
    page,
    "      setError(caught.message || '保存失败');",
    "      saveFailed = true; setError(caught.message || '保存失败');"
  );
  page = replaceCanvasPageText(
    page,
    '      world.append(card);',
    '      if (templateWorkflow) renderCanvasWorkTiming(card, node, templateWorkflow.workDuration(node.id));\n      world.append(card);'
  );
  page = replaceCanvasPageText(
    page,
    '  setInterval(function () { groupQueueUi.tick(); }, 1000);',
    '  setInterval(function () { groupQueueUi.tick(); world.querySelectorAll("[data-work-time]").forEach(function (time) { const duration = templateWorkflow.workDuration(time.dataset.workTime); if (duration !== undefined) time.textContent = "耗时 " + formatCanvasWorkDuration(duration); }); }, 1000);'
  );
  page = replaceCanvasPageText(
    page,
    '</style>',
    '.canvas-work-time { position:absolute; right:8px; bottom:8px; padding:2px 6px; border-radius:4px; background:var(--canvas-panel, #24221e); color:var(--canvas-text, #d5c8ad); font-size:12px; font-variant-numeric:tabular-nums; pointer-events:none; }\n.canvas-card-header > .canvas-work-time { position:static; flex:none; padding:1px 6px; font-size:11px; line-height:16px; white-space:nowrap; }\n</style>'
  );
  page = replaceCanvasPageText(
    page,
    'void boot().catch(function (caught) { setError(caught.message); });',
    [
      '  function openRequestedTemplates(rawCategory, rawQuery) {',
      '    if (!canvasFeatureEnabled(host, "templates")) return;',
      '    const q = typeof rawQuery === "string" ? rawQuery.trim() : "";',
      '    const cat = typeof rawCategory === "string" && templateCategories.indexOf(rawCategory.trim()) >= 0 ? rawCategory.trim() : "";',
      '    if (!q && !cat) return;',
      '    void templateUi.library(1, q, cat || "全部");',
      '  }',
      '  window.addEventListener("message", function (event) {',
      '    if (event.origin !== location.origin || !event.data || event.data.type !== "maker:open-templates") return;',
      '    openRequestedTemplates(event.data.category, event.data.q);',
      '  });',
      '  void boot().then(function () {',
      '    if (host.onReady && documentState) host.onReady(editorHandle);',
      '    const initialParams = new URLSearchParams(location.search);',
      '    openRequestedTemplates(initialParams.get("category"), initialParams.get("template_q"));',
      '    checkUnloadSaveAfterBoot();',
      '  }).catch(function (caught) { const message = caught.message || "画布初始化失败"; setError(message); if (host.loadFailed) host.loadFailed(message); });',
    ].join('\n')
  );
  page = applyWebInteractionPatches(page);
  page = applyWebMediaPatches(page);
  page = applyMediaReusePatches(page);
  page = applyWebCardUxPatches(page);
  page = applySlotMediaPatches(page);
  page = applySpriteGenPatches(page);
  page = applyMissingMediaPatches(page);
  page = applyCardMenuPatches(page);
  page = applyMediaDropPatches(page);
  page = applyWebEditPatches(page);
  for (const [method, next, label, canvasId] of [
    ['importImageFile', 'file.addEventListener', '图片', 'request.canvasId'],
    ['importVideoFile', 'videoFile.addEventListener', '视频', 'canvasId'],
  ]) {
    const start = page.indexOf('  async function ' + method + '(');
    const end = page.indexOf('\n  ' + next, start);
    if (start < 0 || end < 0) throw new Error('Missing media import log anchor: ' + method);
    let body = page.slice(start, end);
    body = replaceCanvasPageText(
      body,
      '    publishDirty();',
      '    publishDirty();\n    canvasLogs.add("开始导入' +
        label +
        '：" + chosen.name, "info", ' +
        canvasId +
        ');'
    );
    body = replaceCanvasPageText(
      body,
      '      render();',
      '      render();\n      canvasLogs.add("已导入' +
        label +
        '：" + chosen.name + " · " + saved.relativePath, "info", ' +
        canvasId +
        ');'
    );
    page = page.slice(0, start) + body + page.slice(end);
  }
  page = replaceCanvasPageText(
    page,
    '    syncSprites: function () { return syncAllSprites(true); },',
    '    syncSprites: function () { return syncCanvasMirrors(); },'
  );
  page = replaceCanvasPageText(
    page,
    '  function decorateWebCards() {',
    [
      // TODO(local): Include the studio once local provides progress, delivery and chat prefill.
      // fitGroups can also resize the frame and displace neighbouring groups.
      // Keep the card hosts (and their shadow trees) attached until pointerup.
      '  function renderMovingCards() {',
      '    const nodes = new Map(documentState.nodes.map(function (node) { return [node.id, node]; }));',
      '    for (const card of world.children) {',
      '      const node = nodes.get(card.dataset.id);',
      '      if (!node) continue;',
      '      card.style.left = node.x + "px"; card.style.top = node.y + "px";',
      '      card.style.width = node.width + "px"; card.style.height = node.height + "px";',
      '    }',
      '    const view = documentState.viewport;',
      '    wires.querySelectorAll("path[data-from][data-to]").forEach(function (path) {',
      '      const from = nodes.get(path.dataset.from);',
      '      const to = (!selected.has(path.dataset.to) && resourceBundleOwner(documentState, path.dataset.to)) || nodes.get(path.dataset.to);',
      '      if (from && to) path.setAttribute("d", canvasWebWire(from, to, view).d);',
      '    });',
      '    if (wireUi) wireUi.sync();',
      '    syncCanvasFlowEffects(board);',
      '    positionSelectionToolbar();',
      '    winterLayer?.refresh();',
      '  }',
      '  var uiSplitFactory;',
      ...(canvasSupportsPlatform(CANVAS_FEATURE_PLATFORMS.uiSplit, integration.platform ?? 'web')
        ? [
            '/*__CANVAS_SPLIT_START__*/',
            readCutProgress.toString(),
            uiSplitVacancy.toString(),
            uiSplitArrivals.toString(),
            uiSplitGridRank.toString(),
            uiSplitSteps.toString(),
            updateUiSplitStepper.toString(),
            'var uiSplitStudioCss=' + JSON.stringify(uiSplitStudioCss) + ';',
            uiSplitRedoPrompt.toString(),
            createUiSplitStudio.toString(),
            createCanvasUiSplitController.toString(),
            '  uiSplitFactory = createCanvasUiSplitController;',
            '/*__CANVAS_SPLIT_END__*/',
          ]
        : []),
      '  var uiSplitController; var uiSplitTimer = 0; var canvasMirrorRefreshPending = false;',
      '  function syncCanvasMirrors() {',
      '    canvasMirrorRefreshPending = !canvasPollVisible();',
      '    if (canvasMirrorRefreshPending) return Promise.resolve();',
      '    return Promise.all([syncAllSprites(true), uiSplitSync(true)]).finally(function () { if (!canvasPollVisible()) canvasMirrorRefreshPending = true; });',
      '  }',
      '  function resumeCanvasMirrorPolls() {',
      '    if (!canvasPollVisible()) return;',
      '    if (canvasMirrorRefreshPending) { void syncCanvasMirrors(); return; }',
      '    void syncAllSprites(false); void uiSplitSync();',
      '  }',
      '  function uiSplitSectionEntries(node) {',
      '    if (!uiSplitController || !node || !node.uiSplit) return [];',
      '    var state = uiSplitController.actions(node);',
      '    if (!state) return [];',
      '    var entries = [];',
      '    entries.push(["整理与返修", "editor", function () { uiSplitController.openStudio(node); }]);',
      '    if (state.tidy) entries.push(["重新整理", "tidy", function () { void uiSplitController.tidy(node.id); }, state.tidy.disabled]);',
      '    if (state.editor) entries.push(["打开 UI 编辑器", "editor", function () { void uiSplitController.openEditor(node.id); }, state.editor.disabled]);',
      '    return entries;',
      '  }',
      '  function renderUiSplit() { if (documentState) documentState.nodes.forEach(function (node) { if (node.mirror && node.mirror.source === "ui-split" && node.assetPath) media[node.assetPath] = store.mediaUrl(node.assetPath); }); render(); }',
      '  function uiSplitMediaNeedsRead(path) { return !media[path] || missingMedia.has(path); }',
      '  function recoverUiSplitMedia(path) {',
      '    const url = store.mediaUrl(path);',
      '    if (!url || !uiSplitMediaNeedsRead(path)) return false;',
      '    missingMedia.delete(path); media[path] = url;',
      '    return true;',
      '  }',
      '  function uiSplitSync(force) { if (!uiSplitFactory || !canvasWeb || !canvasFeatureEnabled(host, "uiSplit") || host.readOnly || !store.readUiSplitProgress) return Promise.resolve(); if (!uiSplitController) uiSplitController = uiSplitFactory({ current: function () { return documentState; }, blocked: function () { return Boolean(drag || canvasOpening); }, paused: function () { return !canvasPollVisible(); }, needsMediaRead: uiSplitMediaNeedsRead, recoverMedia: recoverUiSplitMedia, store: store, host: host, save: flush, changed: markDirty, render: renderUiSplit, selectGroup: function(id){selected.clear();selected.add(id);selectionAction="";}, remember: remember, createId: function () { return crypto.randomUUID(); }, error: setError }); return (force ? uiSplitController.refresh() : uiSplitController.sync(undefined, true)).catch(function (error) { setError(error.message); }).finally(scheduleUiSplitPoll); }',
      '  function stopUiSplitPoll() { clearTimeout(uiSplitTimer); uiSplitTimer = 0; }',
      '  function scheduleUiSplitPoll() {',
      '    stopUiSplitPoll();',
      '    if (canvasPollVisible() && uiSplitController.needsPoll()) uiSplitTimer = setTimeout(uiSplitSync, 10000);',
      '  }',
      '  document.addEventListener("visibilitychange", function () { if (canvasPollVisible()) resumeCanvasMirrorPolls(); else stopUiSplitPoll(); });',
      '  window.addEventListener("online", function () { if (canvasPollVisible()) void uiSplitSync(); });',
      '  function decorateWebCards() {',
      '    if (uiSplitController) uiSplitController.decorate(world);',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  function openSpriteGen(node) {',
    [
      '  function openUiSplit(node) {',
      "    openCanvasSpriteGenDialog({ uiSplit: true, defaultName: 'ui_' + Date.now(), start: async function (input) {",
      '      if (!uiSplitController) await uiSplitSync();',
      "      if (!uiSplitController) return '当前无法开始 UI 切分。';",
      '      try { await uiSplitController.start(node.id, input.name); } finally { void uiSplitSync(); }',
      '    } });',
      '  }',
      '  function openSpriteGen(node) {',
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '      const workflowMember = templateWorkflow.isMember(node.id);',
    '      const workflowMember = templateWorkflow.isMember(node.id);'
  );
  page = replaceCanvasPageText(
    page,
    "        if (canvasWeb && canvasFeatureEnabled(host, 'spriteGen') && host.startSpriteGen && !node.mirror) { const sprite = actionButton('生成精灵', function () { openSpriteGen(node); }); canvasWebIconAction(sprite, 'sprite'); }",
    "        if (canvasWeb && canvasFeatureEnabled(host, 'spriteGen') && host.startSpriteGen && !node.mirror) { const sprite = actionButton('生成精灵', function () { openSpriteGen(node); }); canvasWebIconAction(sprite, 'sprite'); }\n        if (canvasWeb && !host.readOnly && canvasFeatureEnabled(host, 'model3d')) { const model = actionButton('3D模型生成', function () { createModelFlow(node); }, false, canvasCapabilityReason(store, 'model')); canvasWebIconAction(model, 'model'); }\n        if (canvasWeb && audioJobsUi && audioJobsUi.canGenerateFromImage(node)) canvasWebIconAction(actionButton('生成音效', function () { audioJobsUi.generateFromImage(node); }), 'audio');\n        if (canvasWeb && canvasFeatureEnabled(host, 'uiSplit') && host.startUiSplit && !host.readOnly && !node.mirror) actionButton('UI 切分', function () { openUiSplit(node); });"
  );
  page = replaceCanvasPageText(
    page,
    '    spriteStatus.clear(); spriteFiles.clear(); spriteSeen.clear(); spriteStopped.clear(); void syncAllSprites(true);',
    '    spriteStatus.clear(); spriteFiles.clear(); spriteSeen.clear(); spriteStopped.clear(); void syncAllSprites(true); setTimeout(uiSplitSync, 0);'
  );
  // Copy guards must wrap the final function, including the async mirror-copy branch.
  page = replaceCanvasPageText(
    page,
    '  function duplicateSelected() {',
    '  function duplicateSelected() {\n    if (documentState && documentState.nodes.some(function (node) { return selected.has(node.id) && ["model", "model-views"].includes(node.type); })) { setError("模型卡片依赖完整来源，请通过添加模板或另存模板创建独立流程。"); return; }'
  );
  page = replaceCanvasPageText(page, '</style>', CANVAS_FLOW_STYLES + '</style>');
  page = replaceCanvasPageText(
    page,
    '      world.append(card);',
    '      decorateCanvasFlowCard(card, node, overlayState, documentState);\n      world.append(card);'
  );
  page = replaceCanvasPageText(
    page,
    '  void boot()',
    '  document.documentElement.dataset.flowHidden = String(document.hidden);\n  document.addEventListener("visibilitychange", function () { document.documentElement.dataset.flowHidden = String(document.hidden); });\n  void boot()'
  );
  // Keep template anchors from rewriting function bodies inside injected helpers.
  page = replaceCanvasPageText(
    page,
    [
      '  function markDirty() {',
      "    setStatus('未保存');",
      '    clearTimeout(timer);',
      '    timer = setTimeout(function () { void flush(); }, 800);',
      '  }',
    ].join('\n'),
    [
      "  const canvasConflictDialog = document.createElement('dialog');",
      "  canvasConflictDialog.id = 'canvas-conflict';",
      "  canvasConflictDialog.style.cssText = 'border:0;border-radius:12px;padding:20px;max-width:420px';",
      "  const canvasConflictText = document.createElement('p');",
      "  canvasConflictText.textContent = '画布已在另一处保存。重新加载会丢掉这次未保存的修改，覆盖会丢掉另一处的保存。';",
      "  const canvasConflictReload = document.createElement('button');",
      "  canvasConflictReload.type = 'button';",
      "  canvasConflictReload.textContent = '重新加载';",
      "  const canvasConflictOverwrite = document.createElement('button');",
      "  canvasConflictOverwrite.type = 'button';",
      "  canvasConflictOverwrite.textContent = '覆盖';",
      '  canvasConflictDialog.append(canvasConflictText, canvasConflictReload, canvasConflictOverwrite);',
      "  canvasConflictDialog.addEventListener('cancel', function (event) { event.preventDefault(); });",
      "  canvasConflictReload.addEventListener('click', function () {",
      '    const id = documentState && documentState.id;',
      '    saveConflict = false;',
      '    canvasConflictDialog.close();',
      '    if (id) void openDocument(id);',
      '  });',
      "  canvasConflictOverwrite.addEventListener('click', function () {",
      '    saveConflict = false;',
      '    saveOverwrite = true;',
      '    canvasConflictDialog.close();',
      '    void flush();',
      '  });',
      '  document.body.append(canvasConflictDialog);',
      '  function showCanvasConflict() {',
      '    saveConflict = true;',
      '    canvasSaveSchedule.cancel();',
      '    canvasSaveFailed = true;',
      "    setStatus('未保存');",
      "    setError('');",
      '    if (!canvasConflictDialog.open) canvasConflictDialog.showModal();',
      '  }',
      '  function sameSavedCanvas(loaded, baseline) {',
      '    const current = layout(loaded);',
      '    if (current === baseline) return true;',
      '    if (!host.readOnly) return false;',
      '    try {',
      '      const left = JSON.parse(current);',
      '      const right = JSON.parse(baseline);',
      '      if (!left || !right || !right.viewport) return false;',
      '      left.viewport = right.viewport;',
      '      return JSON.stringify(left) === JSON.stringify(right);',
      '    } catch (caught) { return false; }',
      '  }',
      '  async function reconcileCanvasFile() {',
      '    if (!documentState || dirty() || saveConflict || hostEditBlocked() || peerReason) return;',
      '    const id = documentState.id;',
      '    const revision = documentState.revision;',
      '    const baseline = fileBaseline;',
      '    let loaded;',
      "    try { loaded = await request('/canvases/' + id); } catch (caught) { return; }",
      '    if (!documentState || documentState.id !== id || documentState.revision !== revision || fileBaseline !== baseline || dirty() || saveConflict || peerReason || hostEditBlocked()) return;',
      '    if (!loaded || (loaded.revision === revision && sameSavedCanvas(loaded, baseline))) return;',
      '    await loadCanvasDocument(id, loaded);',
      '  }',
      "  const UNLOAD_SAVE_KEY = 'maker-canvas:unload-save';",
      '  const UNLOAD_SAVE_TTL_MS = 10000;',
      '  let unloadReconcileTimer = 0;',
      '  function clearUnloadSave() {',
      '    try { if (window.sessionStorage) window.sessionStorage.removeItem(UNLOAD_SAVE_KEY); } catch (caught) {}',
      '  }',
      '  function readUnloadSave() {',
      '    try {',
      '      const raw = window.sessionStorage && window.sessionStorage.getItem(UNLOAD_SAVE_KEY);',
      '      if (!raw) return null;',
      '      const parsed = JSON.parse(raw);',
      "      if (!parsed || typeof parsed.id !== 'string' || typeof parsed.at !== 'number' || Date.now() - parsed.at > UNLOAD_SAVE_TTL_MS) {",
      '        clearUnloadSave();',
      '        return null;',
      '      }',
      '      return parsed;',
      '    } catch (caught) { return null; }',
      '  }',
      '  function pendingCanvasMoves(snapshot, current) {',
      '    if (!snapshot || !current || snapshot.id !== current.id || snapshot.revision !== current.revision) return [];',
      '    const before = new Map(snapshot.nodes.map(function (node) { return [node.id, node]; }));',
      '    const moves = [];',
      '    for (const node of current.nodes) {',
      '      const saved = before.get(node.id);',
      '      if (!saved || saved.type !== node.type || (saved.x === node.x && saved.y === node.y)) continue;',
      '      moves.push({ id: node.id, type: node.type, fromX: saved.x, fromY: saved.y, x: node.x, y: node.y });',
      '    }',
      '    return moves;',
      '  }',
      '  function restoreUnloadMoves(pending) {',
      '    if (!pending || !Array.isArray(pending.moves) || !pending.moves.length) return;',
      '    if (!documentState || documentState.id !== pending.id || documentState.revision !== pending.revision + 1) return;',
      '    if (host.readOnly || dirty() || saveConflict || peerReason || hostEditBlocked()) return;',
      '    const nodes = new Map(documentState.nodes.map(function (node) { return [node.id, node]; }));',
      '    for (const move of pending.moves) {',
      '      const node = move && nodes.get(move.id);',
      '      if (!node || node.type !== move.type || node.x !== move.fromX || node.y !== move.fromY) return;',
      '      if (!Number.isFinite(move.x) || !Number.isFinite(move.y)) return;',
      '    }',
      '    for (const move of pending.moves) {',
      '      const node = nodes.get(move.id);',
      '      node.x = move.x;',
      '      node.y = move.y;',
      '    }',
      "    setStatus('未保存');",
      "    setError('已恢复刷新前的卡片位置，请手动保存。');",
      '    render();',
      '  }',
      '  function submitUnloadChanges(snapshot, current) {',
      "    if (store.platform !== 'local' || host.readOnly || saveConflict || peerBlock()) return false;",
      '    if (!snapshot || !current || current.id !== snapshot.id || current.revision !== snapshot.revision) return false;',
      '    const baseLayout = layout(snapshot);',
      '    if (layout(current) === baseLayout) return false;',
      '    const next = structuredClone(current);',
      '    if (keptViewport) next.viewport = Object.assign({}, keptViewport);',
      '    delete next.overwrite;',
      '    next.revision = snapshot.revision + 1;',
      '    next.baseLayout = baseLayout;',
      '    void store.save(next).catch(function () {});',
      '    return true;',
      '  }',
      '  function recordUnloadSave(id, revision, moves, followUp) {',
      '    try {',
      '      if (!window.sessionStorage) return;',
      '      window.sessionStorage.setItem(UNLOAD_SAVE_KEY, JSON.stringify({ id: id, revision: Number(revision) || 0, at: Date.now(), moves: moves, followUp: followUp }));',
      '    } catch (caught) {}',
      '  }',
      '  function stopUnloadReconcile() {',
      '    clearTimeout(unloadReconcileTimer);',
      '    unloadReconcileTimer = 0;',
      '  }',
      '  function scheduleUnloadReconcile(pending) {',
      '    const id = pending.id;',
      '    const expectedRevision = pending.revision + (pending.followUp ? 2 : 1);',
      '    stopUnloadReconcile();',
      '    const delays = [150, 500, 1500];',
      '    let step = 0;',
      '    function scheduleNext() {',
      '      if (!documentState || documentState.id !== id || dirty() || saveConflict) return;',
      '      if (documentState.revision >= expectedRevision) { restoreUnloadMoves(pending); return; }',
      '      if (step >= delays.length) {',
      '        restoreUnloadMoves(pending);',
      "        if (pending.followUp) setError('未确认刷新前的最后一次保存，请核对画布内容和卡片位置。');",
      '        return;',
      '      }',
      '      unloadReconcileTimer = setTimeout(runNext, delays[step++]);',
      '    }',
      '    function runNext() {',
      '      unloadReconcileTimer = 0;',
      '      if (!documentState || documentState.id !== id || dirty() || saveConflict) return;',
      '      if (documentState.revision >= expectedRevision) { restoreUnloadMoves(pending); return; }',
      '      void reconcileCanvasFile().finally(scheduleNext);',
      '    }',
      '    scheduleNext();',
      '  }',
      '  function checkUnloadSaveAfterBoot() {',
      '    if (!documentState) return;',
      '    const pending = readUnloadSave();',
      '    if (!pending || pending.id !== documentState.id) return;',
      '    clearUnloadSave();',
      '    scheduleUnloadReconcile(pending);',
      '  }',
      // Every save uploads the whole canvas file: wait for 2s of quiet (at most 10s while edits
      // keep coming). Cards or wires added or removed save on the next tick; text fields save on
      // blur, and leaving the page saves what is waiting.
      '  function markDirty(options) {',
      "    setStatus('未保存');",
      '    if (saveConflict) return;',
      '    const canvasId = documentState ? documentState.id : null;',
      '    if (uiSplitController) uiSplitController.fitGroups();',
      '    const structure = canvasStructureKey(documentState);',
      '    const structural = canvasId === canvasStructureId && structure !== canvasStructure;',
      '    canvasStructureId = canvasId;',
      '    canvasStructure = structure;',
      '    canvasSaveSchedule.schedule(Boolean((options && options.immediate) || structural));',
      '  }',
      '  function rememberCanvasStructure() {',
      '    const canvasId = documentState ? documentState.id : null;',
      '    if (canvasId === canvasStructureId) return;',
      '    canvasStructureId = canvasId;',
      '    canvasStructure = canvasStructureKey(documentState);',
      '  }',
      "  document.addEventListener('focusout', function (event) {",
      '    const target = event.target;',
      "    if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) canvasSaveSchedule.flushNow();",
      '  });',
      "  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') canvasSaveSchedule.flushNow(); });",
      // TODO(web): Web 宿主实现 store.save 时可在页面隐藏/卸载期间对小体积保存启用 fetch keepalive，避免刷新中止未发完的保存。
      "  window.addEventListener('pagehide', function (event) {",
      '    if (window.__makerCanvasPageHiding) return;',
      '    stopUnloadReconcile();',
      '    window.__makerCanvasPageHiding = true;',
      '    const unloadingId = documentState && !saveConflict ? documentState.id : null;',
      '    const unloadingRevision = documentState ? documentState.revision : 0;',
      '    const hadInFlight = Boolean(pendingSave);',
      '    const started = canvasSaveSchedule.flushNow();',
      '    if (unloadingId && (hadInFlight || started)) {',
      '      const moves = hadInFlight ? pendingCanvasMoves(inFlightSnapshot, documentState) : undefined;',
      '      const followUp = hadInFlight && !event.persisted && submitUnloadChanges(inFlightSnapshot, documentState);',
      '      recordUnloadSave(unloadingId, unloadingRevision, moves, followUp);',
      '    }',
      '  });',
      "  window.addEventListener('pageshow', function () { window.__makerCanvasPageHiding = false; });",
    ].join('\n')
  );
  page = replaceCanvasPageText(
    page,
    '  let timer = 0;',
    "  let timer = 0;\n  const canvasSaveSchedule = createCanvasSaveScheduler({ save: function () { void flush(); } });\n  let canvasStructureId = null;\n  let canvasStructure = '';"
  );
  page = replaceCanvasPageText(
    page,
    '  async function flush() {\n',
    '  async function flush() {\n    canvasSaveSchedule.cancel();\n'
  );
  page = replaceCanvasPageText(
    page,
    "      if (!documentState || documentState.id !== submittedId) return false;\n      canvasSaveFailed = true; setStatus('未保存');\n      saveFailed = true; setError(caught.message || '保存失败');",
    "      if (!documentState || documentState.id !== submittedId) return false;\n      if (caught && caught.status === 409) { showCanvasConflict(); return false; }\n      canvasSaveFailed = true; setStatus('未保存');\n      saveFailed = true; setError(caught.message || '保存失败');"
  );
  page = replaceCanvasPageText(
    page,
    "    setStatus('保存中…');\n    try {\n      const saved = await request('/canvases/' + submittedId, {\n        method: 'PUT',\n        headers: { 'content-type': 'application/json' },\n        body: JSON.stringify(snapshot),\n      });",
    "    setStatus('保存中…');\n    try {\n      inFlightSnapshot = snapshot;\n      const saveBody = Object.assign({}, snapshot, { baseLayout: fileBaseline }); if (saveOverwrite) saveBody.overwrite = true;\n      saveOverwrite = false;\n      const saved = await request('/canvases/' + submittedId, {\n        method: 'PUT',\n        headers: { 'content-type': 'application/json' },\n        body: JSON.stringify(saveBody),\n      });"
  );
  page = replaceCanvasPageText(
    page,
    'else void syncAllSprites(false);',
    'else { resumeCanvasMirrorPolls(); void reconcileCanvasFile(); }'
  );
  page = replaceCanvasPageText(
    page,
    "  async function loadCanvasDocument(id) {\n    const token = {};\n    opening = token;\n    const loaded = await request('/canvases/' + id);",
    "  async function loadCanvasDocument(id, preloaded) {\n    const token = {};\n    opening = token;\n    const loaded = preloaded || await request('/canvases/' + id);"
  );
  page = replaceCanvasPageText(
    page,
    '    const restored = restoreCanvasEditorDraft(loaded, recovered);\n    sequenceUi.clear();',
    '    if (preloaded && (dirty() || saveConflict || peerReason || hostEditBlocked())) return;\n    const restored = restoreCanvasEditorDraft(loaded, recovered);\n    sequenceUi.clear();'
  );
  page = applyFilePickerPatches(page);
  // These hooks target the final text of the functions above.
  page = applyDocumentHookPatches(page);
  page = applyNativeMarkupAndAgentBusyPatches(page);
  page = applyAudioPagePatch(page);
  page = page.replace('/*__HELPERS__*/', () => helperSource);
  return page.replace(
    '<title data-maker-canvas="maker-canvas-page">创作画布</title>',
    '<title data-maker-canvas="maker-canvas-page">序列帧动画</title>'
  );
}
