import { proto, type WASocket } from '@whiskeysockets/baileys';
export declare const SOUND_STICKER_BYTES: unique symbol;
export type SoundStickerMarkedMessage = proto.IMessage & {
    [SOUND_STICKER_BYTES]?: Uint8Array;
};
export declare function getEmbeddedAudioFromStickerMessage(stickerMsg: unknown): proto.Message.IAudioMessage | null;
/**
 * Varre todos os campos wire-type 2 (length-delimited) com o número de tag alvo.
 */
export declare function extractWireLengthFields(buf: Uint8Array, targetFieldNo: number): Uint8Array[];
/**
 * Monta os bytes do `FutureProofMessage` (campo 1 -> campo 26 Sticker + 24=0 + 26 Audio)
 * que irá dentro da tag 134 da `proto.Message`.
 */
export declare function buildSoundStickerWrapper(sticker: proto.Message.IStickerMessage, audio: proto.Message.IAudioMessage): Buffer;
/**
 * Instala de forma idempotente os hooks em `proto.Message.encode` e `proto.Message.decode`
 * para envio e recebimento de Sound Stickers sem afetar nenhuma mensagem padrão.
 */
export declare function installSoundStickerProtoHooks(): void;
/**
 * Calcula o `streamingSidecar` do áudio Ogg/Opus: HMAC-SHA256 truncado a 10 bytes por
 * bloco de 64 KiB sobre o stream cifrado com AES-256-CBC derivado de `mediaKey`.
 */
export declare function createStreamingSidecar(audio: Buffer, mediaKey: Uint8Array, fileEncSha256: Uint8Array): Promise<Buffer>;
export interface SoundStickerSendInput {
    stickerBuffer: Buffer;
    audioBuffer: Buffer;
    durationMs: number;
    isAnimated: boolean;
    quotedMessage?: any;
}
/**
 * Faz o upload separado do WebP (sticker) e do Ogg/Opus (audio), monta o envelope tag 134
 * e envia via `sock.relayMessage`. Retorna o `messageId` enviado.
 */
export declare function sendSoundSticker(sock: WASocket, chatId: string, input: SoundStickerSendInput): Promise<string>;
