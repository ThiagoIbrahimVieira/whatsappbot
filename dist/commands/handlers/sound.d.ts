import type { CommandHandler } from '../../types/command.js';
import type { ExtractedMessage } from '../../types/message.js';
/**
 * Monta um wrapper baixável pelo Baileys caso a mensagem citada ou enviada
 * seja áudio, vídeo ou figurinha com som embutido (tag 134).
 */
export declare function resolveAudioDownloadTarget(msg: ExtractedMessage | undefined): {
    message: any;
    mediaType: 'AUDIO' | 'VIDEO';
} | null;
export declare const handleSound: CommandHandler;
export declare const handleExtractAudio: CommandHandler;
