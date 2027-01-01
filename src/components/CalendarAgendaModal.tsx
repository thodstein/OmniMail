import { apiFetch, apiUrl } from '../services/apiClient';
import React, { useRef, useState } from 'react';
import {
  X,
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  Download,
  Upload,
  Plus,
  Trash2,
  Check,
  HelpCircle,
  Ban,
  Users,
  Sparkles,
  Loader2,
  AlertTriangle,
  Copy,
  Send,
} from 'lucide-react';
import { triggerTextDownload } from '../logic/emlExporter';
import {
  CalendarEventItem,
  CalendarRsvpStatus,
  CalendarEventType,
  buildIcsCalendar,
  parseIcsContent,
  formatEventDateLabel,
} from '../logic/icsParser';
import { findCalendarOverlaps } from '../logic/scheduleAndDigest';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface CalendarAgendaModalProps {
  isOpen: boolean;
  onClose: () => void;
  events: CalendarEventItem[];
  privacyMode?: PrivacyGateMode;
  onAddEvents: (newEvents: CalendarEventItem[]) => void;
  onUpdateRsvp: (eventId: string, status: CalendarRsvpStatus) => void;
  onDeleteEvent: (eventId: string) => void;
  onNotify: (msg: string) => void;
  onDraftEmail?: (body: string) => void;
}

export const CalendarAgendaModal: React.FC<CalendarAgendaModalProps> = ({
  isOpen,
  onClose,
  events,
  privacyMode = 'PiiRedactedCloud',
  onAddEvents,
  onUpdateRsvp,
  onDeleteEvent,
  onNotify,
  onDraftEmail,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newType, setNewType] = useState<CalendarEventType>('meeting');
  const [aiReplies, setAiReplies] = useState<Record<string, string>>({});
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [showCalDav, setShowCalDav] = useState(false);
  const [calDavUrl, setCalDavUrl] = useState('');
  const [calDavUser, setCalDavUser] = useState('');
  const [calDavPass, setCalDavPass] = useState('');
  const [calDavBusy, setCalDavBusy] = useState(false);

  if (!isOpen) return null;

  const overlaps = findCalendarOverlaps(events);

  const handleGenerateRsvpReply = async (ev: CalendarEventItem) => {
    setAiLoadingId(ev.id);
    try {
      const intent =
        ev.rsvp === 'declined'
          ? 'Politely decline and offer to reschedule asynchronously.'
          : ev.rsvp === 'maybe'
          ? 'Respond tentatively and ask for agenda details to confirm.'
          : 'Accept warmly and confirm attendance.';
      const res = await runAiTask<string>(
        'generate_calendar_reply',
        {
          subject: ev.title,
          text: `When: ${ev.dateLabel}\nLocation: ${ev.location}\nAttendees: ${(ev.attendees || []).join(', ') || 'organizer'}`,
          tone: 'professional',
          instruction: intent,
        },
        privacyMode
      );
      if (typeof res.data === 'string' && res.data.trim()) {
        setAiReplies((prev) => ({ ...prev, [ev.id]: res.data!.trim() }));
      }
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'AI RSVP reply failed.');
    } finally {
      setAiLoadingId(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseIcsContent(text, `Imported from ${file.name}`);
      if (parsed.length === 0) {
        onNotify('No VEVENT records found inside .ics file.');
      } else {
        onAddEvents(parsed);
        onNotify(`Imported ${parsed.length} calendar event(s) from ${file.name}.`);
      }
    } catch {
      onNotify(`Failed to parse ${file.name}.`);
    }
    e.target.value = '';
  };

  const pushCalDavWrite = async (action: 'upsert' | 'delete', event: CalendarEventItem) => {
    if (!calDavUrl.trim() || !calDavUser.trim() || !calDavPass) return;
    try {
      const startDate = event.startIso ? new Date(event.startIso) : new Date();
      const endDate = new Date(startDate.getTime() + (event.durationMinutes || 60) * 60_000);
      const res = await apiFetch('/api/caldav/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collectionUrl: calDavUrl.trim(),
          username: calDavUser.trim(),
          password: calDavPass,
          action,
          ...(action === 'upsert'
            ? {
                event: {
                  uid: event.id,
                  summary: event.title,
                  start: startDate.toISOString(),
                  end: endDate.toISOString(),
                  description: event.notes || event.source || '',
                  location: event.location || '',
                },
              }
            : { uid: event.id }),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || `CalDAV ${action} failed.`);
      if (action === 'delete' && json.deleted === false) {
        onNotify(`CalDAV: "${event.title}" was already absent on the server (no item at expected UID path).`);
        return;
      }
      onNotify(`CalDAV ${action === 'upsert' ? 'saved' : 'deleted'} "${event.title}".`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'CalDAV write failed.');
    }
  };

  const handleCreateManual = () => {
    if (!newTitle.trim()) return;
    const startIso = newDate ? new Date(newDate).toISOString() : undefined;
    const item: CalendarEventItem = {
      id: `ev_${Date.now()}`,
      title: newTitle.trim(),
      startIso,
      durationMinutes: 60,
      dateLabel: startIso ? formatEventDateLabel(startIso, 60) : 'Date TBD',
      location: newLocation.trim() || 'Online / TBD',
      source: 'Added manually in OmniMail Agenda',
      type: newType,
      rsvp: 'accepted',
    };
    onAddEvents([item]);
    setNewTitle('');
    setNewDate('');
    setNewLocation('');
    setShowAddForm(false);
    onNotify(`Added "${item.title}" to Agenda.`);
    void pushCalDavWrite('upsert', item);
  };

  const rsvpBtnClass = (active: boolean, tone: 'accept' | 'maybe' | 'decline') => {
    if (!active) return 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200';
    if (tone === 'accept') return 'bg-emerald-950 border-emerald-600/60 text-emerald-300';
    if (tone === 'maybe') return 'bg-amber-950 border-amber-600/60 text-amber-300';
    return 'bg-red-950 border-red-600/60 text-red-300';
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarIcon className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="font-semibold text-sm text-slate-100 truncate">
              Personal Organizer &amp; .ics Agenda ({events.length})
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={fileRef}
              type="file"
              accept=".ics,text/calendar"
              className="hidden"
              onChange={handleImportFile}
            />
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Add</span>
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
              title="Import RFC 5545 .ics invite"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Import .ics</span>
            </button>
            <button
              onClick={() => {
                triggerTextDownload('omnimail_agenda.ics', buildIcsCalendar(events), 'text/calendar;charset=utf-8');
                onNotify(`Exported ${events.length} event(s) to omnimail_agenda.ics.`);
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
              title="Export all events to .ics"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCalDav((v) => !v)}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-700/50 text-emerald-200 text-xs font-medium"
              title="Sync remote CalDAV calendar"
            >
              <span>CalDAV</span>
            </button>
            <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          <p className="text-slate-400">
            Bidirectional RFC 5545 iCalendar (<code className="text-indigo-400 font-mono">.ics</code>) manager powered by Mozilla <code className="text-indigo-300 font-mono">ical.js</code> with real CalDAV sync, RSVP tracking, overlap alerts, and AI RSVP replies.
          </p>

          {showCalDav && (
            <div className="p-3.5 rounded-xl bg-slate-950 border border-emerald-700/40 space-y-2.5">
              <div className="font-semibold text-emerald-300">CalDAV Remote Calendar Sync (Nextcloud / Fastmail / Yandex / iCloud)</div>
              <input
                type="url"
                value={calDavUrl}
                onChange={(e) => setCalDavUrl(e.target.value)}
                placeholder="https://caldav.example.com/dav/calendars/user/default/"
                className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={calDavUser}
                  onChange={(e) => setCalDavUser(e.target.value)}
                  placeholder="Username / Email"
                  className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
                />
                <input
                  type="password"
                  value={calDavPass}
                  onChange={(e) => setCalDavPass(e.target.value)}
                  placeholder="App Password"
                  className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>
              <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={calDavBusy || !calDavUrl.trim()}
                onClick={async () => {
                  setCalDavBusy(true);
                  try {
                    const discoverRes = await apiFetch('/api/dav/discover', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ url: calDavUrl.trim(), username: calDavUser.trim(), password: calDavPass }),
                    });
                    const discoverJson = await discoverRes.json().catch(() => ({}));
                    if (discoverRes.ok && discoverJson.ok && Array.isArray(discoverJson.calendars) && discoverJson.calendars.length > 0) {
                      const firstCalendar = discoverJson.calendars[0] as { url?: string; displayName?: string };
                      if (firstCalendar.url) {
                        setCalDavUrl(firstCalendar.url);
                        onNotify(
                          `Discovered ${discoverJson.calendars.length} calendar(s); using "${firstCalendar.displayName || firstCalendar.url}".`
                        );
                        return;
                      }
                    }
                    const res = await apiFetch('/api/caldav/sync', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ url: calDavUrl.trim(), username: calDavUser.trim(), password: calDavPass }),
                    });
                    const data = (await res.json()) as { ok?: boolean; events?: CalendarEventItem[]; error?: string };
                    if (!res.ok || !data.ok) throw new Error(data.error || 'CalDAV sync failed.');
                    const fetched = data.events || [];
                    if (fetched.length > 0) onAddEvents(fetched);
                    onNotify(`CalDAV synced ${fetched.length} event(s).`);
                  } catch (err: unknown) {
                    onNotify(err instanceof Error ? err.message : 'CalDAV sync failed.');
                  } finally {
                    setCalDavBusy(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
              >
                {calDavBusy ? 'Syncing...' : 'Discover & Sync CalDAV'}
              </button>
              {calDavUrl.trim() && calDavUser.trim() && calDavPass && (
                <span className="self-center text-[11px] text-emerald-300">
                  Two-way write active: new/deleted events sync to this CalDAV collection.
                </span>
              )}
              </div>
            </div>
          )}

          {overlaps.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-950/35 border border-amber-500/40 text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                <strong>Schedule conflict detected:</strong>{' '}
                {overlaps.map((o) => `"${o.firstTitle}" overlaps "${o.secondTitle}" (${o.overlapMinutes} min)`).join(' · ')}
              </span>
            </div>
          )}

          {showAddForm && (
            <div className="p-3.5 rounded-xl bg-slate-950 border border-indigo-500/40 space-y-2.5">
              <div className="font-semibold text-indigo-300">New Event</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Event title..."
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100 outline-none focus:border-indigo-500"
                />
                <input
                  type="datetime-local"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100 outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  placeholder="Location or call link..."
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100 outline-none focus:border-indigo-500"
                />
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as CalendarEventType)}
                  className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100 outline-none"
                >
                  <option value="meeting">Meeting</option>
                  <option value="deadline">Deadline</option>
                  <option value="travel">Travel</option>
                  <option value="delivery">Delivery</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowAddForm(false)} className="px-2.5 py-1 rounded text-slate-400 hover:text-slate-200">
                  Cancel
                </button>
                <button
                  onClick={handleCreateManual}
                  disabled={!newTitle.trim()}
                  className="px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold"
                >
                  Save Event
                </button>
              </div>
            </div>
          )}

          {events.length === 0 ? (
            <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-xl">
              No calendar events yet. Import an <code className="font-mono text-indigo-400">.ics</code> file, add one manually, or extract meetings from emails with AI.
            </div>
          ) : (
            <div className="space-y-3">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="p-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 transition-colors space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="font-semibold text-sm text-slate-100">{ev.title}</div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded uppercase font-semibold ${
                          ev.type === 'travel'
                            ? 'bg-sky-950 text-sky-300 border border-sky-800'
                            : ev.type === 'meeting'
                              ? 'bg-indigo-950 text-indigo-300 border border-indigo-800'
                              : ev.type === 'deadline'
                                ? 'bg-amber-950 text-amber-300 border border-amber-800'
                                : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                        }`}
                      >
                        {ev.type}
                      </span>
                      <button
                        onClick={() => {
                          onDeleteEvent(ev.id);
                          void pushCalDavWrite('delete', ev);
                        }}
                        className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-slate-900"
                        title="Delete event"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1 text-slate-300 font-mono text-[11px]">
                    <div className="flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>{ev.dateLabel}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>{ev.location}</span>
                    </div>
                    {ev.attendees && ev.attendees.length > 0 && (
                      <div className="flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="truncate">{ev.attendees.join(', ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-900 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => onUpdateRsvp(ev.id, 'accepted')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium ${rsvpBtnClass(ev.rsvp === 'accepted', 'accept')}`}
                      >
                        <Check className="w-3 h-3" />
                        <span>Accept</span>
                      </button>
                      <button
                        onClick={() => onUpdateRsvp(ev.id, 'maybe')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium ${rsvpBtnClass(ev.rsvp === 'maybe', 'maybe')}`}
                      >
                        <HelpCircle className="w-3 h-3" />
                        <span>Maybe</span>
                      </button>
                      <button
                        onClick={() => onUpdateRsvp(ev.id, 'declined')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium ${rsvpBtnClass(ev.rsvp === 'declined', 'decline')}`}
                      >
                        <Ban className="w-3 h-3" />
                        <span>Decline</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleGenerateRsvpReply(ev)}
                        disabled={aiLoadingId === ev.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/35 text-indigo-300 text-[10px] font-medium disabled:opacity-50"
                        title="Generate a ready-to-send RSVP reply matching your selected status"
                      >
                        {aiLoadingId === ev.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                        <span>AI Reply</span>
                      </button>
                      <button
                        onClick={() => {
                          triggerTextDownload(`${ev.id}.ics`, buildIcsCalendar([ev]), 'text/calendar;charset=utf-8');
                          onNotify(`Downloaded ${ev.id}.ics`);
                        }}
                        className="text-[10px] font-mono text-indigo-400 hover:text-indigo-300"
                      >
                        Save .ics →
                      </button>
                    </div>
                  </div>

                  {aiReplies[ev.id] && (
                    <div className="p-2.5 rounded-lg bg-indigo-950/30 border border-indigo-500/30 space-y-2 text-[11px]">
                      <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">{aiReplies[ev.id]}</p>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(aiReplies[ev.id]);
                            onNotify('RSVP reply copied to clipboard.');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px]"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </button>
                        {onDraftEmail && (
                          <button
                            onClick={() => {
                              onDraftEmail(aiReplies[ev.id]);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold"
                          >
                            <Send className="w-3 h-3" />
                            <span>Open in Composer</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="text-[10px] text-slate-500">Source: {ev.source}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
