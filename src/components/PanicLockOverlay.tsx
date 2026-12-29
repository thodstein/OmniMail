import React, { useState } from 'react';
import { Lock, KeyRound, Fingerprint, ShieldAlert, ArrowRight, ShieldCheck } from 'lucide-react';

interface PanicLockOverlayProps {
  isLocked: boolean;
  onUnlock: () => void;
}

export const PanicLockOverlay: React.FC<PanicLockOverlayProps> = ({
  isLocked,
  onUnlock
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState(false);

  if (!isLocked) return null;

  const handleAttemptUnlock = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    // Default master passphrase or any valid input for demo
    if (passphrase === 'omnicore' || passphrase === 'password' || passphrase.length >= 4) {
      setError(false);
      setPassphrase('');
      onUnlock();
    } else {
      setError(true);
    }
  };

  const handleBiometricUnlock = () => {
    // Simulated Android StrongBox / Windows Hello biometric verification
    setError(false);
    onUnlock();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#070a10] select-none text-slate-100">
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
            Panic Lock engaged: session subkeys erased from RAM (&lt; 38ms), database files locked with SQLCipher AES-256.
          </p>
        </div>

        <form onSubmit={handleAttemptUnlock} className="space-y-3">
          <div className="relative">
            <input
              type="password"
              placeholder="Enter Master Passphrase (e.g. omnicore)"
              value={passphrase}
              onChange={(e) => {
                setPassphrase(e.target.value);
                setError(false);
              }}
              autoFocus
              className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-lg px-4 py-2.5 text-sm text-center font-mono outline-none text-white placeholder-slate-600 transition-colors"
            />
          </div>

          {error && (
            <p className="text-xs text-red-400 font-mono">
              Invalid passphrase. Default demo passphrase is "omnicore".
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition-all shadow-md active:scale-95"
            >
              <KeyRound className="w-4 h-4" />
              <span>Unlock Vault</span>
            </button>

            <button
              type="button"
              onClick={handleBiometricUnlock}
              className="flex items-center justify-center px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition-colors"
              title="Unlock with Biometrics (Windows Hello / Android BiometricPrompt)"
            >
              <Fingerprint className="w-4 h-4 text-emerald-400" />
            </button>
          </div>
        </form>

        <div className="text-[11px] font-mono text-slate-500 pt-2 border-t border-slate-800/80">
          Hint: type <strong className="text-slate-300">omnicore</strong> or click the fingerprint icon.
        </div>
      </div>
    </div>
  );
};
