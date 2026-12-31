import type { ImapSmtpConnectionConfig } from '../types/mail';

export interface MailProviderPreset {
  /** Stable id used by quick-setup deep links. */
  id: string;
  label: string;
  /** Short RU hint about credentials. */
  hint: string;
  /** Link to the provider's app-password / IMAP help page. */
  helpUrl?: string;
  config: Pick<
    ImapSmtpConnectionConfig,
    'imapHost' | 'imapPort' | 'imapTls' | 'smtpHost' | 'smtpPort' | 'smtpSecure'
  >;
}

/**
 * Built-in provider endpoints (SSL/TLS ports). For port 587 `smtpSecure` is
 * false — Nodemailer upgrades via STARTTLS automatically.
 */
export const MAIL_PROVIDER_PRESETS: MailProviderPreset[] = [
  {
    id: 'yandex',
    label: 'Яндекс Почта',
    hint: 'Пароль приложения + включённый IMAP в настройках Яндекса.',
    helpUrl: 'https://yandex.ru/support/mail/mail-clients/others.html',
    config: { imapHost: 'imap.yandex.ru', imapPort: 993, imapTls: true, smtpHost: 'smtp.yandex.ru', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'mailru',
    label: 'Mail.ru',
    hint: 'Пароль для внешнего приложения в настройках безопасности Mail.ru.',
    helpUrl: 'https://help.mail.ru/mail-help/mailer/popsmtp',
    config: { imapHost: 'imap.mail.ru', imapPort: 993, imapTls: true, smtpHost: 'smtp.mail.ru', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'gmail',
    label: 'Gmail (IMAP)',
    hint: 'Пароль приложения Google (2FA) или OAuth-вкладка выше.',
    helpUrl: 'https://support.google.com/mail/answer/185833',
    config: { imapHost: 'imap.gmail.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'rambler',
    label: 'Rambler',
    hint: 'Включите IMAP и создайте пароль приложения в настройках Rambler.',
    config: { imapHost: 'imap.rambler.ru', imapPort: 993, imapTls: true, smtpHost: 'smtp.rambler.ru', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'outlook',
    label: 'Outlook / Microsoft 365',
    hint: 'Для личных outlook.com и корпоративных Microsoft 365; порт 587 STARTTLS.',
    helpUrl: 'https://support.microsoft.com/ru-ru/office/параметры-pop-imap-и-smtp-для-outlook-com',
    config: { imapHost: 'outlook.office365.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false },
  },
  {
    id: 'icloud',
    label: 'iCloud',
    hint: 'Пароль приложения Apple (app-specific password), не пароль Apple ID.',
    helpUrl: 'https://support.apple.com/ru-ru/102654',
    config: { imapHost: 'imap.mail.me.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.mail.me.com', smtpPort: 587, smtpSecure: false },
  },
  {
    id: 'yahoo',
    label: 'Yahoo Mail',
    hint: 'Пароль приложения Yahoo для почтовых клиентов.',
    config: { imapHost: 'imap.mail.yahoo.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'aol',
    label: 'AOL Mail',
    hint: 'Пароль приложения AOL.',
    config: { imapHost: 'imap.aol.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.aol.com', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'fastmail',
    label: 'Fastmail',
    hint: 'Пароль приложения Fastmail (App password).',
    config: { imapHost: 'imap.fastmail.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.fastmail.com', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'zoho',
    label: 'Zoho Mail',
    hint: 'Пароль приложения Zoho; для EU-доменов используйте imap.zoho.eu.',
    config: { imapHost: 'imap.zoho.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.zoho.com', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'gmx',
    label: 'GMX',
    hint: 'Включите доступ по IMAP/SMTP в настройках GMX.',
    config: { imapHost: 'imap.gmx.com', imapPort: 993, imapTls: true, smtpHost: 'mail.gmx.com', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'webde',
    label: 'WEB.DE',
    hint: 'Немецкий провайдер; включите IMAP в настройках WEB.DE.',
    config: { imapHost: 'imap.web.de', imapPort: 993, imapTls: true, smtpHost: 'smtp.web.de', smtpPort: 465, smtpSecure: true },
  },
  {
    id: 'qq',
    label: 'QQ Mail',
    hint: 'Используйте код авторизации (授权码) QQ Mail вместо пароля.',
    config: { imapHost: 'imap.qq.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.qq.com', smtpPort: 465, smtpSecure: true },
  },
  {
    id: '163',
    label: 'NetEase 163',
    hint: 'Используйте код клиента (客户端授权码) 163 Mail.',
    config: { imapHost: 'imap.163.com', imapPort: 993, imapTls: true, smtpHost: 'smtp.163.com', smtpPort: 465, smtpSecure: true },
  },
];

export function findProviderPreset(idOrLabel?: string | null): MailProviderPreset | undefined {
  if (!idOrLabel) return undefined;
  const key = idOrLabel.toLowerCase();
  return MAIL_PROVIDER_PRESETS.find((p) => p.id === key || p.label.toLowerCase() === key);
}
