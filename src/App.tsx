import React, { useState, useEffect, useMemo } from 'react';
import { 
  INITIAL_ACCOUNTS, 
  INITIAL_EMAILS, 
  INITIAL_CONTACTS, 
  INITIAL_SCREENER, 
  INITIAL_PGP_KEYS 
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
  ProxyRouting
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
import { DEFAULT_SIEVE_RULES, applySieveRules, SieveRule } from './logic/sieveRules';
import { RotateCcw, CheckCircle, ArrowLeft } from 'lucide-react';

export default function App() {
  // Accounts & Core State
  const [accounts, setAccounts] = useState<Account[]>(INITIAL_ACCOUNTS);
  const [activeAccountId, setActiveAccountId] = useState<string>(INITIAL_ACCOUNTS[0].id);
  const [emails, setEmails] = useState<EmailMessage[]>(INITIAL_EMAILS);
  const [contacts, setContacts] = useState<Contact[]>(INITIAL_CONTACTS);
  const [screenerSenders, setScreenerSenders] = useState<ScreenerSender[]>(INITIAL_SCREENER);
  const [pgpKeys, setPgpKeys] = useState<PgpKey[]>(INITIAL_PGP_KEYS);
  const [sieveRules, setSieveRules] = useState<SieveRule[]>(DEFAULT_SIEVE_RULES);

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
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isPanicLocked, setIsPanicLocked] = useState(false);
  const [legalPrintEmail, setLegalPrintEmail] = useState<EmailMessage | null>(null);
  const [activeContactModal, setActiveContactModal] = useState<Contact | null>(null);

  // Open-Source Donor Modals
  const [isSieveOpen, setIsSieveOpen] = useState(false);
  const [isP2pSyncOpen, setIsP2pSyncOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isWatchdogOpen, setIsWatchdogOpen] = useState(false);
  const [isMcpOpen, setIsMcpOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [mobileViewingReader, setMobileViewingReader] = useState(false);

  // Focus & Sync State
  const [focusModeActive, setFocusModeActive] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(true);

  // Undo Send Outbox Queue
  const [outboxQueue, setOutboxQueue] = useState<OutboxItem[]>([]);
  const [undoToast, setUndoToast] = useState<{ id: string; subject: string; secondsLeft: number } | null>(null);
  const [statusNotification, setStatusNotification] = useState<string | null>(null);

  const activeAccount = accounts.find((a) => a.id === activeAccountId) || accounts[0];

  // Active email
  const selectedEmail = useMemo(() => {
    return emails.find((e) => e.id === selectedEmailId) || null;
  }, [emails, selectedEmailId]);

  // Undo Send Countdown Timer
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
          from: {
            name: activeAccount.name,
            email: activeAccount.email
          },
          to: [{ name: item.to, email: item.to }],
          subject: item.subject,
          date: new Date().toISOString(),
          previewSnippet: item.bodyHtml.replace(/<[^>]+>/g, '').slice(0, 100),
          bodyHtml: item.bodyHtml,
          bodyPlain: item.bodyHtml.replace(/<[^>]+>/g, ''),
          rawHeaders: {
            'From': `"${activeAccount.name}" <${activeAccount.email}>`,
            'To': item.to,
            'Subject': item.subject,
            'Date': new Date().toUTCString()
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
            isEncrypted: false
          },
          sizeBytes: 3200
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
      showStatusToast('Send cancelled. Restored message to draft.');
      setIsComposeOpen(true);
    }
  };

  const showStatusToast = (msg: string) => {
    setStatusNotification(msg);
    setTimeout(() => setStatusNotification(null), 4000);
  };

  // Run Batch Sieve Rules across mailbox
  const handleRunBatchSieve = () => {
    let affectedCount = 0;
    const updated = emails.map((msg) => {
      const res = applySieveRules(msg, sieveRules);
      if (res.rulesApplied.length > 0) {
        affectedCount++;
        return res.modifiedEmail;
      }
      return msg;
    });

    setEmails(updated);
    showStatusToast(`Sieve execution complete: ${affectedCount} messages matched & filtered.`);
  };

  // Keyboard Shortcuts: Ctrl+K, C, J, K, E, #, Escape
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

      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setComposeInitialReply(null);
        setIsComposeOpen(true);
      } else if (e.key === 'Escape') {
        setIsComposeOpen(false);
        setIsCommandPaletteOpen(false);
        setIsSecurityModalOpen(false);
        setIsSieveOpen(false);
        setIsP2pSyncOpen(false);
        setIsCalendarOpen(false);
        setIsWatchdogOpen(false);
        setLegalPrintEmail(null);
        setActiveContactModal(null);
      } else if (e.key === 'j' || e.key === 'J') {
        const list = filteredEmails;
        if (list.length > 0) {
          const currentIndex = list.findIndex((m) => m.id === selectedEmailId);
          if (currentIndex < list.length - 1) {
            setSelectedEmailId(list[currentIndex + 1].id);
          }
        }
      } else if (e.key === 'k' || e.key === 'K') {
        const list = filteredEmails;
        if (list.length > 0) {
          const currentIndex = list.findIndex((m) => m.id === selectedEmailId);
          if (currentIndex > 0) {
            setSelectedEmailId(list[currentIndex - 1].id);
          }
        }
      } else if (e.key === 'e' || e.key === 'E') {
        if (selectedEmailId) {
          handleArchiveEmail(selectedEmailId);
        }
      } else if (e.key === '#') {
        if (selectedEmailId) {
          handleDeleteEmail(selectedEmailId);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Calculate unread counts by folder
  const unreadCounts = useMemo(() => {
    const counts: Record<string, number> = {
      inbox: 0,
      starred: 0,
      snoozed: 0,
      drafts: 0,
      spam: 0
    };
    for (const msg of emails) {
      if (!msg.isRead) {
        counts[msg.folder] = (counts[msg.folder] || 0) + 1;
      }
      if (msg.isStarred) {
        counts['starred'] = (counts['starred'] || 0) + 1;
      }
    }
    return counts;
  }, [emails]);

  const screenerPendingCount = useMemo(() => {
    return screenerSenders.filter((s) => s.status === 'pending').length;
  }, [screenerSenders]);

  // Filtered emails based on current view/folder/category/search
  const filteredEmails = useMemo(() => {
    return emails.filter((msg) => {
      if (activeAccountId && msg.accountId !== activeAccountId && activeAccount.provider !== 'maildir') {
        // Multi-account filtering
      }

      if (activeView === 'folder') {
        if (selectedFolder === 'starred') {
          if (!msg.isStarred) return false;
        } else if (selectedFolder === 'screener') {
          if (msg.folder !== 'screener' && !msg.isScreenerPending) return false;
        } else {
          if (msg.folder !== selectedFolder) return false;
        }
      }

      if (selectedCategory !== 'all') {
        if (msg.category !== selectedCategory) return false;
      }

      if (filterOnlyUnread && msg.isRead) {
        return false;
      }

      if (filterOnlyStarred && !msg.isStarred) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesSubj = msg.subject.toLowerCase().includes(q);
        const matchesFrom = msg.from.name.toLowerCase().includes(q) || msg.from.email.toLowerCase().includes(q);
        const matchesBody = msg.bodyPlain.toLowerCase().includes(q);
        if (!matchesSubj && !matchesFrom && !matchesBody) {
          return false;
        }
      }

      return true;
    });
  }, [emails, activeAccountId, activeAccount, activeView, selectedFolder, selectedCategory, filterOnlyUnread, filterOnlyStarred, searchQuery]);

  // Handlers
  const handleToggleStar = (e: React.MouseEvent | string, emailId?: string) => {
    const id = typeof e === 'string' ? e : emailId!;
    setEmails((prev) =>
      prev.map((msg) => (msg.id === id ? { ...msg, isStarred: !msg.isStarred } : msg))
    );
  };

  const handleToggleRead = (e: React.MouseEvent, emailId: string) => {
    e.stopPropagation();
    setEmails((prev) =>
      prev.map((msg) => (msg.id === emailId ? { ...msg, isRead: !msg.isRead } : msg))
    );
  };

  const handleArchiveEmail = (emailId: string) => {
    setEmails((prev) =>
      prev.map((msg) => (msg.id === emailId ? { ...msg, folder: 'archive' } : msg))
    );
    showStatusToast('Message moved to Archive.');
  };

  const handleDeleteEmail = (emailId: string) => {
    setEmails((prev) =>
      prev.map((msg) => (msg.id === emailId ? { ...msg, folder: 'trash' } : msg))
    );
    showStatusToast('Message moved to Trash.');
  };

  const handleAddStickyNote = (emailId: string, noteText: string) => {
    setEmails((prev) =>
      prev.map((msg) => {
        if (msg.id === emailId) {
          const notes = msg.stickyNotes || [];
          return { ...msg, stickyNotes: [...notes, noteText] };
        }
        return msg;
      })
    );
    showStatusToast('Private sticky note saved to local encrypted vault.');
  };

  const handleAcceptScreener = (senderId: string) => {
    setScreenerSenders((prev) =>
      prev.map((s) => (s.id === senderId ? { ...s, status: 'accepted' } : s))
    );
    setEmails((prev) =>
      prev.map((m) =>
        m.folder === 'screener' ? { ...m, folder: 'inbox', isScreenerPending: false } : m
      )
    );
    showStatusToast('Sender approved! Message delivered to Inbox.');
  };

  const handleBlockScreener = (senderId: string) => {
    setScreenerSenders((prev) =>
      prev.map((s) => (s.id === senderId ? { ...s, status: 'blocked' } : s))
    );
    setEmails((prev) =>
      prev.map((m) =>
        m.folder === 'screener' ? { ...m, folder: 'spam', isScreenerPending: false } : m
      )
    );
    showStatusToast('Sender blocked permanently.');
  };

  const handleBatchCleanNewsletters = () => {
    setEmails((prev) =>
      prev.map((m) => (m.category === 'newsletters' ? { ...m, folder: 'trash' } : m))
    );
    showStatusToast('Mass cleaned newsletters! Freed 18.9 MB in database.');
  };

  const handleSnoozeEmail = (emailId: string, label: string) => {
    setEmails((prev) =>
      prev.map((m) => (m.id === emailId ? { ...m, folder: 'snoozed' } : m))
    );
    showStatusToast(`Conversation snoozed until ${label}. Moved to Snoozed folder.`);
  };

  const handleMuteThread = (threadId: string) => {
    setEmails((prev) =>
      prev.map((m) => (m.threadId === threadId ? { ...m, folder: 'archive' } : m))
    );
    showStatusToast('Thread muted. Subsequent replies will bypass Inbox and be archived.');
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
    const newOutboxItem: OutboxItem = {
      id: outboxId,
      accountId: message.accountId,
      to: message.to.join(', '),
      subject: message.subject,
      bodyHtml: message.bodyHtml,
      attachmentsCount: message.attachments.length,
      queuedAt: Date.now(),
      undoUntil: Date.now() + 10000,
      status: 'queued'
    };

    setOutboxQueue((prev) => [...prev, newOutboxItem]);
    setUndoToast({
      id: outboxId,
      subject: message.subject,
      secondsLeft: 10
    });
  };

  const handleForceSync = () => {
    setIsSyncing(true);
    setTimeout(() => {
      setIsSyncing(false);
      showStatusToast('Unified IMAP/JMAP delta sync completed (0 new messages).');
    }, 1200);
  };

  const handleOmniCoreBridgeTask = (email: EmailMessage) => {
    showStatusToast(`Task created in OmniCore DocRadar from "${email.subject.slice(0, 30)}..."`);
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 font-sans antialiased">
      {/* Top Navigation Bar */}
      <TopBar
        activeAccount={activeAccount}
        onOpenCompose={() => {
          setComposeInitialReply(null);
          setIsComposeOpen(true);
        }}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onTriggerPanicLock={() => setIsPanicLocked(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        isSyncing={isSyncing}
        onSync={handleForceSync}
        focusModeActive={focusModeActive}
        onToggleFocusMode={() => {
          setFocusModeActive(!focusModeActive);
          showStatusToast(
            focusModeActive
              ? 'Focus Mode disabled. Normal notification flow restored.'
              : 'Focus Mode (Quiet Hours) enabled. Notifications silenced except for VIP contacts.'
          );
        }}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => setIsDarkMode(!isDarkMode)}
        onOpenSecurity={() => setIsSecurityModalOpen(true)}
        onToggleMobileSidebar={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
        onOpenP2pSync={() => setIsP2pSyncOpen(true)}
        onOpenCalendar={() => setIsCalendarOpen(true)}
        onOpenWatchdog={() => setIsWatchdogOpen(true)}
      />

      {/* Main Workspace Frame */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Sidebar */}
        <Sidebar
          accounts={accounts}
          activeAccount={activeAccount}
          onSelectAccount={(acc) => setActiveAccountId(acc.id)}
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
          onOpenSecurity={() => setIsSecurityModalOpen(true)}
          onOpenSieve={() => setIsSieveOpen(true)}
          onOpenP2pSync={() => setIsP2pSyncOpen(true)}
          onOpenCalendar={() => setIsCalendarOpen(true)}
          onOpenWatchdog={() => setIsWatchdogOpen(true)}
          onOpenMcp={() => setIsMcpOpen(true)}
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
        />

        {/* Dynamic Center / Right Workspace View */}
        {activeView === 'folder' && (
          <>
            {/* Center Pane: Email List (hidden on mobile if viewing reader) */}
            <div className={`
              ${mobileViewingReader ? 'hidden md:flex' : 'flex'}
              w-full md:w-80 lg:w-96 shrink-0
            `}>
              <EmailList
                emails={filteredEmails}
                selectedEmailId={selectedEmailId}
                onSelectEmail={(msg) => {
                  setSelectedEmailId(msg.id);
                  setMobileViewingReader(true);
                  if (!msg.isRead) {
                    setEmails((prev) =>
                      prev.map((m) => (m.id === msg.id ? { ...m, isRead: true } : m))
                    );
                  }
                }}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                onToggleStar={handleToggleStar}
                onToggleRead={handleToggleRead}
                accounts={accounts}
                filterOnlyUnread={filterOnlyUnread}
                onToggleOnlyUnread={() => setFilterOnlyUnread(!filterOnlyUnread)}
                filterOnlyStarred={filterOnlyStarred}
                onToggleOnlyStarred={() => setFilterOnlyStarred(!filterOnlyStarred)}
              />
            </div>

            {/* Right Pane: Email Reader (hidden on mobile if viewing list) */}
            <div className={`
              ${!mobileViewingReader ? 'hidden md:flex' : 'flex'}
              flex-1 flex flex-col min-w-0
            `}>
              {/* Mobile Back Button */}
              {mobileViewingReader && (
                <div className="md:hidden h-10 px-4 bg-slate-900 border-b border-slate-800 flex items-center shrink-0">
                  <button
                    onClick={() => setMobileViewingReader(false)}
                    className="flex items-center gap-1.5 text-xs font-semibold text-indigo-400"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back to Inbox List</span>
                  </button>
                </div>
              )}

              <EmailReader
                email={selectedEmail}
                onReply={(msg) => {
                  setComposeInitialReply(msg);
                  setIsComposeOpen(true);
                }}
                onForward={(msg) => {
                  setComposeInitialReply(msg);
                  setIsComposeOpen(true);
                }}
                onDelete={handleDeleteEmail}
                onArchive={handleArchiveEmail}
                onToggleStar={(id) => handleToggleStar(id)}
                onAddStickyNote={handleAddStickyNote}
                onOpenLegalPrint={setLegalPrintEmail}
                onExportEml={(msg) => {
                  alert(`Exporting RFC 822 format file: ${msg.id}.eml`);
                }}
                onOmniCoreBridgeTask={handleOmniCoreBridgeTask}
                contacts={contacts}
                onOpenContactCard={setActiveContactModal}
                allEmails={emails}
                onSelectEmail={(id) => {
                  setSelectedEmailId(id);
                  setMobileViewingReader(true);
                }}
                onSnoozeEmail={handleSnoozeEmail}
                onMuteThread={handleMuteThread}
              />
            </div>
          </>
        )}

        {/* Feature View: Hey-Style Contact Screener */}
        {activeView === 'screener' && (
          <ScreenerView
            senders={screenerSenders}
            onAccept={handleAcceptScreener}
            onBlock={handleBlockScreener}
          />
        )}

        {/* Feature View: Ask Your Mail (Hybrid RAG AI) */}
        {activeView === 'ask_rag' && (
          <AskMailRagView
            emails={emails}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
          />
        )}

        {/* Feature View: Storage Space Analyzer & Newsletters */}
        {activeView === 'storage_analyzer' && (
          <StorageAnalyzerView
            emails={emails}
            accounts={accounts}
            onDeleteEmail={handleDeleteEmail}
            onBatchCleanNewsletters={handleBatchCleanNewsletters}
          />
        )}

        {/* Feature View: Attachment Vault */}
        {activeView === 'attachments' && (
          <AttachmentGalleryView
            emails={emails}
            onOpenEmail={(msg) => {
              setActiveView('folder');
              setSelectedEmailId(msg.id);
              setMobileViewingReader(true);
            }}
          />
        )}

        {/* Feature View: Contacts & VIPs */}
        {activeView === 'contacts' && (
          <div className="flex-1 p-6 overflow-y-auto bg-slate-950">
            <div className="max-w-3xl mx-auto space-y-4">
              <h2 className="text-xl font-bold text-slate-100 tracking-tight">
                Contacts & VIP Dossier
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {contacts.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => setActiveContactModal(c)}
                    className="p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 cursor-pointer transition-all flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-slate-100 flex items-center gap-2">
                        <span>{c.name}</span>
                        {c.vip && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-700/50">
                            VIP
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 font-mono">{c.email}</div>
                      <div className="text-[11px] text-slate-500 mt-1">{c.organization}</div>
                    </div>
                    <span className="text-xs text-indigo-400">View Dossier →</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Feature View: Native Web-Gmail Sandbox (WebView2 / CCT) */}
        {activeView === 'web_sandbox' && (
          <WebGmailSandboxView
            onInsertDraftToCompose={(draft) => {
              setIsComposeOpen(true);
            }}
          />
        )}
      </div>

      {/* Interactive Undo Send Toast Bar */}
      {undoToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl bg-indigo-950/95 border border-indigo-700 shadow-2xl text-xs text-indigo-100 select-none animate-in slide-in-from-bottom-3 duration-200">
          <RotateCcw className="w-4 h-4 text-indigo-400 animate-spin" />
          <div>
            <span>Sending "{undoToast.subject.slice(0, 24)}..." in </span>
            <span className="font-bold font-mono text-indigo-300">{undoToast.secondsLeft}s</span>
          </div>
          <button
            onClick={() => handleCancelSend(undoToast.id)}
            className="ml-2 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shadow transition-all active:scale-95"
          >
            Undo Send
          </button>
        </div>
      )}

      {/* Global Status Notification Toast */}
      {statusNotification && (
        <div className="fixed bottom-6 left-6 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl text-xs text-slate-200 select-none animate-in slide-in-from-bottom-2 duration-200">
          <CheckCircle className="w-4 h-4 text-emerald-400" />
          <span>{statusNotification}</span>
        </div>
      )}

      {/* Modals & Dialogs */}
      <ComposeModal
        isOpen={isComposeOpen}
        onClose={() => setIsComposeOpen(false)}
        accounts={accounts}
        activeAccount={activeAccount}
        initialReplyTo={composeInitialReply}
        onSend={handleQueueSend}
      />

      <SecurityKeyringModal
        isOpen={isSecurityModalOpen}
        onClose={() => setIsSecurityModalOpen(false)}
        pgpKeys={pgpKeys}
        onAddKey={(k) => setPgpKeys((prev) => [...prev, k])}
        accounts={accounts}
        onUpdateAccountProxy={(accId, proxyType, address) => {
          setAccounts((prev) =>
            prev.map((a) => (a.id === accId ? { ...a, proxyType, proxyAddress: address } : a))
          );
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
          setIsComposeOpen(true);
        }}
        onTriggerPanicLock={() => setIsPanicLocked(true)}
        onOpenSecurity={() => setIsSecurityModalOpen(true)}
        onOpenSieve={() => setIsSieveOpen(true)}
        onOpenP2pSync={() => setIsP2pSyncOpen(true)}
        onOpenCalendar={() => setIsCalendarOpen(true)}
        onOpenWatchdog={() => setIsWatchdogOpen(true)}
        onOpenMcp={() => setIsMcpOpen(true)}
      />

      <LegalPrintModal
        isOpen={!!legalPrintEmail}
        onClose={() => setLegalPrintEmail(null)}
        email={legalPrintEmail}
      />

      <ContactCardModal
        isOpen={!!activeContactModal}
        contact={activeContactModal}
        onClose={() => setActiveContactModal(null)}
        onToggleVip={(cId) => {
          setContacts((prev) =>
            prev.map((c) => (c.id === cId ? { ...c, vip: !c.vip } : c))
          );
        }}
        onSaveNotes={(cId, notes) => {
          setContacts((prev) =>
            prev.map((c) => (c.id === cId ? { ...c, notes } : c))
          );
          showStatusToast('Contact dossier updated.');
        }}
        emailsWithContact={emails.filter(
          (m) =>
            activeContactModal &&
            m.from.email.toLowerCase() === activeContactModal.email.toLowerCase()
        )}
        onOpenEmail={(m) => {
          setActiveView('folder');
          setSelectedEmailId(m.id);
          setMobileViewingReader(true);
        }}
      />

      {/* Donor Modals */}
      <SieveRulesModal
        isOpen={isSieveOpen}
        onClose={() => setIsSieveOpen(false)}
        rules={sieveRules}
        onUpdateRules={setSieveRules}
        onRunBatchSieve={handleRunBatchSieve}
      />

      <P2pSyncModal
        isOpen={isP2pSyncOpen}
        onClose={() => setIsP2pSyncOpen(false)}
      />

      <CalendarAgendaModal
        isOpen={isCalendarOpen}
        onClose={() => setIsCalendarOpen(false)}
      />

      <WatchdogDiagnosticsModal
        isOpen={isWatchdogOpen}
        onClose={() => setIsWatchdogOpen(false)}
      />

      <McpServerModal
        isOpen={isMcpOpen}
        onClose={() => setIsMcpOpen(false)}
        emails={emails}
      />

      {/* Panic Lock Screen Overlay */}
      <PanicLockOverlay
        isLocked={isPanicLocked}
        onUnlock={() => {
          setIsPanicLocked(false);
          showStatusToast('Master session restored. SQLCipher decrypted.');
        }}
      />
    </div>
  );
}
