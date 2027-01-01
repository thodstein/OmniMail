import React, { useState } from 'react';
import { 
  X, 
  ShieldCheck, 
  Key, 
  Network, 
  Lock, 
  Plus, 
  Copy, 
  Check, 
  Download,
  Trash2,
  Upload,
  Loader2,
  Fingerprint,
} from 'lucide-react';
import { PgpKey, Account, ProxyRouting } from '../types/mail';
import { buildPgpKeyringAsc } from '../logic/headerForensics';
import { triggerTextDownload } from '../logic/emlExporter';
import { generateSovereignKeypair, inspectArmoredPublicKey } from '../logic/openpgpCrypto';
import {
  clearRegisteredPasskey,
  getRegisteredPasskey,
  isWebAuthnAvailable,
  registerBiometricPasskey,
  StoredPasskeyMeta,
} from '../logic/webauthnLock';

interface SecurityKeyringModalProps {
  isOpen: boolean;
  onClose: () => void;
  pgpKeys: PgpKey[];
  onAddKey: (key: PgpKey) => void;
  onDeleteKey?: (keyId: string) => void;
  accounts: Account[];
  onUpdateAccountProxy: (accountId: string, proxyType: ProxyRouting, address?: string) => void;
  onTriggerPanicLock: () => void;
}

export const SecurityKeyringModal: React.FC<SecurityKeyringModalProps> = ({
  isOpen,
  onClose,
  pgpKeys,
  onAddKey,
  onDeleteKey,
  accounts,
  onUpdateAccountProxy,
  onTriggerPanicLock
}) => {
  const [activeTab, setActiveTab] = useState<'keys' | 'proxies' | 'panic'>('keys');
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyEmail, setNewKeyEmail] = useState('');
  const [newKeyPassphrase, setNewKeyPassphrase] = useState('');
  const [newKeyType, setNewKeyType] = useState<'Ed25519' | 'RSA-4096'>('Ed25519');
  const [generatingKey, setGeneratingKey] = useState(false);
  const [keyNotice, setKeyNotice] = useState<string | null>(null);
  const [passkeyMeta, setPasskeyMeta] = useState<StoredPasskeyMeta | null>(() => getRegisteredPasskey());
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyNotice, setPasskeyNotice] = useState<string | null>(null);
  const importKeyRef = React.useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleCopyKey = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKeyId(id);
    setTimeout(() => setCopiedKeyId(null), 2000);
  };

  const handleGenerateKey = async () => {
    if (!newKeyName.trim() || !newKeyEmail.trim()) {
      setKeyNotice('Please provide a name and email for the new keypair.');
      return;
    }

    setGeneratingKey(true);
    setKeyNotice(null);
    try {
      const generated = await generateSovereignKeypair({
        name: newKeyName.trim(),
        email: newKeyEmail.trim(),
        algorithm: newKeyType,
        passphrase: newKeyPassphrase || undefined,
      });

      const newKey: PgpKey = {
        id: `key_${Date.now()}`,
        name: newKeyName.trim(),
        email: newKeyEmail.trim(),
        fingerprint: generated.fingerprint,
        type: newKeyType,
        created: new Date().toISOString().split('T')[0],
        isDefault: pgpKeys.length === 0,
        publicKeyArmored: generated.publicKeyArmored,
        privateKeyArmored: generated.privateKeyArmored,
        hasPrivateKey: true,
      };

      onAddKey(newKey);
      setNewKeyName('');
      setNewKeyEmail('');
      setNewKeyPassphrase('');
      setKeyNotice(`Generated cryptographic ${newKeyType} OpenPGP keypair (RFC 4880/9580).`);
    } catch (err: unknown) {
      setKeyNotice(err instanceof Error ? err.message : 'OpenPGP key generation failed.');
    } finally {
      setGeneratingKey(false);
    }
  };

  const handleImportAscFile = async (file: File) => {
    try {
      const raw = await file.text();
      const info = await inspectArmoredPublicKey(raw);
      const primaryUid = info.userIds[0] || '';
      const imported: PgpKey = {
        id: `key_imp_${Date.now()}`,
        name: primaryUid.split('<')[0].trim() || file.name,
        email: primaryUid.match(/<([^>]+)>/)?.[1] || 'imported@pgp.key',
        fingerprint: info.fingerprint,
        type: /rsa/i.test(raw) || raw.length > 2600 ? 'RSA-4096' : 'Ed25519',
        created: new Date().toISOString().split('T')[0],
        isDefault: false,
        publicKeyArmored: raw.trim(),
        hasPrivateKey: false,
      };
      onAddKey(imported);
      setKeyNotice(`Imported public OpenPGP key for ${imported.email}.`);
    } catch (err: unknown) {
      setKeyNotice(err instanceof Error ? err.message : 'Invalid .asc OpenPGP public key.');
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-400" />
            <span className="font-semibold text-sm text-slate-100">
              Security, Cryptography & Proxy Configuration
            </span>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="flex border-b border-slate-800 bg-slate-950/60 px-4 gap-4 text-xs font-medium">
          <button
            onClick={() => setActiveTab('keys')}
            className={`py-2.5 border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'keys'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Key className="w-3.5 h-3.5" />
            <span>OpenPGP Keyring</span>
          </button>
          <button
            onClick={() => setActiveTab('proxies')}
            className={`py-2.5 border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'proxies'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>Per-Account Proxy Router</span>
          </button>
          <button
            onClick={() => setActiveTab('panic')}
            className={`py-2.5 border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'panic'
                ? 'border-red-500 text-red-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Panic Lock & Zeroize</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs select-text">
          {/* Tab 1: PGP Keyring */}
          {activeTab === 'keys' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="font-semibold text-slate-100">Configured PGP & S/MIME Keys</h3>
                  <p className="text-slate-400 text-[11px]">
                    Real client-side cryptography powered by <code className="text-indigo-300">openpgp.js v6</code> &amp; Autocrypt specs.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={importKeyRef}
                    type="file"
                    accept=".asc,.pgp,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImportAscFile(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    onClick={() => importKeyRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import .asc</span>
                  </button>
                  <button
                    onClick={() => {
                      const asc = buildPgpKeyringAsc(pgpKeys);
                      triggerTextDownload('omnimail_public_keyring.asc', asc, 'application/pgp-keys;charset=utf-8');
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium"
                    title="Download ASCII-armored OpenPGP public keyring backup"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export .asc</span>
                  </button>
                </div>
              </div>

              {/* Key List */}
              <div className="space-y-2">
                {pgpKeys.map((k) => (
                  <div key={k.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-100">{k.name}</span>
                        <span className="text-slate-500 font-mono text-[11px]">&lt;{k.email}&gt;</span>
                        {k.isDefault && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/50">
                            DEFAULT
                          </span>
                        )}
                        {k.hasPrivateKey && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                            PRIVATE+PUBLIC
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                        {k.type}
                      </span>
                    </div>

                    <div className="font-mono text-[11px] text-slate-400 break-all bg-slate-900/60 p-1.5 rounded">
                      Fingerprint: {k.fingerprint}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        onClick={() => handleCopyKey(k.id, k.publicKeyArmored)}
                        className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition-colors"
                      >
                        {copiedKeyId === k.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKeyId === k.id ? 'Copied' : 'Copy Armored Key'}</span>
                      </button>
                      {!k.isDefault && onDeleteKey && (
                        <button
                          onClick={() => onDeleteKey(k.id)}
                          className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-red-950/40"
                          title="Delete keypair"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Generate Key Form */}
              <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2 pt-3">
                <span className="font-semibold text-slate-200 block">Generate Real Sovereign OpenPGP Keypair</span>
                {keyNotice && (
                  <div className="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-700/40 rounded px-2.5 py-1">
                    {keyNotice}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Key Name (e.g. Alex Primary)"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 outline-none"
                  />
                  <input
                    type="email"
                    placeholder="Email Address"
                    value={newKeyEmail}
                    onChange={(e) => setNewKeyEmail(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 outline-none"
                  />
                  <input
                    type="password"
                    placeholder="Key passphrase (optional)"
                    value={newKeyPassphrase}
                    onChange={(e) => setNewKeyPassphrase(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 outline-none font-mono"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Curve / Algorithm:</span>
                    <select
                      value={newKeyType}
                      onChange={(e) => setNewKeyType(e.target.value as 'Ed25519' | 'RSA-4096')}
                      className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200 outline-none"
                    >
                      <option value="Ed25519">ECC Curve25519 (Modern, Fast)</option>
                      <option value="RSA-4096">RSA-4096 (Legacy Enterprise)</option>
                    </select>
                  </div>

                  <button
                    onClick={handleGenerateKey}
                    disabled={generatingKey}
                    className="flex items-center gap-1 px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium shadow transition-all active:scale-95"
                  >
                    {generatingKey ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{generatingKey ? 'Generating...' : 'Generate Keypair'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Per-Account Proxy Router */}
          {activeTab === 'proxies' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-slate-100">Domain & Per-Account Split-Tunnel Router</h3>
                <p className="text-slate-400 text-[11px]">
                  Route external AI & Google services through sing-box or SOCKS5 without slowing down direct local Russian mailboxes (Яндекс, Mail.ru).
                </p>
              </div>

              <div className="space-y-3">
                {accounts.map((acc) => (
                  <div key={acc.id} className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: acc.color }} />
                        <span className="font-semibold text-slate-200">{acc.name}</span>
                        <span className="text-[11px] font-mono text-slate-500">&lt;{acc.email}&gt;</span>
                      </div>

                      <select
                        value={acc.proxyType}
                        onChange={(e) => onUpdateAccountProxy(acc.id, e.target.value as ProxyRouting, acc.proxyAddress)}
                        className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 outline-none"
                      >
                        <option value="direct">Direct Connection (No Proxy)</option>
                        <option value="socks5">SOCKS5 Tunnel</option>
                        <option value="http">HTTP / HTTPS Proxy</option>
                        <option value="sing-box">Local sing-box Gateway</option>
                      </select>
                    </div>

                    {acc.proxyType !== 'direct' && (
                      <div className="pt-1">
                        <input
                          type="text"
                          defaultValue={acc.proxyAddress || '127.0.0.1:10808'}
                          onBlur={(e) => onUpdateAccountProxy(acc.id, acc.proxyType, e.target.value)}
                          placeholder="Proxy Host:Port (e.g. 127.0.0.1:9050)"
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1 font-mono text-xs text-slate-300 outline-none"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 3: Panic Lock */}
          {activeTab === 'panic' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-red-300">Panic Lock & Zeroize Mechanism</h3>
                <p className="text-slate-400 text-[11px]">
                  Emergency wipe protocol. In less than 50 milliseconds:
                </p>
                <ul className="list-disc pl-5 text-slate-400 text-[11px] space-y-1 mt-1">
                  <li>Flushes all session keys in RAM via Rust <code className="text-indigo-400 font-mono">zeroize::Zeroize</code>.</li>
                  <li>Closes all open SQLCipher file descriptors.</li>
                  <li>Locks the application screen requiring master passphrase or biometrics.</li>
                </ul>
              </div>

              {/* WebAuthn / Passkey Biometric Enrollment */}
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Fingerprint className="w-4 h-4 text-emerald-400" />
                    <span className="font-semibold text-slate-100">
                      WebAuthn / Passkey Biometric Lock (Windows Hello · Touch ID · Android)
                    </span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                    {passkeyMeta ? 'ENROLLED' : isWebAuthnAvailable() ? 'READY' : 'UNAVAILABLE'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Enroll a hardware-backed platform passkey via the browser WebAuthn API so unlocking from Panic Lock verifies your device biometrics. Only the public credential ID is saved.
                </p>
                {passkeyNotice && (
                  <div className="text-[11px] font-mono text-emerald-300 bg-emerald-950/30 border border-emerald-700/40 rounded px-2.5 py-1.5">
                    {passkeyNotice}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                  <div className="text-[11px] font-mono text-slate-500">
                    {passkeyMeta
                      ? `Registered ${new Date(passkeyMeta.registeredAt).toLocaleString()} · ID: ${passkeyMeta.credentialId.slice(0, 14)}...`
                      : 'No platform passkey enrolled yet.'}
                  </div>
                  <div className="flex items-center gap-2">
                    {passkeyMeta && (
                      <button
                        type="button"
                        onClick={() => {
                          clearRegisteredPasskey();
                          setPasskeyMeta(null);
                          setPasskeyNotice('Biometric passkey removed from this browser.');
                        }}
                        className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-medium"
                      >
                        Remove Passkey
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={passkeyBusy || !isWebAuthnAvailable()}
                      onClick={async () => {
                        setPasskeyBusy(true);
                        setPasskeyNotice(null);
                        try {
                          const res = await registerBiometricPasskey();
                          if (res.ok && res.meta) {
                            setPasskeyMeta(res.meta);
                            setPasskeyNotice('WebAuthn biometric passkey enrolled successfully.');
                          } else {
                            setPasskeyNotice(res.error || 'Biometric enrollment failed.');
                          }
                        } finally {
                          setPasskeyBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold"
                    >
                      <Fingerprint className="w-3.5 h-3.5" />
                      <span>{passkeyBusy ? 'Prompting Authenticator...' : passkeyMeta ? 'Re-Enroll Passkey' : 'Enroll Biometric Passkey'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-red-950/40 border border-red-700/60 flex items-center justify-between gap-4">
                <div>
                  <span className="font-semibold text-red-200 block">Trigger Panic Lock Now</span>
                  <span className="text-[11px] text-red-400">Instantly zeroize memory and lock database.</span>
                </div>

                <button
                  onClick={() => {
                    onClose();
                    onTriggerPanicLock();
                  }}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow-lg transition-all active:scale-95 shrink-0"
                >
                  LOCK VAULT NOW
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
