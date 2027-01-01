# Релизы и сборка APK / Windows по кнопке (GitHub Releases)

## 1. Подключите GitHub репозиторий

Нажмите кнопку синхронизации с GitHub в чате (или откройте панель GitHub в AI Studio) и отправьте проект в свой репозиторий (`owner/repo`).

## 2. Запустите сборку APK и Windows по одной кнопке

1. Откройте ваш репозиторий на GitHub → вкладку **Actions**.
2. Слева выберите **Build & Release (Android APK / Windows EXE / Web)**.
3. Нажмите **Run workflow**:
   - **version**: например `v2.0.0` (или `v2.0.1-beta.1` для beta-канала)
   - **channel**: `stable` или `beta`
   - **build_android**: `true` (соберёт `.apk`)
   - **build_windows**: `true` (соберёт установщик и portable `.exe`)
   - **publish_release**: `true` (автоматически создаст релиз во вкладке **Releases** и прикрепит `SHA256SUMS.txt` и `latest.json`)

Также релиз собирается автоматически при отправке git-тега:

```bash
git tag v2.0.0
git push origin v2.0.0
```

## 3. Подпись релизов (настроено в репозитории)

В **Settings → Secrets and variables → Actions** добавлены секреты:

- `ANDROID_KEYSTORE_BASE64` — base64 постоянного release-keystore (RSA 4096, срок 10000 дней)
- `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`omnimail`), `ANDROID_KEY_PASSWORD`
- `WIN_CSC_LINK` — base64 PFX самоподписанного сертификата Authenticode (Code Signing)
- `WIN_CSC_KEY_PASSWORD` — пароль PFX

Если секреты Android заданы, CI собирает подписанный `OmniMail-<ver>-android.apk` (`assembleRelease`), иначе debug-APK.
Если заданы секреты Windows, CI подписывает установщик и portable `.exe` (Authenticode, SHA-256).

> **Важно:** потеря Android keystore = невозможность обновлять установленное приложение. Резервная копия
> keystore и паролей должна храниться в двух защищённых местах. Резервная копия секретов лежит локально в
> `D:\док1\OmniMail\` (`android\` — keystore, пароли и значения Android-секретов; `windows\` — PFX, CER,
> пароль и base64 PFX; описание — `README-СЕКРЕТЫ.txt`). Скопируйте папку в защищённое хранилище и не
> коммитьте её в репозиторий.

Самоподписанный сертификат Windows (`win-codesign.cer`) можно импортировать в «Доверенные корневые
центры сертификации» и «Доверенные издатели» на своих машинах, чтобы SmartScreen не предупреждал до
накопления репутации или покупки OV/EV-сертификата.

## 4. Автообновление внутри приложения

Откройте в OmniMail раздел **Updates & Releases** (в меню слева, в Watchdog или через кнопку **Update** в верхней панели):

- Укажите ваш репозиторий `owner/repo` (если репозиторий приватный, добавьте `GITHUB_TOKEN` в серверные секреты).
- Выберите канал **Stable** или **Beta** и включите автопроверку.
- При появлении новой версии приложение покажет заметки к релизу, ИИ-сводку изменений, кнопку верификации контрольных сумм **Verify SHA-256** прямо внутри окна и кнопки загрузки **Android APK** (с прогрессом; на Android — через системный DownloadManager) и **Windows (.exe)**.

## 5. Данные пользователя и обновления

- Установленная версия хранит данные в `%APPDATA%\OmniMail` (вне каталога NSIS), portable — там же;
  удаление/обновление не очищает аккаунты, письма и настройки.
- Vault (IndexedDB) версионируется (`schemaVersion`), перед миграциями пишутся снапшоты
  `snapshot:v<ver>:<slice>`, при ошибке — откат. Экспорт/импорт профиля: Connections → IndexedDB Vault →
  **Encrypted Profile Backup (.omnimail-backup)**.
- Мастер-ключ vault в Windows-приложении оборачивается через Electron `safeStorage` (DPAPI); в веб/Android
  используется случайный ключ устройства в localStorage (Android Keystore — в следующем нативном этапе).

## 6. Android: подпись, интенты и обновления

- `scripts/patch-android-manifest.mjs` после `cap sync` добавляет разрешения (уведомления, foreground data sync,
  установка APK, загрузка), интент-фильтры `mailto:` (VIEW/SENDTO), Share Target (`ACTION_SEND`/`SEND_MULTIPLE`)
  и открытие `.eml` (`message/rfc822`), а также генерирует `MainActivity.java` с JS-мостом
  `window.OmniMailAndroid` (share-вложения, `.eml`, DownloadManager для APK).
- Приложение работает в режиме companion с API-мостом (`ApiServerSettings`) либо с локальными данными;
  автономный почтовый движок Android (Node.js внутри APK или нативный Kotlin-плагин) вынесен в отдельный
  нативный этап — см. `docs/ANDROID_ARCHITECTURE.md`.
