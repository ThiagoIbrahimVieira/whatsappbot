import type { CommandHandler } from '../../types/command.js';

export const handleRotate: CommandHandler = async (ctx) => {
  const target =
    ctx.message.quotedMessage && ctx.message.quotedMessage.mediaType !== 'UNKNOWN'
      ? ctx.message.quotedMessage
      : ctx.message;

  if (target.mediaType !== 'IMAGE') {
    await ctx.reply('❌ O comando */rotate* só pode ser aplicado em fotos ou stickers estáticos.');
    return;
  }

  const deg = Number(ctx.command.args[0]) || 90;
  await ctx.processMedia({ rotate: deg });
};

export const handleFlip: CommandHandler = async (ctx) => {
  const target =
    ctx.message.quotedMessage && ctx.message.quotedMessage.mediaType !== 'UNKNOWN'
      ? ctx.message.quotedMessage
      : ctx.message;

  if (target.mediaType !== 'IMAGE') {
    await ctx.reply('❌ O comando */flip* só pode ser aplicado em fotos ou stickers estáticos.');
    return;
  }

  await ctx.processMedia({ flip: true });
};

export const handleMirror: CommandHandler = async (ctx) => {
  const target =
    ctx.message.quotedMessage && ctx.message.quotedMessage.mediaType !== 'UNKNOWN'
      ? ctx.message.quotedMessage
      : ctx.message;

  if (target.mediaType !== 'IMAGE') {
    await ctx.reply('❌ O comando */mirror* só pode ser aplicado em fotos ou stickers estáticos.');
    return;
  }

  await ctx.processMedia({ mirror: true });
};

export const handleCrop: CommandHandler = async (ctx) => {
  const target =
    ctx.message.quotedMessage && ctx.message.quotedMessage.mediaType !== 'UNKNOWN'
      ? ctx.message.quotedMessage
      : ctx.message;

  if (!['IMAGE', 'VIDEO', 'GIF'].includes(target.mediaType)) {
    await ctx.reply('❌ O comando */crop* só pode ser aplicado em fotos, vídeos ou GIFs.');
    return;
  }

  const modeArg = (ctx.command.args[0] || 'square').toLowerCase();
  const cropMode: 'square' | 'portrait' | 'auto' | 'contain' =
    modeArg === 'portrait'
      ? 'portrait'
      : modeArg === 'auto'
      ? 'auto'
      : ['inteiro', 'full', 'contain', 'normal'].includes(modeArg)
      ? 'contain'
      : 'square';

  await ctx.processMedia({ crop: cropMode });
};

export const handleInteiro: CommandHandler = async (ctx) => {
  const target =
    ctx.message.quotedMessage && ctx.message.quotedMessage.mediaType !== 'UNKNOWN'
      ? ctx.message.quotedMessage
      : ctx.message;

  if (!['IMAGE', 'VIDEO', 'GIF'].includes(target.mediaType)) {
    await ctx.reply('❌ O comando */inteiro* só pode ser aplicado em fotos, vídeos ou GIFs.');
    return;
  }

  await ctx.processMedia({ crop: 'contain' });
};
