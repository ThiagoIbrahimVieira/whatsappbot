import { accessControl, isPlaceholderContactName } from '../../control/access-control.js';
import { whatsappClient } from '../../whatsapp/client.js';
import { logger } from '../../utils/logger.js';
const APPROVE_PLAN_FLAGS = new Set([
    'perm',
    'permanente',
    'mestre',
    'vita',
    'vitalicio',
    'vitalício',
    'vip',
    'mensal',
    'pro',
]);
export const handleApprove = async (ctx) => {
    // Apenas Thiago (dono / admin do bot) pode executar o comando /aprovar
    const isSelf = ctx.isSelfChat || ctx.message.fromMe;
    if (!isSelf) {
        await ctx.reply('❌ Este comando é exclusivo para o administrador do bot.');
        return;
    }
    let targetPhone = '';
    let targetName = 'Cliente VIP';
    // 1. Verifica se citou / respondeu a uma mensagem de outro usuário
    const raw = ctx.message.rawMessage;
    const contextInfo = raw?.extendedTextMessage?.contextInfo ||
        raw?.imageMessage?.contextInfo ||
        raw?.videoMessage?.contextInfo ||
        raw?.message?.extendedTextMessage?.contextInfo;
    if (contextInfo?.participant) {
        targetPhone = contextInfo.participant.split('@')[0].split(':')[0];
    }
    else if (contextInfo?.remoteJid && !contextInfo.remoteJid.endsWith('@g.us')) {
        targetPhone = contextInfo.remoteJid.split('@')[0].split(':')[0];
    }
    // 2. Se não citou mensagem, verifica se passou o número por argumento: /aprovar 5511999998888
    if (!targetPhone && ctx.command.args.length > 0) {
        const candidate = ctx.command.args[0].replace(/\D/g, '');
        if (candidate.length >= 8) {
            targetPhone = candidate;
        }
    }
    // 3. Se estiver em um chat privado (não grupo), usa o próprio contato do chat
    if (!targetPhone && !ctx.message.isGroup && ctx.message.chatId && !ctx.isSelfChat) {
        targetPhone = ctx.message.chatId.split('@')[0].split(':')[0];
    }
    if (!targetPhone) {
        await ctx.reply('⚠️ *Como usar o /aprovar:*\n\n' +
            '1️⃣ *Opção 1:* Responda (cite) o comprovante do cliente com `/aprovar`\n' +
            '2️⃣ *Opção 2:* Digite `/aprovar [número_com_ddd]` (ex: `/aprovar 11999998888`)');
        return;
    }
    // Tenta extrair o nome real da pessoa pelos argumentos (/aprovar 11999998888 Nome), agenda do WhatsApp ou remetente
    const explicitNameParts = ctx.command.args.filter((arg) => {
        const cleanDigits = arg.replace(/\D/g, '');
        if (cleanDigits.length >= 8 && cleanDigits === targetPhone.replace(/\D/g, ''))
            return false;
        if (APPROVE_PLAN_FLAGS.has(arg.toLowerCase()))
            return false;
        return true;
    });
    const explicitName = explicitNameParts.join(' ').trim();
    // Normaliza telefone com 55 se necessário
    let cleanNumber = targetPhone.replace(/\D/g, '');
    if (cleanNumber.length === 10 || cleanNumber.length === 11) {
        cleanNumber = `55${cleanNumber}`;
    }
    // Determina se é permanente ou mensal
    const isPermanent = ctx.command.args.some((a) => a.toLowerCase().includes('perm') || a.toLowerCase().includes('mestre') || a.toLowerCase().includes('vita')) || true; // Por padrão, libera permanente/ilimitado
    const quotedPushName = ctx.message.quotedMessage?.rawMessage?.pushName;
    const senderRealName = !ctx.isSelfChat ? ctx.senderName : undefined;
    const existingRealName = accessControl.findContactName(cleanNumber);
    const directoryName = accessControl.findWhatsAppDirectoryName(cleanNumber, ctx.message.chatId);
    const candidateNames = [explicitName, existingRealName, directoryName, quotedPushName, senderRealName];
    const resolvedRealName = candidateNames.find((n) => !isPlaceholderContactName(n));
    targetName = resolvedRealName || `Cliente VIP`;
    accessControl.addContact(targetName, cleanNumber);
    logger.info({ cleanNumber, isPermanent }, 'Usuário aprovado como VIP via comando /aprovar');
    // Envia mensagem de confirmação para o Thiago
    await ctx.reply(`✅ *PAGAMENTO APROVADO COM SUCESSO!*\n\n` +
        `👤 *Cliente:* +${cleanNumber}\n` +
        `👑 *Status:* VIP Ilimitado Ativado\n\n` +
        `O cliente já pode criar figurinhas sem nenhum limite diário!`);
    // Envia mensagem comemorativa para o cliente no privado dele
    const sock = whatsappClient.getSocket();
    if (sock) {
        const clientJid = `${cleanNumber}@s.whatsapp.net`;
        const congratulationText = `🎉 *PAGAMENTO CONFIRMADO!* 🎉\n\n` +
            `Olá! Seu pagamento via Pix foi verificado e o seu plano *👑 VIP Ilimitado* já está ativo na sua conta!\n\n` +
            `✨ *Seus Benefícios Liberados:* \n` +
            `• Figurinhas infinitas sem nenhum limite diário\n` +
            `• Suporte a fotos, vídeos e GIFs animados\n` +
            `• Prioridade máxima no processamento\n\n` +
            `Envie fotos ou vídeos a qualquer momento para transformar em figurinhas. Obrigado pelo apoio e divirta-se! 🚀`;
        try {
            await sock.sendMessage(clientJid, { text: congratulationText });
        }
        catch (err) {
            logger.warn({ err: err?.message, clientJid }, 'Não foi possível enviar mensagem automática para o cliente');
        }
    }
};
//# sourceMappingURL=approve.js.map