import React from 'react';
import { Clock, Sun, Sunrise, Calendar, Moon, Sparkles, X } from 'lucide-react';

interface SnoozeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSnooze: (timeLabel: string, timestamp: number) => void;
  emailSubject: string;
}

export const SnoozeModal: React.FC<SnoozeModalProps> = ({
  isOpen,
  onClose,
  onSnooze,
  emailSubject
}) => {
  if (!isOpen) return null;

  const now = Date.now();
  const ONE_HOUR = 3600 * 1000;
  const ONE_DAY = 24 * 3600 * 1000;

  const snoozeOptions = [
    {
      id: 'later_today',
      label: 'Later Today',
      detail: 'In 3 hours (18:00)',
      icon: <Sun className="w-4 h-4 text-amber-400" />,
      time: now + 3 * ONE_HOUR,
      hotkey: '1'
    },
    {
      id: 'tomorrow_morning',
      label: 'Tomorrow Morning',
      detail: 'Tomorrow at 08:00',
      icon: <Sunrise className="w-4 h-4 text-orange-400" />,
      time: now + ONE_DAY,
      hotkey: '2'
    },
    {
      id: 'this_weekend',
      label: 'This Weekend',
      detail: 'Saturday at 09:00',
      icon: <Moon className="w-4 h-4 text-indigo-400" />,
      time: now + 3 * ONE_DAY,
      hotkey: '3'
    },
    {
      id: 'next_week',
      label: 'Next Week',
      detail: 'Monday at 08:00',
      icon: <Calendar className="w-4 h-4 text-sky-400" />,
      time: now + 6 * ONE_DAY,
      hotkey: '4'
    },
    {
      id: 'someday',
      label: 'Someday / Whenever',
      detail: 'In 30 days',
      icon: <Sparkles className="w-4 h-4 text-emerald-400" />,
      time: now + 30 * ONE_DAY,
      hotkey: '5'
    }
  ];

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">Snooze Conversation</h3>
              <p className="text-[11px] text-slate-400 truncate max-w-xs">
                {emailSubject}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Options */}
        <div className="p-3 space-y-1.5">
          {snoozeOptions.map((opt) => (
            <button
              key={opt.id}
              onClick={() => {
                onSnooze(opt.label, opt.time);
                onClose();
              }}
              className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-950/60 hover:bg-slate-800/80 border border-slate-800/70 hover:border-slate-700 transition-all text-left group"
            >
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 group-hover:border-slate-700">
                  {opt.icon}
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-200 group-hover:text-white">
                    {opt.label}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {opt.detail}
                  </div>
                </div>
              </div>

              <kbd className="px-2 py-0.5 rounded text-[11px] font-mono text-slate-500 bg-slate-900 border border-slate-800 group-hover:text-slate-300">
                {opt.hotkey}
              </kbd>
            </button>
          ))}
        </div>

        {/* Footer info */}
        <div className="p-3 bg-slate-950/80 border-t border-slate-800/80 text-[11px] text-slate-500 text-center">
          Snoozed messages will automatically reappear at the top of your inbox when time expires.
        </div>
      </div>
    </div>
  );
};
