# Android architecture & текущий статус (ADR-1)

## Два режима работы почты

1. **Standalone (по умолчанию, без API-сервера).** Если в `ApiServerSettings` не задан адрес сервера,
   `apiClient.isNativeMailMode()` перехватывает почтовые маршруты `/api/mail/imap/*` и `/api/mail/smtp/send`
   и выполняет их в нативном JavaMail-движке через JS-мост `window.OmniMailAndroid`.
   Контракты запросов/ответов совпадают с Node-сервером, поэтому UI и `src/App.tsx` не знают о транспорте.
2. **Companion через API-мост (`apiClient` + `ApiServerSettings`).** APK подключается к запущенному
   desktop/self-hosted серверу OmniMail (`OMNIMAIL_BIND_HOST=0.0.0.0` + `OMNIMAIL_API_TOKEN`) ради
   серверных IMAP/SMTP/CalDAV/CardDAV/MCP-маршрутов. Как только адрес задан, используется сервер.

## Нативный почтовый движок (standalone)

- **Исходники:** `scripts/android/OmniMailNativeMail.java` (копируется в Android-проект скриптом
  `scripts/patch-android-manifest.mjs`); зависимости `com.sun.mail:android-mail:1.6.7` и
  `android-activation:1.6.7` инжектятся в `android/app/build.gradle` тем же скриптом. Исключать
  `META-INF/mailcap` и `META-INF/mimetypes.default` нельзя — без них JavaMail не собирает multipart.
- **Маршруты → действия:** `/api/mail/imap/folders` → `folders`, `/api/mail/imap/sync` → `sync`,
  `/api/mail/imap/flags` → `flags`, `/api/mail/imap/move` → `move`, `/api/mail/imap/append` → `append`,
  `/api/mail/smtp/send` → `smtpSend`, `/api/mail/imap/idle` → `idle`. Мост:
  `performMailAction(requestId, action, payloadJson)` / `stopMailStream(requestId)`; ответы приходят в
  `window.__omniNativeMailResolve(requestId, envelopeJson)` (`{status, body}`), события IDLE — в
  `window.__omniNativeMailEvent(requestId, eventName, dataJson)` (`connected`, `exists`, `rotate`, `error`,
  `close`).
- **Синхронизация:** папки со special-use, окно последних `limit` (1–25) писем или UID-delta по
  `sinceUid` + `knownUidValidity`, порядок newest-first (как у Node), пропуск писем при превышении общего
  лимита raw 20 МБ (`truncated`, `skippedUids`). Используется `BODY.PEEK[]` (`mail.imap.peek=true` +
  `IMAPMessage.setPeek(true)`), поэтому синхронизация не помечает письма прочитанными на сервере.
- **Отправка:** multipart/alternative/mixed, вложения и inline `cid`, лимит 50 вложений и 25 МБ суммарно,
  `appendToSent` (RFC APPEND копии с `\Seen`), `sentCopyError` возвращается в ответе и показывается в UI.
- **IDLE:** отдельный worker-поток, проверка поддержки IDLE до события `connected`, ротация сессии каждые
  5 минут (watchdog + socket timeout) с событием `rotate` для переподключения JS, `stopMailStream` закрывает
  папку/стор и эмитит `close`.
- **Безопасность:** `mail.<proto>.ssl.checkserveridentity=true` для IMAP/SMTP; обязательный implicit TLS
  или STARTTLS в release-сборках (plaintext разрешён только в debuggable-сборке для loopback-хостов —
  локальные тесты через `adb reverse`); SSRF-проверка хостов (loopback/private/link-local/metadata/IPv6
  ULA блокируются в release, DNS-резолв всех адресов должен быть публичным); прокси SOCKS4/5 и
  HTTP(S) CONNECT (`mail.*.socks.*` / `mail.*.proxy.*`), невалидный прокси — ошибка, а не тихий обход;
  пароли и прокси-креды редактируются из текстов ошибок, debug-лог JavaMail выключен.
- **Ограничения:** обмен идёт одним JSON-конвертом через `evaluateJavascript` (ответ sync ограничен 20 МБ
  raw → ~27 МБ base64; таймаут JS для `sync`/`append`/`smtpSend` — 120 с); SOCKS-аутентификация не
  поддерживается (userinfo в SOCKS URL отклоняется), HTTP-прокси работает через CONNECT; DNS-rebinding
  между проверкой хоста и подключением не пиннится по IP (как и в JS-слое).

## Ключ vault на Android (Android Keystore)

- `scripts/android/OmniMailKeystore.java` создаёт/хранит в AndroidKeyStore AES-256-GCM ключ
  (`alias=omnimail_vault_device_key`); зашифрованный секрет лежит в `SharedPreferences`
  `omnimail_keystore`. IV генерируется AndroidKeyStore (randomized encryption), при ошибке/отсутствии
  записи возвращается `""` (fail-closed без перезаписи).
- `src/services/vaultDb.ts` вызывает `window.OmniMailAndroid.getOrCreateDeviceSecret()` и использует
  секрет как `keySource='os-keystore'`; старые vault-ы с `device-key` в `localStorage` атомарно
  перешифровываются на Keystore-секрет (одна IndexedDB-транзакция по `vault_records` + `vault_meta`) и
  localStorage-ключ удаляется. `android:allowBackup="false"` исключает перенос prefs в auto-backup
  (ключ AndroidKeyStore не экспортируется).
- Проверено на OPPO CPH2725 (Android 16): секрет стабилен между рестартами, vault создаётся с
  `keySource=os-keystore` без localStorage-ключа.

## Локальный планировщик отправки (Send Later)

- В standalone-режиме (и при недоступном серверном outbox) запланированные письма хранятся в
  зашифрованном vault-срезе `scheduledEmails` (миграция из старого `localStorage`-ключа
  `omnimail_scheduled` выполняется при гидратации с удалением plaintext-копии).
- Состояния: `scheduled` → `sending` → `sent`/`cancelled`/`failed`; при ошибке — повторы с backoff
  (30 с, 1 мин, 5 мин, 15 мин, 30 мин, максимум 5 попыток) и `lastError`, после чего `failed` с ручным
  Retry/Cancel в «Follow-Ups & Scheduled Outbox». Прерванная на `sending` отправка после рестарта
  помечается `failed` («Interrupted while sending»), чтобы не отправить дубль.
- Планировщик не работает при Panic Lock или до разблокировки vault; Panic Lock очищает `mailSecrets`,
  обрывает IDLE и сбрасывает in-flight guard. Gmail-письмо без OAuth-токена не уходит через чужой
  IMAP/SMTP-аккаунт — оно помечается failed с просьбой переподключить Gmail.
- Таймер (`setInterval`, 15 с, плюс немедленный catch-up при разблокировке vault) живёт в
  WebView-процессе: пока приложение/процесс активно, отправка выполняется вовремя; после убийства
  процесса/перезагрузки просроченное письмо отправится при следующем запуске приложения. Постоянная
  фоновая доставка без процесса (WorkManager) не реализована.

## Интенты и фон

- **Интенты:** `mailto:` (VIEW + SENDTO), Share Target (`ACTION_SEND` / `ACTION_SEND_MULTIPLE`, текст и
  до 10 МБ вложений), открытие `.eml` (`ACTION_VIEW` + `message/rfc822`). `MainActivity.java`
  генерируется `scripts/patch-android-manifest.mjs` и читает `src/services/nativeIntents.ts`.
- **Фоновая почта (Foreground Service):** `OmniMailBackgroundService` (тип `dataSync`, канал уведомлений с
  действием «Остановить») запускается при включении IMAP IDLE и останавливается при отключении IDLE/Panic
  Lock; процесс и WebView-поток IDLE не замораживаются при уходе приложения в фон. Проверено на OPPO
  CPH2725 (Android 16): сервис `isForeground=true`, уведомление и остановка работают.
- **Обновления APK:** кнопка в Updates & Releases скачивает релизный APK; на Android используется системный
  `DownloadManager` (`REQUEST_INSTALL_PACKAGES`, только GitHub-хосты), на web/desktop — потоковая загрузка
  и blob-download.
- **Подпись:** постоянный release-keystore (RSA 4096) зашит в GitHub Secrets; CI собирает подписанный
  `assembleRelease` APK (проверяется apksigner v2). Резервная копия keystore обязательна (см.
  `RELEASE_SETUP.md`).

## Проверка

- `node scripts/patch-android-manifest.mjs` идемпотентен; требует наличия `scripts/android/*.java`
  (иначе завершается с ошибкой); запускается после `npx cap copy android`.
- Unit-тесты: `npx tsc --noEmit`, `npx tsx --test "src/**/*.test.ts"` (включая `nativeMailApi`,
  `apiClient`, `scheduledSend`).
- Сборка APK и подпись проверяются в CI `.github/workflows/release.yml` (job `Build Android APK`).
- Ручной чек-лист устройства (release APK, mailto/Share/.eml, отправка/APPEND, локальный планировщик,
  360×800 / 412×915) — за владельцем; автоматический прогон на эмуляторе требует Android-эмулятора в CI.
