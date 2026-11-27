/**
 * Monta os metadados EXIF finais (Feita por + Criado por) respeitando
 * o nome configurado para o número e os créditos configurados do bot.
 */
export declare function buildStickerExifMetadata(params: {
    creatorName?: string;
    replyWithAuthor?: boolean;
    configuredPackName?: string;
    configuredAuthorName?: string;
}): {
    packName: string;
    authorName: string;
};
/**
 * Cria o chunk EXIF para figurinhas do WhatsApp contendo o nome do pacote e autor.
 */
export declare function createStickerExif(packName?: string, author?: string): Buffer;
/**
 * Injeta o chunk EXIF em um buffer de imagem WebP de forma compatível com a especificação
 * oficial de contêiner RIFF/WebP (garante VP8X com flag EXIF 0x08 e posicionamento correto).
 * Compatível com WebP estático e WebP animado.
 */
export declare function addExifToWebp(webpBuffer: Buffer, packName?: string, author?: string): Promise<Buffer>;
