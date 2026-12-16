/** A diagnostic composed by the WASM preview for display to its caller. */
export class WasmPreviewError extends Error {
  constructor(readonly publicMessage: string) {
    super(publicMessage);
  }
}
