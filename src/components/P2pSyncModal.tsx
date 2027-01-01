import { apiFetch, apiUrl } from '../services/apiClient';
import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Network,
  RefreshCw,
  CheckCircle2,
  Download,
  Upload,
  Lock,
  AlertTriangle,
  Wifi,
  Copy,
  Check,
  Send,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  computeVaultStateDigest,
  EncryptedVaultEnvelope,
  exportEncryptedSyncBundle,
  importEncryptedSyncBundle,
} from '../logic/vaultCrypto';
import { triggerTextDownload } from '../logic/emlExporter';

export interface VaultSyncPayload {
  version: string;
  emailsCount: number;
  summary: unknown;
}

interface P2pSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  vaultSnapshot?: unknown;
  onImportSnapshot?: (decoded: unknown) => Promise<void> | void;
}

type RtcStatus = 'idle' | 'creating' | 'waiting_peer' | 'connecting' | 'connected' | 'transferring' | 'error';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export const P2pSyncModal: React.FC<P2pSyncModalProps> = ({
  isOpen,
  onClose,
  vaultSnapshot,
  onImportSnapshot,
}) => {
  const [stateDigest, setStateDigest] = useState<string>('calculating...');
  const [bundlePassphrase, setBundlePassphrase] = useState('');
  const [bundleMsg, setBundleMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bundleBusy, setBundleBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  // Real WebRTC DataChannel peer-to-peer sync state
  const [roomCode, setRoomCode] = useState('');
  const [roomToken, setRoomToken] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [rtcStatus, setRtcStatus] = useState<RtcStatus>('idle');
  const [rtcLog, setRtcLog] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const lastPollTsRef = useRef<number>(0);
  const rxBufferRef = useRef<string[]>([]);

  const cleanupRtc = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    try {
      dcRef.current?.close();
    } catch {
      // ignore
    }
    dcRef.current = null;
    try {
      pcRef.current?.close();
    } catch {
      // ignore
    }
    pcRef.current = null;
    rxBufferRef.current = [];
  };

  useEffect(() => {
    if (!isOpen) {
      cleanupRtc();
      return;
    }
    setBundleMsg(null);
    setRtcLog('');
    computeVaultStateDigest(vaultSnapshot || { v: '2.0.0' })
      .then((hash) => setStateDigest(hash))
      .catch(() => setStateDigest('unavailable'));
    return () => {
      cleanupRtc();
    };
  }, [isOpen, vaultSnapshot]);

  if (!isOpen) return null;

  const wireDataChannel = (channel: RTCDataChannel) => {
    dcRef.current = channel;
    channel.onopen = () => {
      setRtcStatus('connected');
      setRtcLog('Direct encrypted WebRTC DataChannel open. Ready to push/receive .omnivault.');
    };
    channel.onclose = () => {
      setRtcStatus('idle');
      setRtcLog('Peer DataChannel closed.');
    };
    channel.onerror = () => {
      setRtcStatus('error');
      setRtcLog('WebRTC DataChannel error.');
    };
    channel.onmessage = async (event) => {
      try {
        const text = String(event.data || '');
        if (text === '__OMNI_START__') {
          rxBufferRef.current = [];
          setRtcStatus('transferring');
          setRtcLog('Receiving encrypted .omnivault stream over WebRTC...');
          return;
        }
        if (text === '__OMNI_END__') {
          const fullJson = rxBufferRef.current.join('');
          rxBufferRef.current = [];
          if (bundlePassphrase.length < 6) {
            setRtcStatus('connected');
            setBundleMsg({ ok: false, text: 'Received P2P vault bundle! Enter the shared passphrase (min 6 chars) and ask peer to resend.' });
            return;
          }
          const envelope = JSON.parse(fullJson) as EncryptedVaultEnvelope;
          const decoded = await importEncryptedSyncBundle(envelope, bundlePassphrase);
          if (onImportSnapshot) {
            await onImportSnapshot(decoded);
          }
          setRtcStatus('connected');
          setRtcLog('Encrypted .omnivault received, verified & merged into IndexedDB.');
          setBundleMsg({ ok: true, text: 'Direct P2P WebRTC vault sync completed.' });
          return;
        }
        rxBufferRef.current.push(text);
      } catch (err: unknown) {
        setRtcStatus('connected');
        setBundleMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to decrypt incoming P2P bundle.' });
      }
    };
  };

  const startSignalPolling = (code: string, role: 'host' | 'guest', token: string) => {
    lastPollTsRef.current = 0;
    if (pollTimerRef.current !== null) window.clearInterval(pollTimerRef.current);
    pollTimerRef.current = window.setInterval(async () => {
      const pc = pcRef.current;
      if (!pc) return;
      try {
        const res = await fetch(
          `/api/p2p/signal/poll?code=${encodeURIComponent(code)}&role=${role}&since=${lastPollTsRef.current}&token=${encodeURIComponent(token)}`
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          messages?: Array<{ type: 'offer' | 'answer' | 'ice'; payload: unknown; createdAt: number }>;
        };
        for (const msg of json.messages || []) {
          lastPollTsRef.current = Math.max(lastPollTsRef.current, msg.createdAt);
          if (msg.type === 'offer' && role === 'guest') {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.payload as RTCSessionDescriptionInit));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await apiFetch('/api/p2p/signal/post', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code, token, senderRole: 'guest', type: 'answer', payload: answer }),
            });
          } else if (msg.type === 'answer' && role === 'host') {
            if (!pc.currentRemoteDescription) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.payload as RTCSessionDescriptionInit));
            }
          } else if (msg.type === 'ice' && msg.payload) {
            await pc.addIceCandidate(new RTCIceCandidate(msg.payload as RTCIceCandidateInit)).catch(() => {});
          }
        }
      } catch {
        // transient network retry on next tick
      }
    }, 1200);
  };

  const handleCreatePairingRoom = async () => {
    cleanupRtc();
    setRtcStatus('creating');
    setRtcLog('Creating ephemeral signaling room...');
    setQrDataUrl(null);
    try {
      const res = await apiFetch('/api/p2p/signal/create', { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; code?: string; token?: string; error?: string };
      if (!res.ok || !data.ok || !data.code || !data.token) {
        throw new Error(data.error || 'Could not create signaling room.');
      }
      const code = data.code;
      const token = data.token;
      setRoomCode(code);
      setRoomToken(token);
      const inviteLink = `omnimail://p2p/${code}?token=${encodeURIComponent(token)}`;
      const qr = await QRCode.toDataURL(inviteLink, {
        width: 148,
        margin: 1,
        color: { dark: '#e2e8f0', light: '#0f172a' },
      });
      setQrDataUrl(qr);

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          void apiFetch('/api/p2p/signal/post', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, token, senderRole: 'host', type: 'ice', payload: e.candidate.toJSON() }),
          });
        }
      };

      const channel = pc.createDataChannel('omnimail-sync', { ordered: true });
      wireDataChannel(channel);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await apiFetch('/api/p2p/signal/post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, token, senderRole: 'host', type: 'offer', payload: offer }),
      });

      setRtcStatus('waiting_peer');
      setRtcLog(`Room ${code} active. Copy the signed invite link or QR to the second device.`);
      startSignalPolling(code, 'host', token);
    } catch (err: unknown) {
      setRtcStatus('error');
      setRtcLog(err instanceof Error ? err.message : 'Failed to start WebRTC host.');
    }
  };

  const handleJoinPairingRoom = async () => {
    const raw = joinCodeInput.trim();
    let code = '';
    let token = '';
    if (/^omnimail:\/\/p2p\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        code = decodeURIComponent(parsed.pathname.split('/').filter(Boolean)[0] || '').toUpperCase();
        token = parsed.searchParams.get('token') || '';
      } catch {
        code = '';
        token = '';
      }
    } else if (raw.includes(':')) {
      const [codePart, ...tokenParts] = raw.split(':');
      code = codePart.trim().toUpperCase();
      token = tokenParts.join(':').trim();
    }
    if (code.length < 4 || !token) {
      setRtcLog('Paste the full signed invite link (omnimail://p2p/CODE?token=...) or CODE:TOKEN from the host device.');
      return;
    }
    cleanupRtc();
    setRtcStatus('connecting');
    setRtcLog(`Connecting to peer room ${code}...`);
    try {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          void apiFetch('/api/p2p/signal/post', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, token, senderRole: 'guest', type: 'ice', payload: e.candidate.toJSON() }),
          });
        }
      };
      pc.ondatachannel = (event) => {
        wireDataChannel(event.channel);
      };
      setRoomCode(code);
      setRoomToken(token);
      startSignalPolling(code, 'guest', token);
    } catch (err: unknown) {
      setRtcStatus('error');
      setRtcLog(err instanceof Error ? err.message : 'Failed to join WebRTC room.');
    }
  };

  const handleSendVaultOverRtc = async () => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') {
      setRtcLog('DataChannel is not open yet.');
      return;
    }
    if (bundlePassphrase.length < 6) {
      setBundleMsg({ ok: false, text: 'Enter the shared sync passphrase (min 6 chars) before sending over WebRTC.' });
      return;
    }
    try {
      setRtcStatus('transferring');
      const envelope = await exportEncryptedSyncBundle(vaultSnapshot || {}, bundlePassphrase);
      const serialized = JSON.stringify(envelope);
      const chunkSize = 16000;
      dc.send('__OMNI_START__');
      for (let i = 0; i < serialized.length; i += chunkSize) {
        dc.send(serialized.slice(i, i + chunkSize));
      }
      dc.send('__OMNI_END__');
      setRtcStatus('connected');
      setRtcLog(`Sent encrypted bundle (${Math.ceil(serialized.length / 1024)} KB) directly over WebRTC.`);
    } catch (err: unknown) {
      setRtcStatus('connected');
      setBundleMsg({ ok: false, text: err instanceof Error ? err.message : 'WebRTC send failed.' });
    }
  };

  const handleExportEncryptedBundle = async () => {
    if (bundlePassphrase.length < 6) {
      setBundleMsg({ ok: false, text: 'Enter a sync passphrase (min 6 characters) to encrypt the .omnivault bundle.' });
      return;
    }
    setBundleBusy(true);
    setBundleMsg(null);
    try {
      const bundle = await exportEncryptedSyncBundle(vaultSnapshot || {}, bundlePassphrase);
      triggerTextDownload(
        `omnimail_sync_${new Date().toISOString().slice(0, 10)}.omnivault`,
        JSON.stringify(bundle, null, 2),
        'application/json;charset=utf-8'
      );
      setBundleMsg({ ok: true, text: 'Exported AES-GCM-256 encrypted .omnivault sync bundle.' });
    } catch (err: unknown) {
      setBundleMsg({ ok: false, text: err instanceof Error ? err.message : 'Export failed.' });
    } finally {
      setBundleBusy(false);
    }
  };

  const handleImportEncryptedBundle = async (file: File) => {
    if (bundlePassphrase.length < 6) {
      setBundleMsg({ ok: false, text: 'Enter the bundle passphrase before selecting a .omnivault file to import.' });
      return;
    }
    setBundleBusy(true);
    setBundleMsg(null);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as EncryptedVaultEnvelope;
      const decoded = await importEncryptedSyncBundle(parsed, bundlePassphrase);
      if (onImportSnapshot) {
        await onImportSnapshot(decoded);
      }
      setBundleMsg({ ok: true, text: `Decrypted & merged ${file.name} into local IndexedDB vault.` });
    } catch (err: unknown) {
      setBundleMsg({ ok: false, text: err instanceof Error ? err.message : 'Invalid passphrase or corrupted .omnivault file.' });
    } finally {
      setBundleBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-sm text-slate-100">
              P2P WebRTC &amp; Encrypted Vault Sync (.omnivault)
            </span>
          </div>

          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100" aria-label="Close P2P Sync">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          <p className="text-slate-400">
            Zero-cloud encrypted synchronization via direct <strong className="text-slate-200">WebRTC DataChannel</strong> or portable AES-GCM-256 <code className="text-indigo-300">.omnivault</code> bundles. Signaling rooms live in ephemeral memory only and expire after 10 minutes.
          </p>

          {/* Local Vault Digest */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Local Vault Cryptographic State</span>
              <span className="font-mono text-[10px] text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-700/50">
                AES-GCM-256
              </span>
            </div>
            <div className="font-mono text-[11px] text-slate-400 bg-slate-900 p-2 rounded break-all">
              SHA-256 State Digest: {stateDigest}
            </div>
          </div>

          {/* Shared Passphrase */}
          <div className="p-4 rounded-xl bg-slate-950 border border-indigo-500/30 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-indigo-200">
              <Lock className="w-4 h-4 text-indigo-400" />
              <span>Shared Encryption Passphrase (required for .omnivault &amp; WebRTC)</span>
            </div>
            <input
              type="password"
              value={bundlePassphrase}
              onChange={(e) => setBundlePassphrase(e.target.value)}
              placeholder="Sync bundle passphrase (min 6 chars)"
              className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-indigo-500"
            />
            <input
              ref={importRef}
              type="file"
              accept=".omnivault,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportEncryptedBundle(file);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={bundleBusy}
                onClick={() => void handleExportEncryptedBundle()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .omnivault</span>
              </button>
              <button
                type="button"
                disabled={bundleBusy}
                onClick={() => importRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import .omnivault</span>
              </button>
            </div>
            {bundleMsg && (
              <div
                className={`p-2 rounded border text-[11px] flex items-center gap-1.5 ${
                  bundleMsg.ok
                    ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-200'
                    : 'bg-red-950/40 border-red-700/50 text-red-200'
                }`}
              >
                {bundleMsg.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                <span>{bundleMsg.text}</span>
              </div>
            )}
          </div>

          {/* Real WebRTC Direct Peer-to-Peer Pairing */}
          <div className="p-4 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <Wifi className="w-4 h-4" />
                <span>Direct WebRTC Peer-to-Peer Pairing</span>
              </div>
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                {rtcStatus.replace('_', ' ')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void handleCreatePairingRoom()}
                  disabled={rtcStatus === 'creating' || rtcStatus === 'connecting'}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${rtcStatus === 'creating' ? 'animate-spin' : ''}`} />
                  <span>Host Pairing Room</span>
                </button>
                {roomCode && (
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex flex-col items-center gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-bold tracking-widest text-emerald-300">{roomCode}</span>
                      <button
                        type="button"
                        aria-label="Copy signed invite link"
                        title="Copy signed invite link"
                        onClick={() => {
                          const link = roomToken
                            ? `omnimail://p2p/${roomCode}?token=${encodeURIComponent(roomToken)}`
                            : roomCode;
                          void navigator.clipboard.writeText(link);
                          setCopiedCode(true);
                          setTimeout(() => setCopiedCode(false), 1800);
                        }}
                        className="p-1 text-slate-400 hover:text-white"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 break-all text-center">
                      omnimail://p2p/{roomCode}?token=…
                    </div>
                    {qrDataUrl && <img src={qrDataUrl} alt={`QR signed invite link for room ${roomCode}`} className="w-32 h-32 rounded border border-slate-700" />}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.slice(0, 512))}
                    placeholder="Invite link or CODE:TOKEN"
                    aria-label="Signed pairing invite link or code and token"
                    className="flex-1 bg-slate-900 border border-slate-700 rounded px-2.5 py-2 font-mono text-xs text-slate-100 outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handleJoinPairingRoom()}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-semibold"
                  >
                    Join
                  </button>
                </div>

                <button
                  type="button"
                  disabled={rtcStatus !== 'connected'}
                  onClick={() => void handleSendVaultOverRtc()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Push Encrypted Vault Now</span>
                </button>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Once connected, push transmits your AES-GCM-256 encrypted bundle directly browser-to-browser without storing mail on any server.
                </p>
              </div>
            </div>

            {rtcLog && (
              <div className="p-2 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-300">
                {rtcLog}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
