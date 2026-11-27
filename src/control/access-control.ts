import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../utils/logger.js';
import { config } from '../config/config.js';
import { botState } from './bot-state.js';

export type BackendAccessMode = 'all' | 'whitelist' | 'self';

export interface WhitelistContact {
  id: string;
  name: string;
  phone: string;
  addedDate: string;
  avatarColor?: string;
  totalConverted?: number;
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
  private accessMode: BackendAccessMode = config.NODE_ENV === 'test' ? 'all' : 'whitelist';
  private contacts: WhitelistContact[] = [];

  constructor() {
    this.loadFromDisk();
  }

  private cleanPhone(phone: string): string {
    return (phone || '').replace(/\D/g, '');
  }

  private phonesMatch(aRaw: string, bRaw: string): boolean {
    const a = this.cleanPhone(aRaw);
    const b = this.cleanPhone(bRaw);
    if (!a || !b) return false;
    if (a === b) return true;
    const minLen = Math.min(a.length, b.length);
    if (minLen >= 8 && (a.endsWith(b) || b.endsWith(a))) return true;
    // Compara sufixo de 8 dígitos para lidar com variação do 9º dígito brasileiro (55 DDD 9XXXX-XXXX vs XXXX-XXXX)
    return a.length >= 10 && b.length >= 10 && a.slice(-8) === b.slice(-8) && a.slice(0, 4) === b.slice(0, 4);
  }

  private loadFromDisk(): void {
    try {
      if (fs.existsSync(WHITELIST_FILE)) {
        const raw = fs.readFileSync(WHITELIST_FILE, 'utf-8');
        const data = JSON.parse(raw);
        if (config.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'test' && data.accessMode) {
          this.accessMode = data.accessMode;
        }
        if (Array.isArray(data.contacts)) this.contacts = data.contacts;
        logger.info(
          { count: this.contacts.length, mode: this.accessMode },
          'Controle de acesso e contatos carregados do disco'
        );
      }
    } catch (err) {
      logger.warn({ err }, 'Não foi possível carregar whitelist.json do disco, iniciando vazio');
    }
  }

  private saveToDisk(): void {
    if (config.NODE_ENV === 'test' || process.env.NODE_ENV === 'test') return;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const payload = {
        accessMode: this.accessMode,
        contacts: this.contacts,
      };
      fs.writeFileSync(WHITELIST_FILE, JSON.stringify(payload, null, 2), 'utf-8');
    } catch (err) {
      logger.error({ err }, 'Erro ao salvar whitelist.json no disco');
    }
  }

  public getAccessMode(): BackendAccessMode {
    return this.accessMode;
  }

  public setAccessMode(mode: BackendAccessMode): void {
    this.accessMode = mode;
    this.saveToDisk();
    logger.info({ mode }, `Modo de acesso alterado para: ${mode}`);
  }

  public getContacts(): WhitelistContact[] {
    return [...this.contacts];
  }

  public addContact(name: string, phone: string): WhitelistContact {
    const cleanNumber = this.cleanPhone(phone);
    const existingIndex = this.contacts.findIndex(
      (c) => this.cleanPhone(c.phone) === cleanNumber
    );

    const now = new Date();
    const dateFormatted = now.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    if (existingIndex >= 0) {
      const existing = this.contacts[existingIndex];
      existing.name = name || existing.name;
      this.saveToDisk();
      return existing;
    }

    const color = AVATAR_COLORS[this.contacts.length % AVATAR_COLORS.length];
    const newContact: WhitelistContact = {
      id: `contact-${Date.now()}`,
      name: name.trim() || `Contato ${cleanNumber.slice(-4)}`,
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

  public removeContact(idOrPhone: string): boolean {
    const cleanTarget = this.cleanPhone(idOrPhone);
    const initialLen = this.contacts.length;

    this.contacts = this.contacts.filter(
      (c) => c.id !== idOrPhone && this.cleanPhone(c.phone) !== cleanTarget
    );

    const removed = this.contacts.length < initialLen;
    if (removed) {
      this.saveToDisk();
      logger.info({ idOrPhone }, 'Contato removido da whitelist');
    }
    return removed;
  }

  public incrementConverted(phone: string): void {
    const contact = this.findContact(phone);
    if (contact) {
      contact.totalConverted = (contact.totalConverted || 0) + 1;
      this.saveToDisk();
    }
  }

  public findContact(chatOrPhone: string, senderJid?: string): WhitelistContact | undefined {
    const candidates = [chatOrPhone, senderJid]
      .filter((v): v is string => Boolean(v))
      .map((v) => v.split(':')[0].split('@')[0]);

    return this.contacts.find((c) => {
      const cPhone = this.cleanPhone(c.phone);
      if (!cPhone) return false;
      return candidates.some((cand) => this.phonesMatch(cand, cPhone));
    });
  }

  public findContactName(chatOrPhone: string, senderJid?: string): string | undefined {
    const contact = this.findContact(chatOrPhone, senderJid);
    const name = contact?.name?.trim();
    return name || undefined;
  }

  public isVip(chatId: string, senderJid: string, isSelfChat: boolean): boolean {
    if (isSelfChat) return true;
    return Boolean(this.findContact(chatId, senderJid));
  }

  /**
   * Avalia se uma mensagem é permitida com base nas regras de acesso.
   */
  public isAllowed(
    chatId: string,
    senderJid: string,
    isSelfChat: boolean,
    isCommand = false
  ): { allowed: boolean; reason?: string } {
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
        if (isCommand) return { allowed: true };
        return { allowed: false, reason: 'User not on Whitelist' };
      }
      return { allowed: true };
    }

    return { allowed: true };
  }
}

export const accessControl = new AccessControlManager();
