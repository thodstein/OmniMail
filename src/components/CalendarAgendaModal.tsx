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

interface CalendarAgendaModalProps {
  isOpen: boolean;
  onClose: () => void;
  events: CalendarEventItem[];
  onAddEvents: (newEvents: CalendarEventItem[]) => void;
  onUpdateRsvp: (eventId: string, status: CalendarRsvpStatus) => void;
  onDeleteEvent: (eventId: string) => void;
  onNotify: (msg: string) => void;
}

export const CalendarAgendaModal: React.FC<CalendarAgendaModalProps> = ({
  isOpen,
  onClose,
  events,
  onAddEvents,
  onUpdateRsvp,
  onDeleteEvent,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newType, setNewType] = useState<CalendarEventType>('meeting');

  if (!isOpen) return null;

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
  };

  const rsvpBtnClass = (active: boolean, tone: 'accept' | 'maybe' | 'decline') => {
    if (!active) return 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200';
    if (tone === 'accept') return 'bg-emerald-950 border-emerald-600/60 text-emerald-300';
    if (tone === 'maybe') return 'bg-amber-950 border-amber-600/60 text-amber-300';
    return 'bg-red-950 border-red-600/60 text-red-300';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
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
            <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          <p className="text-slate-400">
            Bidirectional RFC 5545 iCalendar (<code className="text-indigo-400 font-mono">.ics</code>) manager with RSVP tracking, file import/export, and AI meeting extraction from any email.
          </p>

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
                        onClick={() => onDeleteEvent(ev.id)}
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
