export type ProviderType = 'gmail' | 'exchange' | 'imap' | 'jmap' | 'maildir';

export type ProxyRouting = 'direct' | 'socks5' | 'http' | 'sing-box';

export type WorkspaceMode = 'vault' | 'live';

export interface ImapSmtpConnectionConfig {
  imapHost: string;
  imapPort: number;
  imapTls: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  username: string;
}

export interface JmapConnectionConfig {
  sessionUrl: string;
  username: string;
}

export interface Account {
  id: string;
  name: string;
  email: string;
  provider: ProviderType;
  color: string;
  proxyType: ProxyRouting;
  proxyAddress?: string;
  unreadCount: number;
  quotaUsedMb: number;
  quotaTotalMb: number;
  e2eeKeyFingerprint: string;
  isDefault?: boolean;
  isLiveConnected?: boolean;
  imapConfig?: ImapSmtpConnectionConfig;
  jmapConfig?: JmapConnectionConfig;
}

export type EmailFolder =
  | 'inbox'
  | 'starred'
  | 'snoozed'
  | 'sent'
  | 'outbox'
  | 'drafts'
  | 'archive'
  | 'spam'
  | 'trash'
  | 'screener'
  // Custom IMAP mailbox paths (e.g. "Work/Projects") are valid folder ids too.
  | (string & {});

export type EmailCategory = 'all' | 'primary' | 'transactions' | 'social' | 'newsletters' | 'personal' | 'alerts';

export interface EmailAttachment {
  id: string;
  name: string;
  fileName?: string;
  size: number; // in bytes
  sizeBytes?: number;
  type: string;
  mimeType?: string;
  cid?: string;
  isTnefExtracted?: boolean;
  contentBase64?: string;
  textContent?: string;
}

export interface SecurityRadar {
  dkim: 'pass' | 'fail' | 'neutral' | 'none';
  spf: 'pass' | 'fail' | 'neutral' | 'none';
  dmarc: 'pass' | 'fail' | 'neutral' | 'none';
  arc: 'pass' | 'fail' | 'neutral' | 'none';
  trackingPixelsBlocked: number;
  trackersStripped: string[];
  hasHomoglyphSpoof: boolean;
  homoglyphDetails?: string;
  fromReplyToMismatch: boolean;
  isEncrypted: boolean;
  encryptionType?: 'OpenPGP' | 'S/MIME';
  keyFingerprint?: string;
  pgpSigned?: boolean;
  pgpSignatureValid?: boolean;
}

export interface ExtractedEntities {
  otpCode?: { code: string; service: string; expiresSec: number };
  parcel?: { carrier: string; trackingNumber: string; status: string; estimatedDelivery: string };
  ticket?: { type: 'flight' | 'train'; reference: string; origin: string; destination: string; departureTime: string };
  receipt?: { vendor: string; total: string; invoiceNumber: string; currency: string; items?: string[] };
}

export interface EmailMessage {
  id: string;
  threadId: string;
  accountId: string;
  externalProvider?: 'gmail' | 'imap' | 'jmap';
  externalId?: string;
  folder: EmailFolder;
  category: EmailCategory;
  isRead: boolean;
  isStarred: boolean;
  isSnoozed?: boolean;
  snoozedUntil?: string;
  from: {
    name: string;
    email: string;
    avatar?: string;
  };
  to: Array<{ name: string; email: string }>;
  cc?: Array<{ name: string; email: string }>;
  replyTo?: string;
  subject: string;
  date: string; // ISO string
  previewSnippet: string;
  bodyHtml: string;
  bodyPlain: string;
  rawHeaders: Record<string, string>;
  attachments: EmailAttachment[];
  securityRadar: SecurityRadar;
  extractedEntities?: ExtractedEntities;
  unsubscribeHeader?: {
    httpUrl?: string;
    mailto?: string;
  };
  stickyNotes?: string[];
  isScreenerPending?: boolean;
  isMuted?: boolean;
  sizeBytes: number;
}

export interface Contact {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  vip: boolean;
  notes: string;
  firstSeen: string;
  totalEmails: number;
  organization?: string;
  phone?: string;
}

export interface ScreenerSender {
  id: string;
  email: string;
  name: string;
  subjectSnippet: string;
  firstMessageDate: string;
  sampleMessageId: string;
  status: 'pending' | 'accepted' | 'blocked';
}

export interface OutboxItem {
  id: string;
  accountId: string;
  to: string;
  subject: string;
  bodyHtml: string;
  attachmentsCount: number;
  queuedAt: number;
  undoUntil: number; // timestamp until when user can undo
  status: 'queued' | 'sending' | 'sent' | 'cancelled';
}

export interface PgpKey {
  id: string;
  name: string;
  email: string;
  fingerprint: string;
  type: 'Ed25519' | 'RSA-4096';
  created: string;
  isDefault: boolean;
  publicKeyArmored: string;
  privateKeyArmored?: string;
  hasPrivateKey?: boolean;
}

export interface CustomLabel {
  id: string;
  name: string;
  color: string;
}

export interface MailTask {
  id: string;
  title: string;
  sourceEmailId?: string;
  emailId?: string;
  sourceSubject?: string;
  emailSubject?: string;
  owner?: string;
  deadline?: string;
  priority: 'high' | 'medium' | 'low';
  status: 'todo' | 'in_progress' | 'done';
  createdAt: string;
}

export interface PrivacyAlias {
  id: string;
  address: string;
  label: string;
  provider: 'suffix' | 'SimpleLogin' | 'Addy.io' | 'ForwardEmail';
  targetAccountId: string;
  active: boolean;
  emailsReceived: number;
  createdAt: string;
}

export interface QuickSnippet {
  id: string;
  name: string;
  shortcut: string;
  subject?: string;
  body: string;
  category: 'business' | 'personal' | 'support' | 'security';
}

export interface SmartSplit {
  id: string;
  name: string;
  query: string;
  color: string;
}

export interface FollowUpItem {
  id: string;
  emailId: string;
  subject: string;
  recipient: string;
  dueDate: string;
  resolved: boolean;
}

export interface ScheduledEmailItem {
  id: string;
  accountId: string;
  to: string[];
  subject: string;
  bodyHtml: string;
  sendAt: string;
  status: 'scheduled' | 'sending' | 'sent' | 'cancelled' | 'failed';
  /** True when the server-side encrypted outbox owns the timer (survives app close). */
  serverManaged?: boolean;
  /** Local delivery attempts (standalone Android / offline scheduling). */
  attempts?: number;
  /** Last local delivery error, surfaced in Follow-Ups & Scheduled Outbox. */
  lastError?: string;
  /** Earliest ISO instant for the next automatic retry after a transient failure. */
  nextAttemptAt?: string;
}
