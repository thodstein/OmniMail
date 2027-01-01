import { apiFetch, apiUrl, isNativeMailMode } from './services/apiClient';
import React, { useState, useEffect, useMemo } from 'react';
import {
  INITIAL_ACCOUNTS,
  INITIAL_EMAILS,
  INITIAL_CONTACTS,
  INITIAL_SCREENER,
  INITIAL_PGP_KEYS,
} from './data/mockData';
import {
  Account,
  EmailMessage,
  EmailFolder,
  EmailCategory,
  Contact,
  ScreenerSender,
  PgpKey,
  OutboxItem,
  CustomLabel,
  MailTask,
  PrivacyAlias,
  QuickSnippet,
  FollowUpItem,
  ScheduledEmailItem,
  SmartSplit,
  WorkspaceMode,
  ImapSmtpConnectionConfig,
  JmapConnectionConfig,
  ProviderType,
} from './types/mail';
import { TopBar } from './components/TopBar';
import { Sidebar, ActiveView } from './components/Sidebar';
import { EmailList } from './components/EmailList';
import { EmailReader } from './components/EmailReader';
import { ComposeModal } from './components/ComposeModal';
import { ScreenerView } from './components/ScreenerView';
import { SecurityKeyringModal } from './components/SecurityKeyringModal';
import { PanicLockOverlay } from './components/PanicLockOverlay';
import { LegalPrintModal } from './components/LegalPrintModal';
import { CommandPalette } from './components/CommandPalette';
import { ContactCardModal } from './components/ContactCardModal';
import { SieveRulesModal } from './components/SieveRulesModal';
import { P2pSyncModal } from './components/P2pSyncModal';
import { CalendarAgendaModal } from './components/CalendarAgendaModal';
import { WatchdogDiagnosticsModal } from './components/WatchdogDiagnosticsModal';
import { McpServerModal } from './components/McpServerModal';
import { TaskBoardView } from './components/TaskBoardView';
import { AliasShieldModal } from './components/AliasShieldModal';
import { SnippetsAndSignaturesModal } from './components/SnippetsAndSignaturesModal';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { FollowUpsAndScheduledView } from './components/FollowUpsAndScheduledView';
import { DailyBriefingView, BatchTriageItem } from './components/DailyBriefingView';
import { SenderFeedView } from './components/SenderFeedView';
import { AlertsHubModal } from './components/AlertsHubModal';
import { ConfirmActionModal, PendingLiveAction } from './components/ConfirmActionModal';
import { DEFAULT_SIEVE_RULES, applySieveRules, SieveRule } from './logic/sieveRules';
import { parseSearchQuery, matchesSearchQuery } from './logic/searchParser';
import { buildEmlContent, buildMboxContent, triggerTextDownload } from './logic/emlExporter';
import { parseEmlWithPostalMime, parseMboxToMessagesAsync } from './logic/emlImporter';
import { extractInlineImages } from './logic/inlineImages';
import { CalendarEventItem, CalendarRsvpStatus } from './logic/icsParser';
import { PrivacyGateMode } from './services/aiClient';
import type { CommanderChatMessage } from './components/AiCommanderChat';
import { MailCommandAction, resolveTargetEmails } from './logic/aiCommander';
import { DEFAULT_HYBRID_AI_SETTINGS, HybridAiSettings } from './logic/aiRouterConfig';
import { DEFAULT_ALERT_CONFIG, AlertRuleConfig, evaluateEmailAlert } from './logic/alertRules';
import {
  getVaultStatus,
  initOrAutoUnlockDefaultVault,
  unlockVaultWithPassphrase,
  setVaultCustomPassphrase,
  zeroizeVaultMemory,
  saveVaultSlice,
  loadVaultSlice,
  exportVaultBackup,
  importVaultBackup,
} from './services/vaultDb';
import {
  GmailProfile,
  signInWithGmailOAuth,
  signOutGmailOAuth,
  clearGmailMemoryToken,
  getGmailAccessToken,
  subscribeGmailAuthState,
  listAndFetchGmailMessages,
  modifyGmailMessageLabels,
  trashGmailMessage,
  sendGmailMessage,
} from './services/gmailService';
import {
  exportContactsToVcf,
  parseVcfToContacts,
  dispatchDesktopNotification,
} from './services/pushAndVcard';
import {
  initNativeIntents,
  parseMailtoUrl,
  startAndroidBackgroundSync,
  stopAndroidBackgroundSync,
  type MailtoIntent,
} from './services/nativeIntents';
import {
  mapImapFolderToEmailFolder,
  resolveFolderPathForSync,
  type ImapMailboxInfo,
} from './logic/imapFolders';
import {
  buildImapDeltaRequest,
  parseFolderSyncStates,
  updateFolderSyncState,
  type FolderSyncStates,
} from './logic/imapSyncState';
import {
  applyScheduledFailure,
  isScheduledActive,
  isScheduledDue,
  mergeScheduledItems,
  normalizeScheduledItems,
  SCHEDULED_MAX_ATTEMPTS,
} from './logic/scheduledSend';
import type { ReleaseCheckResult } from './components/ReleaseUpdaterModal';
import {
  CURRENT_APP_VERSION,
  DEFAULT_UPDATER_CONFIG,
  UpdaterConfig,
  isValidGithubRepo,
  shouldAutoCheck,
} from './logic/releaseUpdater';
import { RotateCcw, CheckCircle, ArrowLeft, Server, Upload, Download } from 'lucide-react';
import { OnboardingModal, OnboardingProvider } from './components/OnboardingModal';

// Heavy views/modals are split into on-demand chunks to keep the initial bundle lean.
const AskMailRagView = React.lazy(() =>
  import('./components/AskMailRagView').then((m) => ({ default: m.AskMailRagView }))
);
const StorageAnalyzerView = React.lazy(() =>
  import('./components/StorageAnalyzerView').then((m) => ({ default: m.StorageAnalyzerView }))
);
const AttachmentGalleryView = React.lazy(() =>
  import('./components/AttachmentGalleryView').then((m) => ({ default: m.AttachmentGalleryView }))
);
const InboxAnalyticsView = React.lazy(() =>
  import('./components/InboxAnalyticsView').then((m) => ({ default: m.InboxAnalyticsView }))
);
const WebGmailSandboxView = React.lazy(() =>
  import('./components/WebGmailSandboxView').then((m) => ({ default: m.WebGmailSandboxView }))
);
const ConnectionsHubModal = React.lazy(() =>
  import('./components/ConnectionsHubModal').then((m) => ({ default: m.ConnectionsHubModal }))
);
const AiCommanderChat = React.lazy(() =>
  import('./components/AiCommanderChat').then((m) => ({ default: m.AiCommanderChat }))
);
const ReleaseUpdaterModal = React.lazy(() =>
  import('./components/ReleaseUpdaterModal').then((m) => ({ default: m.ReleaseUpdaterModal }))
);

const ONBOARDING_SEEN_KEY = 'omnimail_onboarding_v2_seen';
const SEED_PURGE_KEY = 'omnimail_seed_purge_v2';
const SEED_EMAIL_IDS = new Set(INITIAL_EMAILS.map((m) => m.id));
const SEED_CONTACT_IDS = new Set(INITIAL_CONTACTS.map((c) => c.id));
const SEED_PGP_IDS = new Set(INITIAL_PGP_KEYS.map((k) => k.id));

/** Neutral first-run account; the real one is added by the connection flow. */
const LOCAL_ACCOUNT: Account = {
  ...INITIAL_ACCOUNTS[0],
  id: 'acc_local',
  name: 'Локальный профиль',
  email: 'local@omnimail.app',
  provider: 'imap',
  isLiveConnected: false,
  unreadCount: 0,
};

/** Stable per-mailbox id so several IMAP accounts coexist without collisions. */
const imapAccountId = (cfg: { username?: string; imapHost?: string }): string =>
  `imap_${String(cfg.username || cfg.imapHost || 'account')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')}`;

/** Turn an account's proxy settings into a URL ImapFlow/Nodemailer accept. */
function resolveProxyUrl(account?: Account): string | undefined {
  if (!account || account.proxyType === 'direct' || !account.proxyAddress) return undefined;
  const raw = account.proxyAddress.trim();
  if (!raw) return undefined;
  if (/^(socks5|socks4|http|https):\/\//i.test(raw)) return raw;
  const hostPort = raw.replace(/\s*\(.*\)\s*$/, '').trim();
  if (!hostPort) return undefined;
  const scheme = account.proxyType === 'http' ? 'http' : 'socks5';
  return `${scheme}://${hostPort}`;
}

const DEFAULT_LABELS: CustomLabel[] = [
  { id: 'lbl_urgent', name: 'Urgent', color: '#ef4444' },
  { id: 'lbl_finance', name: 'Finance', color: '#10b981' },
  { id: 'lbl_legal', name: 'Legal', color: '#f59e0b' },
  { id: 'lbl_engineering', name: 'Engineering', color: '#6366f1' },
  { id: 'lbl_travel', name: 'Travel', color: '#0ea5e9' },
];

const DEFAULT_SMART_SPLITS: SmartSplit[] = [
  { id: 'split_vip', name: 'Starred', query: 'is:starred', color: '#f59e0b' },
  { id: 'split_unread', name: 'Unread', query: 'is:unread', color: '#6366f1' },
  { id: 'split_files', name: 'Attachments', query: 'has:attachment', color: '#0ea5e9' },
  { id: 'split_e2ee', name: 'Encrypted', query: 'is:encrypted', color: '#10b981' },
];

const DEFAULT_CALENDAR_EVENTS: CalendarEventItem[] = [
  {
    id: 'ev_1',
    title: 'Рейс TK418: Москва (SVO) → Стамбул (IST)',
    startIso: '2027-01-15T14:20:00Z',
    durationMinutes: 255,
    dateLabel: '15 января 2027 г., 14:20 – 18:35',
    location: 'Шереметьево (SVO), Терминал C',
    source: 'Extracted from flight_reservation.ics (Turkish Airlines)',
    type: 'travel',
    rsvp: 'accepted',
  },
  {
    id: 'ev_2',
    title: 'Согласование спецификации и бюджета VRAM OmniMail',
    startIso: '2026-12-31T16:00:00Z',
    durationMinutes: 60,
    dateLabel: 'Четверг, 31 декабря 2026 г., 16:00 – 17:00',
    location: 'Конференц-связь OmniCore Corp',
    source: 'Parsed from thread with Михаил Архипов',
    type: 'meeting',
    rsvp: 'pending',
    attendees: ['m.arkhipov@omnicore.corp'],
  },
  {
    id: 'ev_3',
    title: 'Курьерская доставка СДЭК: Nitrokey 3',
    startIso: '2026-12-29T18:00:00Z',
    durationMinutes: 120,
    dateLabel: 'Сегодня, до 20:00',
    location: 'Адрес доставки офиса',
    source: 'Extracted from CDEK tracking #1234567890',
    type: 'delivery',
    rsvp: 'accepted',
  },
];

const DEFAULT_SNIPPETS: QuickSnippet[] = [
  {
    id: 'snip_ack',
    name: 'Acknowledge & Follow Up',
    shortcut: '/ack',
    body: 'Hi {{sender_name}},\n\nThanks for sending this over. I have reviewed the details and will follow up by tomorrow.\n\nBest regards,\n{{my_name}}',
    category: 'business',
  },
  {
    id: 'snip_meeting',
    name: 'Propose Call',
    shortcut: '/call',
    body: 'Hi {{sender_name}},\n\nWould you be available for a quick 20-minute sync tomorrow or Thursday? Please let me know what works best.\n\nBest,\n{{my_name}}',
    category: 'business',
  },
  {
    id: 'snip_pgp',
    name: 'Request Encrypted Reply',
    shortcut: '/pgp',
    body: 'Hi {{sender_name}},\n\nFor security, please encrypt any sensitive documents using my OpenPGP public key before sending.\n\nThanks,\n{{my_name}}',
    category: 'security',
  },
];

const DEFAULT_ALIASES: PrivacyAlias[] = [
  {
    id: 'alias_1',
    address: 'orders.k92f@slmail.me',
    label: 'Online Shopping',
    provider: 'SimpleLogin',
    targetAccountId: INITIAL_ACCOUNTS[0].id,
    active: true,
    emailsReceived: 14,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'alias_2',
    address: 'news-381a@anonaddy.me',
    label: 'Tech Newsletters',
    provider: 'Addy.io',
    targetAccountId: INITIAL_ACCOUNTS[0].id,
    active: true,
    emailsReceived: 42,
    createdAt: new Date().toISOString(),
  },
];

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  // Core State
  const [accounts, setAccounts] = useState<Account[]>([LOCAL_ACCOUNT]);
  const [activeAccountId, setActiveAccountId] = useState<string>(LOCAL_ACCOUNT.id);
  const [unifiedInboxMode, setUnifiedInboxMode] = useState<boolean>(true);
  // First run starts from an empty mailbox — the user connects a real provider
  // via the onboarding. The rich INITIAL_* demo dataset is loaded explicitly.
  const [emails, setEmails] = useState<EmailMessage[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [screenerSenders, setScreenerSenders] = useState<ScreenerSender[]>([]);
  const [pgpKeys, setPgpKeys] = useState<PgpKey[]>([]);
  const [sieveRules, setSieveRules] = useState<SieveRule[]>(() => loadJson('omnimail_sieve', DEFAULT_SIEVE_RULES));

  // New Feature States (persisted in localStorage)
  const [privacyMode, setPrivacyMode] = useState<PrivacyGateMode>(() =>
    loadJson<PrivacyGateMode>('omnimail_privacy_gate', 'PiiRedactedCloud')
  );
  const [labels, setLabels] = useState<CustomLabel[]>(() => loadJson('omnimail_labels', DEFAULT_LABELS));
  const [smartSplits, setSmartSplits] = useState<SmartSplit[]>(() =>
    loadJson('omnimail_smart_splits', DEFAULT_SMART_SPLITS)
  );
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'largest' | 'priority'>(() =>
    loadJson<'newest' | 'oldest' | 'largest' | 'priority'>('omnimail_sort_by', 'newest')
  );
  const [density, setDensity] = useState<'compact' | 'comfortable'>(() =>
    loadJson<'compact' | 'comfortable'>('omnimail_density', 'comfortable')
  );
  const [emailLabels, setEmailLabels] = useState<Record<string, string[]>>(() =>
    loadJson('omnimail_email_labels', {
      msg_corp_winmail: ['lbl_engineering'],
      msg_flight_ticket: ['lbl_travel'],
      msg_paypal_phish: ['lbl_urgent'],
    })
  );
  const [tasks, setTasks] = useState<MailTask[]>(() =>
    loadJson('omnimail_tasks', [
      {
        id: 'task_seed_1',
        title: 'Approve OmniMail EWS deployment budget before Thursday',
        sourceEmailId: 'msg_corp_winmail',
        sourceSubject: 'Re: Согласование архитектуры OmniMail',
        owner: 'Alexander',
        deadline: 'Thursday',
        priority: 'high',
        status: 'todo',
        createdAt: new Date().toISOString(),
      },
    ])
  );
  const [aliases, setAliases] = useState<PrivacyAlias[]>(() => loadJson('omnimail_aliases', DEFAULT_ALIASES));
  const [snippets, setSnippets] = useState<QuickSnippet[]>(() => loadJson('omnimail_snippets', DEFAULT_SNIPPETS));
  const [signatures, setSignatures] = useState<Record<string, string>>(() =>
    loadJson('omnimail_signatures', {})
  );
  const [followUps, setFollowUps] = useState<FollowUpItem[]>(() => loadJson('omnimail_follow_ups', []));
  const [scheduledEmails, setScheduledEmails] = useState<ScheduledEmailItem[]>(() =>
    normalizeScheduledItems(loadJson<unknown[]>('omnimail_scheduled', []))
  );
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>(() =>
    loadJson('omnimail_calendar_events', DEFAULT_CALENDAR_EVENTS)
  );
  const [zenReadMode, setZenReadMode] = useState(false);
  const [aiPriorityScores, setAiPriorityScores] = useState<Record<string, number>>({});
  const [selectedBulkIds, setSelectedBulkIds] = useState<string[]>([]);

  // Workspace Mode: Local Vault vs Live Connected Mail
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => {
    const saved = loadJson<string>('omnimail_workspace_mode', 'vault');
    return saved === 'live' ? 'live' : 'vault';
  });
  const [liveEmails, setLiveEmails] = useState<EmailMessage[]>([]);
  const [gmailProfile, setGmailProfile] = useState<GmailProfile | null>(null);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);

  const [imapConfig, setImapConfig] = useState<ImapSmtpConnectionConfig>(() =>
    loadJson<ImapSmtpConnectionConfig>('omnimail_imap_cfg', {
      imapHost: 'imap.yandex.ru',
      imapPort: 993,
      imapTls: true,
      smtpHost: 'smtp.yandex.ru',
      smtpPort: 465,
      smtpSecure: true,
      username: '',
    })
  );
  const imapPasswordRef = React.useRef('');
  // accountId -> app password, persisted only inside the encrypted vault slice.
  const mailSecretsRef = React.useRef<Record<string, string>>({});
  const sendingScheduledIdsRef = React.useRef<Set<string>>(new Set());
  const [imapBusy, setImapBusy] = useState(false);
  const [imapStatus, setImapStatus] = useState<string | null>(null);
  const imapIdleAbortRef = React.useRef<AbortController | null>(null);
  const [imapIdleActive, setImapIdleActive] = useState(false);
  const [imapIdleStatus, setImapIdleStatus] = useState<string | null>(null);
  const [imapFolders, setImapFolders] = useState<ImapMailboxInfo[]>([]);
  const [selectedImapFolderPath, setSelectedImapFolderPath] = useState('INBOX');

  const [showCardDav, setShowCardDav] = useState(false);
  const [cardDavUrl, setCardDavUrl] = useState('');
  const [cardDavUser, setCardDavUser] = useState('');
  const [cardDavPass, setCardDavPass] = useState('');
  const [cardDavBusy, setCardDavBusy] = useState(false);
  const [cardDavStatus, setCardDavStatus] = useState<string | null>(null);

  const [jmapConfig, setJmapConfig] = useState<JmapConnectionConfig>(() =>
    loadJson<JmapConnectionConfig>('omnimail_jmap_cfg', {
      sessionUrl: 'https://api.fastmail.com/jmap/session',
      username: '',
    })
  );
  const jmapSecretRef = React.useRef('');
  const [jmapBusy, setJmapBusy] = useState(false);
  const [jmapStatus, setJmapStatus] = useState<string | null>(null);

  const [hybridAiSettings, setHybridAiSettings] = useState<HybridAiSettings>(() =>
    loadJson<HybridAiSettings>('omnimail_hybrid_ai', DEFAULT_HYBRID_AI_SETTINGS)
  );
  const [alertConfig, setAlertConfig] = useState<AlertRuleConfig>(() =>
    loadJson<AlertRuleConfig>('omnimail_alert_config', DEFAULT_ALERT_CONFIG)
  );
  const [vaultCustomPassphraseEnabled, setVaultCustomPassphraseEnabled] = useState(false);
  const vaultReadyRef = React.useRef(false);
  const vcfInputRef = React.useRef<HTMLInputElement>(null);

  // Persist user data changes
  useEffect(() => { localStorage.setItem('omnimail_sieve', JSON.stringify(sieveRules)); }, [sieveRules]);
  useEffect(() => { localStorage.setItem('omnimail_privacy_gate', JSON.stringify(privacyMode)); }, [privacyMode]);
  useEffect(() => { localStorage.setItem('omnimail_labels', JSON.stringify(labels)); }, [labels]);
  useEffect(() => { localStorage.setItem('omnimail_smart_splits', JSON.stringify(smartSplits)); }, [smartSplits]);
  useEffect(() => { localStorage.setItem('omnimail_sort_by', JSON.stringify(sortBy)); }, [sortBy]);
  useEffect(() => { localStorage.setItem('omnimail_density', JSON.stringify(density)); }, [density]);
  useEffect(() => { localStorage.setItem('omnimail_email_labels', JSON.stringify(emailLabels)); }, [emailLabels]);
  useEffect(() => { localStorage.setItem('omnimail_tasks', JSON.stringify(tasks)); }, [tasks]);
  useEffect(() => { localStorage.setItem('omnimail_aliases', JSON.stringify(aliases)); }, [aliases]);
  useEffect(() => { localStorage.setItem('omnimail_snippets', JSON.stringify(snippets)); }, [snippets]);
  useEffect(() => { localStorage.setItem('omnimail_signatures', JSON.stringify(signatures)); }, [signatures]);
  useEffect(() => { localStorage.setItem('omnimail_follow_ups', JSON.stringify(followUps)); }, [followUps]);
  useEffect(() => { localStorage.setItem('omnimail_workspace_mode', JSON.stringify(workspaceMode)); }, [workspaceMode]);
  useEffect(() => { localStorage.setItem('omnimail_calendar_events', JSON.stringify(calendarEvents)); }, [calendarEvents]);
  useEffect(() => { localStorage.setItem('omnimail_imap_cfg', JSON.stringify(imapConfig)); }, [imapConfig]);
  useEffect(() => { localStorage.setItem('omnimail_jmap_cfg', JSON.stringify(jmapConfig)); }, [jmapConfig]);
  useEffect(() => { localStorage.setItem('omnimail_hybrid_ai', JSON.stringify(hybridAiSettings)); }, [hybridAiSettings]);
  useEffect(() => { localStorage.setItem('omnimail_alert_config', JSON.stringify(alertConfig)); }, [alertConfig]);

  // Navigation & View
  const [activeView, setActiveView] = useState<ActiveView>('folder');
  const [selectedFolder, setSelectedFolder] = useState<EmailFolder>('inbox');
  const [selectedCategory, setSelectedCategory] = useState<EmailCategory>('all');
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(INITIAL_EMAILS[0].id);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterOnlyUnread, setFilterOnlyUnread] = useState(false);
  const [filterOnlyStarred, setFilterOnlyStarred] = useState(false);

  // Modals & Overlays
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [composeInitialReply, setComposeInitialReply] = useState<EmailMessage | null>(null);
  const [composeToPrefill, setComposeToPrefill] = useState<string[] | null>(null);
  const [composeSubjectPrefill, setComposeSubjectPrefill] = useState<string | null>(null);
  const [composeBodyPrefill, setComposeBodyPrefill] = useState<string | null>(null);
  const [composeAttachmentsPrefill, setComposeAttachmentsPrefill] = useState<
    Array<{ name: string; size: number; type: string; contentBase64?: string }> | null
  >(null);
  const importMailFileRef = React.useRef<((file: File) => Promise<void>) | null>(null);
  const [isAiCommanderOpen, setIsAiCommanderOpen] = useState(false);
  const [commanderMessages, setCommanderMessages] = useState<CommanderChatMessage[]>([]);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isPanicLocked, setIsPanicLocked] = useState(false);
  const [legalPrintEmail, setLegalPrintEmail] = useState<EmailMessage | null>(null);
  const [activeContactModal, setActiveContactModal] = useState<Contact | null>(null);
  const [isSieveOpen, setIsSieveOpen] = useState(false);
  const [isP2pSyncOpen, setIsP2pSyncOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isWatchdogOpen, setIsWatchdogOpen] = useState(false);
  const [isMcpOpen, setIsMcpOpen] = useState(false);
  const [isAliasesOpen, setIsAliasesOpen] = useState(false);
  const [isSnippetsOpen, setIsSnippetsOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isUpdatesOpen, setIsUpdatesOpen] = useState(false);
  const [isConnectionsOpen, setIsConnectionsOpen] = useState(false);
  const [connectionsInitialTab, setConnectionsInitialTab] = useState<'gmail' | 'imap' | 'jmap' | 'ai' | 'vault'>('gmail');
  const [connectionsPresetId, setConnectionsPresetId] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ONBOARDING_SEEN_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [pendingLiveAction, setPendingLiveAction] = useState<PendingLiveAction | null>(null);
  const [confirmActionBusy, setConfirmActionBusy] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [mobileViewingReader, setMobileViewingReader] = useState(false);

  // Auto-Updater & GitHub Releases State
  const [updaterConfig, setUpdaterConfig] = useState<UpdaterConfig>(() =>
    loadJson<UpdaterConfig>('omnimail_updater_config', DEFAULT_UPDATER_CONFIG)
  );
  const [releaseCheck, setReleaseCheck] = useState<ReleaseCheckResult>({
    status: 'idle',
    latest: null,
    releases: [],
  });
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [waitingSw, setWaitingSw] = useState<ServiceWorker | null>(null);
  const swRegRef = React.useRef<ServiceWorkerRegistration | null>(null);
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [desktopUpdate, setDesktopUpdate] = useState<import('./types/updater').DesktopUpdaterStatus | null>(null);

  useEffect(() => {
    localStorage.setItem('omnimail_updater_config', JSON.stringify(updaterConfig));
  }, [updaterConfig]);

  const checkForUpdates = React.useCallback(async (override?: UpdaterConfig) => {
    const cfg = override || updaterConfig;
    const repo = cfg.repo.trim();
    if (!repo || !isValidGithubRepo(repo)) {
      setReleaseCheck({ status: 'unconfigured', latest: null, releases: [] });
      return;
    }
    setReleaseCheck((prev) => ({ ...prev, status: 'checking' }));
    try {
      const qs = new URLSearchParams({ repo, channel: cfg.channel });
      const res = await apiFetch(`/api/releases/check?${qs.toString()}`);
      const data = await res.json().catch(() => ({}));
      const checkedAt = new Date().toISOString();
      setUpdaterConfig((prev) => ({ ...prev, lastCheckedAt: checkedAt }));
      if (!res.ok || !data?.ok) {
        setReleaseCheck({
          status: 'error',
          repo,
          latest: null,
          releases: [],
          error: data?.error || `Update check failed (${res.status})`,
        });
        return;
      }
      setReleaseCheck({
        status: data.status,
        repo: data.repo || repo,
        latest: data.latest || null,
        releases: Array.isArray(data.releases) ? data.releases : [],
      });
    } catch (err: unknown) {
      setReleaseCheck({
        status: 'error',
        repo,
        latest: null,
        releases: [],
        error: err instanceof Error ? err.message : 'Unable to reach update server.',
      });
    }
  }, [updaterConfig]);

  // Hydrate default GitHub repo from server env & run scheduled auto-check
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch('/api/releases/config');
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        const effectiveRepo = updaterConfig.repo.trim() || (typeof data?.defaultRepo === 'string' ? data.defaultRepo : '');
        if (!updaterConfig.repo.trim() && effectiveRepo) {
          const nextCfg = { ...updaterConfig, repo: effectiveRepo };
          setUpdaterConfig(nextCfg);
          if (nextCfg.autoCheck && shouldAutoCheck(nextCfg.lastCheckedAt, nextCfg.intervalMinutes)) {
            await checkForUpdates(nextCfg);
          }
          return;
        }
        if (updaterConfig.autoCheck && effectiveRepo && shouldAutoCheck(updaterConfig.lastCheckedAt, updaterConfig.intervalMinutes)) {
          await checkForUpdates(updaterConfig);
        }
      } catch {
        // Silently ignore offline startup config fetch
      }
    })();
    return () => {
      active = false;
    };
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Register lightweight auto-updating Service Worker & check on tab focus
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        swRegRef.current = reg;
        if (reg.waiting) {
          setWaitingSw(reg.waiting);
          setSwUpdateReady(true);
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingSw(installing);
              setSwUpdateReady(true);
            }
          });
        });
      })
      .catch(() => {
        // Service Worker optional in restricted frames
      });

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        swRegRef.current?.update().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Subscribe to Electron in-place auto-updater when running as Windows desktop app
  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.omnimailUpdater : undefined;
    if (!bridge?.onStatus) return;
    return bridge.onStatus((status) => setDesktopUpdate(status));
  }, []);

  const updateReadyToInstall = swUpdateReady || desktopUpdate?.state === 'downloaded';

  const hasUpdateAvailable =
    releaseCheck.status === 'update_available' ||
    swUpdateReady ||
    desktopUpdate?.state === 'available' ||
    desktopUpdate?.state === 'downloading' ||
    desktopUpdate?.state === 'downloaded';

  // Hydrate Encrypted IndexedDB Vault on mount & subscribe to Firebase Gmail auth state
  const hydrateVaultFromIndexedDb = React.useCallback(
    async (options?: { replace?: boolean }) => {
    const replaceAll = Boolean(options?.replace);
    const [
      savedEmails,
      savedLiveEmails,
      savedContacts,
      savedKeys,
      savedSieve,
      savedTasks,
      savedLabels,
      savedSnippets,
      savedAliases,
      savedScheduledEmails,
      savedSettings,
    ] = await Promise.all([
      loadVaultSlice<EmailMessage[]>('emails'),
      loadVaultSlice<EmailMessage[]>('liveEmails'),
      loadVaultSlice<Contact[]>('contacts'),
      loadVaultSlice<PgpKey[]>('pgpKeys'),
      loadVaultSlice<SieveRule[]>('sieveRules'),
      loadVaultSlice<MailTask[]>('tasks'),
      loadVaultSlice<CustomLabel[]>('labels'),
      loadVaultSlice<QuickSnippet[]>('snippets'),
      loadVaultSlice<PrivacyAlias[]>('aliases'),
      loadVaultSlice<unknown>('scheduledEmails'),
      loadVaultSlice<Record<string, unknown>>('settings'),
    ]);
    // One-time migration: v2.0 shipped rich demo seeds as the default mailbox
    // and the debounced vault writer persisted them. Remove those exact seed
    // records from pre-existing encrypted vaults so real users start clean.
    let purgeSeeds = false;
    try {
      purgeSeeds = window.localStorage.getItem(SEED_PURGE_KEY) !== '1';
    } catch {
      purgeSeeds = false;
    }
    const cleanEmails =
      Array.isArray(savedEmails) && purgeSeeds ? savedEmails.filter((m) => !SEED_EMAIL_IDS.has(m.id)) : savedEmails;
    const cleanContacts =
      Array.isArray(savedContacts) && purgeSeeds
        ? savedContacts.filter((c) => !SEED_CONTACT_IDS.has(c.id))
        : savedContacts;
    const cleanKeys =
      Array.isArray(savedKeys) && purgeSeeds ? savedKeys.filter((k) => !SEED_PGP_IDS.has(k.id)) : savedKeys;
    if (purgeSeeds) {
      try {
        window.localStorage.setItem(SEED_PURGE_KEY, '1');
      } catch {
        /* ignore */
      }
    }
    if (replaceAll) {
      // Backup import replaces every slice, including intentionally empty ones,
      // so the next debounced writer cannot resurrect pre-import data.
      setEmails(Array.isArray(cleanEmails) ? cleanEmails : []);
      setLiveEmails(Array.isArray(savedLiveEmails) ? savedLiveEmails : []);
      setContacts(Array.isArray(cleanContacts) ? cleanContacts : []);
      setPgpKeys(Array.isArray(cleanKeys) ? cleanKeys : []);
      setSieveRules(Array.isArray(savedSieve) ? savedSieve : []);
      setTasks(Array.isArray(savedTasks) ? savedTasks : []);
      setLabels(Array.isArray(savedLabels) ? savedLabels : []);
      setSnippets(Array.isArray(savedSnippets) ? savedSnippets : []);
      setAliases(Array.isArray(savedAliases) ? savedAliases : []);
    } else {
      if (Array.isArray(cleanEmails) && cleanEmails.length > 0) setEmails(cleanEmails);
      if (Array.isArray(savedLiveEmails)) setLiveEmails(savedLiveEmails);
      if (Array.isArray(cleanContacts) && cleanContacts.length > 0) setContacts(cleanContacts);
      if (Array.isArray(cleanKeys) && cleanKeys.length > 0) setPgpKeys(cleanKeys);
      if (Array.isArray(savedSieve) && savedSieve.length > 0) setSieveRules(savedSieve);
      if (Array.isArray(savedTasks)) setTasks(savedTasks);
      if (Array.isArray(savedLabels) && savedLabels.length > 0) setLabels(savedLabels);
      if (Array.isArray(savedSnippets) && savedSnippets.length > 0) setSnippets(savedSnippets);
      if (Array.isArray(savedAliases)) setAliases(savedAliases);
    }
    // Restore connected mailboxes (configs only) and their encrypted secrets.
    const savedAccounts = await loadVaultSlice<Account[]>('accounts');
    if (replaceAll) {
      const nextAccounts = Array.isArray(savedAccounts) && savedAccounts.length > 0 ? savedAccounts : [LOCAL_ACCOUNT];
      setAccounts(nextAccounts);
      setActiveAccountId(nextAccounts[0].id);
      setUnifiedInboxMode(false);
    } else if (Array.isArray(savedAccounts) && savedAccounts.length > 0) {
      setAccounts((prev) => {
        const merged = [...prev];
        for (const saved of savedAccounts) {
          const idx = merged.findIndex((a) => a.id === saved.id);
          if (idx >= 0) merged[idx] = { ...merged[idx], ...saved };
          else merged.push(saved);
        }
        return merged;
      });
    }
    const savedSecrets = await loadVaultSlice<Record<string, string>>('mailSecrets');
    if (savedSecrets && typeof savedSecrets === 'object') {
      mailSecretsRef.current = savedSecrets;
    } else if (replaceAll) {
      mailSecretsRef.current = {};
    }
    // Scheduled "Send Later" messages belong to the encrypted vault. Legacy
    // builds stored them (including body HTML) in localStorage: migrate once
    // and remove the plaintext copy.
    const vaultScheduled = normalizeScheduledItems(savedScheduledEmails);
    let legacyScheduled: ScheduledEmailItem[] = [];
    try {
      legacyScheduled = normalizeScheduledItems(
        JSON.parse(window.localStorage.getItem('omnimail_scheduled') || '[]') as unknown
      );
    } catch {
      legacyScheduled = [];
    }
    const nextScheduled = replaceAll
      ? vaultScheduled
      : mergeScheduledItems(vaultScheduled, legacyScheduled);
    setScheduledEmails(nextScheduled);
    try {
      window.localStorage.removeItem('omnimail_scheduled');
    } catch {
      /* storage unavailable */
    }
    if (!replaceAll && legacyScheduled.length > 0) {
      void saveVaultSlice('scheduledEmails', nextScheduled);
    }
    if (savedSettings && typeof savedSettings === 'object' && !Array.isArray(savedSettings)) {
      const settings = savedSettings as Record<string, unknown>;
      if (
        typeof settings.privacyMode === 'string' &&
        ['AirgappedLocalOnly', 'StrictLocal', 'PiiRedactedCloud', 'OpenCloudAllowed'].includes(
          settings.privacyMode
        )
      ) {
        setPrivacyMode(settings.privacyMode as PrivacyGateMode);
      }
      if (settings.density === 'compact' || settings.density === 'comfortable') {
        setDensity(settings.density);
      }
      if (
        typeof settings.sortBy === 'string' &&
        ['newest', 'oldest', 'largest', 'priority'].includes(settings.sortBy)
      ) {
        setSortBy(settings.sortBy as 'newest' | 'oldest' | 'largest' | 'priority');
      }
      if (settings.workspaceMode === 'live' || settings.workspaceMode === 'vault') {
        setWorkspaceMode(settings.workspaceMode);
      }
    }
    vaultReadyRef.current = true;
  },
    []
  );

  useEffect(() => {
    let active = true;
    (async () => {
      const unlocked = await initOrAutoUnlockDefaultVault();
      const status = await getVaultStatus();
      if (!active) return;
      setVaultCustomPassphraseEnabled(status.hasCustomPassphrase);
      if (unlocked) {
        await hydrateVaultFromIndexedDb();
      } else {
        setIsPanicLocked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [hydrateVaultFromIndexedDb]);

  // Native Android intents: mailto: deep links, Share Target payloads and .eml.
  const applyNativeIntent = React.useCallback((intent: MailtoIntent) => {
    if (intent.eml?.contentBase64) {
      try {
        const binary = atob(intent.eml.contentBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const file = new File([bytes], intent.eml.name || 'message.eml', {
          type: intent.eml.type || 'message/rfc822',
        });
        void importMailFileRef.current?.(file);
        return;
      } catch {
        // Malformed base64 payload — fall through to Compose prefill.
      }
    }
    setComposeInitialReply(null);
    setComposeToPrefill(intent.to.length > 0 ? intent.to : null);
    setComposeSubjectPrefill(intent.subject || null);
    setComposeBodyPrefill(intent.body || '');
    setComposeAttachmentsPrefill(
      intent.attachments && intent.attachments.length > 0
        ? intent.attachments.map((a) => ({
            name: a.name,
            size: a.size,
            type: a.type,
            ...(a.contentBase64 ? { contentBase64: a.contentBase64 } : {}),
          }))
        : null
    );
    setIsComposeOpen(true);
  }, []);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void initNativeIntents((intent) => {
      applyNativeIntent(intent);
    })
      .then((off) => {
        if (disposed) off();
        else cleanup = off;
      })
      .catch(() => {
        /* native intents unavailable in this runtime */
      });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [applyNativeIntent]);

  // Windows desktop bridge: Ctrl+K hotkey, jump-list compose and mailto: links.
  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.omnimailUpdater : undefined;
    if (!bridge) return;
    const cleanups: Array<() => void> = [];
    if (bridge.onOpenCommandPalette) {
      cleanups.push(bridge.onOpenCommandPalette(() => setIsCommandPaletteOpen(true)));
    }
    if (bridge.onOpenCompose) {
      cleanups.push(
        bridge.onOpenCompose(() => {
          setComposeInitialReply(null);
          setComposeToPrefill(null);
          setComposeSubjectPrefill(null);
          setComposeBodyPrefill(null);
          setComposeAttachmentsPrefill(null);
          setIsComposeOpen(true);
        })
      );
    }
    if (bridge.onOpenMailto) {
      cleanups.push(
        bridge.onOpenMailto((url) => {
          const intent = parseMailtoUrl(url);
          if (intent) applyNativeIntent(intent);
        })
      );
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [applyNativeIntent]);

  // Debounced AES-GCM encryption of active vault slices into IndexedDB
  useEffect(() => {
    if (!vaultReadyRef.current || isPanicLocked) return;
    const timer = setTimeout(() => {
      void Promise.all([
        saveVaultSlice('emails', emails),
        saveVaultSlice('liveEmails', liveEmails),
        saveVaultSlice('contacts', contacts),
        saveVaultSlice('pgpKeys', pgpKeys),
        saveVaultSlice('sieveRules', sieveRules),
        saveVaultSlice('tasks', tasks),
        saveVaultSlice('labels', labels),
        saveVaultSlice('snippets', snippets),
        saveVaultSlice('aliases', aliases),
        saveVaultSlice('accounts', accounts),
        saveVaultSlice('mailSecrets', { ...mailSecretsRef.current }),
        saveVaultSlice('settings', { privacyMode, density, sortBy, workspaceMode }),
      ]);
    }, 350);
    return () => clearTimeout(timer);
  }, [emails, liveEmails, contacts, pgpKeys, sieveRules, tasks, labels, snippets, aliases, accounts, isPanicLocked, privacyMode, density, sortBy, workspaceMode]);

  // Scheduled send status transitions must reach IndexedDB promptly so a crash
  // mid-delivery is detected (status "sending") instead of resending blindly.
  useEffect(() => {
    if (!vaultReadyRef.current || isPanicLocked) return;
    const timer = setTimeout(() => {
      void saveVaultSlice('scheduledEmails', scheduledEmails);
    }, 100);
    return () => clearTimeout(timer);
  }, [scheduledEmails, isPanicLocked]);

  useEffect(() => {
    return subscribeGmailAuthState((user) => {
      if (!user) {
        setGmailConnected(false);
        setGmailProfile(null);
      }
    });
  }, []);

  // Focus & Sync
  const [focusModeActive, setFocusModeActive] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Undo Send & Toast
  const [outboxQueue, setOutboxQueue] = useState<OutboxItem[]>([]);
  const [undoToast, setUndoToast] = useState<{ id: string; subject: string; secondsLeft: number } | null>(null);
  const [statusNotification, setStatusNotification] = useState<string | null>(null);
  const [lastActionUndo, setLastActionUndo] = useState<{ label: string; emailId: string; prevFolder: EmailFolder } | null>(null);
  const [aiPanelSignal, setAiPanelSignal] = useState(0);

  const displayedEmails = workspaceMode === 'live' ? liveEmails : emails;
  const updateDisplayedEmails = (updater: (prev: EmailMessage[]) => EmailMessage[]) => {
    if (workspaceMode === 'live') {
      setLiveEmails(updater);
    } else {
      setEmails(updater);
    }
  };

  const totalUnreadCount = useMemo(
    () => displayedEmails.reduce((sum, msg) => sum + (msg.folder === 'inbox' && !msg.isRead ? 1 : 0), 0),
    [displayedEmails]
  );
  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.omnimailUpdater : undefined;
    if (!bridge?.setUnreadBadge) return;
    void bridge.setUnreadBadge(totalUnreadCount).catch(() => {
      // Badge updates are best-effort (unsupported platforms).
    });
  }, [totalUnreadCount]);

  const liveConnectedCount =
    (gmailConnected ? 1 : 0) +
    (imapStatus && !imapStatus.toLowerCase().includes('fail') && imapConfig.username ? 1 : 0) +
    (jmapStatus && !jmapStatus.toLowerCase().includes('fail') && jmapConfig.sessionUrl ? 1 : 0);

  const activeAccount = accounts.find((a) => a.id === activeAccountId) || accounts[0];
  const selectedEmail = useMemo(
    () => displayedEmails.find((e) => e.id === selectedEmailId) || null,
    [displayedEmails, selectedEmailId]
  );

  const triggerPanicLock = () => {
    stopAndroidBackgroundSync();
    zeroizeVaultMemory();
    clearGmailMemoryToken();
    mailSecretsRef.current = {};
    imapPasswordRef.current = '';
    jmapSecretRef.current = '';
    imapIdleAbortRef.current?.abort();
    imapIdleAbortRef.current = null;
    sendingScheduledIdsRef.current.clear();
    setImapIdleActive(false);
    setImapIdleStatus(null);
    setCommanderMessages([]);
    setIsAiCommanderOpen(false);
    setGmailConnected(false);
    setIsPanicLocked(true);
  };

  const handleChangeWorkspaceMode = (mode: WorkspaceMode) => {
    setWorkspaceMode(mode);
    setSelectedBulkIds([]);
    const targetList = mode === 'live' ? liveEmails : emails;
    setSelectedEmailId(targetList[0]?.id || null);
    setActiveView('folder');
    setMobileViewingReader(false);
    showStatusToast(
      mode === 'live'
        ? 'Switched to Live Connected Mail workspace.'
        : 'Switched to Encrypted Local Sovereign Vault.'
    );
  };

  const completeOnboarding = React.useCallback(() => {
    setShowOnboarding(false);
    try {
      window.localStorage.setItem(ONBOARDING_SEEN_KEY, '1');
    } catch {
      /* localStorage unavailable */
    }
  }, []);

  const handleOnboardingConnect = React.useCallback(
    (provider: OnboardingProvider) => {
      completeOnboarding();
      if (provider === 'gmail') {
        setConnectionsInitialTab('gmail');
        setConnectionsPresetId(null);
      } else {
        setConnectionsInitialTab('imap');
        setConnectionsPresetId(provider === 'yandex' ? 'yandex' : provider === 'mailru' ? 'mailru' : null);
      }
      setIsConnectionsOpen(true);
    },
    [completeOnboarding]
  );

  const handleOnboardingDemo = React.useCallback(() => {
    setEmails(INITIAL_EMAILS);
    setContacts(INITIAL_CONTACTS);
    setScreenerSenders(INITIAL_SCREENER);
    setPgpKeys(INITIAL_PGP_KEYS);
    setAccounts(INITIAL_ACCOUNTS);
    setActiveAccountId(INITIAL_ACCOUNTS[0].id);
    completeOnboarding();
    showStatusToast('Демо-данные загружены: это вымышленные письма. Подключите настоящую почту в любой момент.');
  }, [completeOnboarding]);

  const handleOnboardingBlank = React.useCallback(() => {
    completeOnboarding();
  }, [completeOnboarding]);

  const triggerAlertsForMessages = async (incoming: EmailMessage[]) => {
    for (const msg of incoming) {
      const verdict = evaluateEmailAlert(msg, alertConfig, contacts);
      if (!verdict.triggered) continue;
      if (alertConfig.desktopPushEnabled) {
        void dispatchDesktopNotification(verdict.title, verdict.body);
      }
      if (alertConfig.telegramEnabled) {
        try {
          await apiFetch('/api/alerts/telegram', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: verdict.title,
              body: verdict.body,
              severity: verdict.severity,
            }),
          });
        } catch {
          // Ignore transient alert failures
        }
      }
    }
  };

  const mergeLiveMessages = (incoming: EmailMessage[]) => {
    if (incoming.length === 0) return;
    let newlyAdded: EmailMessage[] = [];
    setLiveEmails((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      newlyAdded = incoming.filter((m) => !seen.has(m.id));
      const next = [...newlyAdded, ...prev.filter((p) => !incoming.some((n) => n.id === p.id))];
      return next;
    });
    if (newlyAdded.length > 0) {
      void triggerAlertsForMessages(newlyAdded);
    }
    setWorkspaceMode('live');
    setSelectedEmailId(incoming[0].id);
    setActiveView('folder');
  };

  const ensureLiveAccount = (id: string, name: string, email: string, provider: ProviderType, color: string) => {
    setAccounts((prev) => {
      if (prev.some((a) => a.id === id)) {
        return prev.map((a) => (a.id === id ? { ...a, name, email, provider, isLiveConnected: true } : a));
      }
      return [
        ...prev,
        {
          id,
          name,
          email,
          provider,
          color,
          unreadCount: 0,
          proxyType: 'direct',
          quotaUsedMb: 120,
          quotaTotalMb: 15000,
          e2eeKeyFingerprint: provider === 'gmail' ? 'OAUTH2-RAM' : 'LIVE-TLS',
          isLiveConnected: true,
        },
      ];
    });
  };

  const handleGmailSignIn = async () => {
    setGmailBusy(true);
    setGmailError(null);
    try {
      const { accessToken, profile } = await signInWithGmailOAuth();
      setGmailProfile(profile);
      setGmailConnected(true);
      ensureLiveAccount('acc_live_gmail', profile.displayName || 'Gmail Live', profile.emailAddress, 'gmail', '#ea4335');
      setActiveAccountId('acc_live_gmail');
      const fetched = await listAndFetchGmailMessages(accessToken, 'acc_live_gmail', 15);
      mergeLiveMessages(fetched);
      showStatusToast(`Connected Gmail (${profile.emailAddress}) · synced ${fetched.length} message(s).`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google OAuth sign-in failed.';
      setGmailError(msg);
      showStatusToast(msg);
    } finally {
      setGmailBusy(false);
    }
  };

  const handleGmailSync = async () => {
    const token = getGmailAccessToken();
    if (!token) {
      await handleGmailSignIn();
      return;
    }
    setGmailBusy(true);
    setGmailError(null);
    try {
      const fetched = await listAndFetchGmailMessages(token, 'acc_live_gmail', 15);
      mergeLiveMessages(fetched);
      showStatusToast(`Synced ${fetched.length} live Gmail message(s).`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gmail sync failed.';
      setGmailError(msg);
      if (msg.includes('401')) setGmailConnected(false);
      showStatusToast(msg);
    } finally {
      setGmailBusy(false);
    }
  };

  const handleGmailSignOut = async () => {
    setGmailBusy(true);
    try {
      await signOutGmailOAuth();
      setGmailConnected(false);
      setGmailProfile(null);
      setLiveEmails((prev) => prev.filter((m) => m.externalProvider !== 'gmail'));
      showStatusToast('Signed out of Gmail and cleared in-memory OAuth token.');
    } finally {
      setGmailBusy(false);
    }
  };

  const loadImapDeltaStates = (accountId: string): FolderSyncStates => {
    try {
      return parseFolderSyncStates(window.localStorage.getItem(`omnimail_imap_delta_${accountId}`));
    } catch {
      return {};
    }
  };

  const saveImapDeltaStates = (accountId: string, states: FolderSyncStates): void => {
    try {
      window.localStorage.setItem(`omnimail_imap_delta_${accountId}`, JSON.stringify(states));
    } catch {
      // Local storage unavailable — delta sync simply falls back to the last window.
    }
  };

  const fetchImapFolders = async (
    cfg: ImapSmtpConnectionConfig,
    password: string,
    proxyUrl?: string
  ): Promise<ImapMailboxInfo[]> => {
    const res = await apiFetch('/api/mail/imap/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: cfg.imapHost,
        port: cfg.imapPort,
        tls: cfg.imapTls,
        username: cfg.username,
        password,
        ...(proxyUrl ? { proxy: proxyUrl } : {}),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok || !Array.isArray(json.folders)) {
      throw new Error(json.error || `IMAP folder listing failed (${res.status})`);
    }
    return (json.folders as Array<{ path: string; name?: string; specialUse?: string | null; delimiter?: string }>)
      .filter((f) => typeof f?.path === 'string' && f.path.length > 0)
      .map((f) => ({
        path: f.path,
        name: f.name || f.path,
        specialUse: f.specialUse ?? null,
        delimiter: f.delimiter || '/',
      }));
  };

  const handleSyncImap = async (
    cfg: ImapSmtpConnectionConfig,
    password: string,
    options?: { folder?: string; forceFolders?: boolean; background?: boolean }
  ) => {
    setImapConfig(cfg);
    imapPasswordRef.current = password;
    setImapBusy(true);
    setImapStatus(null);
    const targetAccountId = imapAccountId(cfg);
    const proxyUrl = resolveProxyUrl(accounts.find((a) => a.id === targetAccountId));
    const targetBox = String(options?.folder || selectedImapFolderPath || 'INBOX').trim() || 'INBOX';
    try {
      const deltaStates = loadImapDeltaStates(targetAccountId);
      const deltaRequest = buildImapDeltaRequest(deltaStates, targetBox);
      const res = await apiFetch('/api/mail/imap/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: cfg.imapHost,
          port: cfg.imapPort,
          tls: cfg.imapTls,
          username: cfg.username,
          password,
          limit: 15,
          folder: targetBox,
          ...deltaRequest,
          ...(proxyUrl ? { proxy: proxyUrl } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `IMAP sync failed (${res.status})`);
      }
      let foldersForSync = imapFolders;
      if (imapFolders.length === 0 || options?.forceFolders) {
        try {
          foldersForSync = await fetchImapFolders(cfg, password, proxyUrl);
          setImapFolders(foldersForSync);
        } catch {
          foldersForSync = imapFolders;
        }
      }
      const folderInfo = foldersForSync.find((f) => f.path === targetBox);
      const mappedFolder = mapImapFolderToEmailFolder(targetBox, folderInfo?.name, folderInfo?.specialUse);
      const items = Array.isArray(json.messages)
        ? (json.messages as Array<{ uid: number; flags: string[]; rawBase64: string }>)
        : [];
      const accId = targetAccountId;
      ensureLiveAccount(accId, cfg.username || cfg.imapHost, cfg.username || `${cfg.imapHost}`, 'imap', '#0ea5e9');
      // Attach the live connection config to the account (passwords never live on Account).
      setAccounts((prev) =>
        prev.map((a) => (a.id === accId ? { ...a, imapConfig: cfg, isLiveConnected: true } : a))
      );
      imapPasswordRef.current = password;
      mailSecretsRef.current[accId] = password;
      void saveVaultSlice('mailSecrets', { ...mailSecretsRef.current });
      const parsedMsgs = await Promise.all(
        items.map(async (item, idx) => {
          const binary = atob(item.rawBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const msg = await parseEmlWithPostalMime(bytes, accId, idx);
          msg.id = `imap_${cfg.username}_${targetBox}_${item.uid}`;
          msg.externalProvider = 'imap';
          msg.externalId = String(item.uid);
          msg.folder = mappedFolder;
          msg.isRead = item.flags.includes('\\Seen');
          msg.isStarred = item.flags.includes('\\Flagged');
          return msg;
        })
      );
      const uidValidity = Number(json.uidValidity) || 0;
      const skippedUids = Array.isArray(json.skippedUids)
        ? (json.skippedUids as unknown[]).map((value) => Number(value) || 0).filter((uid) => uid > 0)
        : [];
      const nextStates = updateFolderSyncState(deltaStates, {
        folder: targetBox,
        uidValidity,
        fetchedUids: items.map((item) => Number(item.uid) || 0),
        skippedUids,
      });
      saveImapDeltaStates(targetAccountId, nextStates);
      mergeLiveMessages(parsedMsgs);
      if (!options?.background) {
        setSelectedImapFolderPath(targetBox);
        setSelectedFolder(mappedFolder);
        setWorkspaceMode('live');
      }
      const deltaLabel = json.delta ? 'delta' : 'window';
      const truncatedNote = json.truncated
        ? ` · 20 MB response cap reached${skippedUids.length > 0 ? `, skipped ${skippedUids.length} oversized message(s)` : ''}`
        : '';
      setImapStatus(
        `Connected · synced ${parsedMsgs.length} IMAP message(s) (${deltaLabel}) from ${cfg.imapHost}/${targetBox}${truncatedNote}.`
      );
      showStatusToast(`Synced ${parsedMsgs.length} IMAP message(s) from ${targetBox}${truncatedNote}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'IMAP sync failed.';
      setImapStatus(`Failed: ${msg}`);
      showStatusToast(msg);
    } finally {
      setImapBusy(false);
    }
  };

  const handleSelectImapFolder = (folder: ImapMailboxInfo) => {
    setActiveView('folder');
    setSelectedImapFolderPath(folder.path);
    setSelectedFolder(mapImapFolderToEmailFolder(folder.path, folder.name, folder.specialUse));
    setMobileViewingReader(false);
    const account =
      accounts.find((a) => a.imapConfig && a.id === activeAccountId) ||
      accounts.find((a) => a.imapConfig && a.id === imapAccountId(imapConfig)) ||
      accounts.find((a) => a.imapConfig);
    const cfg = account?.imapConfig || imapConfig;
    const pass = (account && mailSecretsRef.current[account.id]) || imapPasswordRef.current;
    if (cfg?.imapHost && cfg.username && pass) {
      setWorkspaceMode('live');
      void handleSyncImap(cfg, pass, { folder: folder.path });
    }
  };

  const handleToggleImapIdle = (cfg: ImapSmtpConnectionConfig, password: string) => {
    if (imapIdleActive) {
      stopAndroidBackgroundSync();
      imapIdleAbortRef.current?.abort();
      imapIdleAbortRef.current = null;
      setImapIdleActive(false);
      setImapIdleStatus('IMAP IDLE push stopped.');
      showStatusToast('IMAP IDLE live push disconnected.');
      return;
    }

    const effectivePass = password || imapPasswordRef.current;
    if (!cfg.imapHost || !cfg.username || !effectivePass) {
      setImapIdleStatus('Enter IMAP host, username, and app password first.');
      return;
    }

    const idleProxyUrl = resolveProxyUrl(accounts.find((a) => a.id === imapAccountId(cfg)));
    setImapConfig(cfg);
    imapPasswordRef.current = effectivePass;
    const controller = new AbortController();
    imapIdleAbortRef.current = controller;
    setImapIdleActive(true);
    setImapIdleStatus(`Opening RFC 2177 IMAP IDLE stream to ${cfg.imapHost}...`);
    if (startAndroidBackgroundSync()) {
      setImapIdleStatus(`Opening RFC 2177 IMAP IDLE stream to ${cfg.imapHost} (foreground service active)...`);
    }

    void (async () => {
      let attempt = 0;
      while (!controller.signal.aborted) {
        try {
          setImapIdleStatus(
            attempt === 0
              ? `Opening RFC 2177 IMAP IDLE stream to ${cfg.imapHost}...`
              : `Reconnecting IMAP IDLE (attempt ${attempt})...`
          );
          const res = await apiFetch('/api/mail/imap/idle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: cfg.imapHost,
              port: cfg.imapPort,
              secure: cfg.imapTls,
              user: cfg.username,
              pass: effectivePass,
              mailbox: 'INBOX',
              ...(idleProxyUrl ? { proxy: idleProxyUrl } : {}),
            }),
            signal: controller.signal,
          });

          if (!res.ok || !res.body) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(errJson.error || `IMAP IDLE HTTP ${res.status}`);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let gotConnected = false;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() || '';
            for (const frame of frames) {
              const eventMatch = frame.match(/^event:\s*(.+)$/m);
              const dataMatch = frame.match(/^data:\s*(.+)$/m);
              if (!eventMatch || !dataMatch) continue;
              const evName = eventMatch[1].trim();
              const payload = JSON.parse(dataMatch[1]) as Record<string, unknown>;
              if (evName === 'connected') {
                gotConnected = true;
                attempt = 0;
                setImapIdleStatus(
                  `IDLE Live Push connected (${String(payload.mailbox || 'INBOX')} · ${Number(payload.exists || 0)} msgs)`
                );
                showStatusToast(`IMAP IDLE Push active on ${cfg.imapHost}.`);
              } else if (evName === 'exists') {
                const added = Number(payload.newMessages || 1);
                setImapIdleStatus(`Push event: +${added} new message(s) at ${new Date().toLocaleTimeString()}`);
                showStatusToast(`IMAP IDLE Push: ${added} new email(s) arrived — syncing...`);
                void handleSyncImap(cfg, effectivePass, { folder: 'INBOX', background: true });
              } else if (evName === 'error') {
                setImapIdleStatus(`IDLE Error: ${String(payload.message || 'stream failed')} — retrying...`);
              } else if (evName === 'rotate') {
                setImapIdleStatus('IDLE session rotated (5 min cap) — reconnecting automatically...');
              }
            }
          }
          if (!gotConnected) {
            attempt += 1;
          }
        } catch (err: unknown) {
          if ((err as { name?: string })?.name === 'AbortError' || controller.signal.aborted) {
            break;
          }
          attempt += 1;
          setImapIdleStatus(`IDLE reconnecting: ${err instanceof Error ? err.message : 'connection error'}`);
        }
        if (controller.signal.aborted) break;
        const backoffMs = Math.min(30_000, 1500 * Math.max(1, attempt));
        await new Promise<void>((resolve) => {
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(() => {
            controller.signal.removeEventListener('abort', onAbort);
            resolve();
          }, backoffMs);
          controller.signal.addEventListener('abort', onAbort, { once: true });
        });
      }
      if (imapIdleAbortRef.current === controller) {
        imapIdleAbortRef.current = null;
        setImapIdleActive(false);
      }
    })();
  };

  const handleSyncCardDav = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardDavUrl.trim()) return;
    setCardDavBusy(true);
    setCardDavStatus(null);
    try {
      const res = await apiFetch('/api/carddav/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: cardDavUrl.trim(),
          username: cardDavUser.trim() || undefined,
          password: cardDavPass || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        contacts?: Array<{ id: string; name: string; email: string; organization?: string; phone?: string; notes?: string }>;
      };
      if (!res.ok || !data.ok) {
        setCardDavStatus(data.error || `CardDAV HTTP ${res.status}`);
        return;
      }
      const synced = data.contacts || [];
      if (synced.length === 0) {
        setCardDavStatus('Connected to CardDAV addressbook: 0 contacts returned.');
        return;
      }
      setContacts((prev) => {
        const byEmail = new Map(prev.map((c) => [c.email.toLowerCase(), c]));
        for (const item of synced) {
          const key = item.email.toLowerCase();
          if (!byEmail.has(key)) {
            byEmail.set(key, {
              id: item.id,
              name: item.name,
              email: item.email,
              organization: item.organization || 'CardDAV Synced',
              vip: false,
              firstSeen: new Date().toISOString().split('T')[0],
              totalEmails: 0,
              notes: item.notes || (item.phone ? `Tel: ${item.phone}` : 'Synced via CardDAV RFC 6352'),
            });
          }
        }
        return Array.from(byEmail.values());
      });
      setCardDavStatus(`Synced ${synced.length} contact(s) via CardDAV RFC 6352.`);
      showStatusToast(`CardDAV synced ${synced.length} contacts.`);
    } catch (err: unknown) {
      setCardDavStatus(err instanceof Error ? err.message : 'CardDAV sync failed.');
    } finally {
      setCardDavBusy(false);
    }
  };

  const handleSyncJmap = async (cfg: JmapConnectionConfig, secret: string) => {
    setJmapConfig(cfg);
    jmapSecretRef.current = secret;
    setJmapBusy(true);
    setJmapStatus(null);
    try {
      const res = await apiFetch('/api/mail/jmap/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionUrl: cfg.sessionUrl,
          username: cfg.username,
          bearerOrPassword: secret,
          limit: 15,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `JMAP sync failed (${res.status})`);
      }
      const accId = 'acc_live_jmap';
      const identity = cfg.username || String(json.accountId || 'jmap@live');
      ensureLiveAccount(accId, `JMAP (${identity})`, identity, 'jmap', '#10b981');
      const rawItems = Array.isArray(json.messages) ? json.messages : [];
      const converted: EmailMessage[] = rawItems.map((item: {
        id?: string;
        threadId?: string;
        subject?: string;
        from?: Array<{ name?: string; email?: string }>;
        to?: Array<{ name?: string; email?: string }>;
        receivedAt?: string;
        preview?: string;
        size?: number;
        keywords?: Record<string, boolean>;
      }, idx: number) => {
        const sender = item.from?.[0];
        return {
          id: `jmap_${item.id || idx}`,
          threadId: item.threadId ? `jmap_th_${item.threadId}` : `jmap_th_${idx}`,
          accountId: accId,
          folder: 'inbox',
          category: 'primary',
          isRead: Boolean(item.keywords?.['$seen']),
          isStarred: Boolean(item.keywords?.['$flagged']),
          from: { name: sender?.name || sender?.email || 'Sender', email: sender?.email || 'unknown@jmap' },
          to: (item.to || [{ name: identity, email: identity }]).map((r) => ({
            name: r.name || r.email || '',
            email: r.email || '',
          })),
          subject: item.subject || '(No Subject)',
          date: item.receivedAt || new Date().toISOString(),
          previewSnippet: (item.preview || '').slice(0, 140),
          bodyHtml: `<div style="font-family:sans-serif;line-height:1.6;"><p>${(item.preview || '').replace(/</g, '&lt;')}</p></div>`,
          bodyPlain: item.preview || '',
          rawHeaders: { 'X-JMAP-ID': String(item.id || '') },
          attachments: [],
          securityRadar: {
            dkim: 'none',
            spf: 'none',
            dmarc: 'none',
            arc: 'none',
            trackingPixelsBlocked: 0,
            trackersStripped: [],
            hasHomoglyphSpoof: false,
            fromReplyToMismatch: false,
            isEncrypted: false,
          },
          sizeBytes: Number(item.size || 1024),
          externalProvider: 'jmap',
          externalId: String(item.id || idx),
        };
      });
      mergeLiveMessages(converted);
      setJmapStatus(`Connected · synced ${converted.length} JMAP message(s).`);
      showStatusToast(`Synced ${converted.length} JMAP message(s).`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'JMAP sync failed.';
      setJmapStatus(`Failed: ${msg}`);
      showStatusToast(msg);
    } finally {
      setJmapBusy(false);
    }
  };

  const handleForceLiveOrVaultSync = async () => {
    setIsSyncing(true);
    try {
      let syncedAny = false;
      if (gmailConnected && getGmailAccessToken()) {
        await handleGmailSync();
        syncedAny = true;
      }
      if (imapConfig.imapHost && imapConfig.username && imapPasswordRef.current) {
        await handleSyncImap(imapConfig, imapPasswordRef.current);
        syncedAny = true;
      }
      if (jmapConfig.sessionUrl && jmapSecretRef.current) {
        await handleSyncJmap(jmapConfig, jmapSecretRef.current);
        syncedAny = true;
      }
      if (!syncedAny) {
        if (workspaceMode === 'live') {
          setConnectionsInitialTab('gmail');
          setIsConnectionsOpen(true);
          showStatusToast('Connect Gmail OAuth, IMAP, or JMAP to sync live mail.');
        } else {
          showStatusToast('Encrypted IndexedDB vault verified & synchronized.');
        }
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const showStatusToast = (msg: string, clearUndo = true) => {
    setStatusNotification(msg);
    if (clearUndo) setLastActionUndo(null);
    setTimeout(() => {
      setStatusNotification((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const handleInAppUpdateNow = async () => {
    if (desktopUpdate?.state === 'downloaded') {
      window.omnimailUpdater?.quitAndInstall();
      return;
    }
    if (swUpdateReady) {
      waitingSw?.postMessage({ type: 'SKIP_WAITING' });
      window.location.reload();
      return;
    }
    setIsCheckingUpdates(true);
    try {
      await swRegRef.current?.update().catch(() => {});
      if (window.omnimailUpdater?.checkForUpdates) {
        await window.omnimailUpdater.checkForUpdates().catch(() => {});
      }
      const repo = updaterConfig.repo.trim();
      if (!repo || !isValidGithubRepo(repo)) {
        showStatusToast('Checked web cache. Connect a GitHub repo to check APK/EXE releases.');
        setIsUpdatesOpen(true);
        return;
      }
      const qs = new URLSearchParams({ repo, channel: updaterConfig.channel });
      const res = await apiFetch(`/api/releases/check?${qs.toString()}`);
      const data = await res.json().catch(() => ({}));
      const checkedAt = new Date().toISOString();
      setUpdaterConfig((prev) => ({ ...prev, lastCheckedAt: checkedAt }));
      if (!res.ok || !data?.ok) {
        setReleaseCheck({
          status: 'error',
          repo,
          latest: null,
          releases: [],
          error: data?.error || `Update check failed (${res.status})`,
        });
        showStatusToast(data?.error || 'Could not reach GitHub Releases.');
        setIsUpdatesOpen(true);
        return;
      }
      setReleaseCheck({
        status: data.status,
        repo: data.repo || repo,
        latest: data.latest || null,
        releases: Array.isArray(data.releases) ? data.releases : [],
      });
      if (data.status === 'update_available') {
        showStatusToast(`Update v${data.latest?.version || ''} available!`);
        setIsUpdatesOpen(true);
      } else if (data.status === 'up_to_date') {
        showStatusToast(`App is already up to date (v${CURRENT_APP_VERSION}).`);
      } else {
        setIsUpdatesOpen(true);
      }
    } catch {
      showStatusToast('Unable to check for updates right now.');
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  // Undo Send countdown: one interval per toast; side effects run outside state updaters.
  useEffect(() => {
    if (!undoToast) return;
    const timer = setInterval(() => {
      setUndoToast((prev) => {
        if (!prev) return null;
        if (prev.secondsLeft <= 1) return { ...prev, secondsLeft: 0 };
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [undoToast?.id]);

  useEffect(() => {
    if (!undoToast || undoToast.secondsLeft > 0) return;
    const finishedId = undoToast.id;
    setUndoToast(null);
    finalizeOutboxDelivery(finishedId);
  }, [undoToast]);

  const finalizeOutboxDelivery = (outboxId: string) => {
    setOutboxQueue((prev) => {
      const item = prev.find((o) => o.id === outboxId);
      if (item) {
        const sentMsg: EmailMessage = {
          id: `msg_sent_${Date.now()}`,
          threadId: `th_sent_${Date.now()}`,
          accountId: item.accountId,
          folder: 'sent',
          category: 'primary',
          isRead: true,
          isStarred: false,
          from: { name: activeAccount.name, email: activeAccount.email },
          to: [{ name: item.to, email: item.to }],
          subject: item.subject,
          date: new Date().toISOString(),
          previewSnippet: item.bodyHtml.replace(/<[^>]+>/g, '').slice(0, 100),
          bodyHtml: item.bodyHtml,
          bodyPlain: item.bodyHtml.replace(/<[^>]+>/g, ''),
          rawHeaders: {
            From: `"${activeAccount.name}" <${activeAccount.email}>`,
            To: item.to,
            Subject: item.subject,
            Date: new Date().toUTCString(),
          },
          attachments: [],
          securityRadar: {
            dkim: 'pass',
            spf: 'pass',
            dmarc: 'pass',
            arc: 'pass',
            trackingPixelsBlocked: 0,
            trackersStripped: [],
            hasHomoglyphSpoof: false,
            fromReplyToMismatch: false,
            isEncrypted: false,
          },
          sizeBytes: 3200,
        };
        setEmails((all) => [sentMsg, ...all]);
        showStatusToast(`Message "${item.subject}" sent successfully.`);
      }
      return prev.filter((o) => o.id !== outboxId);
    });
  };

  const handleCancelSend = (outboxId: string) => {
    const item = outboxQueue.find((o) => o.id === outboxId);
    if (!item) {
      void (async () => {
        try {
          const res = await apiFetch(`/api/mail/outbox/${encodeURIComponent(outboxId)}`, {
            method: 'DELETE',
          });
          if (!res.ok) {
            const json = await res.json().catch(() => ({}));
            throw new Error(json.error || `Undo failed (${res.status})`);
          }
          setUndoToast(null);
          showStatusToast('Send cancelled — message was not delivered.');
        } catch (err: unknown) {
          setUndoToast(null);
          showStatusToast(err instanceof Error ? err.message : 'Undo window already closed.');
        }
      })();
      return;
    }
    setOutboxQueue((prev) => prev.filter((o) => o.id !== outboxId));
    setUndoToast(null);
    showStatusToast('Send cancelled. Restored draft.');
    setIsComposeOpen(true);
  };

  // Filtered emails using unified/single account mode + searchParser operators
  const filteredEmails = useMemo(() => {
    const parsedQuery = parseSearchQuery(searchQuery);
    return displayedEmails.filter((msg) => {
      if (workspaceMode === 'vault' && !unifiedInboxMode && msg.accountId !== activeAccountId) return false;

      if (activeView === 'folder') {
        if (selectedFolder === 'starred') {
          if (!msg.isStarred) return false;
        } else if (selectedFolder === 'screener') {
          if (msg.folder !== 'screener' && !msg.isScreenerPending) return false;
        } else if (msg.folder !== selectedFolder) {
          return false;
        }
      }

      if (selectedCategory !== 'all' && msg.category !== selectedCategory) return false;
      if (filterOnlyUnread && msg.isRead) return false;
      if (filterOnlyStarred && !msg.isStarred) return false;

      if (searchQuery.trim()) {
        const msgLabelNames = (emailLabels[msg.id] || [])
          .map((lid) => labels.find((l) => l.id === lid)?.name || '')
          .filter(Boolean);
        if (!matchesSearchQuery(msg, parsedQuery, msgLabelNames)) return false;
      }

      return true;
    }).sort((a, b) => {
      if (sortBy === 'priority') {
        const diff = (aiPriorityScores[b.id] ?? 0) - (aiPriorityScores[a.id] ?? 0);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'largest') return b.sizeBytes - a.sizeBytes;
      if (sortBy === 'oldest') return Date.parse(a.date) - Date.parse(b.date);
      return Date.parse(b.date) - Date.parse(a.date);
    });
  }, [
    displayedEmails,
    workspaceMode,
    unifiedInboxMode,
    activeAccountId,
    activeView,
    selectedFolder,
    selectedCategory,
    filterOnlyUnread,
    filterOnlyStarred,
    searchQuery,
    emailLabels,
    labels,
    sortBy,
    aiPriorityScores,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setIsAiCommanderOpen((prev) => !prev);
        return;
      }

      if (isInput) return;

      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setComposeInitialReply(null);
        setComposeBodyPrefill(null);
        setIsComposeOpen(true);
      } else if (e.key === 'Escape') {
        setIsComposeOpen(false);
        setIsCommandPaletteOpen(false);
        setIsSecurityModalOpen(false);
        setIsSieveOpen(false);
        setIsP2pSyncOpen(false);
        setIsCalendarOpen(false);
        setIsWatchdogOpen(false);
        setIsMcpOpen(false);
        setIsAliasesOpen(false);
        setIsSnippetsOpen(false);
        setIsShortcutsOpen(false);
        setIsUpdatesOpen(false);
        setIsConnectionsOpen(false);
        setIsAlertsOpen(false);
        setIsAiCommanderOpen(false);
        setPendingLiveAction(null);
        setLegalPrintEmail(null);
        setActiveContactModal(null);
      } else if (e.key === 'j' || e.key === 'J') {
        if (filteredEmails.length > 0) {
          const idx = filteredEmails.findIndex((m) => m.id === selectedEmailId);
          if (idx < filteredEmails.length - 1) setSelectedEmailId(filteredEmails[idx + 1].id);
        }
      } else if (e.key === 'k' || e.key === 'K') {
        if (filteredEmails.length > 0) {
          const idx = filteredEmails.findIndex((m) => m.id === selectedEmailId);
          if (idx > 0) setSelectedEmailId(filteredEmails[idx - 1].id);
        }
      } else if ((e.key === 'e' || e.key === 'E') && selectedEmailId) {
        handleArchiveEmail(selectedEmailId);
      } else if (e.key === '#' && selectedEmailId) {
        handleDeleteEmail(selectedEmailId);
      } else if ((e.key === 's' || e.key === 'S') && selectedEmailId) {
        handleToggleStar(selectedEmailId);
      } else if ((e.key === 'u' || e.key === 'U') && selectedEmailId) {
        handleToggleRead(selectedEmailId);
      } else if ((e.key === 'r' || e.key === 'R') && selectedEmail) {
        e.preventDefault();
        setComposeInitialReply(selectedEmail);
        setComposeBodyPrefill(null);
        setIsComposeOpen(true);
      } else if ((e.key === 'f' || e.key === 'F') && selectedEmail) {
        e.preventDefault();
        setComposeInitialReply(selectedEmail);
        setComposeBodyPrefill(`\n\n--- Forwarded message ---\nFrom: ${selectedEmail.from.name} <${selectedEmail.from.email}>\nSubject: ${selectedEmail.subject}\n\n${selectedEmail.bodyPlain}`);
        setIsComposeOpen(true);
      } else if ((e.key === 'h' || e.key === 'H') && selectedEmailId) {
        updateDisplayedEmails((prev) => prev.map((m) => (m.id === selectedEmailId ? { ...m, folder: 'snoozed' } : m)));
        showStatusToast('Snoozed until Tomorrow 09:00.');
      } else if ((e.key === 'a' || e.key === 'A') && selectedEmailId && activeView === 'folder') {
        e.preventDefault();
        setAiPanelSignal((n) => n + 1);
      } else if ((e.key === 'w' || e.key === 'W') && selectedEmailId && activeView === 'folder') {
        e.preventDefault();
        setZenReadMode((z) => !z);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Unread counts
  const unreadCounts = useMemo(() => {
    const counts: Record<string, number> = { inbox: 0, starred: 0, snoozed: 0, drafts: 0, spam: 0 };
    for (const msg of displayedEmails) {
      if (workspaceMode === 'vault' && !unifiedInboxMode && msg.accountId !== activeAccountId) continue;
      if (!msg.isRead) counts[msg.folder] = (counts[msg.folder] || 0) + 1;
      if (msg.isStarred) counts['starred'] = (counts['starred'] || 0) + 1;
    }
    return counts;
  }, [displayedEmails, workspaceMode, unifiedInboxMode, activeAccountId]);

  const screenerPendingCount = screenerSenders.filter((s) => s.status === 'pending').length;
  const openTasksCount = tasks.filter((t) => t.status !== 'done').length;
  const pendingFollowUpsCount =
    followUps.filter((f) => !f.resolved).length +
    scheduledEmails.filter(isScheduledActive).length;

  // Handlers
  const getImapLiveTarget = (msg: EmailMessage) => {
    if (msg.externalProvider !== 'imap' || !msg.externalId) return null;
    const account = accounts.find((a) => a.id === msg.accountId && a.imapConfig);
    const password = mailSecretsRef.current[msg.accountId] || imapPasswordRef.current;
    if (!account?.imapConfig || !password) return null;
    return {
      cfg: account.imapConfig,
      password,
      proxy: resolveProxyUrl(account),
      uid: Number(msg.externalId) || msg.externalId,
    };
  };

  const sendImapAction = async (
    msg: EmailMessage,
    path: '/api/mail/imap/flags' | '/api/mail/imap/move',
    extra: Record<string, unknown>
  ): Promise<boolean> => {
    const target = getImapLiveTarget(msg);
    if (!target) {
      showStatusToast('IMAP account credentials are not loaded — reconnect the mailbox.');
      return false;
    }
    try {
      const res = await apiFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: target.cfg.imapHost,
          port: target.cfg.imapPort,
          tls: target.cfg.imapTls,
          username: target.cfg.username,
          password: target.password,
          folder: resolveFolderPathForSync(msg.folder, imapFolders) || 'INBOX',
          uid: target.uid,
          ...(target.proxy ? { proxy: target.proxy } : {}),
          ...extra,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || `IMAP action failed (${res.status})`);
      return true;
    } catch (err: unknown) {
      showStatusToast(err instanceof Error ? err.message : 'IMAP action failed.');
      return false;
    }
  };

  const handleToggleStar = async (e: React.MouseEvent | string, emailId?: string) => {
    const id = typeof e === 'string' ? e : emailId!;
    if (typeof e !== 'string') e.stopPropagation();
    const target = displayedEmails.find((m) => m.id === id);
    if (target?.externalProvider === 'imap') {
      const ok = await sendImapAction(target, '/api/mail/imap/flags', { flags: { flagged: !target.isStarred } });
      if (!ok) return;
    }
    updateDisplayedEmails((prev) => prev.map((m) => (m.id === id ? { ...m, isStarred: !m.isStarred } : m)));
  };

  const handleToggleRead = async (e: React.MouseEvent | string, emailId?: string) => {
    const id = typeof e === 'string' ? e : emailId!;
    if (typeof e !== 'string') e.stopPropagation();
    const target = displayedEmails.find((m) => m.id === id);
    if (target?.externalProvider === 'gmail' && target.externalId) {
      const token = getGmailAccessToken();
      if (!token) {
        showStatusToast('Reconnect Gmail OAuth to sync read status.');
        return;
      }
      const nextRead = !target.isRead;
      setPendingLiveAction({
        id: `gmail_read_${id}`,
        title: `Confirm Live Gmail ${nextRead ? 'Mark Read' : 'Mark Unread'}`,
        description: 'This updates the message status directly in your live Google Gmail mailbox.',
        details: [`Message: ${target.subject}`, `From: ${target.from.email}`],
        confirmLabel: nextRead ? 'Mark Read in Gmail' : 'Mark Unread in Gmail',
        onConfirm: async () => {
          await modifyGmailMessageLabels(
            token,
            target.externalId!,
            nextRead ? [] : ['UNREAD'],
            nextRead ? ['UNREAD'] : []
          );
          setLiveEmails((prev) => prev.map((m) => (m.id === id ? { ...m, isRead: nextRead } : m)));
          showStatusToast(`Updated Gmail message to ${nextRead ? 'read' : 'unread'}.`);
        },
      });
      return;
    }
    if (target?.externalProvider === 'imap') {
      const ok = await sendImapAction(target, '/api/mail/imap/flags', { flags: { seen: !target.isRead } });
      if (!ok) return;
    }
    updateDisplayedEmails((prev) => prev.map((m) => (m.id === id ? { ...m, isRead: !m.isRead } : m)));
  };

  const handleArchiveEmail = async (emailId: string) => {
    const target = displayedEmails.find((m) => m.id === emailId);
    if (target?.externalProvider === 'gmail' && target.externalId) {
      const token = getGmailAccessToken();
      if (!token) {
        showStatusToast('Reconnect Gmail OAuth to archive in live Gmail.');
        return;
      }
      setPendingLiveAction({
        id: `gmail_archive_${emailId}`,
        title: 'Confirm Live Gmail Archive',
        description: 'Remove INBOX label from this message in your live Google Gmail account.',
        details: [`Subject: ${target.subject}`, `From: ${target.from.email}`],
        confirmLabel: 'Archive in Gmail',
        onConfirm: async () => {
          await modifyGmailMessageLabels(token, target.externalId!, [], ['INBOX']);
          setLiveEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'archive' } : m)));
          showStatusToast('Archived in live Gmail.');
        },
      });
      return;
    }
    if (target?.externalProvider === 'imap') {
      const ok = await sendImapAction(target, '/api/mail/imap/move', { to: 'archive' });
      if (!ok) return;
    }
    updateDisplayedEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'archive' } : m)));
    if (target) {
      setLastActionUndo({ label: 'Moved to Archive', emailId, prevFolder: target.folder });
      showStatusToast('Message moved to Archive.', false);
    } else {
      showStatusToast('Message moved to Archive.');
    }
  };

  const handleDeleteEmail = async (emailId: string) => {
    const target = displayedEmails.find((m) => m.id === emailId);
    if (target?.externalProvider === 'gmail' && target.externalId) {
      const token = getGmailAccessToken();
      if (!token) {
        showStatusToast('Reconnect Gmail OAuth to move live Gmail message to Trash.');
        return;
      }
      setPendingLiveAction({
        id: `gmail_trash_${emailId}`,
        title: 'Confirm Live Gmail Trash',
        description: 'Move this message to Trash inside your live Google Gmail mailbox.',
        details: [`Subject: ${target.subject}`, `From: ${target.from.email}`],
        confirmLabel: 'Move to Gmail Trash',
        destructive: true,
        onConfirm: async () => {
          await trashGmailMessage(token, target.externalId!);
          setLiveEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'trash' } : m)));
          showStatusToast('Moved message to Gmail Trash.');
        },
      });
      return;
    }
    if (target?.externalProvider === 'imap') {
      const ok = await sendImapAction(target, '/api/mail/imap/move', { to: 'trash' });
      if (!ok) return;
    }
    updateDisplayedEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'trash' } : m)));
    if (target) {
      setLastActionUndo({ label: 'Moved to Trash', emailId, prevFolder: target.folder });
      showStatusToast('Message moved to Trash.', false);
    } else {
      showStatusToast('Message moved to Trash.');
    }
  };

  const handleUndoFolderMove = () => {
    if (!lastActionUndo) return;
    updateDisplayedEmails((prev) =>
      prev.map((m) => (m.id === lastActionUndo.emailId ? { ...m, folder: lastActionUndo.prevFolder } : m))
    );
    setSelectedEmailId(lastActionUndo.emailId);
    setLastActionUndo(null);
    showStatusToast('Action undone.');
  };

  const handleAddLabel = (label: Omit<CustomLabel, 'id'>) => {
    const newLabel: CustomLabel = { ...label, id: `lbl_${Date.now()}` };
    setLabels((prev) => [...prev, newLabel]);
    showStatusToast(`Created label "${label.name}".`);
  };

  const handleDeleteLabel = (labelId: string) => {
    setLabels((prev) => prev.filter((l) => l.id !== labelId));
    setEmailLabels((prev) => {
      const next: Record<string, string[]> = {};
      for (const [eid, lids] of Object.entries(prev)) {
        next[eid] = lids.filter((id) => id !== labelId);
      }
      return next;
    });
    showStatusToast('Label removed.');
  };

  const handleAddSmartSplit = (split: Omit<SmartSplit, 'id'>) => {
    setSmartSplits((prev) => [...prev, { ...split, id: `split_${Date.now()}` }]);
    showStatusToast(`Saved smart split "${split.name}".`);
  };

  const handleDeleteSmartSplit = (id: string) => {
    setSmartSplits((prev) => prev.filter((s) => s.id !== id));
  };

  const handleImportMailFile = async (file: File) => {
    try {
      const raw = await file.text();
      const imported = file.name.toLowerCase().endsWith('.mbox')
        ? await parseMboxToMessagesAsync(raw, activeAccount.id)
        : [await parseEmlWithPostalMime(raw, activeAccount.id)];
      if (imported.length === 0) {
        showStatusToast('No valid RFC 822 messages found in file.');
        return;
      }
      setEmails((prev) => [...imported, ...prev]);
      void triggerAlertsForMessages(imported);
      setWorkspaceMode('vault');
      setActiveView('folder');
      setSelectedFolder('inbox');
      setSelectedEmailId(imported[0].id);
      setMobileViewingReader(true);
      showStatusToast(`Imported ${imported.length} message(s) from ${file.name} via PostalMime.`);
    } catch {
      showStatusToast(`Could not parse ${file.name}.`);
    }
  };
  importMailFileRef.current = handleImportMailFile;

  const handleExportVaultBackup = async (passphrase: string): Promise<string> => {
    await Promise.all([
      saveVaultSlice('emails', emails),
      saveVaultSlice('liveEmails', liveEmails),
      saveVaultSlice('contacts', contacts),
      saveVaultSlice('pgpKeys', pgpKeys),
      saveVaultSlice('sieveRules', sieveRules),
      saveVaultSlice('tasks', tasks),
      saveVaultSlice('labels', labels),
      saveVaultSlice('snippets', snippets),
      saveVaultSlice('aliases', aliases),
      saveVaultSlice('accounts', accounts),
      saveVaultSlice('mailSecrets', { ...mailSecretsRef.current }),
      saveVaultSlice('drafts', emails.filter((m) => m.folder === 'drafts')),
      saveVaultSlice('settings', { privacyMode, density, sortBy, workspaceMode }),
      saveVaultSlice('scheduledEmails', scheduledEmails),
    ]);
    return exportVaultBackup(passphrase);
  };

  const handleImportVaultBackup = async (
    backupJson: string,
    passphrase: string
  ): Promise<{ importedSlices: number }> => {
    const result = await importVaultBackup(backupJson, passphrase);
    await hydrateVaultFromIndexedDb({ replace: true });
    return { importedSlices: result.importedSlices };
  };

  const handleQuickReply = (email: EmailMessage, text: string) => {
    handleQueueSend({
      accountId: email.accountId || activeAccount.id,
      to: [email.from.email],
      subject: email.subject.toLowerCase().startsWith('re:') ? email.subject : `Re: ${email.subject}`,
      bodyHtml: `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>')}</p>`,
      bodyPlainOverride: text,
      attachments: [],
      encryptE2ee: false,
    });
  };

  const handleApplyBatchTriage = (items: BatchTriageItem[]) => {
    const scoreUpdates: Record<string, number> = {};
    const categoryMap = new Map<string, EmailCategory>();
    for (const item of items) {
      scoreUpdates[item.emailId] = item.urgencyScore;
      categoryMap.set(item.emailId, item.suggestedCategory);
    }
    setAiPriorityScores((prev) => ({ ...prev, ...scoreUpdates }));
    updateDisplayedEmails((prev) =>
      prev.map((m) => (categoryMap.has(m.id) ? { ...m, category: categoryMap.get(m.id)! } : m))
    );
    setSortBy('priority');
    showStatusToast(`Applied AI priority scores to ${items.length} emails.`);
  };

  const handleToggleLabel = (emailId: string, labelId: string) => {
    setEmailLabels((prev) => {
      const current = prev[emailId] || [];
      const next = current.includes(labelId)
        ? current.filter((id) => id !== labelId)
        : [...current, labelId];
      return { ...prev, [emailId]: next };
    });
  };

  const handleAddTask = (taskData: Omit<MailTask, 'id' | 'createdAt'>) => {
    const newTask: MailTask = {
      ...taskData,
      id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    setTasks((prev) => [newTask, ...prev]);
    showStatusToast(`Added to Task Board: "${taskData.title.slice(0, 32)}..."`);
  };

  const handleAddFollowUp = (email: EmailMessage) => {
    const due = new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString();
    setFollowUps((prev) => [
      {
        id: `fu_${Date.now()}`,
        emailId: email.id,
        subject: email.subject,
        recipient: email.from.name,
        dueDate: due,
        resolved: false,
      },
      ...prev,
    ]);
    showStatusToast('Follow-up reminder scheduled for 2 days.');
  };

  const handleExportEml = (msg: EmailMessage) => {
    const content = buildEmlContent(msg);
    triggerTextDownload(`${msg.id}.eml`, content, 'message/rfc822');
    showStatusToast(`Downloaded RFC 822 file: ${msg.id}.eml`);
  };

  const handleExportMbox = (subset?: EmailMessage[]) => {
    const target = subset && subset.length > 0 ? subset : displayedEmails;
    const content = buildMboxContent(target);
    triggerTextDownload(`omnimail_export_${Date.now()}.mbox`, content, 'application/mbox');
    showStatusToast(`Exported ${target.length} emails to .mbox archive.`);
  };

  const handleBulkAction = (action: 'read' | 'unread' | 'star' | 'archive' | 'delete' | 'export_mbox') => {
    if (selectedBulkIds.length === 0) return;
    if (action === 'export_mbox') {
      handleExportMbox(displayedEmails.filter((m) => selectedBulkIds.includes(m.id)));
      setSelectedBulkIds([]);
      return;
    }
    const applyBulkLocal = () => {
      updateDisplayedEmails((prev) =>
        prev.map((m) => {
          if (!selectedBulkIds.includes(m.id)) return m;
          if (action === 'read') return { ...m, isRead: true };
          if (action === 'unread') return { ...m, isRead: false };
          if (action === 'star') return { ...m, isStarred: true };
          if (action === 'archive') return { ...m, folder: 'archive' };
          return { ...m, folder: 'trash' };
        })
      );
      showStatusToast(`Bulk action "${action}" applied to ${selectedBulkIds.length} emails.`);
      setSelectedBulkIds([]);
    };

    if (workspaceMode === 'live' && (action === 'delete' || action === 'archive')) {
      setPendingLiveAction({
        id: `bulk_${action}_${Date.now()}`,
        title: `Confirm Live Bulk ${action === 'delete' ? 'Delete' : 'Archive'}`,
        description: `Apply "${action}" to ${selectedBulkIds.length} live mailbox message(s)?`,
        details: [`Selected count: ${selectedBulkIds.length}`],
        confirmLabel: `Confirm ${action}`,
        destructive: action === 'delete',
        onConfirm: async () => {
          const token = getGmailAccessToken();
          if (token) {
            const targets = liveEmails.filter((m) => selectedBulkIds.includes(m.id) && m.externalProvider === 'gmail' && m.externalId);
            for (const t of targets) {
              if (action === 'delete') await trashGmailMessage(token, t.externalId!);
              else await modifyGmailMessageLabels(token, t.externalId!, [], ['INBOX']);
            }
          }
          const imapTargets = liveEmails.filter(
            (m) => selectedBulkIds.includes(m.id) && m.externalProvider === 'imap'
          );
          for (const msg of imapTargets) {
            await sendImapAction(msg, '/api/mail/imap/move', { to: action });
          }
          applyBulkLocal();
        },
      });
      return;
    }
    void (async () => {
      const imapTargets = displayedEmails.filter(
        (m) => selectedBulkIds.includes(m.id) && m.externalProvider === 'imap'
      );
      for (const msg of imapTargets) {
        if (action === 'read' || action === 'unread') {
          await sendImapAction(msg, '/api/mail/imap/flags', { flags: { seen: action === 'read' } });
        } else if (action === 'star') {
          await sendImapAction(msg, '/api/mail/imap/flags', { flags: { flagged: true } });
        }
      }
      applyBulkLocal();
    })();
  };

  const handleRunBatchSieve = () => {
    let affected = 0;
    updateDisplayedEmails((prev) =>
      prev.map((msg) => {
        const res = applySieveRules(msg, sieveRules);
        if (res.rulesApplied.length > 0) {
          affected++;
          return res.modifiedEmail;
        }
        return msg;
      })
    );
    showStatusToast(`Sieve execution complete: ${affected} messages matched & filtered.`);
  };

  const executeAiCommanderAction = async (action: MailCommandAction): Promise<string> => {
    const matched = resolveTargetEmails(displayedEmails, action.target, selectedEmail);
    const matchedIds = new Set(matched.map((m) => m.id));

    switch (action.type) {
      case 'filter_search': {
        setActiveView('folder');
        if (action.folder) setSelectedFolder(action.folder);
        if (action.category) setSelectedCategory(action.category);
        setSearchQuery(action.searchQuery || '');
        setFilterOnlyUnread(Boolean(action.target?.unreadOnly));
        setFilterOnlyStarred(Boolean(action.target?.starredOnly));
        setMobileViewingReader(false);
        showStatusToast(action.title);
        return `Фильтр применён${action.searchQuery ? `: ${action.searchQuery}` : ''}.`;
      }

      case 'open_email': {
        const target = matched[0] || selectedEmail;
        if (!target) throw new Error('Подходящее письмо не найдено.');
        setActiveView('folder');
        setSelectedFolder(target.folder);
        setSelectedEmailId(target.id);
        setMobileViewingReader(true);
        return `Открыто письмо: "${target.subject}".`;
      }

      case 'mark_read':
      case 'mark_unread': {
        if (matched.length === 0) throw new Error('Не найдено писем для изменения статуса.');
        const markAsRead = action.type === 'mark_read';
        const gmailTargets = matched.filter((m) => m.externalProvider === 'gmail' && m.externalId);
        if (gmailTargets.length > 0) {
          const token = getGmailAccessToken();
          if (token) {
            for (const g of gmailTargets) {
              await modifyGmailMessageLabels(
                token,
                g.externalId!,
                markAsRead ? [] : ['UNREAD'],
                markAsRead ? ['UNREAD'] : []
              );
            }
          }
        }
        updateDisplayedEmails((prev) =>
          prev.map((m) => (matchedIds.has(m.id) ? { ...m, isRead: markAsRead } : m))
        );
        const msg = `${markAsRead ? 'Отмечено прочитанными' : 'Отмечено непрочитанными'}: ${matched.length} писем.`;
        showStatusToast(msg);
        return msg;
      }

      case 'star_emails':
      case 'unstar_emails': {
        if (matched.length === 0) throw new Error('Не найдено писем для пометки звёздочкой.');
        const starVal = action.type === 'star_emails';
        updateDisplayedEmails((prev) =>
          prev.map((m) => (matchedIds.has(m.id) ? { ...m, isStarred: starVal } : m))
        );
        const msg = `${starVal ? 'Добавлена звёздочка' : 'Снята звёздочка'}: ${matched.length} писем.`;
        showStatusToast(msg);
        return msg;
      }

      case 'snooze_emails': {
        if (matched.length === 0) throw new Error('Не найдено писем для отложенного напоминания.');
        const until = action.snoozeLabel || 'Tomorrow 09:00';
        updateDisplayedEmails((prev) =>
          prev.map((m) => (matchedIds.has(m.id) ? { ...m, folder: 'snoozed', snoozedUntil: until } : m))
        );
        const msg = `Отложено ${matched.length} писем до "${until}".`;
        showStatusToast(msg);
        return msg;
      }

      case 'archive_emails': {
        if (matched.length === 0) throw new Error('Не найдено писем для архивации.');
        const gmailTargets = matched.filter((m) => m.externalProvider === 'gmail' && m.externalId);
        if (gmailTargets.length > 0) {
          const token = getGmailAccessToken();
          if (!token) throw new Error('Подключите Gmail OAuth для архивации живых писем.');
          setPendingLiveAction({
            id: `ai_arch_${Date.now()}`,
            title: 'Confirm AI Live Gmail Archive',
            description: `Archive ${gmailTargets.length} message(s) in your live Gmail mailbox?`,
            details: gmailTargets.slice(0, 4).map((g) => `${g.from.name}: ${g.subject}`),
            confirmLabel: 'Archive in Gmail',
            onConfirm: async () => {
              for (const g of gmailTargets) {
                await modifyGmailMessageLabels(token, g.externalId!, [], ['INBOX']);
              }
              updateDisplayedEmails((prev) =>
                prev.map((m) => (matchedIds.has(m.id) ? { ...m, folder: 'archive' } : m))
              );
              showStatusToast(`Archived ${matched.length} message(s).`);
            },
          });
          return `Ожидает подтверждения в модальном окне Live Gmail (${gmailTargets.length} писем).`;
        }
        updateDisplayedEmails((prev) =>
          prev.map((m) => (matchedIds.has(m.id) ? { ...m, folder: 'archive' } : m))
        );
        const msg = `Перемещено в Архив: ${matched.length} писем.`;
        showStatusToast(msg);
        return msg;
      }

      case 'trash_emails': {
        if (matched.length === 0) throw new Error('Не найдено писем для удаления в Корзину.');
        const gmailTargets = matched.filter((m) => m.externalProvider === 'gmail' && m.externalId);
        if (gmailTargets.length > 0) {
          const token = getGmailAccessToken();
          if (!token) throw new Error('Подключите Gmail OAuth для удаления живых писем.');
          setPendingLiveAction({
            id: `ai_trash_${Date.now()}`,
            title: 'Confirm AI Live Gmail Trash',
            description: `Move ${gmailTargets.length} message(s) to Trash in live Gmail?`,
            details: gmailTargets.slice(0, 4).map((g) => `${g.from.name}: ${g.subject}`),
            confirmLabel: 'Move to Gmail Trash',
            destructive: true,
            onConfirm: async () => {
              for (const g of gmailTargets) {
                await trashGmailMessage(token, g.externalId!);
              }
              updateDisplayedEmails((prev) =>
                prev.map((m) => (matchedIds.has(m.id) ? { ...m, folder: 'trash' } : m))
              );
              showStatusToast(`Moved ${matched.length} message(s) to Gmail Trash.`);
            },
          });
          return `Ожидает подтверждения удаления в Live Gmail (${gmailTargets.length} писем).`;
        }
        updateDisplayedEmails((prev) =>
          prev.map((m) => (matchedIds.has(m.id) ? { ...m, folder: 'trash' } : m))
        );
        const msg = `Перемещено в Корзину: ${matched.length} писем.`;
        showStatusToast(msg);
        return msg;
      }

      case 'apply_label': {
        if (matched.length === 0) throw new Error('Не найдено писем для назначения метки.');
        const lblName = action.labelName?.trim() || 'AI Tagged';
        let existing = labels.find((l) => l.name.toLowerCase() === lblName.toLowerCase());
        if (!existing) {
          existing = {
            id: `lbl_${Date.now()}`,
            name: lblName,
            color: action.labelColor || '#6366f1',
          };
          setLabels((prev) => [...prev, existing!]);
        }
        const labelId = existing.id;
        setEmailLabels((prev) => {
          const next = { ...prev };
          for (const em of matched) {
            const cur = next[em.id] || [];
            if (!cur.includes(labelId)) next[em.id] = [...cur, labelId];
          }
          return next;
        });
        const msg = `Метка "${existing.name}" назначена ${matched.length} письмам.`;
        showStatusToast(msg);
        return msg;
      }

      case 'create_task': {
        const refEmail = matched[0] || selectedEmail || undefined;
        const title =
          action.taskTitle ||
          (refEmail ? `Обработать: ${refEmail.subject.slice(0, 64)}` : 'Новая задача из AI-командира');
        handleAddTask({
          title,
          sourceEmailId: refEmail?.id,
          sourceSubject: refEmail?.subject,
          owner: activeAccount.name,
          deadline: action.taskDeadline || 'Tomorrow',
          priority: action.taskPriority || 'medium',
          status: 'todo',
        });
        return `Задача "${title}" добавлена на Task Board.`;
      }

      case 'add_follow_up': {
        const refEmail = matched[0] || selectedEmail;
        if (!refEmail) throw new Error('Выберите письмо для создания напоминания.');
        handleAddFollowUp(refEmail);
        return `Напоминание добавлено для письма "${refEmail.subject}".`;
      }

      case 'create_sieve_rule': {
        const val = action.ruleConditionValue?.trim();
        if (!val) throw new Error('Не указано условие для правила Sieve.');
        const mappedField: SieveRule['field'] =
          action.ruleConditionField === 'from'
            ? 'from'
            : action.ruleConditionField === 'body'
            ? 'body'
            : 'subject';
        const mappedOperator: SieveRule['operator'] =
          action.ruleConditionOperator === 'equals'
            ? 'equals'
            : action.ruleConditionOperator === 'regex'
            ? 'regex'
            : 'contains';
        const mappedAction: SieveRule['action'] =
          action.ruleActionType === 'auto_trash'
            ? { type: 'moveToFolder', target: 'trash' }
            : action.ruleActionType === 'set_category'
            ? { type: 'setCategory', target: action.ruleActionValue || 'newsletters' }
            : action.ruleActionType === 'mark_read'
            ? { type: 'markRead' }
            : action.ruleActionType === 'star'
            ? { type: 'addStar' }
            : { type: 'moveToFolder', target: action.ruleActionValue || 'archive' };

        const newRule: SieveRule = {
          id: `sieve_ai_${Date.now()}`,
          name: action.ruleName || `AI: ${val}`,
          enabled: true,
          field: mappedField,
          operator: mappedOperator,
          value: val,
          action: mappedAction,
        };
        const updatedRules = [newRule, ...sieveRules];
        setSieveRules(updatedRules);
        let hits = 0;
        updateDisplayedEmails((prev) =>
          prev.map((em) => {
            const applied = applySieveRules(em, [newRule]);
            if (applied.rulesApplied.length > 0) {
              hits++;
              return applied.modifiedEmail;
            }
            return em;
          })
        );
        const msg = `Правило "${newRule.name}" создано и применено к ${hits} письмам.`;
        showStatusToast(msg);
        return msg;
      }

      case 'compose_draft': {
        setComposeInitialReply(null);
        setComposeToPrefill(action.draftTo && action.draftTo.length > 0 ? action.draftTo : null);
        setComposeSubjectPrefill(action.draftSubject || null);
        setComposeBodyPrefill(action.draftBody || '');
        setIsComposeOpen(true);
        return `Черновик открыт в окне написания письма (${action.draftTo?.join(', ') || 'новый получатель'}).`;
      }

      case 'export_mbox': {
        const subset = matched.length > 0 ? matched : displayedEmails;
        handleExportMbox(subset);
        return `Экспортировано ${subset.length} писем в .mbox.`;
      }

      case 'analyze_document': {
        const score = action.docAuditResult?.overallRiskScore ?? 0;
        const msg = `Аудит рисков документа завершен (Индекс риска: ${score}/100, флагов: ${action.docAuditResult?.redFlags.length ?? 0}).`;
        showStatusToast(msg);
        return msg;
      }

      case 'compare_document_with_mail': {
        const discCount = action.docCompareResult?.discrepancies.length ?? 0;
        const msg = `Сверка документа с перепиской выполнена (${discCount} разногласий найдено).`;
        showStatusToast(msg);
        return msg;
      }

      case 'extract_document_tasks': {
        if (!action.extractedTasks || action.extractedTasks.length === 0) {
          throw new Error('Задачи для добавления не найдены.');
        }
        for (const t of action.extractedTasks) {
          handleAddTask({
            title: t.title,
            owner: t.assignee || activeAccount.name,
            deadline: t.deadline || 'Tomorrow',
            priority: t.priority,
            status: 'todo',
          });
        }
        const msg = `Добавлено ${action.extractedTasks.length} задач из документа на Канбан-доску.`;
        showStatusToast(msg);
        return msg;
      }

      case 'insert_doc_summary_to_draft': {
        setComposeInitialReply(null);
        setComposeToPrefill(action.draftTo && action.draftTo.length > 0 ? action.draftTo : null);
        setComposeSubjectPrefill(action.draftSubject || 'Executive Brief');
        setComposeBodyPrefill(action.draftBody || '');
        setIsComposeOpen(true);
        return 'Executive Brief документа вставлен в открытый черновик.';
      }

      case 'audit_doc_secrets': {
        const count = action.secretAuditResult?.findings.length ?? 0;
        const msg = action.secretAuditResult?.isClean
          ? 'Pre-flight проверка пройдена: конфиденциальных токенов не обнаружено.'
          : `Внимание: обнаружено ${count} потенциальных утечек токенов/PII.`;
        showStatusToast(msg);
        return msg;
      }

      case 'calibrate_tone': {
        setComposeInitialReply(null);
        setComposeSubjectPrefill(action.draftSubject || null);
        setComposeBodyPrefill(action.draftBody || '');
        setIsComposeOpen(true);
        return `Тон письма успешно откалиброван (${action.calibratedToneResult?.changeRationale || 'готово'}).`;
      }

      case 'generate_agenda_from_doc': {
        if (action.meetingAgendaResult) {
          const blob = new Blob([action.meetingAgendaResult.icsContent], {
            type: 'text/calendar;charset=utf-8',
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'meeting_agenda.ics';
          a.click();
          URL.revokeObjectURL(url);
          showStatusToast('Повестка встречи и .ics календарь сформированы.');
          return 'Файл календаря .ics загружен.';
        }
        return 'Повестка встречи сформирована.';
      }

      case 'generate_document_template': {
        setComposeInitialReply(null);
        setComposeSubjectPrefill(action.draftSubject || 'Юридический шаблон');
        setComposeBodyPrefill(action.draftBody || '');
        setIsComposeOpen(true);
        return `Шаблон документа сформирован и открыт в редакторе: ${action.draftSubject || ''}`;
      }

      case 'translate_document_or_mail': {
        setComposeInitialReply(null);
        setComposeSubjectPrefill(action.draftSubject || 'Юридический перевод');
        setComposeBodyPrefill(action.draftBody || '');
        setIsComposeOpen(true);
        return 'Перевод текста подготовлен и вставлен в редактор.';
      }

      case 'export_doc_audit_report': {
        showStatusToast('Суверенный отчет аудита подготовлен к экспорту.');
        return 'Отчет аудита документа экспортирован.';
      }

      default:
        throw new Error(`Unsupported command type: ${String(action.type)}`);
    }
  };

  const handleQueueSend = (message: {
    accountId: string;
    to: string[];
    subject: string;
    bodyHtml: string;
    bodyPlainOverride?: string;
    attachments: Array<{ name: string; size: number; type: string; contentBase64?: string }>;
    encryptE2ee: boolean;
  }) => {
    const plainBody = message.bodyPlainOverride ?? message.bodyHtml.replace(/<[^>]+>/g, '');
    const useGmail =
      (message.accountId === 'acc_live_gmail' || (workspaceMode === 'live' && gmailConnected)) &&
      Boolean(getGmailAccessToken());
    const smtpAccount =
      accounts.find((a) => a.id === message.accountId && a.imapConfig) ||
      accounts.find((a) => a.id === imapAccountId(imapConfig) && a.imapConfig);
    const smtpCfg: ImapSmtpConnectionConfig = smtpAccount?.imapConfig ?? imapConfig;
    const smtpPassword = mailSecretsRef.current[message.accountId] || imapPasswordRef.current;
    const smtpProxyUrl = resolveProxyUrl(smtpAccount);
    const isLiveImapTarget =
      Boolean(smtpAccount) ||
      message.accountId === 'acc_live_imap' ||
      Boolean(message.accountId && message.accountId.startsWith('imap_'));
    const useSmtp =
      (isLiveImapTarget || workspaceMode === 'live') &&
      !useGmail &&
      Boolean(smtpCfg.smtpHost && smtpCfg.username && smtpPassword);

    if (useGmail) {
      const token = getGmailAccessToken()!;
      const fromEmail = gmailProfile?.emailAddress || activeAccount.email;
      setPendingLiveAction({
        id: `send_gmail_${Date.now()}`,
        title: 'Confirm Real Gmail Send',
        description: 'Deliver this email through Google Gmail API using your authenticated account.',
        details: [
          `From: ${fromEmail}`,
          `To: ${message.to.join(', ')}`,
          `Subject: ${message.subject}`,
          `OpenPGP Armored: ${message.encryptE2ee ? 'Yes' : 'No'}`,
        ],
        confirmLabel: 'Send via Gmail',
        onConfirm: async () => {
          const inline = message.encryptE2ee
            ? { html: message.bodyHtml, images: [] }
            : await extractInlineImages(message.bodyHtml);
          await sendGmailMessage(token, {
            fromEmail,
            to: message.to,
            subject: message.subject,
            textBody: plainBody,
            htmlBody: message.encryptE2ee ? undefined : inline.html,
            isOpenPgpArmored: message.encryptE2ee,
            attachments: [
              ...message.attachments
                .filter((a) => Boolean(a.contentBase64))
                .map((a) => ({
                  filename: a.name,
                  contentType: a.type || 'application/octet-stream',
                  contentBase64: a.contentBase64 as string,
                })),
              ...inline.images.map((img) => ({
                filename: img.filename,
                contentType: img.contentType,
                contentBase64: img.contentBase64,
                cid: img.cid,
              })),
            ],
          });
          showStatusToast(`Delivered live Gmail message to ${message.to.join(', ')}.`);
        },
      });
      return;
    }

    if (useSmtp) {
      setPendingLiveAction({
        id: `send_smtp_${Date.now()}`,
        title: 'Confirm Real SMTP Send',
        description: `Deliver this email over TLS via ${smtpCfg.smtpHost}:${smtpCfg.smtpPort}.`,
        details: [
          `From: ${smtpCfg.username}`,
          `To: ${message.to.join(', ')}`,
          `Subject: ${message.subject}`,
          `OpenPGP Armored: ${message.encryptE2ee ? 'Yes' : 'No'}`,
        ],
        confirmLabel: 'Send via SMTP',
        onConfirm: async () => {
          const inline = message.encryptE2ee
            ? { html: message.bodyHtml, images: [] }
            : await extractInlineImages(message.bodyHtml);
          const appendToSent =
            smtpCfg.imapHost && smtpCfg.username && smtpPassword
              ? {
                  host: smtpCfg.imapHost,
                  port: smtpCfg.imapPort,
                  tls: smtpCfg.imapTls,
                  username: smtpCfg.username,
                  password: smtpPassword,
                  ...(smtpProxyUrl ? { proxy: smtpProxyUrl } : {}),
                }
              : undefined;
          const smtpAttachments = [
            ...message.attachments
              .filter((a) => Boolean(a.contentBase64))
              .map((a) => ({
                filename: a.name,
                contentType: a.type || 'application/octet-stream',
                contentBase64: a.contentBase64 as string,
              })),
            ...inline.images.map((img) => ({
              filename: img.filename,
              contentType: img.contentType,
              contentBase64: img.contentBase64,
              cid: img.cid,
            })),
          ];

          if (isNativeMailMode()) {
            // Standalone Android JavaMail engine: no Node outbox; confirmation dialog is the guard.
            const sendRes = await apiFetch('/api/mail/smtp/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                host: smtpCfg.smtpHost,
                port: smtpCfg.smtpPort,
                secure: smtpCfg.smtpSecure,
                username: smtpCfg.username,
                password: smtpPassword,
                from: smtpCfg.username,
                to: message.to,
                subject: message.subject,
                text: plainBody,
                html: message.encryptE2ee ? undefined : inline.html,
                attachments: smtpAttachments,
                ...(smtpProxyUrl ? { proxy: smtpProxyUrl } : {}),
                ...(appendToSent ? { appendToSent } : {}),
              }),
            });
            const sendJson = await sendRes.json().catch(() => ({}));
            if (!sendRes.ok || !sendJson.ok) {
              throw new Error(sendJson.error || `SMTP delivery failed (${sendRes.status})`);
            }
            const copyNote = sendJson.sentCopyAppended
              ? ` Copy saved to ${sendJson.sentCopyFolder || 'Sent'}.`
              : sendJson.sentCopyError
                ? ` (Sent copy not saved: ${sendJson.sentCopyError})`
                : '';
            showStatusToast(`Delivered live SMTP message to ${message.to.join(', ')}.${copyNote}`);
            return;
          }

          const res = await apiFetch('/api/mail/outbox', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              accountId: message.accountId,
              connection: {
                host: smtpCfg.smtpHost,
                port: smtpCfg.smtpPort,
                secure: smtpCfg.smtpSecure,
                username: smtpCfg.username,
                password: smtpPassword,
                ...(smtpProxyUrl ? { proxy: smtpProxyUrl } : {}),
              },
              message: {
                from: smtpCfg.username,
                to: message.to,
                subject: message.subject,
                text: plainBody,
                ...(message.encryptE2ee ? {} : { html: inline.html }),
                attachments: smtpAttachments,
              },
              ...(appendToSent ? { saveToSent: appendToSent } : {}),
              undoSeconds: 10,
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.ok || !json.item) {
            throw new Error(json.error || `SMTP queue failed (${res.status})`);
          }
          const queuedId = String(json.item.id || '');
          setUndoToast({ id: queuedId, subject: message.subject, secondsLeft: 10 });
          showStatusToast(`Send queued for ${message.to.join(', ')} — 10 seconds to undo.`);
        },
      });
      return;
    }

    const outboxId = `outbox_${Date.now()}`;
    setOutboxQueue((prev) => [
      ...prev,
      {
        id: outboxId,
        accountId: message.accountId,
        to: message.to.join(', '),
        subject: message.subject,
        bodyHtml: message.bodyHtml,
        attachmentsCount: message.attachments.length,
        queuedAt: Date.now(),
        undoUntil: Date.now() + 10000,
        status: 'queued',
      },
    ]);
    setUndoToast({ id: outboxId, subject: message.subject, secondsLeft: 10 });
  };

  const enqueueServerScheduledSend = async (input: {
    accountId: string;
    to: string[];
    subject: string;
    bodyHtml: string;
    sendAt: string;
    bodyPlainOverride?: string;
  }): Promise<ScheduledEmailItem | null> => {
    if (isNativeMailMode()) return null;
    const scheduledAccount =
      accounts.find((a) => a.id === input.accountId && a.imapConfig) ||
      accounts.find((a) => a.id === imapAccountId(imapConfig) && a.imapConfig);
    const cfg = scheduledAccount?.imapConfig ?? imapConfig;
    const password =
      mailSecretsRef.current[input.accountId] || imapPasswordRef.current;
    if (!cfg?.smtpHost || !cfg.username || !password) return null;
    const proxyUrl = resolveProxyUrl(scheduledAccount);
    const plain =
      input.bodyPlainOverride ??
      input.bodyHtml
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const inline = await extractInlineImages(input.bodyHtml);
    const saveToSent =
      cfg.imapHost && cfg.username
        ? {
            host: cfg.imapHost,
            port: cfg.imapPort,
            tls: cfg.imapTls,
            username: cfg.username,
            password,
            ...(proxyUrl ? { proxy: proxyUrl } : {}),
          }
        : undefined;
    const res = await apiFetch('/api/mail/outbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountId: input.accountId,
        connection: {
          host: cfg.smtpHost,
          port: cfg.smtpPort,
          secure: cfg.smtpSecure,
          username: cfg.username,
          password,
          ...(proxyUrl ? { proxy: proxyUrl } : {}),
        },
        message: {
          from: cfg.username,
          to: input.to,
          subject: input.subject || '(No Subject)',
          text: plain,
          html: inline.html,
          ...(inline.images.length > 0
            ? {
                attachments: inline.images.map((img) => ({
                  filename: img.filename,
                  contentType: img.contentType,
                  contentBase64: img.contentBase64,
                  cid: img.cid,
                })),
              }
            : {}),
        },
        ...(saveToSent ? { saveToSent } : {}),
        sendAt: input.sendAt,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok || !json.item) {
      throw new Error(json.error || `Server scheduling failed (${res.status})`);
    }
    const item = json.item as { id: string; sendAt: number };
    return {
      id: item.id,
      accountId: input.accountId,
      to: input.to,
      subject: input.subject,
      bodyHtml: input.bodyHtml,
      sendAt: new Date(item.sendAt).toISOString(),
      status: 'scheduled',
      serverManaged: true,
    };
  };

  const handleScheduleSend = (message: {
    accountId: string;
    to: string[];
    subject: string;
    bodyHtml: string;
    sendAt: string;
  }) => {
    void (async () => {
      try {
        const serverItem = await enqueueServerScheduledSend(message);
        if (serverItem) {
          setScheduledEmails((prev) => [serverItem, ...prev]);
          showStatusToast(
            `Email scheduled server-side for ${new Date(serverItem.sendAt).toLocaleString()} (survives app close).`
          );
          return;
        }
      } catch (err: unknown) {
        showStatusToast(
          `Server scheduling unavailable — saved locally (${err instanceof Error ? err.message : 'offline'}).`
        );
      }
      setScheduledEmails((prev) => [
        {
          id: `sched_${Date.now()}`,
          ...message,
          status: 'scheduled',
        },
        ...prev,
      ]);
      showStatusToast(`Email scheduled for ${new Date(message.sendAt).toLocaleString()}.`);
    })();
  };

  const sendLocalScheduledItem = async (
    item: ScheduledEmailItem
  ): Promise<{ ok: boolean; error?: string; warning?: string; retryable?: boolean }> => {
    const plain = item.bodyHtml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (item.accountId === 'acc_live_gmail') {
      const token = getGmailAccessToken();
      if (!token) {
        return {
          ok: false,
          retryable: false,
          error: 'Gmail session expired — reconnect Gmail, then press Send Now.',
        };
      }
      try {
        const inline = await extractInlineImages(item.bodyHtml);
        await sendGmailMessage(token, {
          fromEmail: gmailProfile?.emailAddress || activeAccount.email,
          to: item.to,
          subject: item.subject,
          textBody: plain,
          htmlBody: inline.html,
          attachments: inline.images.map((img) => ({
            filename: img.filename,
            contentType: img.contentType,
            contentBase64: img.contentBase64,
            cid: img.cid,
          })),
        });
        return { ok: true };
      } catch (err: unknown) {
        return {
          ok: false,
          retryable: true,
          error: err instanceof Error ? err.message : 'Gmail scheduled send failed.',
        };
      }
    }

    const matchedAccount = accounts.find((a) => a.id === item.accountId && a.imapConfig);
    const fallbackMatches = imapAccountId(imapConfig) === item.accountId;
    const cfg = matchedAccount?.imapConfig ?? (fallbackMatches ? imapConfig : null);
    const password =
      mailSecretsRef.current[item.accountId] ||
      (matchedAccount ? mailSecretsRef.current[matchedAccount.id] : '') ||
      (fallbackMatches ? imapPasswordRef.current : '');
    if (!cfg?.smtpHost || !cfg.username || !password) {
      return {
        ok: false,
        retryable: false,
        error: 'SMTP credentials are not loaded for this scheduled message.',
      };
    }
    const proxyUrl = resolveProxyUrl(matchedAccount);
    try {
      const inline = await extractInlineImages(item.bodyHtml);
      const appendToSent =
        cfg.imapHost && cfg.username
          ? {
              host: cfg.imapHost,
              port: cfg.imapPort,
              tls: cfg.imapTls,
              username: cfg.username,
              password,
              ...(proxyUrl ? { proxy: proxyUrl } : {}),
            }
          : undefined;
      const res = await apiFetch('/api/mail/smtp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: cfg.smtpHost,
          port: cfg.smtpPort,
          secure: cfg.smtpSecure,
          username: cfg.username,
          password,
          from: cfg.username,
          to: item.to,
          subject: item.subject,
          text: plain,
          html: inline.html,
          attachments: inline.images.map((img) => ({
            filename: img.filename,
            contentType: img.contentType,
            contentBase64: img.contentBase64,
            cid: img.cid,
          })),
          ...(proxyUrl ? { proxy: proxyUrl } : {}),
          ...(appendToSent ? { appendToSent } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || `SMTP send failed (${res.status})`);
      const warning = json.sentCopyError
        ? `Sent copy not saved: ${String(json.sentCopyError)}`
        : undefined;
      return warning ? { ok: true, warning } : { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        retryable: true,
        error: err instanceof Error ? err.message : 'SMTP scheduled send failed.',
      };
    }
  };

  const runLocalScheduledSend = async (
    item: ScheduledEmailItem,
    options?: { resetAttempts?: boolean }
  ): Promise<void> => {
    if (sendingScheduledIdsRef.current.has(item.id)) return;
    sendingScheduledIdsRef.current.add(item.id);
    const attemptNumber = (options?.resetAttempts ? 0 : item.attempts ?? 0) + 1;
    const started: ScheduledEmailItem = {
      ...item,
      status: 'sending',
      attempts: attemptNumber,
      lastError: undefined,
      nextAttemptAt: undefined,
    };
    setScheduledEmails((prev) =>
      prev.map((entry) =>
        entry.id === item.id
          ? {
              ...entry,
              status: 'sending',
              attempts: attemptNumber,
              lastError: undefined,
              nextAttemptAt: undefined,
            }
          : entry
      )
    );
    let result: Awaited<ReturnType<typeof sendLocalScheduledItem>>;
    try {
      result = await sendLocalScheduledItem(item);
    } catch (err: unknown) {
      result = {
        ok: false,
        retryable: true,
        error: err instanceof Error ? err.message : 'Scheduled send failed.',
      };
    } finally {
      sendingScheduledIdsRef.current.delete(item.id);
    }
    if (result.ok) {
      setScheduledEmails((prev) =>
        prev.map((entry) =>
          entry.id === item.id
            ? { ...entry, status: 'sent', lastError: undefined, nextAttemptAt: undefined }
            : entry
        )
      );
      showStatusToast(
        `Scheduled email "${item.subject}" sent.${result.warning ? ` ${result.warning}` : ''}`
      );
      return;
    }
    const errorMessage = result.error || 'unknown error';
    const now = Date.now();
    const retryable = result.retryable !== false;
    const preview = applyScheduledFailure(started, errorMessage, now, retryable);
    setScheduledEmails((prev) =>
      prev.map((entry) => {
        if (entry.id !== item.id) return entry;
        return applyScheduledFailure({ ...entry, attempts: attemptNumber }, errorMessage, now, retryable);
      })
    );
    showStatusToast(
      preview.status === 'failed'
        ? `Scheduled send failed: ${errorMessage}`
        : `Scheduled send failed: ${errorMessage} — will retry (attempt ${attemptNumber}/${SCHEDULED_MAX_ATTEMPTS}).`
    );
  };

  useEffect(() => {
    if (isPanicLocked || !vaultReadyRef.current) return;
    const runDueScheduled = () => {
      if (isPanicLocked || !vaultReadyRef.current) return;
      const now = Date.now();
      const due = scheduledEmails.filter(
        (item) => isScheduledDue(item, now) && !sendingScheduledIdsRef.current.has(item.id)
      );
      for (const item of due) {
        void runLocalScheduledSend(item);
      }
    };
    runDueScheduled();
    const timer = setInterval(runDueScheduled, 15_000);
    return () => clearInterval(timer);
  }, [scheduledEmails, accounts, imapConfig, activeAccount, gmailProfile, isPanicLocked]);

  const handleImportVcfFile = async (file: File) => {
    try {
      const raw = await file.text();
      const parsed = parseVcfToContacts(raw);
      if (parsed.length === 0) {
        showStatusToast('No valid vCard contacts found in .vcf file.');
        return;
      }
      setContacts((prev) => {
        const seen = new Set(prev.map((c) => c.email.toLowerCase()));
        const fresh = parsed.filter((c) => !seen.has(c.email.toLowerCase()));
        showStatusToast(`Imported ${fresh.length} new contact(s) from ${file.name}.`);
        return [...fresh, ...prev];
      });
    } catch {
      showStatusToast('Failed to parse .vcf contact file.');
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 font-sans antialiased">
      <TopBar
        activeAccount={activeAccount}
        privacyMode={privacyMode}
        onChangePrivacyMode={(mode) => {
          setPrivacyMode(mode);
          showStatusToast(`Privacy Gate switched to ${mode}.`);
        }}
        onOpenCompose={() => {
          setComposeInitialReply(null);
          setComposeBodyPrefill(null);
          setIsComposeOpen(true);
        }}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onTriggerPanicLock={triggerPanicLock}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        isSyncing={isSyncing}
        onSync={handleForceLiveOrVaultSync}
        focusModeActive={focusModeActive}
        onToggleFocusMode={() => {
          setFocusModeActive(!focusModeActive);
          showStatusToast(focusModeActive ? 'Focus Mode disabled.' : 'Focus Mode enabled (VIP bypass only).');
        }}
        onOpenSecurity={() => setIsSecurityModalOpen(true)}
        onOpenUpdates={() => setIsUpdatesOpen(true)}
        onQuickUpdate={handleInAppUpdateNow}
        isCheckingUpdates={isCheckingUpdates}
        hasUpdateAvailable={hasUpdateAvailable}
        updateReadyToInstall={updateReadyToInstall}
        onToggleMobileSidebar={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
        workspaceMode={workspaceMode}
        onChangeWorkspaceMode={handleChangeWorkspaceMode}
        onOpenConnections={() => {
          setConnectionsInitialTab('gmail');
          setIsConnectionsOpen(true);
        }}
        onOpenAlerts={() => setIsAlertsOpen(true)}
        onOpenAiCommander={() => setIsAiCommanderOpen((prev) => !prev)}
        isAiCommanderOpen={isAiCommanderOpen}
        liveConnectedCount={liveConnectedCount}
      />

      <div className="flex-1 flex overflow-hidden relative">
        {!(zenReadMode && activeView === 'folder') && (
        <Sidebar
          accounts={accounts}
          activeAccount={activeAccount}
          unifiedInboxMode={unifiedInboxMode}
          onToggleUnifiedMode={() => {
            setUnifiedInboxMode((prev) => !prev);
            showStatusToast(!unifiedInboxMode ? 'Unified Inbox (All Accounts) enabled.' : `Filtered to ${activeAccount.name}.`);
          }}
          onSelectAccount={(acc) => {
            setActiveAccountId(acc.id);
            setUnifiedInboxMode(false);
          }}
          selectedFolder={selectedFolder}
          onSelectFolder={(folder) => {
            setSelectedFolder(folder);
            setActiveView('folder');
            setMobileViewingReader(false);
            const standardPath = resolveFolderPathForSync(folder, imapFolders);
            if (standardPath) {
              setSelectedImapFolderPath(standardPath);
              const imapAccount =
                accounts.find((a) => a.imapConfig && a.id === activeAccountId) ||
                accounts.find((a) => a.imapConfig);
              const cfg = imapAccount?.imapConfig;
              const pass = imapAccount ? mailSecretsRef.current[imapAccount.id] : imapPasswordRef.current;
              if (workspaceMode === 'live' && cfg?.imapHost && cfg.username && pass) {
                void handleSyncImap(cfg, pass, { folder: standardPath });
              }
            }
          }}
          activeView={activeView}
          onSelectView={(view) => {
            setActiveView(view);
            setMobileViewingReader(false);
          }}
          unreadCounts={unreadCounts}
          screenerPendingCount={screenerPendingCount}
          outboxCount={outboxQueue.length}
          openTasksCount={openTasksCount}
          pendingFollowUpsCount={pendingFollowUpsCount}
          labels={labels}
          onFilterByLabel={(name) => {
            setActiveView('folder');
            setSearchQuery(`label:${name}`);
          }}
          onAddLabel={handleAddLabel}
          onDeleteLabel={handleDeleteLabel}
          onImportMailFile={handleImportMailFile}
          onOpenSecurity={() => setIsSecurityModalOpen(true)}
          onOpenSieve={() => setIsSieveOpen(true)}
          onOpenUpdates={() => setIsUpdatesOpen(true)}
          hasUpdateAvailable={hasUpdateAvailable}
          onOpenConnections={() => {
            setConnectionsInitialTab('gmail');
            setIsConnectionsOpen(true);
          }}
          onOpenAlerts={() => setIsAlertsOpen(true)}
          liveConnectedCount={liveConnectedCount}
          workspaceMode={workspaceMode}
          onOpenP2pSync={() => setIsP2pSyncOpen(true)}
          onOpenCalendar={() => setIsCalendarOpen(true)}
          onOpenWatchdog={() => setIsWatchdogOpen(true)}
          onOpenMcp={() => setIsMcpOpen(true)}
          onOpenAliases={() => setIsAliasesOpen(true)}
          onOpenSnippets={() => setIsSnippetsOpen(true)}
          onExportAllMbox={() => handleExportMbox()}
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          imapFolders={imapFolders}
          selectedImapFolderPath={selectedImapFolderPath}
          onSelectImapFolder={handleSelectImapFolder}
        />
        )}

        {activeView === 'folder' && (
          <>
            <div className={`${mobileViewingReader || zenReadMode ? 'hidden' : 'flex'} flex-col w-full md:w-80 lg:w-96 shrink-0 min-h-0 h-full overflow-hidden`}>
              {workspaceMode === 'live' && (
                <div className="px-3 py-2 bg-emerald-950/35 border-b border-emerald-800/40 flex items-center justify-between gap-2 shrink-0 text-[11px]">
                  <div className="flex items-center gap-1.5 text-emerald-300 truncate">
                    <Server className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate font-medium">
                      {liveEmails.length > 0
                        ? `Live Mail (${liveEmails.length})`
                        : 'Live Mode Ready (No Demo Mail)'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setConnectionsInitialTab('gmail');
                      setIsConnectionsOpen(true);
                    }}
                    className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap shrink-0"
                  >
                    Connect Gmail / IMAP
                  </button>
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-hidden flex">
                <EmailList
                  emails={filteredEmails}
                  selectedEmailId={selectedEmailId}
                  onSelectEmail={(msg) => {
                    setSelectedEmailId(msg.id);
                    setMobileViewingReader(true);
                    if (!msg.isRead) {
                      updateDisplayedEmails((prev) => prev.map((m) => (m.id === msg.id ? { ...m, isRead: true } : m)));
                    }
                  }}
                  selectedCategory={selectedCategory}
                  onSelectCategory={setSelectedCategory}
                  onToggleStar={handleToggleStar}
                  onToggleRead={handleToggleRead}
                  accounts={accounts}
                  labels={labels}
                  emailLabels={emailLabels}
                  aiPriorityScores={aiPriorityScores}
                  filterOnlyUnread={filterOnlyUnread}
                  onToggleOnlyUnread={() => setFilterOnlyUnread(!filterOnlyUnread)}
                  filterOnlyStarred={filterOnlyStarred}
                  onToggleOnlyStarred={() => setFilterOnlyStarred(!filterOnlyStarred)}
                  selectedIds={selectedBulkIds}
                  onToggleSelectId={(id) =>
                    setSelectedBulkIds((prev) =>
                      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                    )
                  }
                  onToggleSelectAll={() => {
                    const visibleIds = filteredEmails.map((m) => m.id);
                    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedBulkIds.includes(id));
                    setSelectedBulkIds(allSelected ? [] : visibleIds);
                  }}
                  onBulkAction={handleBulkAction}
                  sortBy={sortBy}
                  onChangeSortBy={setSortBy}
                  density={density}
                  onToggleDensity={() => setDensity((d) => (d === 'compact' ? 'comfortable' : 'compact'))}
                  smartSplits={smartSplits}
                  activeSearchQuery={searchQuery}
                  onApplySplitQuery={(q) => setSearchQuery(q)}
                  onAddSmartSplit={handleAddSmartSplit}
                  onDeleteSmartSplit={handleDeleteSmartSplit}
                  onQuickArchive={handleArchiveEmail}
                  onQuickDelete={handleDeleteEmail}
                  onClearFilters={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                    setFilterOnlyUnread(false);
                    setFilterOnlyStarred(false);
                  }}
                  privacyMode={privacyMode}
                  onSelectEmailById={(id) => {
                    setSelectedEmailId(id);
                    setMobileViewingReader(true);
                    updateDisplayedEmails((prev) => prev.map((m) => (m.id === id ? { ...m, isRead: true } : m)));
                  }}
                />
              </div>
            </div>

            <div className={`${!mobileViewingReader ? 'hidden md:flex' : 'flex'} flex-1 flex-col min-w-0 min-h-0 h-full overflow-hidden`}>
              {mobileViewingReader && (
                <div className="md:hidden h-10 px-4 bg-slate-900 border-b border-slate-800 flex items-center shrink-0">
                  <button
                    onClick={() => setMobileViewingReader(false)}
                    className="flex items-center gap-1.5 text-xs font-semibold text-indigo-400"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back to List</span>
                  </button>
                </div>
              )}

              <EmailReader
                email={selectedEmail}
                privacyMode={privacyMode}
                pgpKeys={pgpKeys}
                labels={labels}
                assignedLabelIds={selectedEmail ? emailLabels[selectedEmail.id] || [] : []}
                onToggleLabel={handleToggleLabel}
                onReply={(msg, prefill) => {
                  setComposeInitialReply(msg);
                  setComposeBodyPrefill(prefill || null);
                  setIsComposeOpen(true);
                }}
                onForward={(msg) => {
                  setComposeInitialReply(msg);
                  setComposeBodyPrefill(null);
                  setIsComposeOpen(true);
                }}
                onDelete={handleDeleteEmail}
                onArchive={handleArchiveEmail}
                onToggleStar={(id) => handleToggleStar(id)}
                onAddStickyNote={(emailId, noteText) => {
                  updateDisplayedEmails((prev) =>
                    prev.map((m) => (m.id === emailId ? { ...m, stickyNotes: [...(m.stickyNotes || []), noteText] } : m))
                  );
                  showStatusToast('Private sticky note saved.');
                }}
                onOpenLegalPrint={setLegalPrintEmail}
                onExportEml={handleExportEml}
                onAddTask={handleAddTask}
                onAddFollowUp={handleAddFollowUp}
                onAddCalendarEvent={(ev) => {
                  setCalendarEvents((prev) => [ev, ...prev]);
                  showStatusToast(`Added "${ev.title}" to Calendar Agenda.`);
                }}
                onNotify={showStatusToast}
                onTriageComplete={(emailId, triage) =>
                  setAiPriorityScores((prev) => ({ ...prev, [emailId]: triage.urgencyScore }))
                }
                contacts={contacts}
                onOpenContactCard={setActiveContactModal}
                allEmails={displayedEmails}
                onSelectEmail={(id) => {
                  setSelectedEmailId(id);
                  setMobileViewingReader(true);
                }}
                onSnoozeEmail={(emailId, label) => {
                  updateDisplayedEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'snoozed' } : m)));
                  showStatusToast(`Snoozed until ${label}.`);
                }}
                onMuteThread={(threadId) => {
                  updateDisplayedEmails((prev) => prev.map((m) => (m.threadId === threadId ? { ...m, folder: 'archive' } : m)));
                  showStatusToast('Thread muted and archived.');
                }}
                onQuickReply={handleQuickReply}
                aiPanelSignal={aiPanelSignal}
                zenReadMode={zenReadMode}
                onToggleZenRead={() => setZenReadMode((z) => !z)}
              />
            </div>
          </>
        )}

        {activeView === 'screener' && (
          <ScreenerView
            senders={screenerSenders}
            privacyMode={privacyMode}
            onAccept={(senderId) => {
              setScreenerSenders((prev) => prev.map((s) => (s.id === senderId ? { ...s, status: 'accepted' } : s)));
              updateDisplayedEmails((prev) => prev.map((m) => (m.folder === 'screener' ? { ...m, folder: 'inbox', isScreenerPending: false } : m)));
              showStatusToast('Sender approved!');
            }}
            onBlock={(senderId) => {
              setScreenerSenders((prev) => prev.map((s) => (s.id === senderId ? { ...s, status: 'blocked' } : s)));
              updateDisplayedEmails((prev) => prev.map((m) => (m.folder === 'screener' ? { ...m, folder: 'spam', isScreenerPending: false } : m)));
              showStatusToast('Sender blocked.');
            }}
          />
        )}

        {activeView === 'briefing' && (
          <DailyBriefingView
            emails={displayedEmails}
            privacyMode={privacyMode}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
            onApplyBatchTriage={handleApplyBatchTriage}
          />
        )}

        {activeView === 'feed' && (
          <SenderFeedView
            emails={displayedEmails}
            privacyMode={privacyMode}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
            onUnsubscribeAndArchive={(senderEmail) => {
              const lower = senderEmail.toLowerCase();
              updateDisplayedEmails((prev) =>
                prev.map((m) =>
                  m.from.email.toLowerCase() === lower ? { ...m, folder: 'archive' } : m
                )
              );
              showStatusToast(`Unsubscribed & archived newsletters from ${senderEmail}.`);
            }}
            onDeleteFromSender={(senderEmail) => {
              const lower = senderEmail.toLowerCase();
              updateDisplayedEmails((prev) =>
                prev.map((m) =>
                  m.from.email.toLowerCase() === lower ? { ...m, folder: 'trash' } : m
                )
              );
              showStatusToast(`Moved all messages from ${senderEmail} to Trash.`);
            }}
          />
        )}

        {activeView === 'ai_commander' && (
          <React.Suspense fallback={null}>
          <AiCommanderChat
            variant="full"
            emails={displayedEmails}
            selectedEmail={selectedEmail}
            labels={labels}
            workspaceMode={workspaceMode}
            privacyMode={privacyMode}
            hybridAiSettings={hybridAiSettings}
            messages={commanderMessages}
            onMessagesChange={setCommanderMessages}
            onExecuteAction={executeAiCommanderAction}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedFolder(msg.folder);
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
            onNotify={showStatusToast}
          />
          </React.Suspense>
        )}

        {activeView === 'ask_rag' && (
          <React.Suspense fallback={null}>
          <AskMailRagView
            emails={displayedEmails}
            privacyMode={privacyMode}
            hybridAiSettings={hybridAiSettings}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
          />
          </React.Suspense>
        )}

        {activeView === 'tasks' && (
          <TaskBoardView
            tasks={tasks}
            calendarEvents={calendarEvents}
            privacyMode={privacyMode}
            onAddTask={handleAddTask}
            onUpdateStatus={(taskId, status) =>
              setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status } : t)))
            }
            onDeleteTask={(taskId) => setTasks((prev) => prev.filter((t) => t.id !== taskId))}
            onOpenEmail={(emailId) => {
              setActiveView('folder');
              setSelectedEmailId(emailId);
              setMobileViewingReader(true);
            }}
          />
        )}

        {activeView === 'analytics' && (
          <React.Suspense fallback={null}>
          <InboxAnalyticsView
            emails={displayedEmails}
            accounts={accounts}
            privacyMode={privacyMode}
            onFilterBySender={(senderEmail) => {
              setActiveView('folder');
              setSelectedFolder('inbox');
              setSearchQuery(`from:${senderEmail}`);
            }}
          />
          </React.Suspense>
        )}

        {activeView === 'follow_ups' && (
          <FollowUpsAndScheduledView
            followUps={followUps}
            scheduledEmails={scheduledEmails}
            privacyMode={privacyMode}
            onResolveFollowUp={(id) => {
              setFollowUps((prev) => prev.map((f) => (f.id === id ? { ...f, resolved: true } : f)));
              showStatusToast('Follow-up marked resolved.');
            }}
            onCancelScheduled={(id) => {
              const target = scheduledEmails.find((s) => s.id === id);
              if (target?.status === 'sending') {
                showStatusToast('Scheduled email is already sending — wait for delivery to finish.');
                return;
              }
              void (async () => {
                if (target?.serverManaged) {
                  try {
                    const res = await apiFetch(`/api/mail/outbox/${encodeURIComponent(id)}`, {
                      method: 'DELETE',
                    });
                    if (!res.ok) {
                      const json = await res.json().catch(() => ({}));
                      throw new Error(json.error || `Cancel failed (${res.status})`);
                    }
                  } catch (err: unknown) {
                    showStatusToast(err instanceof Error ? err.message : 'Server schedule cancel failed.');
                    return;
                  }
                }
                setScheduledEmails((prev) =>
                  prev.map((s) =>
                    s.id === id
                      ? { ...s, status: 'cancelled', nextAttemptAt: undefined, lastError: undefined }
                      : s
                  )
                );
                showStatusToast('Scheduled send cancelled.');
              })();
            }}
            onSendScheduledNow={(id) => {
              const target = scheduledEmails.find((s) => s.id === id);
              if (!target) return;
              if (target.serverManaged) {
                void (async () => {
                  try {
                    const res = await apiFetch(`/api/mail/outbox/${encodeURIComponent(id)}/send-now`, {
                      method: 'POST',
                    });
                    const json = await res.json().catch(() => ({}));
                    if (!res.ok || !json.ok) throw new Error(json.error || `Send-now failed (${res.status})`);
                    setScheduledEmails((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'sent' } : s)));
                    showStatusToast('Scheduled email released to SMTP immediately.');
                  } catch (err: unknown) {
                    showStatusToast(err instanceof Error ? err.message : 'Send-now failed.');
                  }
                })();
                return;
              }
              if (target.status === 'sent' || target.status === 'cancelled') return;
              void runLocalScheduledSend(target, { resetAttempts: true });
            }}
            onRescheduleEmail={(id, nextIso) => {
              const target = scheduledEmails.find((s) => s.id === id);
              if (target?.status === 'sending') {
                showStatusToast('Scheduled email is already sending — wait for delivery to finish.');
                return;
              }
              if (target?.serverManaged) {
                void (async () => {
                  try {
                    const delRes = await apiFetch(`/api/mail/outbox/${encodeURIComponent(id)}`, {
                      method: 'DELETE',
                    });
                    if (!delRes.ok) {
                      const json = await delRes.json().catch(() => ({}));
                      throw new Error(
                        json.error ||
                          (delRes.status === 404
                            ? 'Cannot reschedule: the message was already sent or cancelled.'
                            : `Cannot reschedule (cancel failed with HTTP ${delRes.status}).`)
                      );
                    }
                    // The old server item is cancelled now; reflect that before enqueueing the replacement.
                    setScheduledEmails((prev) =>
                      prev.map((s) => (s.id === id ? { ...s, status: 'cancelled' as const } : s))
                    );
                    try {
                      const replacement = await enqueueServerScheduledSend({
                        accountId: target.accountId,
                        to: target.to,
                        subject: target.subject,
                        bodyHtml: target.bodyHtml,
                        sendAt: nextIso,
                      });
                      if (!replacement) throw new Error('SMTP credentials are not loaded.');
                      setScheduledEmails((prev) => [replacement, ...prev]);
                      showStatusToast(`Rescheduled server-side to ${new Date(nextIso).toLocaleString()}.`);
                    } catch (enqueueErr: unknown) {
                      showStatusToast(
                        `Old schedule cancelled, but new schedule failed: ${
                          enqueueErr instanceof Error ? enqueueErr.message : 'unknown error'
                        }`
                      );
                    }
                  } catch (err: unknown) {
                    showStatusToast(err instanceof Error ? err.message : 'Reschedule failed.');
                  }
                })();
                return;
              }
              setScheduledEmails((prev) =>
                prev.map((s) =>
                  s.id === id
                    ? {
                        ...s,
                        sendAt: nextIso,
                        status: 'scheduled',
                        attempts: 0,
                        lastError: undefined,
                        nextAttemptAt: undefined,
                      }
                    : s
                )
              );
              showStatusToast(`Rescheduled email to ${new Date(nextIso).toLocaleString()}.`);
            }}
            onAddFollowUpManual={(item) => {
              setFollowUps((prev) => [
                { ...item, id: `fu_${Date.now()}`, resolved: false },
                ...prev,
              ]);
              showStatusToast(`Added follow-up reminder for "${item.subject}".`);
            }}
            onDraftEmail={(body) => {
              setComposeInitialReply(null);
              setComposeBodyPrefill(body);
              setIsComposeOpen(true);
            }}
            onOpenEmail={(emailId) => {
              setActiveView('folder');
              setSelectedEmailId(emailId);
              setMobileViewingReader(true);
            }}
          />
        )}

        {activeView === 'storage_analyzer' && (
          <React.Suspense fallback={null}>
          <StorageAnalyzerView
            emails={displayedEmails}
            accounts={accounts}
            privacyMode={privacyMode}
            onDeleteEmail={handleDeleteEmail}
            onArchiveEmail={(emailId) => {
              updateDisplayedEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'archive' } : m)));
              showStatusToast('Archived message to reclaim inbox focus.');
            }}
            onBatchCleanNewsletters={() => {
              updateDisplayedEmails((prev) => prev.map((m) => (m.category === 'newsletters' ? { ...m, folder: 'trash' } : m)));
              showStatusToast('Newsletters moved to Trash.');
            }}
          />
          </React.Suspense>
        )}

        {activeView === 'attachments' && (
          <React.Suspense fallback={null}>
          <AttachmentGalleryView
            emails={displayedEmails}
            privacyMode={privacyMode}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
            onOpenDraft={(msg, _subject, body) => {
              setComposeInitialReply(msg);
              setComposeBodyPrefill(body);
              setIsComposeOpen(true);
            }}
            onPushTasksToBoard={(msg, tasks) => {
              for (const t of tasks) {
                handleAddTask({
                  title: t.title,
                  priority: t.priority,
                  deadline: t.deadline,
                  emailId: msg.id,
                  emailSubject: msg.subject,
                  status: 'todo',
                });
              }
              showStatusToast(`Добавлено ${tasks.length} задач на Канбан-доску.`);
            }}
          />
          </React.Suspense>
        )}

        {activeView === 'contacts' && (
          <div className="flex-1 p-6 overflow-y-auto bg-slate-950">
            <div className="max-w-3xl mx-auto space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-xl font-bold text-slate-100 tracking-tight">Contacts &amp; VIP Dossier</h2>
                <div className="flex items-center gap-2">
                  <input
                    ref={vcfInputRef}
                    type="file"
                    accept=".vcf,text/vcard"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImportVcfFile(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowCardDav((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-emerald-700/50 text-xs font-medium text-emerald-200"
                  >
                    <Server className="w-3.5 h-3.5 text-emerald-400" />
                    <span>CardDAV Sync</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => vcfInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200"
                  >
                    <Upload className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Import .vcf</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const vcf = exportContactsToVcf(contacts);
                      triggerTextDownload(`omnimail_contacts_${Date.now()}.vcf`, vcf, 'text/vcard;charset=utf-8');
                      showStatusToast(`Exported ${contacts.length} contacts to vCard (.vcf).`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export .vcf</span>
                  </button>
                </div>
              </div>
              {showCardDav && (
                <form
                  onSubmit={handleSyncCardDav}
                  className="p-4 rounded-xl bg-slate-900/90 border border-emerald-700/40 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-emerald-200">
                      Live CardDAV Sync (RFC 6352 · Nextcloud / Fastmail / Radicale / iCloud)
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">HTTPS public-host SSRF guarded</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="url"
                      value={cardDavUrl}
                      onChange={(e) => setCardDavUrl(e.target.value)}
                      placeholder="https://carddav.example.com/addressbooks/user/contacts/"
                      className="sm:col-span-3 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-emerald-500"
                    />
                    <input
                      type="text"
                      value={cardDavUser}
                      onChange={(e) => setCardDavUser(e.target.value)}
                      placeholder="Username (optional)"
                      className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none"
                    />
                    <input
                      type="password"
                      value={cardDavPass}
                      onChange={(e) => setCardDavPass(e.target.value)}
                      placeholder="App Password (RAM only)"
                      className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none"
                    />
                    <button
                      type="submit"
                      disabled={cardDavBusy || !cardDavUrl.trim()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
                    >
                      {cardDavBusy ? 'Syncing CardDAV...' : 'Pull CardDAV Contacts'}
                    </button>
                  </div>
                  {cardDavStatus && (
                    <div className="text-[11px] font-mono text-slate-300">{cardDavStatus}</div>
                  )}
                </form>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {contacts.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => setActiveContactModal(c)}
                    className="p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 cursor-pointer flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-slate-100 flex items-center gap-2">
                        <span>{c.name}</span>
                        {c.vip && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700/50">
                            VIP
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 font-mono">{c.email}</div>
                      <div className="text-[11px] text-slate-500 mt-1">{c.organization}</div>
                    </div>
                    <span className="text-xs text-indigo-400">Dossier →</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeView === 'web_sandbox' && (
          <React.Suspense fallback={null}>
          <WebGmailSandboxView
            emails={displayedEmails}
            gmailConnected={gmailConnected}
            gmailEmail={gmailProfile?.emailAddress || null}
            privacyMode={privacyMode}
            onConnectGmail={() => void handleGmailSignIn()}
            onSyncGmail={() => void handleGmailSync()}
            onZeroizeGmailSession={() => {
              clearGmailMemoryToken();
              void handleGmailSignOut();
              showStatusToast('Gmail RAM OAuth token zeroized.');
            }}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedFolder(msg.folder);
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
            onInsertDraftToCompose={(draft) => {
              setComposeBodyPrefill(draft);
              setIsComposeOpen(true);
            }}
          />
          </React.Suspense>
        )}
      </div>

      {/* Undo Send Toast */}
      {undoToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl bg-indigo-950/95 border border-indigo-700 shadow-2xl text-xs text-indigo-100">
          <RotateCcw className="w-4 h-4 text-indigo-400 animate-spin" />
          <div>
            Sending &ldquo;{undoToast.subject.slice(0, 24)}...&rdquo; in{' '}
            <span className="font-bold font-mono text-indigo-300">{undoToast.secondsLeft}s</span>
          </div>
          <button
            onClick={() => handleCancelSend(undoToast.id)}
            className="ml-2 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
          >
            Undo
          </button>
        </div>
      )}

      {statusNotification && (
        <div className="fixed bottom-6 left-6 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl text-xs text-slate-200">
          <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{statusNotification}</span>
          {lastActionUndo && (
            <button
              onClick={handleUndoFolderMove}
              className="px-2.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
            >
              Undo
            </button>
          )}
        </div>
      )}

      {/* Modals */}
      <ComposeModal
        isOpen={isComposeOpen}
        onClose={() => {
          setIsComposeOpen(false);
          setComposeToPrefill(null);
          setComposeSubjectPrefill(null);
          setComposeBodyPrefill(null);
          setComposeAttachmentsPrefill(null);
        }}
        accounts={accounts}
        activeAccount={activeAccount}
        pgpKeys={pgpKeys}
        initialReplyTo={composeInitialReply}
        initialToPrefill={composeToPrefill}
        initialSubjectPrefill={composeSubjectPrefill}
        initialBodyPrefill={composeBodyPrefill}
        initialAttachments={composeAttachmentsPrefill}
        snippets={snippets}
        signatures={signatures}
        privacyMode={privacyMode}
        onSend={handleQueueSend}
        onScheduleSend={handleScheduleSend}
        onAutoSaveDraft={(draft) => {
          const draftMsg: EmailMessage = {
            id: draft.draftId,
            threadId: `th_${draft.draftId}`,
            accountId: draft.accountId,
            folder: 'drafts',
            category: 'primary',
            isRead: true,
            isStarred: false,
            from: { name: activeAccount.name, email: activeAccount.email },
            to: draft.to.map((e) => ({ name: e, email: e })),
            subject: draft.subject,
            date: new Date().toISOString(),
            previewSnippet: draft.bodyPlain.slice(0, 120),
            bodyHtml: `<div style="font-family: sans-serif; line-height: 1.6;">${draft.bodyPlain
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/\n/g, '<br/>')}</div>`,
            bodyPlain: draft.bodyPlain,
            rawHeaders: {
              From: `"${activeAccount.name}" <${activeAccount.email}>`,
              To: draft.to.join(', '),
              Subject: draft.subject,
            },
            attachments: [],
            securityRadar: {
              dkim: 'none',
              spf: 'none',
              dmarc: 'none',
              arc: 'none',
              trackingPixelsBlocked: 0,
              trackersStripped: [],
              hasHomoglyphSpoof: false,
              fromReplyToMismatch: false,
              isEncrypted: false,
            },
            sizeBytes: draft.bodyPlain.length + 256,
          };
          setEmails((prev) => {
            const idx = prev.findIndex((m) => m.id === draft.draftId);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = draftMsg;
              return next;
            }
            return [draftMsg, ...prev];
          });
        }}
        onDiscardDraft={(draftId) => {
          setEmails((prev) => prev.filter((m) => m.id !== draftId));
        }}
        onSaveDraft={(draft) => {
          const draftMsg: EmailMessage = {
            id: `draft_${Date.now()}`,
            threadId: `th_draft_${Date.now()}`,
            accountId: draft.accountId,
            folder: 'drafts',
            category: 'primary',
            isRead: true,
            isStarred: false,
            from: { name: activeAccount.name, email: activeAccount.email },
            to: draft.to.map((e) => ({ name: e, email: e })),
            subject: draft.subject,
            date: new Date().toISOString(),
            previewSnippet: draft.bodyPlain.slice(0, 120),
            bodyHtml: `<div style="font-family: sans-serif; line-height: 1.6;">${draft.bodyPlain.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>')}</div>`,
            bodyPlain: draft.bodyPlain,
            rawHeaders: {
              From: `"${activeAccount.name}" <${activeAccount.email}>`,
              To: draft.to.join(', '),
              Subject: draft.subject,
            },
            attachments: [],
            securityRadar: {
              dkim: 'none',
              spf: 'none',
              dmarc: 'none',
              arc: 'none',
              trackingPixelsBlocked: 0,
              trackersStripped: [],
              hasHomoglyphSpoof: false,
              fromReplyToMismatch: false,
              isEncrypted: false,
            },
            sizeBytes: draft.bodyPlain.length + 256,
          };
          setEmails((prev) => [draftMsg, ...prev]);
          showStatusToast(`Saved "${draft.subject}" to Drafts.`);
        }}
      />

      <SecurityKeyringModal
        isOpen={isSecurityModalOpen}
        onClose={() => setIsSecurityModalOpen(false)}
        pgpKeys={pgpKeys}
        onAddKey={(k) => setPgpKeys((prev) => [...prev, k])}
        onDeleteKey={(keyId) => {
          setPgpKeys((prev) => prev.filter((k) => k.id !== keyId));
          showStatusToast('Removed OpenPGP keypair from vault.');
        }}
        accounts={accounts}
        onUpdateAccountProxy={(accId, proxyType, address) => {
          setAccounts((prev) => prev.map((a) => (a.id === accId ? { ...a, proxyType, proxyAddress: address } : a)));
          showStatusToast('Network proxy routing rule updated.');
        }}
        onTriggerPanicLock={triggerPanicLock}
      />

      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onSelectView={setActiveView}
        onSelectFolder={setSelectedFolder}
        onOpenCompose={() => {
          setComposeInitialReply(null);
          setComposeBodyPrefill(null);
          setIsComposeOpen(true);
        }}
        onTriggerPanicLock={triggerPanicLock}
        onOpenSecurity={() => setIsSecurityModalOpen(true)}
        onOpenSieve={() => setIsSieveOpen(true)}
        onOpenP2pSync={() => setIsP2pSyncOpen(true)}
        onOpenCalendar={() => setIsCalendarOpen(true)}
        onOpenWatchdog={() => setIsWatchdogOpen(true)}
        onOpenMcp={() => setIsMcpOpen(true)}
        onOpenAliases={() => setIsAliasesOpen(true)}
        onOpenSnippets={() => setIsSnippetsOpen(true)}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onOpenUpdates={() => setIsUpdatesOpen(true)}
        onExportMbox={() => handleExportMbox()}
      />

      <LegalPrintModal isOpen={!!legalPrintEmail} onClose={() => setLegalPrintEmail(null)} email={legalPrintEmail} />

      <ContactCardModal
        isOpen={!!activeContactModal}
        contact={activeContactModal}
        privacyMode={privacyMode}
        onClose={() => setActiveContactModal(null)}
        onToggleVip={(cId) => setContacts((prev) => prev.map((c) => (c.id === cId ? { ...c, vip: !c.vip } : c)))}
        onSaveNotes={(cId, notes) => {
          setContacts((prev) => prev.map((c) => (c.id === cId ? { ...c, notes } : c)));
          showStatusToast('Contact dossier updated.');
        }}
        emailsWithContact={displayedEmails.filter(
          (m) => activeContactModal && m.from.email.toLowerCase() === activeContactModal.email.toLowerCase()
        )}
        onOpenEmail={(m) => {
          setActiveView('folder');
          setSelectedEmailId(m.id);
          setMobileViewingReader(true);
        }}
      />

      <SieveRulesModal
        isOpen={isSieveOpen}
        onClose={() => setIsSieveOpen(false)}
        rules={sieveRules}
        emails={displayedEmails}
        onUpdateRules={setSieveRules}
        onRunBatchSieve={handleRunBatchSieve}
        privacyMode={privacyMode}
      />

      <AliasShieldModal
        isOpen={isAliasesOpen}
        onClose={() => setIsAliasesOpen(false)}
        accounts={accounts}
        aliases={aliases}
        privacyMode={privacyMode}
        onCreateAlias={(a) => {
          setAliases((prev) => [
            { ...a, id: `alias_${Date.now()}`, emailsReceived: 0, createdAt: new Date().toISOString() },
            ...prev,
          ]);
          showStatusToast(`Generated masked alias: ${a.address}`);
        }}
        onImportAliases={(imported) => {
          setAliases((prev) => {
            const seen = new Set(prev.map((x) => x.address.toLowerCase()));
            const fresh = imported.filter((x) => !seen.has(x.address.toLowerCase()));
            showStatusToast(`Imported ${fresh.length} new alias(es) (${imported.length - fresh.length} duplicates skipped).`);
            return [...fresh, ...prev];
          });
        }}
        onToggleAlias={(id) =>
          setAliases((prev) => prev.map((a) => (a.id === id ? { ...a, active: !a.active } : a)))
        }
        onDeleteAlias={(id) => setAliases((prev) => prev.filter((a) => a.id !== id))}
      />

      <SnippetsAndSignaturesModal
        isOpen={isSnippetsOpen}
        onClose={() => setIsSnippetsOpen(false)}
        accounts={accounts}
        snippets={snippets}
        signatures={signatures}
        privacyMode={privacyMode}
        onUpdateSnippets={setSnippets}
        onUpdateSignature={(accId, text) => setSignatures((prev) => ({ ...prev, [accId]: text }))}
      />

      <KeyboardShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />
      <P2pSyncModal
        isOpen={isP2pSyncOpen}
        onClose={() => setIsP2pSyncOpen(false)}
        vaultSnapshot={{
          emailsCount: emails.length,
          emails,
          contacts,
          pgpKeys: pgpKeys.map((k) => ({ ...k, privateKeyArmored: undefined })),
          sieveRules,
          tasks,
        }}
        onImportSnapshot={async (decoded) => {
          const snap = decoded as {
            emails?: EmailMessage[];
            contacts?: Contact[];
            sieveRules?: SieveRule[];
            tasks?: MailTask[];
          };
          if (Array.isArray(snap.emails)) {
            setEmails((prev) => {
              const seen = new Set(prev.map((m) => m.id));
              return [...snap.emails!.filter((m) => !seen.has(m.id)), ...prev];
            });
          }
          if (Array.isArray(snap.contacts)) {
            setContacts((prev) => {
              const seen = new Set(prev.map((c) => c.email.toLowerCase()));
              return [...snap.contacts!.filter((c) => !seen.has(c.email.toLowerCase())), ...prev];
            });
          }
          if (Array.isArray(snap.sieveRules) && snap.sieveRules.length > 0) {
            setSieveRules(snap.sieveRules);
          }
          if (Array.isArray(snap.tasks)) {
            setTasks(snap.tasks);
          }
          showStatusToast('Merged encrypted .omnivault snapshot into local vault.');
        }}
      />
      <CalendarAgendaModal
        isOpen={isCalendarOpen}
        onClose={() => setIsCalendarOpen(false)}
        events={calendarEvents}
        privacyMode={privacyMode}
        onAddEvents={(newEvs) => setCalendarEvents((prev) => [...newEvs, ...prev])}
        onUpdateRsvp={(eventId, status: CalendarRsvpStatus) => {
          setCalendarEvents((prev) => prev.map((ev) => (ev.id === eventId ? { ...ev, rsvp: status } : ev)));
          showStatusToast(`RSVP updated to ${status}.`);
        }}
        onDeleteEvent={(eventId) => {
          setCalendarEvents((prev) => prev.filter((ev) => ev.id !== eventId));
          showStatusToast('Calendar event removed.');
        }}
        onNotify={showStatusToast}
        onDraftEmail={(body) => {
          setComposeInitialReply(null);
          setComposeBodyPrefill(body);
          setIsComposeOpen(true);
        }}
      />
      <WatchdogDiagnosticsModal
        isOpen={isWatchdogOpen}
        onClose={() => setIsWatchdogOpen(false)}
        privacyMode={privacyMode}
        onOpenUpdates={() => setIsUpdatesOpen(true)}
        onOpenBackup={() => setIsP2pSyncOpen(true)}
      />
      {isUpdatesOpen && (
      <React.Suspense fallback={null}>
      <ReleaseUpdaterModal
        isOpen={isUpdatesOpen}
        onClose={() => setIsUpdatesOpen(false)}
        config={updaterConfig}
        onUpdateConfig={setUpdaterConfig}
        checkResult={releaseCheck}
        onCheckNow={checkForUpdates}
        privacyMode={privacyMode}
        swUpdateReady={swUpdateReady}
        onApplySwUpdate={() => {
          waitingSw?.postMessage({ type: 'SKIP_WAITING' });
          window.location.reload();
        }}
        desktopUpdate={desktopUpdate}
        onInstallDesktopUpdate={() => {
          window.omnimailUpdater?.quitAndInstall();
        }}
      />
      </React.Suspense>
      )}
      <OnboardingModal
        open={showOnboarding}
        onConnect={handleOnboardingConnect}
        onDemo={handleOnboardingDemo}
        onBlank={handleOnboardingBlank}
      />
      {isConnectionsOpen && (
      <React.Suspense fallback={null}>
      <ConnectionsHubModal
        isOpen={isConnectionsOpen}
        initialTab={connectionsInitialTab}
        initialPresetId={connectionsPresetId}
        onClose={() => {
          setIsConnectionsOpen(false);
          setConnectionsPresetId(null);
        }}
        gmailProfile={gmailProfile}
        gmailConnected={gmailConnected}
        gmailBusy={gmailBusy}
        gmailError={gmailError}
        onGmailSignIn={handleGmailSignIn}
        onGmailSync={handleGmailSync}
        onGmailSignOut={handleGmailSignOut}
        imapConfig={imapConfig}
        imapBusy={imapBusy}
        imapStatus={imapStatus}
        onSyncImap={handleSyncImap}
        imapIdleActive={imapIdleActive}
        imapIdleStatus={imapIdleStatus}
        onToggleImapIdle={handleToggleImapIdle}
        jmapConfig={jmapConfig}
        jmapBusy={jmapBusy}
        jmapStatus={jmapStatus}
        onSyncJmap={handleSyncJmap}
        hybridAiSettings={hybridAiSettings}
        onUpdateHybridAi={(next) => {
          setHybridAiSettings(next);
          showStatusToast(`Hybrid AI routing updated (${next.preference}).`);
        }}
        vaultCustomPassphraseEnabled={vaultCustomPassphraseEnabled}
        vaultEmailCount={emails.length}
        onSetVaultPassphrase={async (pass) => {
          await setVaultCustomPassphrase(pass, {
            emails,
            contacts,
            pgpKeys,
            sieveRules,
            tasks,
            labels,
            snippets,
            aliases,
          });
          setVaultCustomPassphraseEnabled(true);
          vaultReadyRef.current = true;
          showStatusToast('Master vault passphrase enabled & IndexedDB re-encrypted.');
        }}
        onExportVaultBackup={handleExportVaultBackup}
        onImportVaultBackup={handleImportVaultBackup}
      />
      </React.Suspense>
      )}
      <AlertsHubModal
        isOpen={isAlertsOpen}
        onClose={() => setIsAlertsOpen(false)}
        config={alertConfig}
        onUpdateConfig={setAlertConfig}
        onNotify={showStatusToast}
      />
      <ConfirmActionModal
        pendingAction={pendingLiveAction}
        busy={confirmActionBusy}
        onCancel={() => setPendingLiveAction(null)}
        onConfirm={async () => {
          if (!pendingLiveAction) return;
          setConfirmActionBusy(true);
          try {
            await pendingLiveAction.onConfirm();
            setPendingLiveAction(null);
          } catch (err: unknown) {
            showStatusToast(err instanceof Error ? err.message : 'Action failed.');
          } finally {
            setConfirmActionBusy(false);
          }
        }}
      />
      {isAiCommanderOpen && activeView !== 'ai_commander' && (
      <React.Suspense fallback={null}>
      <AiCommanderChat
        variant="drawer"
        isOpen={isAiCommanderOpen}
        onClose={() => setIsAiCommanderOpen(false)}
        emails={displayedEmails}
        selectedEmail={selectedEmail}
        labels={labels}
        workspaceMode={workspaceMode}
        privacyMode={privacyMode}
        hybridAiSettings={hybridAiSettings}
        messages={commanderMessages}
        onMessagesChange={setCommanderMessages}
        onExecuteAction={executeAiCommanderAction}
        onOpenEmail={(msg) => {
          setActiveView('folder');
          setSelectedFolder(msg.folder);
          setSelectedEmailId(msg.id);
          setMobileViewingReader(true);
        }}
        onNotify={showStatusToast}
      />
      </React.Suspense>
      )}

      <McpServerModal isOpen={isMcpOpen} onClose={() => setIsMcpOpen(false)} emails={displayedEmails} />

      <PanicLockOverlay
        isLocked={isPanicLocked}
        customPassphraseEnabled={vaultCustomPassphraseEnabled}
        onAttemptPassphrase={async (passphrase) => {
          const ok = await unlockVaultWithPassphrase(passphrase);
          if (ok && !vaultReadyRef.current) {
            await hydrateVaultFromIndexedDb();
          }
          return ok;
        }}
        onUnlock={() => {
          void (async () => {
            if (!vaultCustomPassphraseEnabled) {
              const unlocked = await initOrAutoUnlockDefaultVault();
              if (!unlocked) {
                showStatusToast('Unable to derive the device vault key.');
                return;
              }
            }
            if (!vaultReadyRef.current) {
              await hydrateVaultFromIndexedDb();
            }
            setIsPanicLocked(false);
            showStatusToast('Master session restored.');
          })();
        }}
      />
    </div>
  );
}
