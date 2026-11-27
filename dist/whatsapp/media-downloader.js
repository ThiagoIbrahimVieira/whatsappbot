import { downloadMediaMessage } from '@whiskeysockets/baileys';
import fs from 'node:fs/promises';
import path from 'node:path';
import { validateMediaSize } from '../media/media-validator.js';
import { MediaValidationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
export class MediaDownloader {
    /**
     * Baixa a mídia diretamente do WhatsApp via Baileys e salva com segurança no diretório do job.
     */
    async download(rawMessageInfo, mediaType, jobDir, reuploadRequest) {
        try {
            logger.debug({ mediaType, jobDir }, 'Iniciando download da mídia...');
            // Baileys downloadMediaMessage exige que o objeto possua a propriedade .message
            const messageToDownload = rawMessageInfo?.message ? rawMessageInfo : { message: rawMessageInfo };
            // Faz o download descriptografado dos servidores do WhatsApp
            const buffer = (await downloadMediaMessage(messageToDownload, 'buffer', {}, {
                logger: logger,
                reuploadRequest: (reuploadRequest || (async (m) => m)),
            }));
            if (!buffer || buffer.length === 0) {
                throw new MediaValidationError('O buffer de mídia baixado está vazio.');
            }
            // Valida tamanho do buffer baixado contra as configurações máximas
            validateMediaSize(mediaType, buffer.length);
            // Determina extensão segura com base no mimetype ou no mediaType
            const msgObj = rawMessageInfo?.message || rawMessageInfo;
            const mediaContent = msgObj?.imageMessage ||
                msgObj?.videoMessage ||
                msgObj?.audioMessage ||
                msgObj?.documentMessage ||
                msgObj?.stickerMessage;
            const mime = String(mediaContent?.mimetype || '').toLowerCase();
            let ext = 'bin';
            if (mime.includes('png'))
                ext = 'png';
            else if (mime.includes('webp'))
                ext = 'webp';
            else if (mime.includes('gif'))
                ext = 'gif';
            else if (mime.includes('jpeg') || mime.includes('jpg'))
                ext = 'jpg';
            else if (mime.includes('ogg') || mime.includes('opus'))
                ext = 'ogg';
            else if (mime.includes('mpeg') || mime.includes('mp3'))
                ext = 'mp3';
            else if (mime.includes('mp4') && mediaType === 'AUDIO')
                ext = 'm4a';
            else if (mime.includes('aac'))
                ext = 'aac';
            else if (mime.includes('wav'))
                ext = 'wav';
            else if (mime.includes('mp4'))
                ext = 'mp4';
            else if (mime.includes('webm'))
                ext = 'webm';
            else if (mediaType === 'IMAGE')
                ext = 'jpg';
            else if (mediaType === 'VIDEO')
                ext = 'mp4';
            else if (mediaType === 'GIF')
                ext = 'gif';
            else if (mediaType === 'AUDIO')
                ext = 'ogg';
            else if (mediaType === 'STICKER')
                ext = 'webp';
            const safeFileName = `input_${Date.now()}.${ext}`;
            const filePath = path.join(jobDir, safeFileName);
            await fs.writeFile(filePath, buffer);
            logger.info({
                event: 'media_downloaded',
                mediaType,
                sizeBytes: buffer.length,
                filePath,
            }, 'Download de mídia concluído com sucesso');
            return {
                filePath,
                buffer,
                sizeBytes: buffer.length,
            };
        }
        catch (err) {
            if (err instanceof Error && err.name.includes('Media')) {
                throw err;
            }
            throw new MediaValidationError(`Falha ao baixar mídia: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
}
export const mediaDownloader = new MediaDownloader();
//# sourceMappingURL=media-downloader.js.map