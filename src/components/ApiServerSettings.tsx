import React, { useState } from 'react';
import { Server, CheckCircle2, XCircle, Loader2, Smartphone } from 'lucide-react';
import { apiFetch, getApiBase, getApiToken, setApiBase, setApiToken } from '../services/apiClient';

/**
 * Connection to a remote/self-hosted OmniMail Node server.
 * Required on Android (the WebView has no Node runtime); optional on
 * desktop/web where the API is same-origin.
 */
export const ApiServerSettings: React.FC = () => {
  const [base, setBase] = useState<string>(getApiBase());
  const [token, setToken] = useState<string>(getApiToken());
  const [state, setState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [message, setMessage] = useState<string>('');

  const save = (): void => {
    setApiBase(base);
    setApiToken(token);
    setMessage('Сохранено на этом устройстве.');
  };

  const test = async (): Promise<void> => {
    setApiBase(base);
    setApiToken(token);
    setState('testing');
    setMessage('');
    try {
      const res = await apiFetch('/api/ai/status');
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { appVersion?: string };
        setState('ok');
        setMessage(`Соединение активно${data.appVersion ? ` · сервер v${data.appVersion}` : ''}.`);
      } else if (res.status === 401) {
        setState('fail');
        setMessage('Сервер требует токен: проверьте OMNIMAIL_API_TOKEN.');
      } else {
        setState('fail');
        setMessage(`Сервер ответил ${res.status}.`);
      }
    } catch (err) {
      setState('fail');
      setMessage(err instanceof Error ? err.message : 'Сервер недоступен.');
    }
  };

  return (
    <div
      data-no-translate="false"
      className="rounded-xl border border-slate-700/80 bg-slate-950/70 p-3.5"
    >
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
          <Smartphone className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-slate-100">API-сервер для Android и удалённого доступа</h4>
          <p className="text-[10.5px] leading-snug text-slate-400">
            На телефоне OmniMail подключается к настольному или self-hosted серверу с почтовым движком (IMAP/SMTP,
            календари, ИИ). На ПК оставьте пустым — используется встроенный сервер.
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-[10.5px] text-slate-400">Адрес сервера</span>
          <input
            value={base}
            onChange={(e) => setBase(e.target.value)}
            placeholder="https://omnimail.example.com:3100"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[11.5px] text-slate-100 outline-none focus:border-emerald-500"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10.5px] text-slate-400">API-токен (если задан на сервере)</span>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="OMNIMAIL_API_TOKEN"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[11.5px] text-slate-100 outline-none focus:border-emerald-500"
          />
        </label>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={test}
          disabled={state === 'testing'}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
        >
          {state === 'testing' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Server className="h-3.5 w-3.5" />}
          Проверить соединение
        </button>
        <button
          type="button"
          onClick={save}
          className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11.5px] font-semibold text-slate-200 hover:bg-slate-700"
        >
          Сохранить
        </button>
        {state === 'ok' && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" /> {message}
          </span>
        )}
        {state === 'fail' && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-400">
            <XCircle className="h-3.5 w-3.5" /> {message}
          </span>
        )}
        {state === 'idle' && message && <span className="text-[11px] text-slate-400">{message}</span>}
      </div>
    </div>
  );
};
