import type { MediaType } from '../types/media.js';
export interface DetectedMedia {
    type: MediaType;
    mimetype?: string;
    isGif: boolean;
    caption?: string;
    text?: string;
    rawMediaMessage?: any;
    fileLength?: number;
    seconds?: number;
    hasEmbeddedSound?: boolean;
    albumExpectedCount?: number;
    albumParentId?: string;
}
/**
 * Desembrulha mensagens aninhadas como ViewOnce, Ephemeral, etc.
 */
export declare function unwrapMessage(rawMessage: any): any;
/**
 * Extrai o `contextInfo` de qualquer tipo de mensagem suportada (texto, foto, vídeo, áudio ou figurinha).
 */
export declare function extractContextInfo(rawMessage: any): any | undefined;
/**
 * Detecta o tipo de mídia ou conteúdo de uma mensagem sem realizar download ou processamento.
 */
export declare function detectMedia(rawMessage: any): DetectedMedia;
