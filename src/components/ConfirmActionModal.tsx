import React from 'react';
import { AlertTriangle, ShieldCheck, X } from 'lucide-react';

export interface PendingLiveAction {
  id: string;
  title: string;
  description: string;
  details: string[];
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

interface ConfirmActionModalProps {
  pendingAction: PendingLiveAction | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  pendingAction,
  busy = false,
  onCancel,
  onConfirm,
}) => {
  if (!pendingAction) return null;

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-action-title"
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden text-slate-200"
      >
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            {pendingAction.destructive ? (
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-indigo-400" />
            )}
            <h3 id="confirm-action-title" className="font-semibold text-sm text-slate-100">
              {pendingAction.title}
            </h3>
          </div>
          <button
            onClick={onCancel}
            disabled={busy}
            className="p-1 rounded text-slate-400 hover:text-slate-100 disabled:opacity-50"
            aria-label="Cancel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs select-text">
          <p className="text-slate-300 leading-relaxed">{pendingAction.description}</p>

          {pendingAction.details.length > 0 && (
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1 font-mono text-[11px] text-slate-300 max-h-40 overflow-y-auto">
              {pendingAction.details.map((line, i) => (
                <div key={i} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              onClick={onCancel}
              disabled={busy}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={onConfirm}
              disabled={busy}
              className={`px-3.5 py-1.5 rounded-lg font-semibold text-white transition-colors disabled:opacity-50 ${
                pendingAction.destructive
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-indigo-600 hover:bg-indigo-500'
              }`}
            >
              {busy ? 'Applying...' : pendingAction.confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
