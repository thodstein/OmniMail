# Android architecture & текущий статус (ADR-1)

## Решение для текущего релиза

- **Режим companion через API-мост (`apiClient` + `ApiServerSettings`)** — основной поддерживаемый способ
  полноценной работы с реальными IMAP/SMTP/CalDAV/CardDAV на Android: APK подключается к запущенному
  desktop/self-hosted серверу OmniMail (`OMNIMAIL_BIND_HOST=0.0.0.0` + `OMNIMAIL_API_TOKEN`), либо работает
  локально с зашифрованным vault и системными интентами.
- **Интенты:** `mailto:` (VIEW + SENDTO), Share Target (`ACTION_SEND` / `ACTION_SEND_MULTIPLE`, текст и
  до 10 МБ вложений), открытие `.eml` (`ACTION_VIEW` + `message/rfc822`). Реализация:
  `scripts/patch-android-manifest.mjs` генерирует `MainActivity.java` с JS-мостом
  `window.OmniMailAndroid` (`consumeIntent()`, `enqueueApkDownload()`), который читает `src/services/nativeIntents.ts`.
- **Обновления APK:** кнопка в Updates & Releases скачивает релизный APK; на Android используется системный
  `DownloadManager` (уведомление → установка, разрешение `REQUEST_INSTALL_PACKAGES`), на web/desktop —
  потоковая загрузка с прогрессом и blob-download. Разрешены только GitHub-хосты релизов.
- **Фоновая почта (Foreground Service):** `OmniMailBackgroundService` (тип `dataSync`, канал уведомлений с
  действием «Остановить») запускается при включении IMAP IDLE и останавливается при отключении IDLE/Panic Lock;
  процесс и WebView-поток IDLE не замораживаются при уходе приложения в фон. Проверено на OPPO CPH2725
  (Android 16): сервис `isForeground=true`, уведомление и остановка работают.
- **Подпись:** постоянный release-keystore (RSA 4096) зашит в GitHub Secrets; CI собирает подписанный
  `assembleRelease` APK. Резервная копия keystore обязательна (см. `RELEASE_SETUP.md`).

## Почему не автономный движок IMAP в APK (спайк ADR-1)

Проверенные варианты:

- `capacitor-nodejs@0.0.1` — заброшенная заготовка без совместимости с Capacitor 9 / Gradle 9, без
  сопровождения. Сборка Node.js 18/20 AAR под 4 ABI увеличила бы APK на 40–70 МБ и требует проверки
  `net/tls/dns`, фоновых ограничений Android 14+ и NDK.
- `capacitor-tcp-socket@8.0.0` — сокеты есть, но полноценный IMAP/SMTP-стек (IDLE, UIDVALIDITY, MIME/TNEF,
  PGP, поиск) пришлось бы заново реализовывать на JS без Node-модулей.
- Нативный Kotlin-плагин (Jakarta Mail/Angus) — рабочий путь, но требует Android SDK/эмулятора и
  дублирования почтовой логики; в этом окружении сборка/проверка нативного плагина и фонового
  Foreground Service невозможна без устройства/эмулятора.

**Проверено на устройстве (OPPO CPH2725, Android 16, 360×800, debug-сборка через ADB/CDP):**

- 3-шаговый онбординг, закрытие и сохранение флага онбординга; 360×769 и 412×878 без горизонтальных
  переполнений; мобильный drawer сайдбара открывается.
- `mailto:` холодный и тёплый запуск (Compose с получателем/темой/телом), Share Target текст и вложение
  (`content://` с granted read), открытие `.eml` через VIEW intent (импорт в Inbox).
- `OmniMailBackgroundService` стартует/останавливается через JS-мост, переживает переход в фон;
  `POST_NOTIFICATIONS` запрашивается при первом старте сервиса.
- Данные (vault, онбординг, 2 импортированных письма) сохраняются после переустановки APK поверх.

**Следующий нативный этап (M4):** вынести IMAP/SMTP-ядро в Kotlin-плагин (Jakarta Mail) или собрать
Node-рантайм с `server.cjs` (после реального спайка на устройстве), добавить heartbeat 9–14 минут,
уведомления с действиями «Ответить/Архив» и Android Keystore для мастер-ключа vault. Контракты UI/API
(`apiClient`, `ImapSmtpConnectionConfig`, `EmailMessage`) уже стабильны и не потребуют переписывания
компонентов.

## Проверка

- `scripts/patch-android-manifest.mjs` идемпотентен и проверяется локально на тестовом манифесте
  (9 разрешений, 6 intent-filter, MainActivity.java).
- Сборка APK и подпись проверяются в CI `.github/workflows/release.yml` (job `Build Android APK`).
- Ручной чек-лист устройства (установка release APK, mailto/Share/.eml, загрузка обновления, 360×800 /
  412×915) — за владельцем; автоматический прогон на эмуляторе требует Android-эмулятора в CI.
