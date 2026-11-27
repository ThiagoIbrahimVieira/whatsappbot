import { imageProcessor } from './image-processor.js';
import { videoProcessor } from './video-processor.js';
import { gifProcessor } from './gif-processor.js';
import { extractAudioToOpus } from './audio-processor.js';
import { UnsupportedMediaError } from '../utils/errors.js';
import fs from 'node:fs/promises';
export class StickerProcessor {
    /**
     * Ponto único de entrada para processamento de mídias em figurinhas.
     */
    async process(mediaType, inputPath, outputDir, options = {}) {
        const startTime = Date.now();
        // Quando um áudio customizado acompanha uma imagem, GIF ou frame estático, extrai em paralelo
        const customAudioTask = options.withSound && options.customAudioPath
            ? extractAudioToOpus(options.customAudioPath, outputDir)
            : undefined;
        let result;
        // Caso o usuário solicite forçar figurinha estática (/static) em um vídeo ou GIF
        if (options.forceStatic) {
            if (mediaType === 'IMAGE' || mediaType === 'STICKER') {
                const buffer = await fs.readFile(inputPath);
                result = await imageProcessor.processImage(buffer, outputDir, options);
            }
            else {
                // Extrai um frame do vídeo/GIF e passa para o processador de imagem estática
                const framePath = await videoProcessor.extractStaticFrame(inputPath, outputDir, options.staticTimestamp);
                const frameBuffer = await fs.readFile(framePath);
                result = await imageProcessor.processImage(frameBuffer, outputDir, options);
            }
        }
        else {
            switch (mediaType) {
                case 'IMAGE':
                case 'STICKER': {
                    const buffer = await fs.readFile(inputPath);
                    result = await imageProcessor.processImage(buffer, outputDir, options);
                    break;
                }
                case 'VIDEO': {
                    result = await videoProcessor.processVideo(inputPath, outputDir, options);
                    break;
                }
                case 'GIF': {
                    result = await gifProcessor.processGif(inputPath, outputDir, options);
                    break;
                }
                default:
                    throw new UnsupportedMediaError(mediaType);
            }
        }
        if (customAudioTask && !result.audioBuffer) {
            const audio = await customAudioTask;
            if (audio.audioBuffer) {
                result.audioBuffer = audio.audioBuffer;
                result.audioDurationMs = audio.durationMs;
                result.hasSound = true;
            }
            else if (!result.soundFallbackReason) {
                result.soundFallbackReason =
                    audio.reason === 'silent'
                        ? 'O áudio informado está silencioso, então enviei a figurinha sem som.'
                        : 'Não foi possível acoplar esse áudio, então enviei a figurinha sem som.';
            }
            result.processingTimeMs = Math.max(result.processingTimeMs, Date.now() - startTime);
        }
        return result;
    }
}
export const stickerProcessor = new StickerProcessor();
//# sourceMappingURL=sticker-processor.js.map