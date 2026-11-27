import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../utils/logger.js';
import { config } from '../config/config.js';
import { botState } from './bot-state.js';
const PLACEHOLDER_NAME_REGEX = /^(?:vip|contato|contact|cliente(?:\s+vip)?|user|usuario|usuário|amigo|desconhecido|unknown|admin|bot|criador)?\s*[\d\s+\-()._@]*$/i;
/**
 * Identifica nomes genéricos/automáticos (ex: "VIP 2149", "Contato 1234", números crus)
 * que NÃO representam o nome real da pessoa.
 */
export function isPlaceholderContactName(name) {
    const trimmed = (name || '').trim();
    if (!trimmed)
        return true;
    if (/^[\d\s+\-()._@]+$/.test(trimmed))
        return true;
    if (PLACEHOLDER_NAME_REGEX.test(trimmed))
        return true;
    return false;
}
const DATA_DIR = path.resolve(process.cwd(), 'data');
const WHITELIST_FILE = path.join(DATA_DIR, 'whitelist.json');
const AVATAR_COLORS = [
    'bg-emerald-100 text-emerald-800',
    'bg-blue-100 text-blue-800',
    'bg-purple-100 text-purple-800',
    'bg-amber-100 text-amber-800',
    'bg-teal-100 text-teal-800',
    'bg-rose-100 text-rose-800',
];
export class AccessControlManager {
    accessMode = config.NODE_ENV === 'test' ? 'all' : 'whitelist';
    contacts = [];
    whatsappDirectoryNames = new Map();
    constructor() {
        this.loadFromDisk();
    }
    cleanPhone(phone) {
        return (phone || '').replace(/\D/g, '');
    }
    phonesMatch(aRaw, bRaw) {
        const a = this.cleanPhone(aRaw);
        const b = this.cleanPhone(bRaw);
        if (!a || !b)
            return false;
        if (a === b)
            return true;
        const minLen = Math.min(a.length, b.length);
        if (minLen >= 8 && (a.endsWith(b) || b.endsWith(a)))
            return true;
        // Compara sufixo de 8 dígitos para lidar com variação do 9º dígito brasileiro (55 DDD 9XXXX-XXXX vs XXXX-XXXX)
        return a.length >= 10 && b.length >= 10 && a.slice(-8) === b.slice(-8) && a.slice(0, 4) === b.slice(0, 4);
    }
    loadFromDisk() {
        try {
            if (fs.existsSync(WHITELIST_FILE)) {
                const raw = fs.readFileSync(WHITELIST_FILE, 'utf-8');
                const data = JSON.parse(raw);
                if (config.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'test' && data.accessMode) {
                    this.accessMode = data.accessMode;
                }
                if (Array.isArray(data.contacts))
                    this.contacts = data.contacts;
                logger.info({ count: this.contacts.length, mode: this.accessMode }, 'Controle de acesso e contatos carregados do disco');
            }
        }
        catch (err) {
            logger.warn({ err }, 'Não foi possível carregar whitelist.json do disco, iniciando vazio');
        }
    }
    saveToDisk() {
        if (config.NODE_ENV === 'test' || process.env.NODE_ENV === 'test')
            return;
        try {
            if (!fs.existsSync(DATA_DIR)) {
                fs.mkdirSync(DATA_DIR, { recursive: true });
            }
            const payload = {
                accessMode: this.accessMode,
                contacts: this.contacts,
            };
            fs.writeFileSync(WHITELIST_FILE, JSON.stringify(payload, null, 2), 'utf-8');
        }
        catch (err) {
            logger.error({ err }, 'Erro ao salvar whitelist.json no disco');
        }
    }
    getAccessMode() {
        return this.accessMode;
    }
    setAccessMode(mode) {
        this.accessMode = mode;
        this.saveToDisk();
        logger.info({ mode }, `Modo de acesso alterado para: ${mode}`);
    }
    getContacts() {
        return [...this.contacts];
    }
    addContact(name, phone) {
        const cleanNumber = this.cleanPhone(phone);
        const existingIndex = this.contacts.findIndex((c) => this.cleanPhone(c.phone) === cleanNumber);
        const now = new Date();
        const dateFormatted = now.toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
        });
        if (existingIndex >= 0) {
            const existing = this.contacts[existingIndex];
            const incomingName = (name || '').trim();
            if (incomingName && (!isPlaceholderContactName(incomingName) || isPlaceholderContactName(existing.name))) {
                existing.name = incomingName;
            }
            this.saveToDisk();
            return existing;
        }
        const color = AVATAR_COLORS[this.contacts.length % AVATAR_COLORS.length];
        const cleanIncoming = (name || '').trim();
        const learnedDirName = this.findWhatsAppDirectoryName(cleanNumber);
        const resolvedInitialName = !isPlaceholderContactName(cleanIncoming)
            ? cleanIncoming
            : learnedDirName || cleanIncoming || `Contato ${cleanNumber.slice(-4)}`;
        const newContact = {
            id: `contact-${Date.now()}`,
            name: resolvedInitialName,
            phone: phone.trim(),
            addedDate: dateFormatted,
            avatarColor: color,
            totalConverted: 0,
        };
        this.contacts.unshift(newContact);
        this.saveToDisk();
        logger.info({ newContact }, 'Novo contato adicionado à whitelist');
        return newContact;
    }
    removeContact(idOrPhone) {
        const cleanTarget = this.cleanPhone(idOrPhone);
        const initialLen = this.contacts.length;
        this.contacts = this.contacts.filter((c) => c.id !== idOrPhone && this.cleanPhone(c.phone) !== cleanTarget);
        const removed = this.contacts.length < initialLen;
        if (removed) {
            this.saveToDisk();
            logger.info({ idOrPhone }, 'Contato removido da whitelist');
        }
        return removed;
    }
    incrementConverted(phone) {
        const contact = this.findContact(phone);
        if (contact) {
            contact.totalConverted = (contact.totalConverted || 0) + 1;
            this.saveToDisk();
        }
    }
    findContact(chatOrPhone, senderJid) {
        const candidates = [chatOrPhone, senderJid]
            .filter((v) => Boolean(v))
            .map((v) => v.split(':')[0].split('@')[0]);
        return this.contacts.find((c) => {
            const cPhone = this.cleanPhone(c.phone);
            if (!cPhone)
                return false;
            return candidates.some((cand) => this.phonesMatch(cand, cPhone));
        });
    }
    findContactName(chatOrPhone, senderJid) {
        const contact = this.findContact(chatOrPhone, senderJid);
        const name = contact?.name?.trim();
        if (name && !isPlaceholderContactName(name)) {
            return name;
        }
        return undefined;
    }
    /**
     * Armazena nomes reais recebidos via agenda/diretório do Baileys (contacts.upsert / history sync)
     * e promove automaticamente contatos salvos como placeholder ("VIP 2149", "Contato 1234", etc.).
     */
    ingestWhatsAppContacts(waContacts) {
        if (!Array.isArray(waContacts) || waContacts.length === 0)
            return;
        let updatedWhitelist = false;
        for (const entry of waContacts) {
            const preferredName = [entry.name, entry.notify, entry.verifiedName]
                .map((v) => (v || '').trim())
                .find((v) => !isPlaceholderContactName(v));
            if (!preferredName)
                continue;
            const identifiers = [entry.id, entry.lid, entry.phoneNumber].filter((v) => Boolean(v));
            for (const rawId of identifiers) {
                const bare = rawId.split(':')[0].split('@')[0];
                if (rawId)
                    this.whatsappDirectoryNames.set(rawId.toLowerCase(), preferredName);
                if (bare)
                    this.whatsappDirectoryNames.set(bare, preferredName);
                const digits = this.cleanPhone(bare);
                if (digits)
                    this.whatsappDirectoryNames.set(digits, preferredName);
            }
            const existing = this.findContact(entry.phoneNumber || entry.id || '', entry.lid);
            if (existing && isPlaceholderContactName(existing.name)) {
                existing.name = preferredName;
                updatedWhitelist = true;
            }
        }
        if (updatedWhitelist) {
            this.saveToDisk();
        }
    }
    findWhatsAppDirectoryName(chatOrPhone, senderJid) {
        const candidates = [chatOrPhone, senderJid].filter((v) => Boolean(v));
        for (const raw of candidates) {
            const lower = raw.toLowerCase();
            const bare = raw.split(':')[0].split('@')[0];
            const digits = this.cleanPhone(bare);
            const direct = this.whatsappDirectoryNames.get(lower) ||
                this.whatsappDirectoryNames.get(bare) ||
                this.whatsappDirectoryNames.get(digits);
            if (direct && !isPlaceholderContactName(direct)) {
                return direct;
            }
            if (digits.length >= 8) {
                for (const [k, v] of this.whatsappDirectoryNames.entries()) {
                    if (this.phonesMatch(k, digits) && !isPlaceholderContactName(v)) {
                        return v;
                    }
                }
            }
        }
        return undefined;
    }
    /**
     * Atualiza automaticamente o nome de um contato da whitelist caso ainda esteja
     * com marcador genérico (ex: "VIP 2149", "Contato 1234", "Cliente VIP").
     */
    learnContactNameIfPlaceholder(identifiers, realName) {
        const trimmed = (realName || '').trim();
        if (isPlaceholderContactName(trimmed))
            return false;
        for (const id of identifiers) {
            if (!id)
                continue;
            const bare = id.split(':')[0].split('@')[0];
            const digits = this.cleanPhone(bare);
            this.whatsappDirectoryNames.set(id.toLowerCase(), trimmed);
            if (bare)
                this.whatsappDirectoryNames.set(bare, trimmed);
            if (digits)
                this.whatsappDirectoryNames.set(digits, trimmed);
        }
        for (const id of identifiers) {
            if (!id)
                continue;
            const contact = this.findContact(id);
            if (contact && isPlaceholderContactName(contact.name)) {
                contact.name = trimmed;
                this.saveToDisk();
                logger.info({ phone: contact.phone, learnedName: trimmed }, 'Nome real do contato atualizado na whitelist');
                return true;
            }
        }
        return false;
    }
    isVip(chatId, senderJid, isSelfChat) {
        if (isSelfChat)
            return true;
        return Boolean(this.findContact(chatId, senderJid));
    }
    /**
     * Avalia se uma mensagem é permitida com base nas regras de acesso.
     */
    isAllowed(chatId, senderJid, isSelfChat, isCommand = false) {
        // 1. Thiago conversando com ele mesmo (ou self-chat) sempre tem permissão total
        if (isSelfChat) {
            return { allowed: true };
        }
        // 2. Modo Apenas Eu: ninguém além de Thiago tem permissão
        if (this.accessMode === 'self') {
            return { allowed: false, reason: 'Access set to Only Me' };
        }
        // 3. Se freemium estiver ativo, permite interação (a cota diária de stickers é validada no messageRouter)
        const settings = botState.getSettings();
        if (settings.freemiumEnabled || this.accessMode === 'all') {
            return { allowed: true };
        }
        // 4. Modo Liberados / Whitelist estrito (sem freemium):
        if (this.accessMode === 'whitelist') {
            const isVipUser = this.isVip(chatId, senderJid, isSelfChat);
            if (!isVipUser) {
                if (isCommand)
                    return { allowed: true };
                return { allowed: false, reason: 'User not on Whitelist' };
            }
            return { allowed: true };
        }
        return { allowed: true };
    }
}
export const accessControl = new AccessControlManager();
//# sourceMappingURL=access-control.js.map