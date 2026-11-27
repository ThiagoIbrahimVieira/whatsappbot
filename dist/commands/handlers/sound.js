import { mediaDownloader } from '../../whatsapp/media-downloader.js';
import { getEmbeddedAudioFromStickerMessage } from '../../whatsapp/sound-sticker.js';
import { extractPlayableAudio } from '../../media/audio-processor.js';
import { createJobDir, removeJobDir } from '../../utils/files.js';
import { generateJobId } from '../../utils/ids.js';
import { botState } from '../../control/bot-state.js';
const VISUAL_TYPES = new Set(['IMAGE', 'VIDEO', 'GIF', 'STICKER']);
/**
 * Monta um wrapper baixável pelo Baileys caso a mensagem citada ou enviada
 * seja áudio, vídeo ou figurinha com som embutido (tag 134).
 */
export function resolveAudioDownloadTarget(msg) {
    if (!msg)
        return null;
    if (msg.mediaType === 'AUDIO') {
        const rawMsg = msg.rawMessage;
        const wrapped = rawMsg?.message ? rawMsg : { key: { id: msg.id, remoteJid: msg.chatId }, message: rawMsg };
        return { message: wrapped, mediaType: 'AUDIO' };
    }
    if (msg.mediaType === 'STICKER') {
        const embeddedAudio = getEmbeddedAudioFromStickerMessage(msg.rawMediaMessage);
        if (embeddedAudio) {
            return {
                message: {
                    key: { id: msg.id, remoteJid: msg.chatId },
                    message: { audioMessage: embeddedAudio },
                },
                mediaType: 'AUDIO',
            };
        }
    }
    if (msg.mediaType === 'VIDEO') {
        const rawMsg = msg.rawMessage;
        const wrapped = rawMsg?.message ? rawMsg : { key: { id: msg.id, remoteJid: msg.chatId }, message: rawMsg };
        return { message: wrapped, mediaType: 'VIDEO' };
    }
    return null;
}
const SOUND_HELP_TEXT = [
    '🔊 *Como criar Figurinha com Som:*',
    '',
    '1️⃣ Envie um *vídeo* com a legenda */som* (ou responda a um vídeo com */som*)',
    '2️⃣ Responda a um *áudio/nota de voz* enviando uma *foto* com */som*',
    '3️⃣ Ou responda a uma *foto/figurinha* enviando um *áudio* com */som*',
    '',
    '💡 *Dicas:*',
    '• */som 5* — corta nos primeiros 5 segundos (máx. 10s)',
    '• */extrairsom* — extrai o áudio de um vídeo ou figurinha com som',
    '• No modo interativo, ao enviar vídeo escolha *🔊 Figurinha com som*!',
].join('\n');
export const handleSound = async (ctx) => {
    const firstArg = ctx.command.args[0]?.toLowerCase();
    // Permite alternar o modo automático de som pelo chat pessoal (/som on|off)
    if (ctx.isSelfChat && (firstArg === 'on' || firstArg === 'ativar' || firstArg === 'ligar')) {
        botState.updateSettings({ autoSound: true });
        await ctx.reply('🔊 *Som automático ativado!* Vídeos enviados no modo automático sairão como figurinha com som.');
        return;
    }
    if (ctx.isSelfChat && (firstArg === 'off' || firstArg === 'desligar' || firstArg === 'mudo')) {
        botState.updateSettings({ autoSound: false });
        await ctx.reply('🔇 *Som automático desativado!* Vídeos no modo automático voltarão a ser sem som (você ainda pode usar */som* quando quiser).');
        return;
    }
    const trimArg = ctx.command.args.find((a) => /^\d+(\.\d+)?$/.test(a));
    const trimSeconds = trimArg ? Math.max(1, Math.min(10, Number(trimArg))) : undefined;
    const own = ctx.message;
    const quoted = ctx.message.quotedMessage;
    const ownIsVisual = VISUAL_TYPES.has(own.mediaType);
    const quotedIsVisual = Boolean(quoted && VISUAL_TYPES.has(quoted.mediaType));
    // Caso 1: Mensagem visual anexada + áudio citado (ex: foto respondendo a um áudio com legenda /som)
    if (ownIsVisual && quoted) {
        const audioSource = resolveAudioDownloadTarget(quoted);
        if (audioSource && (quoted.mediaType === 'AUDIO' || quoted.mediaType === 'STICKER' || own.mediaType === 'IMAGE' || own.mediaType === 'GIF' || own.mediaType === 'STICKER')) {
            await ctx.processMedia({
                withSound: true,
                explicitSoundRequest: true,
                customAudioMessage: audioSource,
                ...(trimSeconds ? { trimSeconds } : {}),
            });
            return;
        }
    }
    // Caso 2: Áudio anexado respondendo a uma mídia visual
    if (own.mediaType === 'AUDIO' && quotedIsVisual) {
        const audioSource = resolveAudioDownloadTarget(own);
        await ctx.processMedia({
            withSound: true,
            explicitSoundRequest: true,
            customAudioMessage: audioSource,
            ...(trimSeconds ? { trimSeconds } : {}),
        });
        return;
    }
    // Caso 3: Vídeo ou GIF (anexado ou citado) -> extrai áudio do próprio vídeo
    const visualTarget = ownIsVisual ? own : quotedIsVisual ? quoted : undefined;
    if (visualTarget) {
        if (visualTarget.mediaType === 'VIDEO' || visualTarget.mediaType === 'GIF') {
            await ctx.processMedia({
                withSound: true,
                explicitSoundRequest: true,
                ...(trimSeconds ? { trimSeconds } : {}),
            });
            return;
        }
        if (visualTarget.mediaType === 'STICKER') {
            const embeddedAudio = resolveAudioDownloadTarget(visualTarget);
            if (embeddedAudio) {
                await ctx.processMedia({
                    withSound: true,
                    explicitSoundRequest: true,
                    customAudioMessage: embeddedAudio,
                    forceStatic: !visualTarget.rawMediaMessage || !Boolean(visualTarget.rawMediaMessage.isAnimated),
                });
                return;
            }
            await ctx.reply('ℹ️ Essa figurinha é estática/sem áudio. Para colocar som nela, *responda primeiro a um áudio* e envie a figurinha/foto com */som*!');
            return;
        }
        // É uma imagem sem áudio citado
        await ctx.reply('📸 Uma foto sozinha não tem som!\n\n👉 Para criar uma figurinha com som usando essa foto, *responda a um áudio/nota de voz* enviando a foto com */som* (ou mande um *vídeo* com */som*).');
        return;
    }
    await ctx.reply(SOUND_HELP_TEXT);
};
export const handleExtractAudio = async (ctx) => {
    if (!ctx.sendAudio) {
        await ctx.reply('❌ O envio de áudio não está disponível neste contexto.');
        return;
    }
    const target = ctx.message.quotedMessage && ctx.message.quotedMessage.mediaType !== 'UNKNOWN'
        ? ctx.message.quotedMessage
        : ctx.message;
    const audioSource = resolveAudioDownloadTarget(target);
    if (!audioSource) {
        await ctx.reply('🎵 Envie ou responda a um *vídeo* ou a uma *figurinha com som* usando */extrairsom* para receber o áudio separado!');
        return;
    }
    const asVoiceNote = ctx.command.name === 'voz' || ctx.command.name === 'ptt';
    const jobDir = await createJobDir(`audio-${generateJobId()}`);
    try {
        const downloaded = await mediaDownloader.download(audioSource.message, audioSource.mediaType, jobDir);
        const { audioBuffer, durationSeconds } = await extractPlayableAudio(downloaded.filePath, jobDir);
        await ctx.sendAudio(audioBuffer, {
            ptt: asVoiceNote,
            seconds: durationSeconds,
        });
    }
    catch (err) {
        const msg = err?.userFriendlyMessage || err?.message || '❌ Não foi possível extrair o áudio dessa mídia.';
        await ctx.reply(msg);
    }
    finally {
        await removeJobDir(jobDir);
    }
};
//# sourceMappingURL=sound.js.map