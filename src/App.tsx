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
} from './types/mail';
import { TopBar } from './components/TopBar';
import { Sidebar, ActiveView } from './components/Sidebar';
import { EmailList } from './components/EmailList';
import { EmailReader } from './components/EmailReader';
import { ComposeModal } from './components/ComposeModal';
import { ScreenerView } from './components/ScreenerView';
import { AskMailRagView } from './components/AskMailRagView';
import { StorageAnalyzerView } from './components/StorageAnalyzerView';
import { AttachmentGalleryView } from './components/AttachmentGalleryView';
import { SecurityKeyringModal } from './components/SecurityKeyringModal';
import { PanicLockOverlay } from './components/PanicLockOverlay';
import { LegalPrintModal } from './components/LegalPrintModal';
import { CommandPalette } from './components/CommandPalette';
import { ContactCardModal } from './components/ContactCardModal';
import { SieveRulesModal } from './components/SieveRulesModal';
import { P2pSyncModal } from './components/P2pSyncModal';
import { CalendarAgendaModal } from './components/CalendarAgendaModal';
import { WatchdogDiagnosticsModal } from './components/WatchdogDiagnosticsModal';
import { WebGmailSandboxView } from './components/WebGmailSandboxView';
import { McpServerModal } from './components/McpServerModal';
import { TaskBoardView } from './components/TaskBoardView';
import { AliasShieldModal } from './components/AliasShieldModal';
import { SnippetsAndSignaturesModal } from './components/SnippetsAndSignaturesModal';
import { InboxAnalyticsView } from './components/InboxAnalyticsView';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { FollowUpsAndScheduledView } from './components/FollowUpsAndScheduledView';
import { DailyBriefingView, BatchTriageItem } from './components/DailyBriefingView';
import { SenderFeedView } from './components/SenderFeedView';
import { DEFAULT_SIEVE_RULES, applySieveRules, SieveRule } from './logic/sieveRules';
import { parseSearchQuery, matchesSearchQuery } from './logic/searchParser';
import { buildEmlContent, buildMboxContent, triggerTextDownload } from './logic/emlExporter';
import { parseEmlToMessage, parseMboxToMessages } from './logic/emlImporter';
import { CalendarEventItem, CalendarRsvpStatus } from './logic/icsParser';
import { PrivacyGateMode } from './services/aiClient';
import { ReleaseUpdaterModal, ReleaseCheckResult } from './components/ReleaseUpdaterModal';
import {
  DEFAULT_UPDATER_CONFIG,
  UpdaterConfig,
  isValidGithubRepo,
  shouldAutoCheck,
} from './logic/releaseUpdater';
import { RotateCcw, CheckCircle, ArrowLeft } from 'lucide-react';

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
  const [accounts, setAccounts] = useState<Account[]>(INITIAL_ACCOUNTS);
  const [activeAccountId, setActiveAccountId] = useState<string>(INITIAL_ACCOUNTS[0].id);
  const [unifiedInboxMode, setUnifiedInboxMode] = useState<boolean>(true);
  const [emails, setEmails] = useState<EmailMessage[]>(INITIAL_EMAILS);
  const [contacts, setContacts] = useState<Contact[]>(INITIAL_CONTACTS);
  const [screenerSenders, setScreenerSenders] = useState<ScreenerSender[]>(INITIAL_SCREENER);
  const [pgpKeys, setPgpKeys] = useState<PgpKey[]>(INITIAL_PGP_KEYS);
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
    loadJson('omnimail_scheduled', [])
  );
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>(() =>
    loadJson('omnimail_calendar_events', DEFAULT_CALENDAR_EVENTS)
  );
  const [zenReadMode, setZenReadMode] = useState(false);
  const [aiPriorityScores, setAiPriorityScores] = useState<Record<string, number>>({});
  const [selectedBulkIds, setSelectedBulkIds] = useState<string[]>([]);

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
  useEffect(() => { localStorage.setItem('omnimail_scheduled', JSON.stringify(scheduledEmails)); }, [scheduledEmails]);
  useEffect(() => { localStorage.setItem('omnimail_calendar_events', JSON.stringify(calendarEvents)); }, [calendarEvents]);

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
  const [composeBodyPrefill, setComposeBodyPrefill] = useState<string | null>(null);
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
      const res = await fetch(`/api/releases/check?${qs.toString()}`);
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
        const res = await fetch('/api/releases/config');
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

  // Focus & Sync
  const [focusModeActive, setFocusModeActive] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Undo Send & Toast
  const [outboxQueue, setOutboxQueue] = useState<OutboxItem[]>([]);
  const [undoToast, setUndoToast] = useState<{ id: string; subject: string; secondsLeft: number } | null>(null);
  const [statusNotification, setStatusNotification] = useState<string | null>(null);
  const [lastActionUndo, setLastActionUndo] = useState<{ label: string; emailId: string; prevFolder: EmailFolder } | null>(null);
  const [aiPanelSignal, setAiPanelSignal] = useState(0);

  const activeAccount = accounts.find((a) => a.id === activeAccountId) || accounts[0];
  const selectedEmail = useMemo(() => emails.find((e) => e.id === selectedEmailId) || null, [emails, selectedEmailId]);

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
      const res = await fetch(`/api/releases/check?${qs.toString()}`);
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
        showStatusToast('App is already up to date (v1.7.0).');
      } else {
        setIsUpdatesOpen(true);
      }
    } catch {
      showStatusToast('Unable to check for updates right now.');
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  // Undo Send countdown
  useEffect(() => {
    if (!undoToast) return;
    const timer = setInterval(() => {
      setUndoToast((prev) => {
        if (!prev) return null;
        if (prev.secondsLeft <= 1) {
          finalizeOutboxDelivery(prev.id);
          return null;
        }
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
    return () => clearInterval(timer);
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
    setOutboxQueue((prev) => prev.filter((o) => o.id !== outboxId));
    setUndoToast(null);
    if (item) {
      showStatusToast('Send cancelled. Restored draft.');
      setIsComposeOpen(true);
    }
  };

  // Filtered emails using unified/single account mode + searchParser operators
  const filteredEmails = useMemo(() => {
    const parsedQuery = parseSearchQuery(searchQuery);
    return emails.filter((msg) => {
      if (!unifiedInboxMode && msg.accountId !== activeAccountId) return false;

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
    emails,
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
        setEmails((prev) => prev.map((m) => (m.id === selectedEmailId ? { ...m, folder: 'snoozed' } : m)));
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
    for (const msg of emails) {
      if (!unifiedInboxMode && msg.accountId !== activeAccountId) continue;
      if (!msg.isRead) counts[msg.folder] = (counts[msg.folder] || 0) + 1;
      if (msg.isStarred) counts['starred'] = (counts['starred'] || 0) + 1;
    }
    return counts;
  }, [emails, unifiedInboxMode, activeAccountId]);

  const screenerPendingCount = screenerSenders.filter((s) => s.status === 'pending').length;
  const openTasksCount = tasks.filter((t) => t.status !== 'done').length;
  const pendingFollowUpsCount =
    followUps.filter((f) => !f.resolved).length +
    scheduledEmails.filter((s) => s.status === 'scheduled').length;

  // Handlers
  const handleToggleStar = (e: React.MouseEvent | string, emailId?: string) => {
    const id = typeof e === 'string' ? e : emailId!;
    if (typeof e !== 'string') e.stopPropagation();
    setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, isStarred: !m.isStarred } : m)));
  };

  const handleToggleRead = (e: React.MouseEvent | string, emailId?: string) => {
    const id = typeof e === 'string' ? e : emailId!;
    if (typeof e !== 'string') e.stopPropagation();
    setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, isRead: !m.isRead } : m)));
  };

  const handleArchiveEmail = (emailId: string) => {
    const target = emails.find((m) => m.id === emailId);
    setEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'archive' } : m)));
    if (target) {
      setLastActionUndo({ label: 'Moved to Archive', emailId, prevFolder: target.folder });
      showStatusToast('Message moved to Archive.', false);
    } else {
      showStatusToast('Message moved to Archive.');
    }
  };

  const handleDeleteEmail = (emailId: string) => {
    const target = emails.find((m) => m.id === emailId);
    setEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'trash' } : m)));
    if (target) {
      setLastActionUndo({ label: 'Moved to Trash', emailId, prevFolder: target.folder });
      showStatusToast('Message moved to Trash.', false);
    } else {
      showStatusToast('Message moved to Trash.');
    }
  };

  const handleUndoFolderMove = () => {
    if (!lastActionUndo) return;
    setEmails((prev) =>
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
        ? parseMboxToMessages(raw, activeAccount.id)
        : [parseEmlToMessage(raw, activeAccount.id)];
      if (imported.length === 0) {
        showStatusToast('No valid RFC 822 messages found in file.');
        return;
      }
      setEmails((prev) => [...imported, ...prev]);
      setActiveView('folder');
      setSelectedFolder('inbox');
      setSelectedEmailId(imported[0].id);
      setMobileViewingReader(true);
      showStatusToast(`Imported ${imported.length} message(s) from ${file.name}.`);
    } catch {
      showStatusToast(`Could not parse ${file.name}.`);
    }
  };

  const handleQuickReply = (email: EmailMessage, text: string) => {
    handleQueueSend({
      accountId: activeAccount.id,
      to: [email.from.email],
      subject: email.subject.toLowerCase().startsWith('re:') ? email.subject : `Re: ${email.subject}`,
      bodyHtml: `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>')}</p>`,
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
    setEmails((prev) =>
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
    const target = subset && subset.length > 0 ? subset : emails;
    const content = buildMboxContent(target);
    triggerTextDownload(`omnimail_export_${Date.now()}.mbox`, content, 'application/mbox');
    showStatusToast(`Exported ${target.length} emails to .mbox archive.`);
  };

  const handleBulkAction = (action: 'read' | 'unread' | 'star' | 'archive' | 'delete' | 'export_mbox') => {
    if (selectedBulkIds.length === 0) return;
    if (action === 'export_mbox') {
      handleExportMbox(emails.filter((m) => selectedBulkIds.includes(m.id)));
      setSelectedBulkIds([]);
      return;
    }
    setEmails((prev) =>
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

  const handleRunBatchSieve = () => {
    let affected = 0;
    setEmails((prev) =>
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

  const handleQueueSend = (message: {
    accountId: string;
    to: string[];
    subject: string;
    bodyHtml: string;
    attachments: Array<{ name: string; size: number; type: string }>;
    encryptE2ee: boolean;
  }) => {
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

  const handleScheduleSend = (message: {
    accountId: string;
    to: string[];
    subject: string;
    bodyHtml: string;
    sendAt: string;
  }) => {
    setScheduledEmails((prev) => [
      {
        id: `sched_${Date.now()}`,
        ...message,
        status: 'scheduled',
      },
      ...prev,
    ]);
    showStatusToast(`Email scheduled for ${new Date(message.sendAt).toLocaleString()}.`);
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
        onTriggerPanicLock={() => setIsPanicLocked(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        isSyncing={isSyncing}
        onSync={() => {
          setIsSyncing(true);
          setTimeout(() => {
            setIsSyncing(false);
            showStatusToast('Unified IMAP/JMAP delta sync completed.');
          }, 900);
        }}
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
          onOpenP2pSync={() => setIsP2pSyncOpen(true)}
          onOpenCalendar={() => setIsCalendarOpen(true)}
          onOpenWatchdog={() => setIsWatchdogOpen(true)}
          onOpenMcp={() => setIsMcpOpen(true)}
          onOpenAliases={() => setIsAliasesOpen(true)}
          onOpenSnippets={() => setIsSnippetsOpen(true)}
          onExportAllMbox={() => handleExportMbox()}
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
        />
        )}

        {activeView === 'folder' && (
          <>
            <div className={`${mobileViewingReader || zenReadMode ? 'hidden' : 'flex'} w-full md:w-80 lg:w-96 shrink-0 min-h-0 h-full overflow-hidden`}>
              <EmailList
                emails={filteredEmails}
                selectedEmailId={selectedEmailId}
                onSelectEmail={(msg) => {
                  setSelectedEmailId(msg.id);
                  setMobileViewingReader(true);
                  if (!msg.isRead) {
                    setEmails((prev) => prev.map((m) => (m.id === msg.id ? { ...m, isRead: true } : m)));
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
                  setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, isRead: true } : m)));
                }}
              />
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
                  setEmails((prev) =>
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
                allEmails={emails}
                onSelectEmail={(id) => {
                  setSelectedEmailId(id);
                  setMobileViewingReader(true);
                }}
                onSnoozeEmail={(emailId, label) => {
                  setEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'snoozed' } : m)));
                  showStatusToast(`Snoozed until ${label}.`);
                }}
                onMuteThread={(threadId) => {
                  setEmails((prev) => prev.map((m) => (m.threadId === threadId ? { ...m, folder: 'archive' } : m)));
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
              setEmails((prev) => prev.map((m) => (m.folder === 'screener' ? { ...m, folder: 'inbox', isScreenerPending: false } : m)));
              showStatusToast('Sender approved!');
            }}
            onBlock={(senderId) => {
              setScreenerSenders((prev) => prev.map((s) => (s.id === senderId ? { ...s, status: 'blocked' } : s)));
              setEmails((prev) => prev.map((m) => (m.folder === 'screener' ? { ...m, folder: 'spam', isScreenerPending: false } : m)));
              showStatusToast('Sender blocked.');
            }}
          />
        )}

        {activeView === 'briefing' && (
          <DailyBriefingView
            emails={emails}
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
            emails={emails}
            privacyMode={privacyMode}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
            onUnsubscribeAndArchive={(senderEmail) => {
              const lower = senderEmail.toLowerCase();
              setEmails((prev) =>
                prev.map((m) =>
                  m.from.email.toLowerCase() === lower ? { ...m, folder: 'archive' } : m
                )
              );
              showStatusToast(`Unsubscribed & archived newsletters from ${senderEmail}.`);
            }}
            onDeleteFromSender={(senderEmail) => {
              const lower = senderEmail.toLowerCase();
              setEmails((prev) =>
                prev.map((m) =>
                  m.from.email.toLowerCase() === lower ? { ...m, folder: 'trash' } : m
                )
              );
              showStatusToast(`Moved all messages from ${senderEmail} to Trash.`);
            }}
          />
        )}

        {activeView === 'ask_rag' && (
          <AskMailRagView
            emails={emails}
            privacyMode={privacyMode}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
          />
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
          <InboxAnalyticsView
            emails={emails}
            accounts={accounts}
            privacyMode={privacyMode}
            onFilterBySender={(senderEmail) => {
              setActiveView('folder');
              setSelectedFolder('inbox');
              setSearchQuery(`from:${senderEmail}`);
            }}
          />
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
              setScheduledEmails((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'cancelled' } : s)));
              showStatusToast('Scheduled send cancelled.');
            }}
            onSendScheduledNow={(id) => {
              const target = scheduledEmails.find((s) => s.id === id);
              if (target) {
                handleQueueSend({
                  accountId: target.accountId,
                  to: target.to,
                  subject: target.subject,
                  bodyHtml: target.bodyHtml,
                  attachments: [],
                  encryptE2ee: false,
                });
                setScheduledEmails((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'sent' } : s)));
              }
            }}
            onRescheduleEmail={(id, nextIso) => {
              setScheduledEmails((prev) =>
                prev.map((s) => (s.id === id ? { ...s, sendAt: nextIso } : s))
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
          <StorageAnalyzerView
            emails={emails}
            accounts={accounts}
            privacyMode={privacyMode}
            onDeleteEmail={handleDeleteEmail}
            onArchiveEmail={(emailId) => {
              setEmails((prev) => prev.map((m) => (m.id === emailId ? { ...m, folder: 'archive' } : m)));
              showStatusToast('Archived message to reclaim inbox focus.');
            }}
            onBatchCleanNewsletters={() => {
              setEmails((prev) => prev.map((m) => (m.category === 'newsletters' ? { ...m, folder: 'trash' } : m)));
              showStatusToast('Newsletters moved to Trash.');
            }}
          />
        )}

        {activeView === 'attachments' && (
          <AttachmentGalleryView
            emails={emails}
            privacyMode={privacyMode}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
          />
        )}

        {activeView === 'contacts' && (
          <div className="flex-1 p-6 overflow-y-auto bg-slate-950">
            <div className="max-w-3xl mx-auto space-y-4">
              <h2 className="text-xl font-bold text-slate-100 tracking-tight">Contacts &amp; VIP Dossier</h2>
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
          <WebGmailSandboxView
            onInsertDraftToCompose={(draft) => {
              setComposeBodyPrefill(draft);
              setIsComposeOpen(true);
            }}
          />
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
        onClose={() => setIsComposeOpen(false)}
        accounts={accounts}
        activeAccount={activeAccount}
        initialReplyTo={composeInitialReply}
        initialBodyPrefill={composeBodyPrefill}
        snippets={snippets}
        signatures={signatures}
        privacyMode={privacyMode}
        onSend={handleQueueSend}
        onScheduleSend={handleScheduleSend}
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
        onTriggerPanicLock={() => setIsPanicLocked(true)}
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
        onTriggerPanicLock={() => setIsPanicLocked(true)}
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
        emailsWithContact={emails.filter(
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
      <P2pSyncModal isOpen={isP2pSyncOpen} onClose={() => setIsP2pSyncOpen(false)} />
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
      />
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
      <McpServerModal isOpen={isMcpOpen} onClose={() => setIsMcpOpen(false)} emails={emails} />

      <PanicLockOverlay
        isLocked={isPanicLocked}
        onUnlock={() => {
          setIsPanicLocked(false);
          showStatusToast('Master session restored.');
        }}
      />
    </div>
  );
}
