import React from 'react';
import { X, Keyboard } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { group: 'Navigation', items: [
    { keys: 'Ctrl + K / ⌘K', desc: 'Open Command Palette' },
    { keys: 'J / ↓', desc: 'Select next email' },
    { keys: 'K / ↑', desc: 'Select previous email' },
    { keys: '?', desc: 'Show keyboard shortcuts cheat sheet' },
  ]},
  { group: 'Actions', items: [
    { keys: 'C', desc: 'Compose new email' },
    { keys: 'E', desc: 'Archive selected email' },
    { keys: '#', desc: 'Move selected email to Trash' },
    { keys: 'S', desc: 'Toggle Star on selected email' },
    { keys: 'U', desc: 'Toggle Read / Unread' },
    { keys: 'H', desc: 'Snooze selected email' },
    { keys: 'R', desc: 'Reply to selected email' },
    { keys: 'F', desc: 'Forward selected email' },
    { keys: 'A', desc: 'Toggle AI Copilot drawer' },
    { keys: 'W', desc: 'Toggle Zen Read Mode' },
  ]},
  { group: 'Security & Search', items: [
    { keys: 'from:name', desc: 'Filter messages by sender' },
    { keys: 'has:attachment', desc: 'Show messages with attachments' },
    { keys: 'is:unread / is:starred', desc: 'Filter by read or star state' },
    { keys: 'is:encrypted / is:spoof', desc: 'Filter PGP/S/MIME or phishing alerts' },
    { keys: 'larger:1mb', desc: 'Filter messages larger than 1 MB' },
  ]},
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden text-slate-200">
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-indigo-400" />
            <span className="font-semibold text-sm text-slate-100">Keyboard Shortcuts & Search Operators</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 max-h-[75vh] overflow-y-auto text-xs">
          {SHORTCUTS.map((group) => (
            <div key={group.group} className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">{group.group}</h3>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div key={item.keys} className="flex items-center justify-between gap-3 py-1 border-b border-slate-800/70">
                    <span className="text-slate-300">{item.desc}</span>
                    <kbd className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[10px] text-slate-200 whitespace-nowrap">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
