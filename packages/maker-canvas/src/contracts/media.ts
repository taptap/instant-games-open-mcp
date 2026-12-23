export interface SequenceSettings {
  start: number;
  end: number;
  fps: number;
  sampling?: 'uniform' | 'adaptive';
  cutout: boolean;
  cutoutMode?:
    | 'smart-matte'
    | 'black-unpremultiply'
    | 'white-unpremultiply'
    | 'pixel-crisp'
    | 'connected'
    | 'chroma';
  backgroundColor: string;
  tolerance: number;
  /** Optional chroma spill suppression strength [0..1]. */
  cutoutDespill?: number;
  /** Optional edge choke/shrink in pixels [0..3] to trim outer green/magenta rim. */
  cutoutChoke?: number;
  /** Optional alpha curve black point [0..0.95] (Meowa-style VFX unpremultiply tuning). */
  cutoutAlphaBlack?: number;
  /** Optional alpha curve white point [0.05..1]. */
  cutoutAlphaWhite?: number;
  /** Optional alpha curve gamma [0.25..4]. */
  cutoutAlphaGamma?: number;
  /** Optional color brightness recovery [-0.5..0.5]. */
  cutoutColorBrightness?: number;
  /** Optional color saturation recovery [-1..1]. */
  cutoutColorSaturation?: number;
  duplicateThreshold: number;
  width: number;
  height: number;
  fit: 'contain' | 'cover' | 'stretch';
  pixel: boolean;
}

export interface VideoInfo {
  duration: number;
  width: number;
  height: number;
}

export interface FrameSetFrame {
  atlasPath?: string;
  index: number;
  time: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * Trimmed atlas frames (TexturePacker sourceSize / spriteSourceSize): the untrimmed frame
   * size and where this rect sits inside it. Absent means the rect is the whole frame.
   */
  sourceWidth?: number;
  sourceHeight?: number;
  offsetX?: number;
  offsetY?: number;
  /** Per-frame display time in milliseconds; absent plays at FrameSetInfo.fps. */
  duration?: number;
}

export interface FrameSetInfo {
  fps: number;
  frameCount: number;
  width: number;
  height: number;
  columns: number;
  rows: number;
  frames: FrameSetFrame[];
  /** Full project paths for all atlas textures, in page order. */
  atlasPaths?: string[];
  missingPages?: string[];
  /** Atlas page count. */
  pages?: number;
  /** Start looping automatically in canvas/preview cards without requiring a Play button click. */
  autoPlay?: boolean;
}

export interface CanvasImageInfo {
  width: number;
  height: number;
  /**
   * Optional base64 ThumbHash (about 25-35 bytes) of the image, shown blurred while the image
   * loads. Computed in the page from the decoded image; absent on older cards until the first
   * full load fills it in.
   */
  thumbhash?: string;
}

export interface ImageAtlasGrid {
  columns: number;
  rows: number;
  marginX: number;
  marginY: number;
  gapX: number;
  gapY: number;
}

export interface ImageAtlasCrop {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  outputWidth?: number;
  outputHeight?: number;
  offsetX?: number;
  offsetY?: number;
  blank?: boolean;
}

export interface ImageAssetsInfo {
  uiBindingReview?: 'unreviewed' | 'confirmed' | 'recorded';
  manualNative?: boolean;
  width: number;
  height: number;
  grid: ImageAtlasGrid;
  regions?: ImageAtlasCrop[];
  cutMode?: 'grid' | 'content';
  background?: { color?: [number, number, number]; mode: 'all' | 'connected' };
  items: Array<{
    name: string;
    assetPath: string;
    width: number;
    height: number;
    contentRect?: [number, number, number, number];
  }>;
}

export interface MergeIconSettings {
  stageCount: number;
  instructions: string;
  series: Array<{ name: string; stages: string[] }>;
}

export type CanvasAudioCategory = 'sfx' | 'voice' | 'bgm' | 'scene' | 'stem';

export interface CanvasAudioSegment {
  id: string;
  start: number;
  end: number;
  label: string;
  color?: string;
  note?: string;
}

export interface CanvasAudioWord {
  char: string;
  start: number;
  end: number;
}

export interface CanvasAudioEdit {
  trimStart?: number;
  trimEnd?: number;
  fadeIn?: number;
  fadeOut?: number;
  gainDb?: number;
  speed?: number;
  loop?: boolean;
  syncOffsetMs?: number;
}

export interface CanvasAudioInfo {
  /** Web task batch identifier, used to preserve deliberate deletions. */
  audioJobId?: string;
  characterName?: string;
  characterId?: string;
  voiceRevision?: number;
  sceneTag?: string;
  receiptId?: string;
  pendingOperation?: string;
  /** Project image used as the reference of an empty audio slot, when no card is wired. */
  referenceImage?: string;
  /** Set on an empty music slot when the result may contain vocals. */
  vocals?: boolean;
  /** Requested length in seconds of an empty sound effect slot; absent means automatic. */
  targetDuration?: number;
  /** Set on an empty sound effect slot whose result should suit looping. */
  loopable?: boolean;
  /** Credits reported for the job that generated this audio. */
  credits?: number;
  auditionForVoiceId?: string;
  auditionState?: string;
  auditionSlot?: string;
  auditionDescription?: string;
  generatedSnapshot?: {
    characterId: string;
    characterName: string;
    voiceRevision: number;
    sceneTag: string;
    dialogueText: string;
  };
  category: CanvasAudioCategory;
  duration: number;
  sampleRate?: number;
  format?: string;
  lufs?: number;
  prompt?: string;
  model?: string;
  description?: string;
  mode?: 'timeline' | 'voice' | 'ti2a' | 'tav2a' | 'dubbing' | 'separate' | 'import';
  segments?: CanvasAudioSegment[];
  words?: CanvasAudioWord[];
  srt?: string;
  sourceSrt?: string;
  edit?: CanvasAudioEdit;
  stemType?: 'speaker' | 'sfx' | 'bgm';
  sourceAudioId?: string;
  targetLanguage?: string;
  probeWarning?: string;
  peaks?: number[];
}

export interface CanvasVoiceInfo {
  characterId?: string;
  voiceRevision?: number;
  name: string;
  aliases?: string[];
  source: 'preset' | 'registered' | 'sample';
  voiceUri: string;
  description?: string;
  sampleText?: string;
  fileId?: string;
  avatarAssetPath?: string;
  sampleDuration?: number;
  peaks?: number[];
}
