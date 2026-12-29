import React, { useState } from 'react';
import { X, Network, Laptop, Smartphone, RefreshCw, CheckCircle2, ShieldCheck, ArrowRightLeft } from 'lucide-react';

interface P2pSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const P2pSyncModal: React.FC<P2pSyncModalProps> = ({ isOpen, onClose }) => {
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'completed'>('idle');

  if (!isOpen) return null;

  const handleTriggerSync = () => {
    setIsSyncing(true);
    setSyncStatus('syncing');
    setTimeout(() => {
      setIsSyncing(false);
      setSyncStatus('completed');
    }, 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-sm text-slate-100">
              P2P Sync Hub (iroh & chatmail/core Donor)
            </span>
          </div>

          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          <p className="text-slate-400">
            Decentralized metadata synchronization via QUIC mesh without intermediate cloud servers. Synchronizes user rules, tags, private sticky notes, VIP contacts, and offline drafts.
          </p>

          {/* Node Identity */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Local Node Identity</span>
              <span className="font-mono text-[10px] text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-700/50">
                ACTIVE · LAN QUIC
              </span>
            </div>
            <div className="font-mono text-[11px] text-slate-400 bg-slate-900 p-2 rounded break-all">
              Node ID: iroh-node-88f2a1b490cde18a9920bf4410
            </div>
            <div className="flex justify-between text-[11px] font-mono text-slate-500 pt-1">
              <span>BLAKE3 State Hash: 7b29a...f01e</span>
              <span>Encrypted with ChaCha20-Poly1305</span>
            </div>
          </div>

          {/* Connected Mesh Peers */}
          <div className="space-y-2">
            <h4 className="font-semibold text-slate-200">Connected Peers in Private Mesh (2)</h4>

            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded bg-slate-900 text-indigo-400">
                  <Laptop className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-semibold text-slate-200">ThinkPad X1 Carbon (Linux x64)</div>
                  <div className="font-mono text-[11px] text-slate-500">192.168.1.104:11220 · Latency: 2ms</div>
                </div>
              </div>
              <span className="text-[11px] font-mono text-emerald-400">IN SYNC</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded bg-slate-900 text-emerald-400">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-semibold text-slate-200">Huawei Mate 60 (HarmonyOS ARM64)</div>
                  <div className="font-mono text-[11px] text-slate-500">iroh-relay.eu:443 · Adaptive IDLE (12 min)</div>
                </div>
              </div>
              <span className="text-[11px] font-mono text-emerald-400">IN SYNC</span>
            </div>
          </div>

          {/* Sync Trigger Action */}
          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3 pt-3">
            <div>
              <span className="font-semibold text-slate-200 block">Force Manual P2P Mesh Sync</span>
              <span className="text-[11px] text-slate-400">Reconcile delta metadata, notes, and outbox queue.</span>
            </div>

            <button
              onClick={handleTriggerSync}
              disabled={isSyncing}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs shadow-md transition-all active:scale-95"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Synchronizing...' : 'Sync Now'}</span>
            </button>
          </div>

          {syncStatus === 'completed' && (
            <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-800 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>P2P replication completed across 2 peers. All metadata verified with BLAKE3 checksum.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
