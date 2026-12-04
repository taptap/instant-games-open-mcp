// Types for the Maker console import; the JavaScript implementation stays the single source.
import type { UiAssemblyInput } from './ui-assembly-input.mjs';
export type {
  UiAssemblyAsset,
  UiAssemblyBbox,
  UiAssemblyImage,
  UiAssemblyInput,
} from './ui-assembly-input.mjs';

export interface UiAssemblySummary {
  outputDirectory: string;
  screen: { name: string; key: string };
  uiFileName: string;
  referenceFileName: string;
  elements: number;
  reserveAssets: number;
  visualReview: 'pending' | 'recorded-agent-review';
}
export function digest(value: string | Uint8Array): string;
export function assembleUiInput(
  project: string,
  input: UiAssemblyInput,
  outputDirectory: string,
  correction?: unknown
): UiAssemblySummary;
export function run(
  project: string,
  layoutFile: string,
  outputDirectory: string,
  correctionFile?: string
): UiAssemblySummary;
