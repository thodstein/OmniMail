# Релизы и сборка APK / Windows по кнопке (GitHub Releases)

## 1. Подключите GitHub репозиторий
Нажмите кнопку синхронизации с GitHub в чате (или откройте панель GitHub в AI Studio) и отправьте проект в свой репозиторий (`owner/repo`).

## 2. Запустите сборку APK и Windows по одной кнопке
1. Откройте ваш репозиторий на GitHub → вкладку **Actions**.
2. Слева выберите **Build & Release (Android APK / Windows EXE / Web)**.
3. Нажмите **Run workflow**:
   - **version**: например `v1.7.0` (или `v1.7.1-beta.1` для beta-канала)
   - **channel**: `stable` или `beta`
   - **build_android**: `true` (соберёт `.apk`)
   - **build_windows**: `true` (соберёт установщик и portable `.exe`)
   - **publish_release**: `true` (автоматически создаст релиз во вкладке **Releases** и прикрепит `SHA256SUMS.txt` и `latest.json`)

Также релиз собирается автоматически при отправке git-тега:
```bash
git tag v1.7.0
git push origin v1.7.0
```

## 3. Подпись Android APK (необязательно)
Если хотите подписанный `release.apk` вместо `debug.apk`, добавьте секреты в **Settings → Secrets and variables → Actions**:
- `ANDROID_KEYSTORE_BASE64` — base64 вашего `.keystore`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

## 4. Автообновление внутри приложения
Откройте в OmniMail раздел **Updates & Releases** (в меню слева, в Watchdog или через бейдж `v1.7.0` в верхней панели):
- Укажите ваш репозиторий `owner/repo` (если репозиторий приватный, добавьте `GITHUB_TOKEN` в серверные секреты).
- Выберите канал **Stable** или **Beta** и включите автопроверку.
- При появлении новой версии приложение покажет заметки к релизу, ИИ-сводку изменений и прямые ссылки на **Android APK**, **Windows (.exe)** и **SHA-256** контрольные суммы.
