/**
 * Suporte nativo ao formato oficial de Figurinhas com Som (Sound/Audio Stickers) no WhatsApp.
 *
 * No protocolo Wire/Protobuf do WhatsApp (Baileys issue #2932), o som não fica dentro
 * do arquivo `.webp`: a `StickerMessage` carrega um `AudioMessage` (Ogg/Opus) no campo 26
 * (além do campo 24 = 0), embrulhada em um `FutureProofMessage` na tag 134 de `proto.Message`:
 *
 *   proto.Message
 *    └─ 134 (FutureProofMessage)
 *         └─ 1 (proto.Message interno)
 *              └─ 26 (StickerMessage — WebP 512x512 estático ou animado)
 *                   ├─ campos padrão 1..22
 *                   ├─ 24 (varint 0)
 *                   └─ 26 (AudioMessage — audio/ogg; codecs=opus + streamingSidecar)
 *
 * Como o WAProto do Baileys 7.0.0-rc14 ainda não inclui a tag 134, os hooks abaixo:
 * 1) Na saída (encode): substituem apenas mensagens marcadas via Symbol pelo wrapper 134.
 * 2) Na entrada (decode): extraem figurinhas com som recebidas (evitando mensagens "vazias")
 *    e preservam o AudioMessage embutido para eventual extração/combinação de áudio.
 */
import { createCipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  generateWAMessageFromContent,
  getMediaKeys,
  prepareWAMessageMedia,
  proto,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import { CONSTANTS } from '../config/constants.js';
import { logger } from '../utils/logger.js';

const FIELD_STICKER = 26;
const FIELD_STICKER_FLAG = 24;
const FIELD_STICKER_AUDIO = 26;
const FIELD_SOUND_WRAPPER = 134;
const FIELD_FUTURE_PROOF_MESSAGE = 1;
const SIDECAR_CHUNK_BYTES = 64 * 1024;

export const SOUND_STICKER_BYTES = Symbol.for('whatsapp-auto-sticker.soundStickerBytes');

export type SoundStickerMarkedMessage = proto.IMessage & {
  [SOUND_STICKER_BYTES]?: Uint8Array;
};

/**
 * Armazena o AudioMessage extraído durante o decode de Sound Stickers recebidos,
 * indexado pela referência da `stickerMessage` decodificada.
 */
const embeddedAudioBySticker = new WeakMap<object, proto.Message.IAudioMessage>();

export function getEmbeddedAudioFromStickerMessage(
  stickerMsg: unknown
): proto.Message.IAudioMessage | null {
  if (!stickerMsg || typeof stickerMsg !== 'object') return null;
  return embeddedAudioBySticker.get(stickerMsg) || null;
}

function encodeVarint(value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value >>> 0;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining > 0) byte |= 0x80;
    bytes.push(byte);
  } while (remaining > 0);
  return Buffer.from(bytes);
}

function encodeVarintField(fieldNumber: number, value: number): Buffer {
  return Buffer.concat([encodeVarint((fieldNumber << 3) | 0), encodeVarint(value)]);
}

function encodeLengthField(fieldNumber: number, payload: Uint8Array): Buffer {
  return Buffer.concat([encodeVarint((fieldNumber << 3) | 2), encodeVarint(payload.length), payload]);
}

/**
 * Lê um varint protobuf (até 32 bits) a partir de um buffer e retorna [valor, próximoOffset].
 */
function readVarint(buf: Uint8Array, offset: number): [number, number] {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [result >>> 0, pos];
    }
    shift += 7;
    if (shift > 35) {
      throw new Error('Varint protobuf malformado (excedeu 32 bits)');
    }
  }
  throw new Error('Varint protobuf truncado');
}

/**
 * Avança um campo protobuf desconhecido conforme o wireType para continuar varrendo tags.
 */
function skipWireField(buf: Uint8Array, offset: number, wireType: number): number {
  switch (wireType) {
    case 0: {
      const [, next] = readVarint(buf, offset);
      return next;
    }
    case 1:
      return offset + 8;
    case 2: {
      const [len, start] = readVarint(buf, offset);
      return start + len;
    }
    case 5:
      return offset + 4;
    default:
      throw new Error(`Wire type protobuf não suportado: ${wireType}`);
  }
}

/**
 * Varre todos os campos wire-type 2 (length-delimited) com o número de tag alvo.
 */
export function extractWireLengthFields(buf: Uint8Array, targetFieldNo: number): Uint8Array[] {
  const results: Uint8Array[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    const fieldNo = tag >>> 3;
    const wireType = tag & 7;
    if (wireType === 2) {
      const [len, start] = readVarint(buf, afterTag);
      const end = start + len;
      if (end > buf.length) break;
      if (fieldNo === targetFieldNo) {
        results.push(buf.subarray(start, end));
      }
      pos = end;
    } else {
      const next = skipWireField(buf, afterTag, wireType);
      if (next > buf.length || next <= pos) break;
      pos = next;
    }
  }
  return results;
}

/**
 * Monta os bytes do `FutureProofMessage` (campo 1 -> campo 26 Sticker + 24=0 + 26 Audio)
 * que irá dentro da tag 134 da `proto.Message`.
 */
export function buildSoundStickerWrapper(
  sticker: proto.Message.IStickerMessage,
  audio: proto.Message.IAudioMessage
): Buffer {
  const stickerBytes = Buffer.concat([
    proto.Message.StickerMessage.encode(sticker).finish(),
    encodeVarintField(FIELD_STICKER_FLAG, 0),
    encodeLengthField(FIELD_STICKER_AUDIO, proto.Message.AudioMessage.encode(audio).finish()),
  ]);
  const innerMessage = encodeLengthField(FIELD_STICKER, stickerBytes);
  return encodeLengthField(FIELD_FUTURE_PROOF_MESSAGE, innerMessage);
}

function extractEmbeddedAudioFromTag134(futureProofBytes: Uint8Array): proto.Message.IAudioMessage | null {
  try {
    for (const innerBytes of extractWireLengthFields(futureProofBytes, FIELD_FUTURE_PROOF_MESSAGE)) {
      for (const stickerBytes of extractWireLengthFields(innerBytes, FIELD_STICKER)) {
        for (const audioBytes of extractWireLengthFields(stickerBytes, FIELD_STICKER_AUDIO)) {
          return proto.Message.AudioMessage.decode(audioBytes);
        }
      }
    }
  } catch {
    // Se o bloco de áudio interno não decodificar, ainda devolvemos o sticker visual normalmente
  }
  return null;
}

function extractStickerFromTag134(rawBytes: Uint8Array): proto.Message.IStickerMessage | null {
  for (const futureProofBytes of extractWireLengthFields(rawBytes, FIELD_SOUND_WRAPPER)) {
    const fp = proto.Message.FutureProofMessage.decode(futureProofBytes);
    if (fp?.message?.stickerMessage) {
      const embeddedAudio = extractEmbeddedAudioFromTag134(futureProofBytes);
      if (embeddedAudio) {
        embeddedAudioBySticker.set(fp.message.stickerMessage, embeddedAudio);
      }
      return fp.message.stickerMessage;
    }
  }
  return null;
}

let protoHooksInstalled = false;

/**
 * Instala de forma idempotente os hooks em `proto.Message.encode` e `proto.Message.decode`
 * para envio e recebimento de Sound Stickers sem afetar nenhuma mensagem padrão.
 */
export function installSoundStickerProtoHooks(): void {
  if (protoHooksInstalled) return;

  const originalEncode = proto.Message.encode;
  const patchedEncode = function encode(
    message: SoundStickerMarkedMessage,
    writer?: Parameters<typeof originalEncode>[1]
  ) {
    const wrapper = message?.[SOUND_STICKER_BYTES];
    if (!wrapper) {
      return originalEncode.call(proto.Message, message, writer);
    }

    // Mantemos `stickerMessage` no objeto JS apenas até aqui para o Baileys calcular
    // `<enc mediatype="sticker">` na stanza; no protobuf final ele vai encapsulado na tag 134.
    const { stickerMessage: _onlyForBaileysStanzaType, ...rest } = message;
    const out = originalEncode.call(proto.Message, rest, writer);
    out.uint32((FIELD_SOUND_WRAPPER << 3) | 2).bytes(wrapper);
    return out;
  };
  proto.Message.encode = patchedEncode as typeof originalEncode;

  const originalDecode = proto.Message.decode;
  const patchedDecode = function decode(
    reader: Parameters<typeof originalDecode>[0],
    length?: Parameters<typeof originalDecode>[1]
  ) {
    let rawBytes: Uint8Array | null = null;
    let startPos = 0;

    if (reader instanceof Uint8Array) {
      rawBytes = length === undefined ? reader : reader.subarray(0, length);
    } else if (reader && (reader as any).buf instanceof Uint8Array) {
      startPos = (reader as any).pos ?? 0;
    }

    const decoded = originalDecode.call(proto.Message, reader, length);

    if (!decoded.stickerMessage) {
      if (!rawBytes && reader && (reader as any).buf instanceof Uint8Array) {
        const endPos = (reader as any).pos ?? startPos;
        rawBytes = ((reader as any).buf as Uint8Array).subarray(startPos, endPos);
      }
      if (rawBytes && rawBytes.length > 0) {
        try {
          const recoveredSticker = extractStickerFromTag134(rawBytes);
          if (recoveredSticker) {
            decoded.stickerMessage = recoveredSticker;
          }
        } catch {
          // Mensagens com tag 134 fora desse layout continuam passando sem lançar erro
        }
      }
    }

    return decoded;
  };
  proto.Message.decode = patchedDecode as typeof originalDecode;

  protoHooksInstalled = true;
  logger.debug('Hooks Protobuf para Sound Stickers (tag 134) instalados com sucesso');
}

/**
 * Calcula o `streamingSidecar` do áudio Ogg/Opus: HMAC-SHA256 truncado a 10 bytes por
 * bloco de 64 KiB sobre o stream cifrado com AES-256-CBC derivado de `mediaKey`.
 */
export async function createStreamingSidecar(
  audio: Buffer,
  mediaKey: Uint8Array,
  fileEncSha256: Uint8Array
): Promise<Buffer> {
  const { iv, cipherKey, macKey } = await getMediaKeys(Buffer.from(mediaKey), 'audio');
  if (!iv || !cipherKey || !macKey) {
    throw new Error('Não foi possível derivar as chaves de mídia para o áudio.');
  }

  const cipher = createCipheriv('aes-256-cbc', cipherKey, iv);
  const encrypted = Buffer.concat([cipher.update(audio), cipher.final()]);
  const mac = createHmac('sha256', macKey).update(iv).update(encrypted).digest().subarray(0, 10);
  const computedEncHash = createHash('sha256').update(encrypted).update(mac).digest();

  if (
    computedEncHash.length !== fileEncSha256.length ||
    !timingSafeEqual(computedEncHash, Buffer.from(fileEncSha256))
  ) {
    throw new Error('O hash cifrado do áudio não confere com o upload realizado.');
  }

  const parts: Buffer[] = [];
  for (let start = 0; start < encrypted.length; start += SIDECAR_CHUNK_BYTES) {
    const previousBlock = start === 0 ? iv : encrypted.subarray(start - 16, start);
    const chunk = encrypted.subarray(start, start + SIDECAR_CHUNK_BYTES);
    const chunkMac = createHmac('sha256', macKey)
      .update(previousBlock)
      .update(chunk)
      .digest()
      .subarray(0, 10);
    parts.push(chunkMac);
  }
  return Buffer.concat(parts);
}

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
export async function sendSoundSticker(
  sock: WASocket,
  chatId: string,
  input: SoundStickerSendInput
): Promise<string> {
  if (!sock.user?.id) {
    throw new Error('Socket WhatsApp ainda não autenticado para envio de figurinha com som.');
  }
  if (typeof sock.waUploadToServer !== 'function' || typeof sock.relayMessage !== 'function') {
    throw new Error('Socket atual não expõe waUploadToServer/relayMessage.');
  }

  installSoundStickerProtoHooks();

  const uploadOptions = {
    upload: sock.waUploadToServer,
    mediaUploadTimeoutMs: 60_000,
  };

  const durationSeconds = Math.max(1, Math.ceil(input.durationMs / 1000));

  const [visual, sound] = await Promise.all([
    prepareWAMessageMedia(
      {
        sticker: input.stickerBuffer,
        isAnimated: input.isAnimated,
        width: CONSTANTS.STICKER_WIDTH,
        height: CONSTANTS.STICKER_HEIGHT,
      },
      uploadOptions
    ),
    prepareWAMessageMedia(
      {
        audio: input.audioBuffer,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: false,
        seconds: durationSeconds,
      },
      uploadOptions
    ),
  ]);

  const stickerMessage = visual.stickerMessage;
  const audioMessage = sound.audioMessage;

  if (!stickerMessage || !audioMessage?.mediaKey || !audioMessage.fileEncSha256) {
    throw new Error('Falha ao preparar mídias (WebP/Opus) para a figurinha com som.');
  }

  stickerMessage.width = CONSTANTS.STICKER_WIDTH;
  stickerMessage.height = CONSTANTS.STICKER_HEIGHT;
  stickerMessage.isAnimated = input.isAnimated;
  stickerMessage.isAvatar = false;
  stickerMessage.isAiSticker = false;
  stickerMessage.isLottie = false;
  stickerMessage.stickerSentTs = Date.now();

  if (!audioMessage.seconds) {
    audioMessage.seconds = durationSeconds;
  }
  audioMessage.streamingSidecar = await createStreamingSidecar(
    input.audioBuffer,
    audioMessage.mediaKey,
    audioMessage.fileEncSha256
  );

  const hasValidQuoted = Boolean(
    input.quotedMessage?.key?.id && input.quotedMessage?.message
  );

  const buildRelayContent = (withQuoted: boolean) => {
    const waMessage = generateWAMessageFromContent(chatId, visual, {
      userJid: sock.user!.id,
      ...(withQuoted ? { quoted: input.quotedMessage as WAMessage } : {}),
    });
    const content = waMessage.message as SoundStickerMarkedMessage | null | undefined;
    if (!content?.stickerMessage || !waMessage.key?.id) {
      throw new Error('Falha ao construir estrutura de conteúdo da figurinha com som.');
    }
    content.stickerMessage.isAnimated = input.isAnimated;
    content[SOUND_STICKER_BYTES] = buildSoundStickerWrapper(content.stickerMessage, audioMessage);
    return { messageId: waMessage.key.id, content };
  };

  try {
    const { messageId, content } = buildRelayContent(hasValidQuoted);
    await sock.relayMessage(chatId, content, { messageId });
    return messageId;
  } catch (err: any) {
    if (hasValidQuoted) {
      logger.warn(
        { err: err?.message },
        'Falha ao enviar Sound Sticker citando mensagem; tentando novamente sem citação...'
      );
      const { messageId, content } = buildRelayContent(false);
      await sock.relayMessage(chatId, content, { messageId });
      return messageId;
    }
    throw err;
  }
}
