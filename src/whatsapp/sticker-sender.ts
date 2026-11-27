import type { WASocket } from '@whiskeysockets/baileys';
import { CONSTANTS } from '../config/constants.js';
import { recentMessages } from '../utils/cache.js';
import { WhatsAppSendError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { sanitizeJidForLogs } from './chat-utils.js';
import { sendSoundSticker } from './sound-sticker.js';

export interface SendStickerOptions {
  isAnimated?: boolean;
  audioBuffer?: Buffer;
  audioDurationMs?: number;
}

export class StickerSender {
  /**
   * Envia uma figurinha WebP para um chat do WhatsApp.
   * Quando `options.audioBuffer` está presente, envia como Figurinha com Som (tag 134);
   * se o formato sonoro falhar no envio, faz fallback seguro para figurinha padrão.
   */
  public async sendSticker(
    sock: WASocket,
    chatId: string,
    stickerBuffer: Buffer,
    quotedMessage?: any,
    options?: SendStickerOptions
  ): Promise<{ sentWithSound: boolean }> {
    if (options?.audioBuffer && options.audioBuffer.length > 0) {
      try {
        const messageId = await sendSoundSticker(sock, chatId, {
          stickerBuffer,
          audioBuffer: options.audioBuffer,
          durationMs: options.audioDurationMs || 5000,
          isAnimated: Boolean(options.isAnimated),
          quotedMessage,
        });

        recentMessages.add(messageId);
        logger.info(
          {
            event: 'sound_sticker_sent',
            chat: sanitizeJidForLogs(chatId),
            stickerBytes: stickerBuffer.length,
            audioBytes: options.audioBuffer.length,
          },
          'Figurinha com som enviada com sucesso'
        );
        return { sentWithSound: true };
      } catch (soundErr: any) {
        logger.warn(
          {
            err: soundErr?.message || soundErr,
            chat: sanitizeJidForLogs(chatId),
          },
          'Falha ao enviar figurinha com som via tag 134; realizando fallback para figurinha padrão sem som'
        );
      }
    }

    try {
      logger.debug({ chat: sanitizeJidForLogs(chatId) }, 'Enviando figurinha para o WhatsApp...');

      const sent = await sock.sendMessage(
        chatId,
        {
          sticker: stickerBuffer,
          isAnimated: Boolean(options?.isAnimated),
          width: CONSTANTS.STICKER_WIDTH,
          height: CONSTANTS.STICKER_HEIGHT,
        },
        quotedMessage ? { quoted: quotedMessage } : undefined
      );

      if (sent?.key?.id) {
        recentMessages.add(sent.key.id);
      }

      logger.info(
        {
          event: 'sticker_sent',
          chat: sanitizeJidForLogs(chatId),
          bytes: stickerBuffer.length,
        },
        'Figurinha enviada com sucesso'
      );
      return { sentWithSound: false };
    } catch (err) {
      logger.error(
        { err, chat: sanitizeJidForLogs(chatId) },
        'Falha ao enviar figurinha para o chat'
      );
      throw new WhatsAppSendError(
        `Falha ao enviar figurinha: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  /**
   * Envia um clipe de áudio Ogg/Opus (arquivo de áudio ou nota de voz PTT) no WhatsApp.
   */
  public async sendAudio(
    sock: WASocket,
    chatId: string,
    audioBuffer: Buffer,
    quotedMessage?: any,
    options?: { ptt?: boolean; seconds?: number }
  ): Promise<void> {
    try {
      const sent = await sock.sendMessage(
        chatId,
        {
          audio: audioBuffer,
          mimetype: 'audio/ogg; codecs=opus',
          ptt: Boolean(options?.ptt),
          ...(options?.seconds ? { seconds: options.seconds } : {}),
        },
        quotedMessage ? { quoted: quotedMessage } : undefined
      );

      if (sent?.key?.id) {
        recentMessages.add(sent.key.id);
      }

      logger.info(
        {
          event: 'audio_sent',
          chat: sanitizeJidForLogs(chatId),
          bytes: audioBuffer.length,
          ptt: Boolean(options?.ptt),
        },
        'Áudio enviado com sucesso'
      );
    } catch (err) {
      logger.error(
        { err, chat: sanitizeJidForLogs(chatId) },
        'Falha ao enviar áudio para o chat'
      );
      throw new WhatsAppSendError(
        `Falha ao enviar áudio: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  /**
   * Envia uma mensagem amigável de texto (usado apenas em conversas privadas para comandos ou avisos).
   */
  public async sendText(
    sock: WASocket,
    chatId: string,
    text: string,
    quotedMessage?: any
  ): Promise<void> {
    try {
      const sent = await sock.sendMessage(
        chatId,
        { text },
        quotedMessage ? { quoted: quotedMessage } : undefined
      );

      if (sent?.key?.id) {
        recentMessages.add(sent.key.id);
      }
    } catch (err) {
      logger.error(
        { err, chat: sanitizeJidForLogs(chatId) },
        'Falha ao enviar mensagem de texto para o chat'
      );
    }
  }
}

export const stickerSender = new StickerSender();
