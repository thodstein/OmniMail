import React from 'react';
import { X, Calendar as CalendarIcon, Clock, MapPin, Download } from 'lucide-react';
import { triggerTextDownload } from '../logic/emlExporter';

interface CalendarAgendaModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CalendarAgendaModal: React.FC<CalendarAgendaModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const events = [
    {
      id: 'ev_1',
      title: 'Рейс TK418: Москва (SVO) → Стамбул (IST)',
      date: '15 января 2027 г., 14:20 – 18:35',
      location: 'Шереметьево (SVO), Терминал C',
      source: 'Extracted from flight_reservation.ics (Turkish Airlines)',
      type: 'travel'
    },
    {
      id: 'ev_2',
      title: 'Согласование спецификации и бюджета VRAM OmniMail',
      date: 'Четверг, 31 декабря 2026 г., 16:00 – 17:00',
      location: 'Конференц-связь OmniCore Corp',
      source: 'Parsed from thread with Михаил Архипов',
      type: 'meeting'
    },
    {
      id: 'ev_3',
      title: 'Курьерская доставка СДЭК: Nitrokey 3',
      date: 'Сегодня, до 20:00',
      location: 'Адрес доставки офиса',
      source: 'Extracted from CDEK tracking #1234567890',
      type: 'delivery'
    }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-4 h-4 text-sky-400" />
            <span className="font-semibold text-sm text-slate-100">
              Personal Organizer & .ics Agenda (pimalaya/io-calendar Donor)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const ics = [
                  'BEGIN:VCALENDAR',
                  'VERSION:2.0',
                  'PRODID:-//OmniMail//Agenda//EN',
                  ...events.flatMap((ev) => [
                    'BEGIN:VEVENT',
                    `UID:${ev.id}@omnimail.local`,
                    `SUMMARY:${ev.title}`,
                    `LOCATION:${ev.location}`,
                    `DESCRIPTION:${ev.source}`,
                    'END:VEVENT',
                  ]),
                  'END:VCALENDAR',
                ].join('\r\n');
                triggerTextDownload('omnimail_agenda.ics', ics, 'text/calendar;charset=utf-8');
              }}
              className="flex items-center gap-1.5 px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .ics</span>
            </button>
            <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          <p className="text-slate-400">
            Bidirectional calendar integration and automated parsing of RFC 5545 iCalendar (<code className="text-indigo-400 font-mono">.ics</code>) attachments and meeting invites.
          </p>

          <div className="space-y-3">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="p-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 transition-colors space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="font-semibold text-sm text-slate-100">
                    {ev.title}
                  </div>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded uppercase font-semibold ${
                    ev.type === 'travel' 
                      ? 'bg-sky-950 text-sky-300 border border-sky-800'
                      : ev.type === 'meeting'
                        ? 'bg-indigo-950 text-indigo-300 border border-indigo-800'
                        : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                  }`}>
                    {ev.type}
                  </span>
                </div>

                <div className="space-y-1 text-slate-300 font-mono text-[11px]">
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    <span>{ev.date}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-slate-500" />
                    <span>{ev.location}</span>
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 pt-1 border-t border-slate-900">
                  Source: {ev.source}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
