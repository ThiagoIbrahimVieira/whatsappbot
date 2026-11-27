export interface AudioExtractionResult {
    audioBuffer: Buffer | null;
    audioPath?: string;
    durationSeconds: number;
    durationMs: number;
    isSilent: boolean;
    reason?: 'no_audio' | 'silent' | 'too_large' | 'failed';
}
export interface AudioExtractOptions {
    maxDurationSeconds?: number;
    speed?: number;
    allowLongDuration?: boolean;
}
/**
 * Extrai e converte áudio para Ogg/Opus mono 48 kHz compatível com o player nativo do WhatsApp
 * (Android e iOS) e verifica silêncio com `volumedetect`.
 */
export declare function extractAudioToOpus(inputPath: string, outputDir: string, options?: AudioExtractOptions): Promise<AudioExtractionResult>;
/**
 * Converte vídeo ou arquivo de áudio completo (até 120s) para Ogg/Opus pronto para envio via WhatsApp.
 */
export declare function extractPlayableAudio(inputPath: string, outputDir: string): Promise<{
    audioBuffer: Buffer;
    durationSeconds: number;
}>;
