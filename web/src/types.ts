export type NavView = 'dashboard' | 'activity' | 'access' | 'ranking' | 'settings';

export interface UserRankEntry {
  rank: number;
  name: string;
  handle: string;
  phone: string;
  maskedPhone: string;
  count: number;
  levelTitle: string;
  levelBadge: string;
}

export type BotStatus = 'active' | 'paused' | 'disconnected';

export type AccessMode = 'only_me' | 'whitelist' | 'everyone';

export type MediaType = 'IMAGE' | 'VIDEO' | 'GIF' | 'STICKER' | 'AUDIO';

export type ActivityStatus = 'Processed' | 'Unauthorized' | 'Failed' | 'Queued';

export interface ActivityItem {
  id: string;
  timestamp: string;
  senderName: string;
  senderPhone: string;
  mediaType: MediaType;
  status: ActivityStatus;
  processingTimeMs?: number;
  sizeKb?: number;
  failureReason?: string;
  commandUsed?: string;
}

export interface WhitelistContact {
  id: string;
  name: string;
  phone: string;
  addedDate: string;
  avatarColor?: string;
  totalConverted?: number;
}

export interface QuickSettings {
  images: boolean;
  videos: boolean;
  gifs: boolean;
  autoSound?: boolean;
  commands: boolean;
  autoCropSquare: boolean;
  keepQuality: boolean;
  replyWithAuthor: boolean;
  packName: string;
  authorName: string;
  freemiumEnabled?: boolean;
  dailyFreeLimit?: number;
  vipPriceText?: string;
  pixKey?: string;
}

export interface SystemInfo {
  whatsappStatus: 'Connected' | 'Reconnecting' | 'Disconnected';
  phoneNumber: string;
  uptime: string;
  runtime: string;
  engine: string;
  imageLibrary: string;
  videoLibrary: string;
  version: string;
  memoryUsage: string;
  avgLatency: string;
  lastPing: string;
}

export interface MetricsData {
  stickersToday: number;
  successful: number;
  queued: number;
  failed: number;
}
