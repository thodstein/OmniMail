import React, { useEffect, useState } from 'react';
import { Mail, ShieldCheck, KeyRound, Sparkles, HardDriveDownload, X, ArrowLeft, ExternalLink } from 'lucide-react';

export type OnboardingProvider = 'yandex' | 'mailru' | 'gmail' | 'imap';

interface OnboardingModalProps {
  open: boolean;
  onConnect: (provider: OnboardingProvider) => void;
  onDemo: () => void;
  onBlank: () => void;
}

interface ProviderCard {
  id: OnboardingProvider;
  title: string;
  subtitle: string;
  host: string;
  accent: string;
  badge?: string;
}

const PROVIDERS: ProviderCard[] = [
  {
    id: 'yandex',
    title: 'Яндекс Почта',
    subtitle: 'imap.yandex.ru · smtp.yandex.ru',
    host: 'Пароль приложения',
    accent: 'from-yellow-500/20 to-red-500/10 border-yellow-500/30 hover:border-yellow-400/70',
    badge: 'RU',
  },
  {
    id: 'mailru',
    title: 'Mail.ru',
    subtitle: 'imap.mail.ru · smtp.mail.ru',
    host: 'Пароль приложения',
    accent: 'from-blue-500/20 to-sky-500/10 border-blue-500/30 hover:border-blue-400/70',
    badge: 'RU',
  },
  {
    id: 'gmail',
    title: 'Gmail',
    subtitle: 'Google OAuth2 или пароль приложения',
    host: 'OAuth / App Password',
    accent: 'from-red-500/20 to-amber-500/10 border-red-500/30 hover:border-red-400/70',
  },
  {
    id: 'imap',
    title: 'Другой IMAP / SMTP',
    subtitle: 'Fastmail, iCloud, корпоративная почта…',
    host: 'Любой RFC 3501 сервер',
    accent: 'from-indigo-500/20 to-violet-500/10 border-indigo-500/30 hover:border-indigo-400/70',
  },
];

const PASSWORD_GUIDE: Record<OnboardingProvider, { title: string; steps: string[]; link?: string }> = {
  yandex: {
    title: 'Пароль приложения Яндекс Почты',
    steps: [
      'Откройте id.yandex.ru → «Безопасность» → «Пароли приложений».',
      'Создайте пароль для «Почты» (IMAP/SMTP) и скопируйте его.',
      'В настройках Яндекс Почты включите доступ по IMAP: Почта → Все настройки → IMAP.',
    ],
    link: 'https://id.yandex.ru/security/app-passwords',
  },
  mailru: {
    title: 'Пароль приложения Mail.ru',
    steps: [
      'Откройте account.mail.ru → «Безопасность» → «Пароли для внешних приложений».',
      'Создайте пароль для почтового клиента и скопируйте его.',
      'Проверьте, что в настройках почты включён IMAP.',
    ],
    link: 'https://account.mail.ru/user/2-step-auth/passwords',
  },
  gmail: {
    title: 'Gmail: OAuth или пароль приложения',
    steps: [
      'Нажмите «Войти через Google» на следующем шаге — доступ выдаётся без хранения пароля.',
      'Либо включите 2FA в Google Аккаунте и создайте пароль приложения для «Почты».',
      'В Gmail включите IMAP: Настройки → Пересылка и POP/IMAP.',
    ],
    link: 'https://myaccount.google.com/apppasswords',
  },
  imap: {
    title: 'Данные IMAP/SMTP вашего провайдера',
    steps: [
      'Уточните у провайдера адреса IMAP/SMTP и порты (обычно 993/465 или 587).',
      'Если включена двухфакторная аутентификация, создайте пароль приложения.',
      'Пароль сохраняется только в зашифрованном локальном хранилище.',
    ],
  },
};

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ open, onConnect, onDemo, onBlank }) => {
  const [selectedProvider, setSelectedProvider] = useState<OnboardingProvider | null>(null);
  useEffect(() => {
    if (!open) setSelectedProvider(null);
  }, [open]);
  if (!open) return null;

  if (selectedProvider) {
    const guide = PASSWORD_GUIDE[selectedProvider];
    const selectedCard = PROVIDERS.find((p) => p.id === selectedProvider);
    return (
      <div
        className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Пароль приложения"
      >
        <div className="relative w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-700/80 bg-gradient-to-b from-slate-900 to-slate-950 shadow-2xl">
          <button
            type="button"
            onClick={onBlank}
            aria-label="Закрыть"
            className="absolute right-3 top-3 z-10 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="p-6 sm:p-8 space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 border border-indigo-500/40">
                <KeyRound className="h-5 w-5 text-indigo-300" />
              </div>
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Шаг 2 из 3</div>
                <h2 className="text-lg font-bold text-white">{guide.title}</h2>
                {selectedCard && <p className="text-xs text-slate-400">{selectedCard.title} · {selectedCard.subtitle}</p>}
              </div>
            </div>
            <ol className="space-y-2.5">
              {guide.steps.map((step, index) => (
                <li key={index} className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-[12.5px] leading-relaxed text-slate-200">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <div className="rounded-xl border border-emerald-700/40 bg-emerald-950/30 p-3 text-[11.5px] text-emerald-200">
              Шаг 3: после входа OmniMail сразу начнёт синхронизацию папок и покажет прогресс загрузки писем.
            </div>
            {guide.link && (
              <a
                href={guide.link}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Открыть страницу паролей приложений
              </a>
            )}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setSelectedProvider(null)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-2.5 text-sm font-semibold text-slate-100 hover:bg-slate-800"
              >
                <ArrowLeft className="h-4 w-4" />
                Назад
              </button>
              <button
                type="button"
                onClick={() => onConnect(selectedProvider)}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-900/40"
              >
                <ShieldCheck className="h-4 w-4" />
                Подключить почту
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Подключение почты"
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-700/80 bg-gradient-to-b from-slate-900 to-slate-950 shadow-2xl">
        <button
          type="button"
          onClick={onBlank}
          aria-label="Закрыть"
          className="absolute right-3 top-3 z-10 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-900/50">
              <Mail className="h-6 w-6 text-white" />
            </div>
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Шаг 1 из 3</div>
              <h1 className="text-xl sm:text-2xl font-bold text-white">Добро пожаловать в OmniMail</h1>
              <p className="text-sm text-slate-400">Выберите почтовый сервис — подключение займёт меньше минуты.</p>
            </div>
          </div>

          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-3 text-[12px] leading-relaxed text-indigo-100">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
            <p>
              Письма подключаются напрямую к почтовому серверу по защищённому TLS. Пароли приложений хранятся только в
              памяти и зашифрованном локальном хранилище. Для Яндекса и Mail.ru нужен{' '}
              <strong>пароль приложения</strong>, а не основной пароль от аккаунта: создаётся в настройках безопасности
              почтового сервиса.
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedProvider(p.id)}
                className={`group text-left rounded-xl border bg-gradient-to-br p-4 transition-all duration-150 ${p.accent}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[15px] font-semibold text-white">{p.title}</span>
                  {p.badge && (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-slate-200">
                      {p.badge}
                    </span>
                  )}
                </div>
                <div className="mt-1 font-mono text-[10.5px] text-slate-400">{p.subtitle}</div>
                <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300 group-hover:text-white">
                  <KeyRound className="h-3.5 w-3.5" />
                  {p.host}
                  <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={onDemo}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-2.5 text-sm font-semibold text-slate-100 hover:bg-slate-800"
            >
              <Sparkles className="h-4 w-4 text-amber-300" />
              Посмотреть демо-интерфейс
            </button>
            <button
              type="button"
              onClick={onBlank}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-800 bg-transparent px-4 py-2.5 text-sm font-medium text-slate-400 hover:bg-slate-900 hover:text-slate-200"
            >
              <HardDriveDownload className="h-4 w-4" />
              Пустой ящик — настрою позже
            </button>
          </div>

          <p className="mt-4 text-center text-[10.5px] leading-relaxed text-slate-500">
            Демо-режим показывает возможности интерфейса на вымышленных письмах. Реальная почта появится только после
            подключения аккаунта.
          </p>
        </div>
      </div>
    </div>
  );
};
