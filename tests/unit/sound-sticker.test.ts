import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { encryptedStream, proto, type WASocket } from '@whiskeysockets/baileys';
import {
  buildSoundStickerWrapper,
  createStreamingSidecar,
  extractWireLengthFields,
  getEmbeddedAudioFromStickerMessage,
  installSoundStickerProtoHooks,
  sendSoundSticker,
  SOUND_STICKER_BYTES,
  type SoundStickerMarkedMessage,
} from '../../src/whatsapp/sound-sticker.js';
import { stickerSender } from '../../src/whatsapp/sticker-sender.js';
import { parseCommand } from '../../src/commands/command-parser.js';
import { detectMedia, extractContextInfo } from '../../src/media/media-detector.js';
import { messageRouter } from '../../src/whatsapp/message-router.js';
import { mediaDownloader } from '../../src/whatsapp/media-downloader.js';
import { stickerProcessor } from '../../src/media/sticker-processor.js';
import { botState } from '../../src/control/bot-state.js';
import { accessControl } from '../../src/control/access-control.js';
import { recentMessages } from '../../src/utils/cache.js';

describe('Sound Sticker Protocol (Tag 134 + StreamingSidecar)', () => {
  beforeEach(() => {
    installSoundStickerProtoHooks();
    recentMessages.clear();
  });

  it('mensagens comuns permanecem inalteradas após instalar os hooks protobuf', () => {
    const sample = {
      conversation: 'teste comum',
      stickerMessage: { mimetype: 'image/webp', isAnimated: true, width: 512, height: 512 },
    };

    const bytes = proto.Message.encode(sample).finish();
    expect(extractWireLengthFields(bytes, 134)).toHaveLength(0);
    expect(extractWireLengthFields(bytes, 26)).toHaveLength(1);

    const decoded = proto.Message.decode(bytes);
    expect(decoded.conversation).toBe('teste comum');
    expect(decoded.stickerMessage?.mimetype).toBe('image/webp');
    expect(getEmbeddedAudioFromStickerMessage(decoded.stickerMessage)).toBeNull();
  });

  it('empacota mensagem marcada em 134 > 1 > 26 > (Sticker + Audio 26), sobrevive a spread e decodifica no receptor', () => {
    const sticker: proto.Message.IStickerMessage = {
      mimetype: 'image/webp',
      isAnimated: true,
      width: 512,
      height: 512,
    };
    const audio: proto.Message.IAudioMessage = {
      mimetype: 'audio/ogg; codecs=opus',
      seconds: 4,
      streamingSidecar: Buffer.alloc(10, 0x5a),
    };

    const msg: SoundStickerMarkedMessage = {
      stickerMessage: sticker,
      messageContextInfo: {},
      [SOUND_STICKER_BYTES]: buildSoundStickerWrapper(sticker, audio),
    };

    const checkWireAndRoundTrip = (encodedBytes: Uint8Array) => {
      // Tag 26 não pode ficar no nível raiz da proto.Message
      expect(extractWireLengthFields(encodedBytes, 26)).toHaveLength(0);
      const tag134List = extractWireLengthFields(encodedBytes, 134);
      expect(tag134List).toHaveLength(1);

      const innerMsgList = extractWireLengthFields(tag134List[0], 1);
      expect(innerMsgList).toHaveLength(1);

      const stickerList = extractWireLengthFields(innerMsgList[0], 26);
      expect(stickerList).toHaveLength(1);

      const audioList = extractWireLengthFields(stickerList[0], 26);
      expect(audioList).toHaveLength(1);

      // Valida o decode via hook na entrada
      const decoded = proto.Message.decode(encodedBytes);
      expect(decoded.stickerMessage).toBeDefined();
      expect(decoded.stickerMessage?.isAnimated).toBe(true);
      const embedded = getEmbeddedAudioFromStickerMessage(decoded.stickerMessage);
      expect(embedded).not.toBeNull();
      expect(embedded?.mimetype).toBe('audio/ogg; codecs=opus');
      expect(embedded?.seconds).toBe(4);
    };

    checkWireAndRoundTrip(proto.Message.encode(msg).finish());

    // Simula spread interno do Baileys
    checkWireAndRoundTrip(proto.Message.encode({ ...msg, conversation: undefined }).finish());

    // Simula cópia para outros aparelhos (deviceSentMessage tag 31 -> 2)
    const deviceWrapped = proto.Message.encode({
      deviceSentMessage: {
        destinationJid: '5511999999999@s.whatsapp.net',
        message: msg,
      },
    }).finish();
    const deviceFields = extractWireLengthFields(deviceWrapped, 31);
    expect(deviceFields).toHaveLength(1);
    const innerDeviceMsg = extractWireLengthFields(deviceFields[0], 2);
    expect(innerDeviceMsg).toHaveLength(1);
    checkWireAndRoundTrip(innerDeviceMsg[0]);
  });

  it('gera streamingSidecar com 10 bytes por bloco de 64 KiB e rejeita hash incorreto', async () => {
    for (const size of [4_096, 70_000]) {
      const audio = randomBytes(size);
      const { mediaKey, fileEncSha256 } = await encryptedStream(audio, 'audio');
      const sidecar = await createStreamingSidecar(audio, mediaKey, fileEncSha256);

      const expectedBlocks = Math.ceil((size + 16 - (size % 16)) / 65_536);
      expect(sidecar.length).toBe(expectedBlocks * 10);

      await expect(
        createStreamingSidecar(audio, mediaKey, Buffer.alloc(32, 0))
      ).rejects.toThrow();
    }
  });

  it('sendSoundSticker realiza upload duplo (sticker + audio) e envia tag 134 via relayMessage', async () => {
    const uploads: string[] = [];
    let relayedBytes: Uint8Array | undefined;

    const mockSock = {
      user: { id: '5511911112222@s.whatsapp.net' },
      waUploadToServer: vi.fn(async (_path: string, opts: { mediaType: string }) => {
        uploads.push(opts.mediaType);
        return { mediaUrl: 'https://mmg.whatsapp.net/test', directPath: '/v/t62/test' };
      }),
      relayMessage: vi.fn(async (_jid: string, content: proto.IMessage) => {
        relayedBytes = proto.Message.encode(content).finish();
        return 'relayed-id';
      }),
    } as unknown as WASocket;

    const quoted = {
      key: { id: 'MSG-ORIG-1', remoteJid: '5511988887777@s.whatsapp.net' },
      message: { videoMessage: { mimetype: 'video/mp4' } },
    };

    const msgId = await sendSoundSticker(mockSock, '5511988887777@s.whatsapp.net', {
      stickerBuffer: Buffer.from('RIFF....WEBPVP8 '),
      audioBuffer: Buffer.from('OggS-fake-opus-stream'),
      durationMs: 3200,
      isAnimated: true,
      quotedMessage: quoted,
    });

    expect(msgId).toBeTruthy();
    expect(uploads).toHaveLength(2);
    expect(uploads).toContain('sticker');
    expect(uploads).toContain('audio');
    expect(relayedBytes).toBeDefined();

    const decoded = proto.Message.decode(relayedBytes!);
    expect(decoded.stickerMessage?.width).toBe(512);
    expect(decoded.stickerMessage?.height).toBe(512);
    expect(decoded.stickerMessage?.contextInfo?.stanzaId).toBe('MSG-ORIG-1');
    const embeddedAudio = getEmbeddedAudioFromStickerMessage(decoded.stickerMessage);
    expect(embeddedAudio?.mimetype).toBe('audio/ogg; codecs=opus');
    expect(embeddedAudio?.seconds).toBe(4);
    expect(embeddedAudio?.streamingSidecar?.length).toBe(10);
  });

  it('stickerSender faz fallback seguro para figurinha padrão se sendSoundSticker falhar', async () => {
    const mockSock: any = {
      // Sem waUploadToServer para simular falha do transporte tag 134
      sendMessage: vi.fn().mockResolvedValue({ key: { id: 'fallback-1' } }),
    };

    const res = await stickerSender.sendSticker(
      mockSock,
      '5511988887777@s.whatsapp.net',
      Buffer.from('webp-data'),
      undefined,
      {
        isAnimated: true,
        audioBuffer: Buffer.from('ogg-data'),
        audioDurationMs: 2000,
      }
    );

    expect(res.sentWithSound).toBe(false);
    expect(mockSock.sendMessage).toHaveBeenCalledTimes(1);
  });
});

describe('Sound Commands & Routing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('command-parser reconhece /som, !som, /fs, /figsom, /extrairsom e /toaudio', () => {
    for (const cmd of ['som', 'fs', 'figsom', 'extrairsom', 'toaudio', 'tomp3', 'voz']) {
      const parsed = parseCommand(`/${cmd}`);
      expect(parsed.isCommand).toBe(true);
      expect(parsed.name).toBe(cmd);
    }
    expect(parseCommand('!som').name).toBe('som');
  });

  it('extractContextInfo extrai citação mesmo quando o quote vem dentro de imageMessage ou audioMessage', () => {
    const imgWithQuote = {
      message: {
        imageMessage: {
          mimetype: 'image/jpeg',
          caption: '/som',
          contextInfo: {
            stanzaId: 'quoted-audio-1',
            quotedMessage: { audioMessage: { mimetype: 'audio/ogg; codecs=opus' } },
          },
        },
      },
    };

    const ctx = extractContextInfo(imgWithQuote);
    expect(ctx?.stanzaId).toBe('quoted-audio-1');
    expect(detectMedia(ctx?.quotedMessage).type).toBe('AUDIO');
  });

  it('roteia foto com legenda /som citando áudio combinando o alvo visual com o áudio citado', async () => {
    recentMessages.clear();
    botState.setProcessingMode('automatic');
    accessControl.setAccessMode('all');

    const mockSock: any = {
      user: { id: '5511911112222@s.whatsapp.net' },
      sendMessage: vi.fn().mockResolvedValue({ key: { id: 'sent-1' } }),
      updateMediaMessage: vi.fn(),
    };

    const dlSpy = vi.spyOn(mediaDownloader, 'download')
      .mockResolvedValueOnce({ filePath: '/tmp/foto.jpg', buffer: Buffer.from('jpg'), sizeBytes: 100 })
      .mockResolvedValueOnce({ filePath: '/tmp/audio.ogg', buffer: Buffer.from('ogg'), sizeBytes: 100 });

    const procSpy = vi.spyOn(stickerProcessor, 'process').mockResolvedValue({
      outputPath: '/tmp/out.webp',
      outputBuffer: Buffer.from('webp'),
      mimetype: 'image/webp',
      isAnimated: false,
      width: 512,
      height: 512,
      sizeBytes: 500,
      processingTimeMs: 25,
      audioBuffer: Buffer.from('ogg'),
      audioDurationMs: 3000,
      hasSound: true,
    });

    vi.spyOn(stickerSender, 'sendSticker').mockResolvedValue({ sentWithSound: true });
    vi.spyOn(stickerSender, 'sendText').mockResolvedValue();

    const msg = {
      key: {
        id: 'cmd-som-combo-1',
        remoteJid: '5511999998888@s.whatsapp.net',
        fromMe: false,
      },
      message: {
        imageMessage: {
          mimetype: 'image/jpeg',
          caption: '/som',
          contextInfo: {
            stanzaId: 'quoted-audio-id',
            participant: '5511999998888@s.whatsapp.net',
            quotedMessage: {
              audioMessage: { mimetype: 'audio/ogg; codecs=opus' },
            },
          },
        },
      },
    };

    await messageRouter.handleMessage(mockSock, msg);

    expect(dlSpy).toHaveBeenCalledTimes(2);
    expect(procSpy).toHaveBeenCalledWith(
      'IMAGE',
      '/tmp/foto.jpg',
      expect.any(String),
      expect.objectContaining({
        withSound: true,
        customAudioPath: '/tmp/audio.ogg',
      })
    );
    expect(stickerSender.sendSticker).toHaveBeenCalledWith(
      mockSock,
      '5511999998888@s.whatsapp.net',
      expect.any(Buffer),
      msg,
      expect.objectContaining({
        isAnimated: false,
        audioBuffer: Buffer.from('ogg'),
        audioDurationMs: 3000,
      })
    );
  });

  it('roteia áudio respondendo a uma foto no modo automático combinando em Figurinha com Som', async () => {
    recentMessages.clear();
    botState.setProcessingMode('automatic');
    botState.updateSettings({ autoSound: true });
    accessControl.setAccessMode('all');

    const mockSock: any = {
      user: { id: '5511911112222@s.whatsapp.net' },
      sendMessage: vi.fn().mockResolvedValue({ key: { id: 'sent-combo-audio' } }),
      updateMediaMessage: vi.fn(),
    };

    vi.spyOn(mediaDownloader, 'download')
      .mockResolvedValueOnce({ filePath: '/tmp/citada.jpg', buffer: Buffer.from('jpg'), sizeBytes: 100 })
      .mockResolvedValueOnce({ filePath: '/tmp/voz.ogg', buffer: Buffer.from('ogg'), sizeBytes: 100 });

    const procSpy = vi.spyOn(stickerProcessor, 'process').mockResolvedValue({
      outputPath: '/tmp/out.webp',
      outputBuffer: Buffer.from('webp'),
      mimetype: 'image/webp',
      isAnimated: false,
      width: 512,
      height: 512,
      sizeBytes: 500,
      processingTimeMs: 22,
      audioBuffer: Buffer.from('ogg'),
      audioDurationMs: 2500,
      hasSound: true,
    });

    vi.spyOn(stickerSender, 'sendSticker').mockResolvedValue({ sentWithSound: true });
    vi.spyOn(stickerSender, 'sendText').mockResolvedValue();

    const audioReplyMsg = {
      key: {
        id: 'audio-reply-to-photo-1',
        remoteJid: '5511999998888@s.whatsapp.net',
        fromMe: false,
      },
      message: {
        audioMessage: {
          mimetype: 'audio/ogg; codecs=opus',
          ptt: true,
          contextInfo: {
            stanzaId: 'quoted-photo-id',
            participant: '5511999998888@s.whatsapp.net',
            quotedMessage: {
              imageMessage: { mimetype: 'image/jpeg' },
            },
          },
        },
      },
    };

    await messageRouter.handleMessage(mockSock, audioReplyMsg);

    expect(procSpy).toHaveBeenCalledWith(
      'IMAGE',
      '/tmp/citada.jpg',
      expect.any(String),
      expect.objectContaining({
        withSound: true,
        customAudioPath: '/tmp/voz.ogg',
      })
    );
    expect(stickerSender.sendSticker).toHaveBeenCalledWith(
      mockSock,
      '5511999998888@s.whatsapp.net',
      expect.any(Buffer),
      audioReplyMsg,
      expect.objectContaining({
        audioBuffer: Buffer.from('ogg'),
      })
    );
  });
});
