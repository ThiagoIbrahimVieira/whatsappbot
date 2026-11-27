export type MediaType =
  | 'IMAGE'
  | 'VIDEO'
  | 'GIF'
  | 'TEXT'
  | 'AUDIO'
  | 'DOCUMENT'
  | 'STICKER'
  | 'UNKNOWN';

export interface MediaInfo {
  type: MediaType;
  mimetype: string;
  filesize?: number;
  width?: number;
  height?: number;
  duration?: number;
  isGif?: boolean;
}

export interface ProcessingOptions {
  forceStatic?: boolean;
  forceAnimated?: boolean;
  maxDurationSeconds?: number;
  quality?: number;
  videoQuality?: number;
  fps?: number;
  // Fases B, C, D, E:
  memeText?: string;
  topText?: string;
  bottomText?: string;
  memeStyle?: 'modern' | 'classic';
  staticTimestamp?: number | 'middle';
  trimSeconds?: number;
  speed?: number;
  rotate?: number;
  flip?: boolean;
  mirror?: boolean;
  crop?: 'square' | 'portrait' | 'auto' | 'contain';
  outline?: boolean | string;
  shadow?: boolean | 'soft' | 'hard';
  preset?: string;
  // Metadados EXIF dinâmicos da figurinha
  packName?: string;
  authorName?: string;
  // Suporte a Figurinhas com Som (Audio Stickers)
  withSound?: boolean;
  customAudioPath?: string;
  customAudioMessage?: any;
  explicitSoundRequest?: boolean;
}

export interface ProcessingResult {
  outputPath: string;
  outputBuffer: Buffer;
  mimetype: string;
  isAnimated: boolean;
  width: number;
  height: number;
  sizeBytes: number;
  processingTimeMs: number;
  audioBuffer?: Buffer;
  audioDurationMs?: number;
  hasSound?: boolean;
  soundFallbackReason?: string;
}
