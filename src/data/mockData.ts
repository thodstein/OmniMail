import { Account, EmailMessage, Contact, ScreenerSender, PgpKey } from '../types/mail';

export const INITIAL_ACCOUNTS: Account[] = [
  {
    id: 'acc_gmail',
    name: 'Personal Gmail',
    email: 'alex.dev@gmail.com',
    provider: 'gmail',
    color: '#EF4444', // Red
    proxyType: 'direct',
    unreadCount: 3,
    quotaUsedMb: 8420,
    quotaTotalMb: 15360,
    e2eeKeyFingerprint: '4B8F 90A1 2C4D 88EE',
    isDefault: true
  },
  {
    id: 'acc_exchange',
    name: 'OmniCore Corp (EWS)',
    email: 'alex.lead@corp.internal',
    provider: 'exchange',
    color: '#0284C7', // Blue
    proxyType: 'sing-box',
    proxyAddress: '127.0.0.1:10808 (sing-box tun)',
    unreadCount: 1,
    quotaUsedMb: 14200,
    quotaTotalMb: 51200,
    e2eeKeyFingerprint: '9F12 33B0 E8A7 1102'
  },
  {
    id: 'acc_sovereign',
    name: 'Sovereign PGP (JMAP)',
    email: 'alex@omnicore.net',
    provider: 'jmap',
    color: '#10B981', // Emerald
    proxyType: 'socks5',
    proxyAddress: 'socks5://10.8.0.1:9050 (Tor/VPN)',
    unreadCount: 1,
    quotaUsedMb: 2150,
    quotaTotalMb: 20480,
    e2eeKeyFingerprint: '77AC 0981 12DE 5543'
  },
  {
    id: 'acc_archive',
    name: 'Local Vault (Maildir)',
    email: 'local.vault@localhost',
    provider: 'maildir',
    color: '#8B5CF6', // Purple
    proxyType: 'direct',
    unreadCount: 0,
    quotaUsedMb: 18400,
    quotaTotalMb: 102400,
    e2eeKeyFingerprint: 'E56B 4410 78FA 90B1'
  }
];

export const INITIAL_CONTACTS: Contact[] = [
  {
    id: 'cnt_elena',
    name: 'Елена Ростова',
    email: 'elena@omnicore.net',
    vip: true,
    notes: 'Ведущий криптограф проекта OmniCore. Ключ OpenPGP верифицирован лично.',
    firstSeen: '2024-03-12',
    totalEmails: 42,
    organization: 'OmniCore Labs',
    phone: '+7 (999) 012-34-56'
  },
  {
    id: 'cnt_mikhail',
    name: 'Михаил Архипов',
    email: 'm.arkhipov@corp.internal',
    vip: true,
    notes: 'Технический директор корпоративного контура. Согласование архитектурных решений.',
    firstSeen: '2024-01-15',
    totalEmails: 28,
    organization: 'Enterprise Solutions Inc.'
  },
  {
    id: 'cnt_github',
    name: 'GitHub Security',
    email: 'support@github.com',
    vip: false,
    notes: 'Системные оповещения безопасности и двухфакторная аутентификация.',
    firstSeen: '2023-05-10',
    totalEmails: 114,
    organization: 'GitHub'
  },
  {
    id: 'cnt_cdek',
    name: 'СДЭК Доставка',
    email: 'tracking@cdek.ru',
    vip: false,
    notes: 'Логистический провайдер отправлений оборудования.',
    firstSeen: '2024-08-01',
    totalEmails: 12,
    organization: 'СДЭК'
  }
];

export const INITIAL_EMAILS: EmailMessage[] = [
  {
    id: 'msg_2fa_github',
    threadId: 'th_2fa_github',
    accountId: 'acc_gmail',
    folder: 'inbox',
    category: 'alerts',
    isRead: false,
    isStarred: true,
    from: {
      name: 'GitHub Security',
      email: 'support@github.com'
    },
    to: [{ name: 'Alex Dev', email: 'alex.dev@gmail.com' }],
    subject: 'Код подтверждения для входа в GitHub',
    date: '2026-12-29T05:45:00Z',
    previewSnippet: 'Ваш одноразовый проверочный код: 849201. Код действует в течение 10 минут...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #e2e8f0;">
        <h2 style="color: #60a5fa; margin-bottom: 12px;">Проверка безопасности GitHub</h2>
        <p>Мы зафиксировали попытку авторизации в вашей учетной записи с нового устройства (IP: 185.220.101.5, Chrome on Linux).</p>
        <div style="margin: 24px 0; padding: 18px; background: rgba(30, 41, 59, 0.7); border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 8px; text-align: center;">
          <span style="font-size: 13px; color: #94a3b8; display: block; margin-bottom: 6px;">Одноразовый код аутентификации (OTP):</span>
          <span style="font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #38bdf8; font-family: monospace;">849201</span>
        </div>
        <p style="font-size: 13px; color: #94a3b8;">Если вы не запрашивали данный код, немедленно проверьте активные сессии в настройках безопасности.</p>
      </div>
    `,
    bodyPlain: 'Мы зафиксировали попытку авторизации. Ваш одноразовый проверочный код: 849201. Код действует 10 минут.',
    rawHeaders: {
      'Delivered-To': 'alex.dev@gmail.com',
      'From': '"GitHub Security" <support@github.com>',
      'Subject': '=?UTF-8?B?0JrQvtC0INC/0L7QtNGC0LLQtdGA0LbQtNC10L3QuNGPINC00LvRjyDQstGF0L7QtNCwINCyIEdpdEh1Yg==?=',
      'Date': 'Tue, 29 Dec 2026 05:45:00 +0000',
      'Message-ID': '<auth.849201.github@sec.github.com>',
      'DKIM-Signature': 'v=1; a=rsa-sha256; c=relaxed/relaxed; d=github.com; s=s202401; bh=x940...',
      'Authentication-Results': 'spf=pass (google.com: domain of support@github.com designates 192.30.252.204); dkim=pass header.i=@github.com; dmarc=pass'
    },
    attachments: [],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'pass',
      arc: 'pass',
      trackingPixelsBlocked: 0,
      trackersStripped: [],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: false
    },
    extractedEntities: {
      otpCode: {
        code: '849201',
        service: 'GitHub',
        expiresSec: 30
      }
    },
    sizeBytes: 4210
  },
  {
    id: 'msg_phish_radar',
    threadId: 'th_phish_radar',
    accountId: 'acc_gmail',
    folder: 'inbox',
    category: 'alerts',
    isRead: false,
    isStarred: false,
    from: {
      name: 'PаyPаl Alert Security',
      email: 'service@p\u0430yp\u0430l.com' // Cyrillic 'а' homoglyph spoof!
    },
    replyTo: 'collect-credentials@scam-cloud.ru',
    to: [{ name: 'Alex Dev', email: 'alex.dev@gmail.com' }],
    subject: 'Внимание: Ваш аккаунт PаyPаl временно ограничен',
    date: '2026-12-29T04:12:00Z',
    previewSnippet: 'Мы обнаружили подозрительную активность в вашем кошельке. Требуется срочная верификация...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #e2e8f0;">
        <h3 style="color: #ef4444;">Предупреждение системы безопасности</h3>
        <p>Ваша учетная запись была временно заблокирована из-за подозрительной транзакции на сумму $849.00.</p>
        <p>Для разблокировки перейдите по защищенной ссылке:</p>
        <p>
          <a href="https://pаypal.com/verify-account?utm_source=phish&utm_medium=mail&fbclid=evil_tracker_991823&token=x991" style="color: #38bdf8; text-decoration: underline;">
            https://paypal.com/verify-account (Ссылка содержит скрытый редирект и трекеры)
          </a>
        </p>
        <!-- Скрытые трекинговые пиксели -->
        <img src="https://tracker.scam-cloud.ru/pixel.gif" width="1" height="1" alt="" />
        <img style="display:none; width:1px; height:1px;" src="https://telemetry.evil.net/beacon.png" alt="" />
      </div>
    `,
    bodyPlain: 'Ваша учетная запись была временно заблокирована. Перейдите по ссылке для разблокировки.',
    rawHeaders: {
      'From': '"PаyPаl Alert Security" <service@xn--pypal-471b.com>',
      'Reply-To': 'collect-credentials@scam-cloud.ru',
      'Subject': 'Внимание: Ваш аккаунт PаyPаl временно ограничен',
      'Date': 'Tue, 29 Dec 2026 04:12:00 +0000',
      'Message-ID': '<scam-alert-9918@scam-cloud.ru>',
      'Authentication-Results': 'spf=fail (sender IP 45.130.22.11 is not authorized); dkim=fail; dmarc=fail'
    },
    attachments: [],
    securityRadar: {
      dkim: 'fail',
      spf: 'fail',
      dmarc: 'fail',
      arc: 'fail',
      trackingPixelsBlocked: 2,
      trackersStripped: ['utm_source', 'utm_medium', 'fbclid'],
      hasHomoglyphSpoof: true,
      homoglyphDetails: 'Обнаружено смешение латиницы и кириллицы в домене "pаypal.com" (символ U+0430). Punycode-атака!',
      fromReplyToMismatch: true,
      isEncrypted: false
    },
    sizeBytes: 12500
  },
  {
    id: 'msg_cdek_delivery',
    threadId: 'th_cdek_delivery',
    accountId: 'acc_gmail',
    folder: 'inbox',
    category: 'transactions',
    isRead: true,
    isStarred: true,
    from: {
      name: 'СДЭК Доставка',
      email: 'tracking@cdek.ru'
    },
    to: [{ name: 'Alex Dev', email: 'alex.dev@gmail.com' }],
    subject: 'Заказ передан курьеру СДЭК для доставки',
    date: '2026-12-28T14:30:00Z',
    previewSnippet: 'Накладная СДЭК № 1234567890. Заказ "Аппаратный ключ безопасности Nitrokey 3" передан курьеру...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #cbd5e1;">
        <h3 style="color: #22c55e;">Посылка передана курьеру</h3>
        <p>Здравствуйте, Александр! Ваш заказ из магазина <strong>Hardware Security Store</strong> передан курьеру СДЭК.</p>
        <div style="background: rgba(30, 41, 59, 0.5); padding: 16px; border-radius: 8px; margin: 16px 0; border: 1px solid rgba(34, 197, 94, 0.2);">
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span style="color: #94a3b8;">Номер накладной:</span>
            <strong style="color: #f8fafc; font-family: monospace;">1234567890</strong>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span style="color: #94a3b8;">Статус:</span>
            <span style="color: #4ade80;">Прибыло в пункт выдачи</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span style="color: #94a3b8;">Ориентировочное время:</span>
            <span style="color: #f8fafc;">Сегодня до 20:00</span>
          </div>
        </div>
        <p style="font-size: 13px; color: #94a3b8;">Курьер свяжется с вами за 30-40 минут до прибытия.</p>
      </div>
    `,
    bodyPlain: 'Заказ передан в СДЭК! Номер накладной: 1234567890. Статус: Прибыло в пункт выдачи.',
    rawHeaders: {
      'From': '"СДЭК Доставка" <tracking@cdek.ru>',
      'Subject': 'Заказ передан курьеру СДЭК для доставки',
      'Date': 'Mon, 28 Dec 2026 14:30:00 +0300',
      'Message-ID': '<cdek.parcel.1234567890@cdek.ru>',
      'Authentication-Results': 'spf=pass; dkim=pass header.i=@cdek.ru; dmarc=pass'
    },
    attachments: [],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'pass',
      arc: 'pass',
      trackingPixelsBlocked: 0,
      trackersStripped: [],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: false
    },
    extractedEntities: {
      parcel: {
        carrier: 'СДЭК',
        trackingNumber: '1234567890',
        status: 'Прибыло в пункт выдачи',
        estimatedDelivery: 'Сегодня до 20:00'
      }
    },
    sizeBytes: 8120
  },
  {
    id: 'msg_flight_ticket',
    threadId: 'th_flight_ticket',
    accountId: 'acc_gmail',
    folder: 'inbox',
    category: 'transactions',
    isRead: true,
    isStarred: false,
    from: {
      name: 'Turkish Airlines',
      email: 'booking@turkishairlines.com'
    },
    to: [{ name: 'Alex Dev', email: 'alex.dev@gmail.com' }],
    subject: 'Электронный билет: Москва (SVO) — Стамбул (IST) [Рейс TK418]',
    date: '2026-12-27T10:15:00Z',
    previewSnippet: 'Бронирование подтверждено. Номер брони: PNR-89K2Q. Рейс TK418, вылет 15 января в 14:20...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #cbd5e1;">
        <h3 style="color: #38bdf8;">Маршрутная квитанция электронного билета</h3>
        <p>Уважаемый пассажир, ваша бронь <strong>PNR-89K2Q</strong> успешно подтверждена.</p>
        <div style="background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 8px; padding: 16px; margin: 16px 0;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(148, 163, 184, 0.1); padding-bottom: 12px; margin-bottom: 12px;">
            <div>
              <span style="font-size: 20px; font-weight: 700; color: #f8fafc;">Москва (SVO)</span>
              <div style="font-size: 13px; color: #94a3b8;">Терминал C · 14:20</div>
            </div>
            <div style="text-align: center; color: #38bdf8; font-size: 13px;">
              ✈ Рейс TK418<br /><span style="font-size: 11px; color: #64748b;">4 ч 15 мин</span>
            </div>
            <div style="text-align: right;">
              <span style="font-size: 20px; font-weight: 700; color: #f8fafc;">Стамбул (IST)</span>
              <div style="font-size: 13px; color: #94a3b8;">18:35</div>
            </div>
          </div>
          <div style="display: flex; gap: 20px; font-size: 13px; color: #94a3b8;">
            <div>Пассажир: <strong style="color: #f8fafc;">ALEXANDER DEV</strong></div>
            <div>Место: <strong style="color: #f8fafc;">12A (Window)</strong></div>
            <div>Класс: <strong style="color: #f8fafc;">Economy Comfort</strong></div>
          </div>
        </div>
      </div>
    `,
    bodyPlain: 'Бронирование подтверждено. Рейс TK418: Москва SVO -> Стамбул IST. Вылет 14:20.',
    rawHeaders: {
      'From': '"Turkish Airlines" <booking@turkishairlines.com>',
      'Subject': 'Электронный билет: Москва (SVO) — Стамбул (IST) [Рейс TK418]',
      'Date': 'Sun, 27 Dec 2026 10:15:00 +0000',
      'Message-ID': '<ticket.TK418.pnr89k2q@turkishairlines.com>'
    },
    attachments: [
      {
        id: 'att_ticket_pdf',
        name: 'E-Ticket_Receipt_TK418.pdf',
        size: 894000,
        type: 'application/pdf'
      },
      {
        id: 'att_flight_ics',
        name: 'flight_reservation.ics',
        size: 3200,
        type: 'text/calendar'
      }
    ],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'pass',
      arc: 'pass',
      trackingPixelsBlocked: 0,
      trackersStripped: [],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: false
    },
    extractedEntities: {
      ticket: {
        type: 'flight',
        reference: 'PNR-89K2Q',
        origin: 'Москва (SVO)',
        destination: 'Стамбул (IST)',
        departureTime: '15 янв 2027, 14:20'
      }
    },
    sizeBytes: 940000
  },
  {
    id: 'msg_corp_winmail',
    threadId: 'th_corp_winmail',
    accountId: 'acc_exchange',
    folder: 'inbox',
    category: 'primary',
    isRead: false,
    isStarred: true,
    from: {
      name: 'Михаил Архипов',
      email: 'm.arkhipov@corp.internal'
    },
    to: [{ name: 'Alex Lead', email: 'alex.lead@corp.internal' }],
    subject: 'Согласование спецификации и архитектуры OmniMail с контуром EWS',
    date: '2026-12-28T18:00:00Z',
    previewSnippet: 'Александр, направляю согласованный драфт архитектуры. Прикрепляю файл winmail.dat с расчетом ресурсов...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #cbd5e1;">
        <p>Александр, добрый вечер!</p>
        <p>Совет директоров предварительно утвердил переход на защищенный суверенный почтовый стек OmniMail. Направляю спецификацию интеграции с EWS и расчет VRAM для локального Mistral.</p>
        <p>Файлы упакованы в Exchange TNEF контейнер, клиент должен распаковать их на лету.</p>
        <div style="padding: 12px; background: rgba(14, 165, 233, 0.1); border-left: 3px solid #0284c7; border-radius: 4px; margin: 16px 0;">
          <p style="margin: 0; font-size: 13px; color: #38bdf8;"><strong>Важно:</strong> Проверь соответствие политике нулевой телеметрии и отсутствие зависимостей от сторонних облачных трекеров.</p>
        </div>
        <p>Жду обратной связи до четверга.</p>
        <p style="color: #94a3b8; font-size: 13px;">—<br />Михаил Архипов<br />CTO, Enterprise Solutions</p>
      </div>
    `,
    bodyPlain: 'Направляю согласованный драфт архитектуры. Файлы в контейнере winmail.dat.',
    rawHeaders: {
      'From': '"Михаил Архипов" <m.arkhipov@corp.internal>',
      'To': '"Alex Lead" <alex.lead@corp.internal>',
      'Subject': 'Согласование спецификации и архитектуры OmniMail с контуром EWS',
      'Date': 'Mon, 28 Dec 2026 18:00:00 +0300',
      'X-Mailer': 'Microsoft Outlook 16.0',
      'Content-Type': 'application/ms-tnef; name="winmail.dat"'
    },
    attachments: [
      {
        id: 'att_winmail',
        name: 'winmail.dat',
        size: 854150,
        type: 'application/ms-tnef'
      },
      {
        id: 'att_tnef_docx',
        name: 'Enterprise_Contract_Addendum.docx',
        size: 342150,
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        isTnefExtracted: true
      },
      {
        id: 'att_tnef_vsdx',
        name: 'Deployment_Topology.vsdx',
        size: 512000,
        type: 'application/vnd.visio',
        isTnefExtracted: true
      }
    ],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'pass',
      arc: 'pass',
      trackingPixelsBlocked: 0,
      trackersStripped: [],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: false
    },
    stickyNotes: [
      'Согласовать бюджет VRAM и лимиты пулов IMAP РФ с Михаилом до четверга.'
    ],
    sizeBytes: 860000
  },
  {
    id: 'msg_corp_reply_1',
    threadId: 'th_corp_winmail',
    accountId: 'acc_exchange',
    folder: 'inbox',
    category: 'primary',
    isRead: true,
    isStarred: false,
    from: {
      name: 'Alex Lead',
      email: 'alex.lead@corp.internal'
    },
    to: [{ name: 'Михаил Архипов', email: 'm.arkhipov@corp.internal' }],
    subject: 'Re: Согласование спецификации и архитектуры OmniMail с контуром EWS',
    date: '2026-12-28T19:30:00Z',
    previewSnippet: 'Михаил, проверил расчеты. Режим StrictLocal гарантирует 0% утечек данных...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #cbd5e1;">
        <p>Михаил, добрый вечер!</p>
        <p>Проверил предложенные расчеты по VRAM и архитектуре. При использовании локального квантованного Mistral Q4_K_M мы укладываемся ровно в 5.2 ГБ VRAM, семафор ядра OmniCore держит нагрузку без просадок.</p>
        <p>По контуру EWS: распаковка MS-TNEF (winmail.dat) отработала успешно, оба вложения (Enterprise_Contract_Addendum.docx и Deployment_Topology.vsdx) извлечены на лету.</p>
        <p>В четверг в 11:00 готов продемонстрировать демо совету директоров.</p>
        <p style="color: #94a3b8; font-size: 13px;">—<br />Александр</p>
      </div>
    `,
    bodyPlain: 'Михаил, проверил расчеты по VRAM и архитектуре. Распаковка winmail.dat отработала успешно. Готов к демо в четверг.',
    rawHeaders: {
      'From': '"Alex Lead" <alex.lead@corp.internal>',
      'To': '"Михаил Архипов" <m.arkhipov@corp.internal>',
      'Subject': 'Re: Согласование спецификации и архитектуры OmniMail с контуром EWS',
      'In-Reply-To': '<m.arkhipov.ews.9918@corp.internal>',
      'Date': 'Mon, 28 Dec 2026 19:30:00 +0300'
    },
    attachments: [],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'pass',
      arc: 'pass',
      trackingPixelsBlocked: 0,
      trackersStripped: [],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: false
    },
    sizeBytes: 4200
  },
  {
    id: 'msg_corp_reply_2',
    threadId: 'th_corp_winmail',
    accountId: 'acc_exchange',
    folder: 'inbox',
    category: 'primary',
    isRead: false,
    isStarred: true,
    from: {
      name: 'Михаил Архипов',
      email: 'm.arkhipov@corp.internal'
    },
    to: [{ name: 'Alex Lead', email: 'alex.lead@corp.internal' }],
    subject: 'Re: Согласование спецификации и архитектуры OmniMail с контуром EWS',
    date: '2026-12-28T20:15:00Z',
    previewSnippet: 'Отлично! Забронировал переговорную комнату №4 на 11:00. Приглашение направлено...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #cbd5e1;">
        <p>Отлично, Александр!</p>
        <p>Забронировал переговорную комнату №4 на 11:00. Приглашение в формате .ics синхронизировано через Exchange EWS.</p>
        <p>Служба информационной безопасности отдельно отметила модуль Sieve-фильтров и Crash-Loop Watchdog с откатом на .prev — это снимает основные опасения по надежности OTA.</p>
        <p>До встречи на демо!</p>
        <p style="color: #94a3b8; font-size: 13px;">—<br />Михаил Архипов</p>
      </div>
    `,
    bodyPlain: 'Отлично! Забронировал переговорную. Служба безопасности утвердила Sieve и Watchdog. До встречи!',
    rawHeaders: {
      'From': '"Михаил Архипов" <m.arkhipov@corp.internal>',
      'To': '"Alex Lead" <alex.lead@corp.internal>',
      'Subject': 'Re: Согласование спецификации и архитектуры OmniMail с контуром EWS',
      'In-Reply-To': '<alex.lead.reply.1@corp.internal>',
      'Date': 'Mon, 28 Dec 2026 20:15:00 +0300'
    },
    attachments: [
      {
        id: 'att_meeting_ics',
        name: 'meeting_demo_omnimail.ics',
        size: 2800,
        type: 'text/calendar'
      }
    ],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'pass',
      arc: 'pass',
      trackingPixelsBlocked: 0,
      trackersStripped: [],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: false
    },
    sizeBytes: 5600
  },
  {
    id: 'msg_newsletter_digest',
    threadId: 'th_newsletter_digest',
    accountId: 'acc_gmail',
    folder: 'inbox',
    category: 'newsletters',
    isRead: true,
    isStarred: false,
    from: {
      name: 'The Sovereign Developer',
      email: 'digest@thesovereigndev.io'
    },
    to: [{ name: 'Alex Dev', email: 'alex.dev@gmail.com' }],
    subject: 'Weekly Tech Digest: Rust 2026, Post-Quantum Cryptography & AI Agents',
    date: '2026-12-26T08:00:00Z',
    previewSnippet: 'В этом выпуске: разбор стандарта RFC 9980 шифрования заголовков, переход на Ed25519 в OTA-обновлениях...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #cbd5e1;">
        <h2 style="color: #f8fafc;">The Sovereign Developer Digest #148</h2>
        <p>Доброе утро! Главные темы этой недели в мире суверенного софта и персональной приватности:</p>
        <ul style="padding-left: 20px; color: #94a3b8;">
          <li><strong style="color: #f8fafc;">RFC 9980 в деталях:</strong> почему защита метаданных заголовков важнее самого тела письма.</li>
          <li><strong style="color: #f8fafc;">SQLCipher FTS5:</strong> как собрать шифрованный индекс с морфологией Snowball без дисковых утечек.</li>
          <li><strong style="color: #f8fafc;">Безопасный OTA:</strong> применение алгоритмов BLAKE3 и Ed25519 с механизмом Watchdog.</li>
        </ul>
        <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid rgba(148, 163, 184, 0.2); font-size: 12px; color: #64748b;">
          Вы получили это письмо, потому что подписаны на рассылку The Sovereign Developer.<br />
          <a href="https://thesovereigndev.io/unsubscribe?token=d88319x" style="color: #94a3b8; text-decoration: underline;">Отписаться от рассылки</a>
        </div>
      </div>
    `,
    bodyPlain: 'The Sovereign Developer Digest #148. Темы: RFC 9980, SQLCipher FTS5, BLAKE3 OTA.',
    rawHeaders: {
      'From': '"The Sovereign Developer" <digest@thesovereigndev.io>',
      'Subject': 'Weekly Tech Digest: Rust 2026, Post-Quantum Cryptography & AI Agents',
      'List-Unsubscribe': '<https://thesovereigndev.io/unsubscribe?token=d88319x>, <mailto:unsub@thesovereigndev.io?subject=unsubscribe>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
    },
    attachments: [
      {
        id: 'att_heavy_report',
        name: 'Annual_Sovereign_Ecosystem_Report_2026.pdf',
        size: 18420000, // 18.4 MB (shows prominently in Storage Space Analyzer!)
        type: 'application/pdf'
      }
    ],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'pass',
      arc: 'pass',
      trackingPixelsBlocked: 1,
      trackersStripped: ['utm_source', 'utm_medium'],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: false
    },
    unsubscribeHeader: {
      httpUrl: 'https://thesovereigndev.io/unsubscribe?token=d88319x',
      mailto: 'mailto:unsub@thesovereigndev.io?subject=unsubscribe'
    },
    sizeBytes: 18900000
  },
  {
    id: 'msg_pgp_encrypted',
    threadId: 'th_pgp_encrypted',
    accountId: 'acc_sovereign',
    folder: 'inbox',
    category: 'primary',
    isRead: false,
    isStarred: true,
    from: {
      name: 'Елена Ростова',
      email: 'elena@omnicore.net'
    },
    to: [{ name: 'Alex Dev', email: 'alex@omnicore.net' }],
    subject: '[E2EE Encrypted] Спецификация защиты Zero-Knowledge Vault и Panic Lock',
    date: '2026-12-28T21:10:00Z',
    previewSnippet: 'Сообщение расшифровано с использованием ключа 4B8F 90A1 2C4D 88EE. Приватный протокол стирания ключей...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #cbd5e1;">
        <div style="padding: 10px 14px; background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 6px; margin-bottom: 16px; font-size: 13px; color: #34d399; display: flex; align-items: center; gap: 8px;">
          <span>🔒 Расшифровано локально с использованием OpenPGP (Autocrypt 1.1). Цифровая подпись Ed25519 подтверждена.</span>
        </div>
        <p>Алекс, привет!</p>
        <p>Завершила аудит модуля Panic Lock. Время очистки памяти с zeroize теперь составляет стабильные <strong>&lt; 38 мс</strong> на тестовом стенде.</p>
        <p>При нажатии кнопки Panic Lock или получении сигнала IPC сбрасываются все рабочие субключи, дескрипторы SQLite закрываются, а при повторном открытии требуется ввод мастер-пароля или аппаратный токен Nitrokey.</p>
        <p>Прикрепила отчет по тестированию криптографической устойчивости.</p>
        <p style="color: #94a3b8; font-size: 13px;">С уважением,<br />Елена Ростова</p>
      </div>
    `,
    bodyPlain: 'Сообщение расшифровано. Завершен аудит модуля Panic Lock (< 38 мс zeroize).',
    rawHeaders: {
      'From': '"Елена Ростова" <elena@omnicore.net>',
      'Subject': '[E2EE Encrypted] Спецификация защиты Zero-Knowledge Vault и Panic Lock',
      'Date': 'Mon, 28 Dec 2026 21:10:00 +0000',
      'X-Autocrypt': 'addr=elena@omnicore.net; prefer-encrypt=mutual; keydata=mQENBGY6...',
      'Content-Type': 'multipart/encrypted; protocol="application/pgp-encrypted"'
    },
    attachments: [
      {
        id: 'att_crypto_audit',
        name: 'Panic_Lock_Zeroize_Benchmark.pdf',
        size: 1240000,
        type: 'application/pdf'
      }
    ],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'pass',
      arc: 'pass',
      trackingPixelsBlocked: 0,
      trackersStripped: [],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: true,
      encryptionType: 'OpenPGP',
      keyFingerprint: '77AC 0981 12DE 5543'
    },
    stickyNotes: [
      'Проверить benchmark на Android StrongBox TEE.'
    ],
    sizeBytes: 1260000
  },
  {
    id: 'msg_screener_sender',
    threadId: 'th_screener_sender',
    accountId: 'acc_gmail',
    folder: 'screener',
    category: 'personal',
    isRead: false,
    isStarred: false,
    from: {
      name: 'Елена Васильева (Startup Advisory)',
      email: 'elena.consulting@startup-advisors.eu'
    },
    to: [{ name: 'Alex Dev', email: 'alex.dev@gmail.com' }],
    subject: 'Предложение о партнерстве и стратегический аудит безопасности',
    date: '2026-12-29T02:00:00Z',
    previewSnippet: 'Здравствуйте, Александр! Мы заметили вашу работу над OmniCore и хотели бы предложить сотрудничество...',
    bodyHtml: `
      <div style="font-family: sans-serif; line-height: 1.6; color: #cbd5e1;">
        <p>Здравствуйте, Александр!</p>
        <p>Меня зовут Елена Васильева, представляю европейское агентство Startup Advisors. Мы внимательно следим за развитием суверенных приватных экосистем.</p>
        <p>Хотели бы обсудить стратегическое партнерство и предложить консультации по европейским грантам Horizon Europe для приватных инструментов.</p>
        <p>Буду рада назначить 15-минутный ознакомительный звонок на этой неделе.</p>
      </div>
    `,
    bodyPlain: 'Здравствуйте, Александр! Предлагаем сотрудничество по грантам Horizon Europe.',
    rawHeaders: {
      'From': '"Елена Васильева" <elena.consulting@startup-advisors.eu>',
      'Subject': 'Предложение о партнерстве и стратегический аудит безопасности',
      'Date': 'Tue, 29 Dec 2026 02:00:00 +0100'
    },
    attachments: [],
    securityRadar: {
      dkim: 'pass',
      spf: 'pass',
      dmarc: 'neutral',
      arc: 'neutral',
      trackingPixelsBlocked: 1,
      trackersStripped: ['utm_source'],
      hasHomoglyphSpoof: false,
      fromReplyToMismatch: false,
      isEncrypted: false
    },
    isScreenerPending: true,
    sizeBytes: 5400
  }
];

export const INITIAL_SCREENER: ScreenerSender[] = [
  {
    id: 'scr_1',
    email: 'elena.consulting@startup-advisors.eu',
    name: 'Елена Васильева (Startup Advisory)',
    firstMessageDate: '2026-12-29T02:00:00Z',
    subjectSnippet: 'Предложение о партнерстве и стратегический аудит безопасности',
    sampleMessageId: 'msg_screener_sender',
    status: 'pending'
  },
  {
    id: 'scr_2',
    email: 'promo@cloud-servers-hosting.net',
    name: 'CloudServers Promo Team',
    firstMessageDate: '2026-12-27T11:20:00Z',
    subjectSnippet: 'Скидка 50% на выделенные серверы в Нидерландах',
    sampleMessageId: 'msg_screener_sender',
    status: 'pending'
  }
];

export const INITIAL_PGP_KEYS: PgpKey[] = [
  {
    id: 'key_personal_ed25519',
    name: 'Alex Dev (Primary Master Key)',
    email: 'alex.dev@gmail.com',
    fingerprint: '4B8F 90A1 2C4D 88EE 1092 33B7 A199 0081 44DE 5521',
    type: 'Ed25519',
    created: '2024-02-10',
    isDefault: true,
    publicKeyArmored: `-----BEGIN PGP PUBLIC KEY BLOCK-----
Version: OmniMail / rpgp v0.14.0

mDMEY9qFMBYJKwYBBAHaRw8BAQdAx4Gk99120LLa98812jkaLLM8891288
-----END PGP PUBLIC KEY BLOCK-----`
  },
  {
    id: 'key_corp_rsa',
    name: 'Alex Lead (Enterprise S/MIME)',
    email: 'alex.lead@corp.internal',
    fingerprint: '9F12 33B0 E8A7 1102 8821 4401 2299 8812 7701 BC89',
    type: 'RSA-4096',
    created: '2023-11-04',
    isDefault: false,
    publicKeyArmored: `-----BEGIN PGP PUBLIC KEY BLOCK-----
Version: OmniMail / rpgp v0.14.0

mQINBGY6RSA4096...
-----END PGP PUBLIC KEY BLOCK-----`
  },
  {
    id: 'key_elena_ed25519',
    name: 'Елена Ростова (OmniCore Keyring)',
    email: 'elena@omnicore.net',
    fingerprint: '77AC 0981 12DE 5543 4410 8822 9901 3321 0098 7712',
    type: 'Ed25519',
    created: '2024-03-12',
    isDefault: false,
    publicKeyArmored: `-----BEGIN PGP PUBLIC KEY BLOCK-----
Version: OmniMail / rpgp v0.14.0

mDMEY9rFMBYJKwYBBAHaRw8BAQdAE82910kkl11...
-----END PGP PUBLIC KEY BLOCK-----`
  }
];
