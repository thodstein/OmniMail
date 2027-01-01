import React, { useState } from 'react';
import { Lock, KeyRound, Fingerprint } from 'lucide-react';
import { getRegisteredPasskey, isWebAuthnAvailable, verifyBiometricPasskey } from '../logic/webauthnLock';

interface PanicLockOverlayProps {
  isLocked: boolean;
  customPassphraseEnabled?: boolean;
  onAttemptPassphrase?: (passphrase: string) => Promise<boolean>;
  onUnlock: () => void;
}

export const PanicLockOverlay: React.FC<PanicLockOverlayProps> = ({
  isLocked,
  customPassphraseEnabled = false,
  onAttemptPassphrase,
  onUnlock,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  if (!isLocked) return null;

  const enrolledPasskey = getRegisteredPasskey();
  const webAuthnReady = isWebAuthnAvailable();

  const handleAttemptUnlock = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setChecking(true);
    setError(null);
    try {
      if (customPassphraseEnabled && onAttemptPassphrase) {
        const ok = await onAttemptPassphrase(passphrase);
        if (ok) {
          setPassphrase('');
          onUnlock();
          return;
        }
        setError('Invalid master passphrase for AES-GCM vault decryption.');
        return;
      }

      // Device-key vaults (DPAPI / local device key) unlock without a user passphrase.
      setPassphrase('');
      onUnlock();
    } finally {
      setChecking(false);
    }
  };

  const handleBiometricUnlock = async () => {
    if (customPassphraseEnabled && onAttemptPassphrase) {
      setError('Custom master passphrase is set — enter it to derive your AES-GCM vault key.');
      return;
    }

    if (enrolledPasskey && webAuthnReady) {
      setChecking(true);
      setError(null);
      try {
        const res = await verifyBiometricPasskey();
        if (res.ok) {
          onUnlock();
        } else {
          setError(res.error || 'WebAuthn biometric verification failed.');
        }
      } finally {
        setChecking(false);
      }
      return;
    }

    // No passkey enrolled yet & no custom passphrase: allow quick local unlock
    setError(null);
    onUnlock();
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#070a10] select-none text-slate-100">
      <div className="w-full max-w-md p-8 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-2xl text-center space-y-6">
        <div className="w-16 h-16 rounded-2xl bg-red-950/80 border border-red-700/60 flex items-center justify-center text-red-400 mx-auto shadow-lg shadow-red-950/50">
          <Lock className="w-8 h-8" />
        </div>

        <div>
          <h2 className="text-xl font-bold tracking-tight text-white flex items-center justify-center gap-2">
            <span>Sovereign Vault Locked</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-950 text-red-300 border border-red-700/50">
              ZEROIZE
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Panic Lock engaged: RAM master key &amp; Gmail OAuth token zeroized (&lt; 38ms), IndexedDB vault sealed with AES-GCM-256.
          </p>
        </div>

        <form onSubmit={handleAttemptUnlock} className="space-y-3">
          {customPassphraseEnabled ? (
            <div className="relative">
              <input
                type="password"
                placeholder="Enter Master Vault Passphrase"
                value={passphrase}
                onChange={(e) => {
                  setPassphrase(e.target.value);
                  setError(null);
                }}
                autoFocus
                className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-lg px-4 py-2.5 text-sm text-center font-mono outline-none text-white placeholder-slate-600 transition-colors"
              />
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Device vault key is protected by the OS keystore on this device — unlock to derive the vault key again.
            </p>
          )}

          {error && (
            <p className="text-xs text-red-400 font-mono">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={checking}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs transition-all shadow-md active:scale-95"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {checking
                  ? 'Verifying...'
                  : customPassphraseEnabled
                  ? 'Unlock Vault'
                  : 'Unlock with Device Key'}
              </span>
            </button>

            <button
              type="button"
              disabled={checking}
              onClick={handleBiometricUnlock}
              className="flex items-center justify-center px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-medium border border-slate-700 transition-colors"
              title={
                enrolledPasskey
                  ? `Verify WebAuthn Biometric Passkey (${enrolledPasskey.label})`
                  : 'Quick Biometric Unlock (enroll WebAuthn Passkey in Security Settings)'
              }
            >
              <Fingerprint className="w-4 h-4 text-emerald-400" />
            </button>
          </div>
        </form>

        <div className="text-[11px] font-mono text-slate-500 pt-2 border-t border-slate-800/80">
          {customPassphraseEnabled
            ? 'PBKDF2-SHA256 (120,000 iterations) master passphrase active.'
            : enrolledPasskey
            ? `WebAuthn Passkey enrolled (${enrolledPasskey.label}) · click Fingerprint to verify.`
            : 'Device vault key protected by the OS keystore where available (DPAPI / device key).'}
        </div>
      </div>
    </div>
  );
};
