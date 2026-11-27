import { getEmbeddedAudioFromStickerMessage } from '../whatsapp/sound-sticker.js';
/**
 * Extrai metadados de associação de álbum nativo do WhatsApp (`albumMessage` / `MEDIA_ALBUM`).
 */
function extractAlbumParentId(rawMessage, msg) {
    const assoc = rawMessage?.message?.messageContextInfo?.messageAssociation ||
        msg?.messageContextInfo?.messageAssociation ||
        msg?.imageMessage?.contextInfo?.messageAssociation ||
        msg?.videoMessage?.contextInfo?.messageAssociation;
    if (!assoc?.parentMessageKey?.id) {
        return undefined;
    }
    const isAlbumAssoc = assoc.associationType === undefined ||
        assoc.associationType === null ||
        assoc.associationType === 1 ||
        assoc.associationType === 'MEDIA_ALBUM';
    return isAlbumAssoc ? assoc.parentMessageKey.id : undefined;
}
/**
 * Desembrulha mensagens aninhadas como ViewOnce, Ephemeral, etc.
 */
export function unwrapMessage(rawMessage) {
    if (!rawMessage)
        return undefined;
    let msg = rawMessage;
    // Se for o wrapper WebMessageInfo completo
    if (msg.message) {
        msg = msg.message;
    }
    // ViewOnce v2
    if (msg.viewOnceMessageV2?.message) {
        msg = msg.viewOnceMessageV2.message;
    }
    // ViewOnce v1
    if (msg.viewOnceMessage?.message) {
        msg = msg.viewOnceMessage.message;
    }
    // ViewOnce extension
    if (msg.viewOnceMessageV2Extension?.message) {
        msg = msg.viewOnceMessageV2Extension.message;
    }
    // Mensagens efêmeras
    if (msg.ephemeralMessage?.message) {
        msg = msg.ephemeralMessage.message;
    }
    // DocumentWithCaption
    if (msg.documentWithCaptionMessage?.message) {
        msg = msg.documentWithCaptionMessage.message;
    }
    return msg;
}
/**
 * Extrai o `contextInfo` de qualquer tipo de mensagem suportada (texto, foto, vídeo, áudio ou figurinha).
 */
export function extractContextInfo(rawMessage) {
    const msg = unwrapMessage(rawMessage);
    if (!msg)
        return undefined;
    return (msg.extendedTextMessage?.contextInfo ||
        msg.imageMessage?.contextInfo ||
        msg.videoMessage?.contextInfo ||
        msg.audioMessage?.contextInfo ||
        msg.stickerMessage?.contextInfo ||
        msg.documentMessage?.contextInfo ||
        undefined);
}
/**
 * Detecta o tipo de mídia ou conteúdo de uma mensagem sem realizar download ou processamento.
 */
export function detectMedia(rawMessage) {
    const msg = unwrapMessage(rawMessage);
    if (!msg) {
        return { type: 'UNKNOWN', isGif: false };
    }
    // Container de álbum nativo do WhatsApp (anuncia quantas fotos/vídeos virão juntos)
    if (msg.albumMessage) {
        const expectedImageCount = Number(msg.albumMessage.expectedImageCount || 0);
        const expectedVideoCount = Number(msg.albumMessage.expectedVideoCount || 0);
        const expectedTotal = expectedImageCount + expectedVideoCount;
        return {
            type: 'UNKNOWN',
            isGif: false,
            albumExpectedCount: expectedTotal > 0 ? expectedTotal : undefined,
        };
    }
    const albumParentId = extractAlbumParentId(rawMessage, msg);
    // Imagem
    if (msg.imageMessage) {
        const im = msg.imageMessage;
        return {
            type: 'IMAGE',
            mimetype: im.mimetype || 'image/jpeg',
            isGif: false,
            caption: im.caption || undefined,
            text: im.caption || undefined,
            rawMediaMessage: im,
            fileLength: Number(im.fileLength) || undefined,
            ...(albumParentId ? { albumParentId } : {}),
        };
    }
    // Vídeo ou GIF
    if (msg.videoMessage) {
        const vm = msg.videoMessage;
        const isGif = Boolean(vm.gifPlayback);
        return {
            type: isGif ? 'GIF' : 'VIDEO',
            mimetype: vm.mimetype || 'video/mp4',
            isGif,
            caption: vm.caption || undefined,
            text: vm.caption || undefined,
            rawMediaMessage: vm,
            fileLength: Number(vm.fileLength) || undefined,
            seconds: Number(vm.seconds) || undefined,
            ...(albumParentId ? { albumParentId } : {}),
        };
    }
    // Figurinha (Sticker)
    if (msg.stickerMessage) {
        return {
            type: 'STICKER',
            mimetype: msg.stickerMessage.mimetype || 'image/webp',
            isGif: Boolean(msg.stickerMessage.isAnimated),
            rawMediaMessage: msg.stickerMessage,
            hasEmbeddedSound: Boolean(getEmbeddedAudioFromStickerMessage(msg.stickerMessage)),
        };
    }
    // Áudio / Nota de voz
    if (msg.audioMessage) {
        return {
            type: 'AUDIO',
            mimetype: msg.audioMessage.mimetype || 'audio/ogg',
            isGif: false,
            rawMediaMessage: msg.audioMessage,
        };
    }
    // Documento
    if (msg.documentMessage) {
        return {
            type: 'DOCUMENT',
            mimetype: msg.documentMessage.mimetype,
            caption: msg.documentMessage.caption,
            text: msg.documentMessage.caption,
            isGif: false,
            rawMediaMessage: msg.documentMessage,
        };
    }
    // Texto comum ou com preview/citação
    if (msg.conversation) {
        return {
            type: 'TEXT',
            isGif: false,
            text: msg.conversation,
        };
    }
    if (msg.extendedTextMessage) {
        return {
            type: 'TEXT',
            isGif: false,
            text: msg.extendedTextMessage.text || '',
        };
    }
    return {
        type: 'UNKNOWN',
        isGif: false,
    };
}
//# sourceMappingURL=media-detector.js.map