export type BackendAccessMode = 'all' | 'whitelist' | 'self';
/**
 * Identifica nomes genéricos/automáticos (ex: "VIP 2149", "Contato 1234", números crus)
 * que NÃO representam o nome real da pessoa.
 */
export declare function isPlaceholderContactName(name?: string | null): boolean;
export interface WhitelistContact {
    id: string;
    name: string;
    phone: string;
    addedDate: string;
    avatarColor?: string;
    totalConverted?: number;
}
export declare class AccessControlManager {
    private accessMode;
    private contacts;
    private whatsappDirectoryNames;
    constructor();
    private cleanPhone;
    private phonesMatch;
    private loadFromDisk;
    private saveToDisk;
    getAccessMode(): BackendAccessMode;
    setAccessMode(mode: BackendAccessMode): void;
    getContacts(): WhitelistContact[];
    addContact(name: string, phone: string): WhitelistContact;
    removeContact(idOrPhone: string): boolean;
    incrementConverted(phone: string): void;
    findContact(chatOrPhone: string, senderJid?: string): WhitelistContact | undefined;
    findContactName(chatOrPhone: string, senderJid?: string): string | undefined;
    /**
     * Armazena nomes reais recebidos via agenda/diretório do Baileys (contacts.upsert / history sync)
     * e promove automaticamente contatos salvos como placeholder ("VIP 2149", "Contato 1234", etc.).
     */
    ingestWhatsAppContacts(waContacts: Array<{
        id?: string;
        lid?: string;
        phoneNumber?: string;
        name?: string | null;
        notify?: string | null;
        verifiedName?: string | null;
    }>): void;
    findWhatsAppDirectoryName(chatOrPhone?: string, senderJid?: string): string | undefined;
    /**
     * Atualiza automaticamente o nome de um contato da whitelist caso ainda esteja
     * com marcador genérico (ex: "VIP 2149", "Contato 1234", "Cliente VIP").
     */
    learnContactNameIfPlaceholder(identifiers: Array<string | undefined>, realName?: string): boolean;
    isVip(chatId: string, senderJid: string, isSelfChat: boolean): boolean;
    /**
     * Avalia se uma mensagem é permitida com base nas regras de acesso.
     */
    isAllowed(chatId: string, senderJid: string, isSelfChat: boolean, isCommand?: boolean): {
        allowed: boolean;
        reason?: string;
    };
}
export declare const accessControl: AccessControlManager;
