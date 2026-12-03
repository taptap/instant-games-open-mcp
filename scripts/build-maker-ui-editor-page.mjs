// Single-page build of the Maker UI editor for hosts that embed it with iframe srcdoc (Web).
// The local console keeps serving src/maker/uiEditor/web/ through /ui-editor/ unchanged.
//
//   buildUiEditorPageHtml({ hostScript, themeStyles, themeScript })
//
// hostScript must define window.UrhoxHost (see web/src/config.js) before the editor boots.
//
// The composition itself lives in maker-ui-editor-page-core.mjs so the standalone
// @taptap/maker-ui-editor package builds the exact same page.
export {
  MAKER_UI_EDITOR_BROWSER_TARGET,
  buildUiEditorPageHtml,
  composePageHtml,
  precompilePageParts,
} from './maker-ui-editor-page-core.mjs';
