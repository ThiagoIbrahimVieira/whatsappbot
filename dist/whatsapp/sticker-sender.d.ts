import type { WASocket } from '@whiskeysockets/baileys';
export interface SendStickerOptions {
    isAnimated?: boolean;
    audioBuffer?: Buffer;
    audioDurationMs?: number;
}
export declare class StickerSender {
    /**
     * Envia uma figurinha WebP para um chat do WhatsApp.
     * Quando `options.audioBuffer` está presente, envia como Figurinha com Som (tag 134);
     * se o formato sonoro falhar no envio, faz fallback seguro para figurinha padrão.
     */
    sendSticker(sock: WASocket, chatId: string, stickerBuffer: Buffer, quotedMessage?: any, options?: SendStickerOptions): Promise<{
        sentWithSound: boolean;
    }>;
    /**
     * Envia um clipe de áudio Ogg/Opus (arquivo de áudio ou nota de voz PTT) no WhatsApp.
     */
    sendAudio(sock: WASocket, chatId: string, audioBuffer: Buffer, quotedMessage?: any, options?: {
        ptt?: boolean;
        seconds?: number;
    }): Promise<void>;
    /**
     * Envia uma mensagem amigável de texto (usado apenas em conversas privadas para comandos ou avisos).
     */
    sendText(sock: WASocket, chatId: string, text: string, quotedMessage?: any): Promise<void>;
}
export declare const stickerSender: StickerSender;
