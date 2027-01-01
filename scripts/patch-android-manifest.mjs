/**
 * Patch the generated Capacitor Android project after `npx cap sync android`:
 *
 *  1. AndroidManifest.xml permissions required for foreground sync, notification
 *     actions, boot restore and in-app APK updates.
 *  2. Intent filters for mailto: (VIEW + SENDTO), Share Target (ACTION_SEND /
 *     ACTION_SEND_MULTIPLE) and .eml opening (VIEW message/rfc822). The mailto
 *     filters follow the M66B/FairEmail manifest (donor named in the plan).
 *  3. MainActivity.java JavaScript bridge exposing shared text/attachments and
 *     .eml files to the web app (window.OmniMailAndroid.consumeIntent()).
 *
 * Idempotent: re-running leaves files unchanged.
 * Usage: node scripts/patch-android-manifest.mjs (from repo root, after `npx cap add android`)
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const manifestPath = path.resolve(root, 'android/app/src/main/AndroidManifest.xml');
const capacitorConfigPath = path.resolve(root, 'capacitor.config.json');

if (!fs.existsSync(manifestPath)) {
  console.error(`[android-intents] AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

let xml = fs.readFileSync(manifestPath, 'utf8');

const REQUIRED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
];

const manifestOpen = '<manifest';
const manifestOpenEnd = xml.indexOf('>', xml.indexOf(manifestOpen));
if (manifestOpenEnd === -1) {
  console.error('[android-intents] <manifest> element not found');
  process.exit(1);
}

const missingPermissions = REQUIRED_PERMISSIONS.filter(
  (permission) => !xml.includes(`android:name="${permission}"`)
);
if (missingPermissions.length > 0) {
  const permissionLines = missingPermissions
    .map((permission) => `    <uses-permission android:name="${permission}" />`)
    .join('\n');
  xml = `${xml.slice(0, manifestOpenEnd + 1)}\n${permissionLines}${xml.slice(manifestOpenEnd + 1)}`;
  console.log(`[android-intents] added permissions: ${missingPermissions.join(', ')}`);
}

// Inject JavaMail dependencies for the standalone Android IMAP/SMTP engine.
const appBuildGradlePath = path.resolve(root, 'android/app/build.gradle');
if (fs.existsSync(appBuildGradlePath)) {
  let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  let gradleChanged = false;
  if (!gradle.includes('com.sun.mail:android-mail')) {
    if (gradle.includes("implementation project(':capacitor-android')")) {
      gradle = gradle.replace(
        "implementation project(':capacitor-android')",
        "implementation project(':capacitor-android')\n" +
          "    implementation 'com.sun.mail:android-mail:1.6.7'\n" +
          "    implementation 'com.sun.mail:android-activation:1.6.7'"
      );
      gradleChanged = true;
      console.log('[android-intents] added JavaMail (android-mail/android-activation 1.6.7) dependencies.');
    } else {
      console.warn('[android-intents] capacitor-android dependency marker not found; JavaMail not injected.');
    }
  }
  if (!gradle.includes('META-INF/NOTICE.md') && gradle.includes('buildTypes {')) {
    const packagingBlock =
      "    packagingOptions {\n" +
      "        resources {\n" +
      "            excludes += ['META-INF/NOTICE.md', 'META-INF/LICENSE.md', 'META-INF/NOTICE', 'META-INF/LICENSE', 'META-INF/DEPENDENCIES']\n" +
      "        }\n" +
      "    }\n" +
      "    buildTypes {";
    gradle = gradle.replace('    buildTypes {', packagingBlock);
    gradleChanged = true;
    console.log('[android-intents] added JavaMail META-INF packaging excludes.');
  }
  // Older patch revisions excluded META-INF/mailcap, which breaks JavaMail's
  // multipart DataContentHandler lookup; keep mailcap and mimetypes.default.
  if (gradle.includes("'META-INF/mailcap'") || gradle.includes("'META-INF/mimetypes.default'")) {
    gradle = gradle.replace(
      /^(\s*excludes \+= \[)([^\]]*)(\]\s*)$/gm,
      (match, prefix, list, suffix) => {
        const kept = String(list)
          .split(',')
          .map((token) => token.trim())
          .filter(
            (token) =>
              token.length > 0 &&
              token !== "'META-INF/mailcap'" &&
              token !== "'META-INF/mimetypes.default'"
          );
        return `${prefix}${kept.join(', ')}${suffix}`;
      }
    );
    gradleChanged = true;
    console.log('[android-intents] restored JavaMail META-INF/mailcap/mimetypes resources.');
  }
  if (gradleChanged) {
    fs.writeFileSync(appBuildGradlePath, gradle, 'utf8');
  }
}

const applicationIndex = xml.indexOf('<application');
if (applicationIndex === -1) {
  console.error('[android-intents] <application> element not found');
  process.exit(1);
}
const applicationOpenEnd = xml.indexOf('>', applicationIndex);
let applicationTag = xml.slice(applicationIndex, applicationOpenEnd + 1);
let applicationTagChanged = false;
if (!applicationTag.includes('android:allowBackup=')) {
  // Vault key material in SharedPreferences must never leave the device via
  // Android auto-backup (the AndroidKeyStore key is non-exportable anyway).
  applicationTag = applicationTag.replace(/\s*>$/, '\n        android:allowBackup="false" >');
  applicationTagChanged = true;
} else if (/android:allowBackup="(?!false")[^"]*"/.test(applicationTag)) {
  applicationTag = applicationTag.replace(/android:allowBackup="[^"]*"/, 'android:allowBackup="false"');
  applicationTagChanged = true;
}
if (!applicationTag.includes('android:usesCleartextTraffic=')) {
  applicationTag = applicationTag.replace(/\s*>$/, '\n        android:usesCleartextTraffic="false" >');
  applicationTagChanged = true;
}
if (!applicationTag.includes('android:enableOnBackInvokedCallback=')) {
  applicationTag = applicationTag.replace(/\s*>$/, '\n        android:enableOnBackInvokedCallback="true" >');
  applicationTagChanged = true;
}
if (applicationTagChanged) {
  xml = xml.slice(0, applicationIndex) + applicationTag + xml.slice(applicationOpenEnd + 1);
}

// Register the foreground sync service (keeps the WebView IMAP IDLE stream alive in background).
if (!xml.includes('OmniMailBackgroundService')) {
  const applicationClose = xml.indexOf('</application>');
  if (applicationClose !== -1) {
    const serviceTag =
      '\n        <service\n' +
      '            android:name=".OmniMailBackgroundService"\n' +
      '            android:exported="false"\n' +
      '            android:foregroundServiceType="dataSync" />\n    ';
    xml = xml.slice(0, applicationClose) + serviceTag + xml.slice(applicationClose);
    console.log('[android-intents] registered OmniMailBackgroundService (foregroundServiceType=dataSync).');
  }
}

const mainActivityMarker = 'android:name=".MainActivity"';
const markerIndex = xml.indexOf(mainActivityMarker);
if (markerIndex === -1) {
  console.error('[android-intents] MainActivity declaration not found in AndroidManifest.xml');
  process.exit(1);
}
const activityStart = xml.lastIndexOf('<activity', markerIndex);
const activityOpenEnd = xml.indexOf('>', markerIndex);
const activityClose = xml.indexOf('</activity>', markerIndex);
if (activityStart === -1 || activityOpenEnd === -1 || activityClose === -1) {
  console.error('[android-intents] Could not locate the MainActivity element bounds');
  process.exit(1);
}

let openTag = xml.slice(activityStart, activityOpenEnd + 1);
let openTagChanged = false;
if (!openTag.includes('android:launchMode=')) {
  openTag = openTag.replace(/\s*>$/, '\n            android:launchMode="singleTask" >');
  openTagChanged = true;
}
if (!openTag.includes('android:exported=')) {
  openTag = openTag.replace(/\s*>$/, '\n            android:exported="true" >');
  openTagChanged = true;
}
if (openTagChanged) {
  xml = xml.slice(0, activityStart) + openTag + xml.slice(activityOpenEnd + 1);
}
const closeIndex = xml.indexOf('</activity>', xml.indexOf(mainActivityMarker));

const intentFilters = [
  {
    key: 'android.intent.action.SENDTO',
    block: `
            <intent-filter>
                <action android:name="android.intent.action.SENDTO" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:scheme="mailto" />
            </intent-filter>`,
  },
  {
    key: 'android:scheme="mailto"',
    block: `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="mailto" />
            </intent-filter>`,
  },
  {
    key: 'android.intent.action.SEND_MULTIPLE',
    block: `
            <intent-filter>
                <action android:name="android.intent.action.SEND_MULTIPLE" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="message/rfc822" />
                <data android:mimeType="text/plain" />
                <data android:mimeType="application/octet-stream" />
            </intent-filter>`,
  },
  {
    key: 'android.intent.action.SEND"',
    block: `
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="message/rfc822" />
                <data android:mimeType="text/plain" />
                <data android:mimeType="application/octet-stream" />
            </intent-filter>`,
  },
  {
    key: 'android:scheme="content"',
    block: `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" android:mimeType="message/rfc822" />
            </intent-filter>`,
  },
];

const activityBody = xml.slice(markerIndex, closeIndex);
let added = 0;
let filtersToInsert = '';
for (const filter of intentFilters) {
  if (!activityBody.includes(filter.key)) {
    filtersToInsert += filter.block;
    added++;
  }
}
if (filtersToInsert) {
  xml = xml.slice(0, closeIndex) + filtersToInsert + '\n' + xml.slice(closeIndex);
}
fs.writeFileSync(manifestPath, xml, 'utf8');
console.log(
  added > 0
    ? `[android-intents] injected ${added} intent filter(s) into MainActivity.`
    : '[android-intents] intent filters already present — manifest unchanged.'
);

// --- MainActivity.java bridge ------------------------------------------------
let appId = 'app.omnimail.sovereign';
try {
  if (fs.existsSync(capacitorConfigPath)) {
    const cfg = JSON.parse(fs.readFileSync(capacitorConfigPath, 'utf8'));
    if (typeof cfg.appId === 'string' && /^[a-zA-Z0-9_.]+$/.test(cfg.appId)) {
      appId = cfg.appId;
    }
  }
} catch {
  // fall back to the default appId
}
const mainActivityPath = path.resolve(
  root,
  'android/app/src/main/java',
  ...appId.split('.'),
  'MainActivity.java'
);

const mainActivitySource = `package ${appId};

import android.Manifest;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * OmniMail MainActivity: forwards mailto:, Share Target and .eml intents to the
 * web layer through the OmniMailAndroid JavaScript bridge. Generated by
 * scripts/patch-android-manifest.mjs — safe to regenerate on every cap sync.
 */
public class MainActivity extends BridgeActivity {
  private static final int MAX_INTENT_FILE_BYTES = 10 * 1024 * 1024;
  private String pendingIntentJson = "{}";
  private WebView webViewRef;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    if (getBridge() != null && getBridge().getWebView() != null) {
      webViewRef = getBridge().getWebView();
      webViewRef.addJavascriptInterface(new OmniMailIntentBridge(), "OmniMailAndroid");
    }
    captureIntent(getIntent());
  }

  @Override
  public void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    captureIntent(intent);
    if (getBridge() != null && getBridge().getWebView() != null) {
      getBridge().getWebView().post(new Runnable() {
        @Override
        public void run() {
          getBridge().getWebView().evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('omnimail-native-intent'))", null);
        }
      });
    }
  }

  private synchronized void captureIntent(Intent intent) {
    if (intent == null) return;
    try {
      String action = intent.getAction();
      if (action == null) return;
      JSONObject out = new JSONObject();
      out.put("action", action);
      Uri data = intent.getData();
      if (data != null) out.put("url", data.toString());
      String text = intent.getStringExtra(Intent.EXTRA_TEXT);
      if (text != null) out.put("text", text);
      String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
      if (subject != null) out.put("subject", subject);
      String mimeType = intent.getType();
      if (mimeType != null) out.put("mimeType", mimeType);

      List<Uri> streamUris = new ArrayList<>();
      Object streamExtra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
      if (streamExtra instanceof Uri) {
        streamUris.add((Uri) streamExtra);
      }
      ClipData clip = intent.getClipData();
      if (clip != null) {
        for (int i = 0; i < clip.getItemCount(); i++) {
          Uri uri = clip.getItemAt(i).getUri();
          if (uri != null && !streamUris.contains(uri)) streamUris.add(uri);
        }
      }

      if (Intent.ACTION_VIEW.equals(action) && data != null && "message/rfc822".equals(mimeType)) {
        JSONObject eml = readAttachment(data, mimeType);
        if (eml != null) out.put("eml", eml);
      } else if (!streamUris.isEmpty()) {
        JSONArray attachments = new JSONArray();
        long totalAttachmentBytes = 0;
        for (Uri uri : streamUris) {
          JSONObject attachment = readAttachment(uri, mimeType);
          if (attachment == null) continue;
          long attachmentSize = attachment.optLong("size", 0);
          if (!attachment.optBoolean("tooLarge", false)
              && totalAttachmentBytes + attachmentSize > 25L * 1024L * 1024L) {
            JSONObject tooLarge = new JSONObject();
            tooLarge.put("name", attachment.optString("name", "attachment"));
            tooLarge.put("type", attachment.optString("type", "application/octet-stream"));
            tooLarge.put("size", attachmentSize);
            tooLarge.put("tooLarge", true);
            attachment = tooLarge;
          } else if (!attachment.optBoolean("tooLarge", false)) {
            totalAttachmentBytes += attachmentSize;
          }
          attachments.put(attachment);
        }
        if (attachments.length() > 0) out.put("attachments", attachments);
      }
      pendingIntentJson = out.toString();
    } catch (Exception ignored) {
      // Malformed or inaccessible intent — leave the app usable.
    }
  }

  private JSONObject readAttachment(Uri uri, String fallbackType) {
    InputStream in = null;
    try {
      in = getContentResolver().openInputStream(uri);
      if (in == null) return null;
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      byte[] buffer = new byte[8192];
      int total = 0;
      int read;
      while ((read = in.read(buffer)) != -1) {
        total += read;
        if (total > MAX_INTENT_FILE_BYTES) {
          JSONObject tooLarge = new JSONObject();
          tooLarge.put("name", resolveDisplayName(uri));
          tooLarge.put("type", resolveMimeType(uri, fallbackType));
          tooLarge.put("size", total);
          tooLarge.put("tooLarge", true);
          return tooLarge;
        }
        bos.write(buffer, 0, read);
      }
      JSONObject result = new JSONObject();
      result.put("name", resolveDisplayName(uri));
      result.put("type", resolveMimeType(uri, fallbackType));
      result.put("size", total);
      result.put("base64", Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP));
      return result;
    } catch (Exception ignored) {
      return null;
    } finally {
      if (in != null) {
        try {
          in.close();
        } catch (Exception ignored) {
        }
      }
    }
  }

  private String resolveMimeType(Uri uri, String fallback) {
    try {
      String type = getContentResolver().getType(uri);
      if (type != null && !type.isEmpty()) return type;
    } catch (Exception ignored) {
    }
    return fallback != null && !fallback.isEmpty() ? fallback : "application/octet-stream";
  }

  private String resolveDisplayName(Uri uri) {
    String name = uri.getLastPathSegment();
    Cursor cursor = null;
    try {
      cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
      if (cursor != null && cursor.moveToFirst()) {
        int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
        if (idx >= 0) {
          String display = cursor.getString(idx);
          if (display != null && !display.isEmpty()) name = display;
        }
      }
    } catch (Exception ignored) {
    } finally {
      if (cursor != null) {
        try {
          cursor.close();
        } catch (Exception ignored) {
        }
      }
    }
    return name != null && !name.isEmpty() ? name : "attachment";
  }

  public class OmniMailIntentBridge {
    @JavascriptInterface
    public String consumeIntent() {
      synchronized (MainActivity.this) {
        String result = pendingIntentJson;
        pendingIntentJson = "{}";
        return result;
      }
    }

    @JavascriptInterface
    public void startBackgroundSync() {
      runOnUiThread(new Runnable() {
        @Override
        public void run() {
          try {
            if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
              requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1003);
            }
            Intent serviceIntent = new Intent(MainActivity.this, OmniMailBackgroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
              startForegroundService(serviceIntent);
            } else {
              startService(serviceIntent);
            }
          } catch (Exception ignored) {
          }
        }
      });
    }

    @JavascriptInterface
    public void performMailAction(String requestId, String action, String payloadJson) {
      if (webViewRef != null) {
        OmniMailNativeMail.execute(webViewRef, requestId, action, payloadJson);
      }
    }

    @JavascriptInterface
    public void stopMailStream(String requestId) {
      OmniMailNativeMail.stopStream(requestId);
    }

    @JavascriptInterface
    public String getOrCreateDeviceSecret() {
      try {
        return OmniMailKeystore.getOrCreateSecret(getApplicationContext());
      } catch (Exception ignored) {
        return "";
      }
    }

    @JavascriptInterface
    public void stopBackgroundSync() {
      runOnUiThread(new Runnable() {
        @Override
        public void run() {
          try {
            stopService(new Intent(MainActivity.this, OmniMailBackgroundService.class));
          } catch (Exception ignored) {
          }
        }
      });
    }

    @JavascriptInterface
    public void enqueueApkDownload(String url, String filename) {
      try {
        if (url == null || !url.startsWith("https://")) return;
        Uri downloadUri = Uri.parse(url);
        String scheme = downloadUri.getScheme();
        String host = downloadUri.getHost();
        if (scheme == null || !scheme.equalsIgnoreCase("https") || host == null) return;
        String lowerHost = host.toLowerCase();
        if (!(lowerHost.equals("github.com") || lowerHost.endsWith(".github.com") || lowerHost.endsWith(".githubusercontent.com"))) return;
        String safeName = filename == null || filename.isEmpty() ? "OmniMail-update.apk" : filename.replaceAll("[^A-Za-z0-9._-]", "_");
        DownloadManager.Request request = new DownloadManager.Request(downloadUri);
        request.setTitle(safeName);
        request.setDescription("OmniMail update");
        request.setMimeType("application/vnd.android.package-archive");
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        request.setDestinationInExternalFilesDir(getApplicationContext(), Environment.DIRECTORY_DOWNLOADS, safeName);
        DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager != null) manager.enqueue(request);
      } catch (Exception ignored) {
      }
    }
  }
}
`;

if (!fs.existsSync(path.dirname(mainActivityPath))) {
  console.error(`[android-intents] MainActivity directory missing: ${path.dirname(mainActivityPath)}`);
  process.exit(1);
}
const existingMain = fs.existsSync(mainActivityPath) ? fs.readFileSync(mainActivityPath, 'utf8') : '';
if (existingMain !== mainActivitySource) {
  fs.writeFileSync(mainActivityPath, mainActivitySource, 'utf8');
  console.log(`[android-intents] wrote intent bridge to ${mainActivityPath}`);
} else {
  console.log('[android-intents] MainActivity intent bridge already up to date.');
}

const backgroundServiceSource = `package ${appId};

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Foreground service that keeps the OmniMail process and its WebView IMAP IDLE
 * connection alive while the app is in the background. Generated by
 * scripts/patch-android-manifest.mjs.
 */
public class OmniMailBackgroundService extends Service {
  public static final String CHANNEL_ID = "omnimail_background_sync";
  public static final int NOTIFICATION_ID = 4217;
  public static final String ACTION_STOP = "app.omnimail.sovereign.action.STOP_BACKGROUND";

  @Override
  public void onCreate() {
    super.onCreate();
    createChannel();
  }

  private void createChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
      if (manager != null && manager.getNotificationChannel(CHANNEL_ID) == null) {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "OmniMail — фоновая почта",
            NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Поддержание соединения IMAP IDLE в фоновом режиме");
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
      }
    }
  }

  private Notification buildNotification() {
    Intent openIntent = new Intent(this, MainActivity.class);
    openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      flags |= PendingIntent.FLAG_IMMUTABLE;
    }
    PendingIntent openPending = PendingIntent.getActivity(this, 1001, openIntent, flags);
    Intent stopIntent = new Intent(this, OmniMailBackgroundService.class);
    stopIntent.setAction(ACTION_STOP);
    PendingIntent stopPending = PendingIntent.getService(this, 1002, stopIntent, flags);

    Notification.Builder builder;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      builder = new Notification.Builder(this, CHANNEL_ID);
    } else {
      builder = new Notification.Builder(this);
    }
    builder
        .setContentTitle("OmniMail")
        .setContentText("Слежу за новой почтой в фоне (IMAP IDLE)")
        .setSmallIcon(android.R.drawable.stat_notify_more)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(openPending)
        .setDeleteIntent(stopPending)
        .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Остановить", stopPending);
    return builder.build();
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent != null && ACTION_STOP.equals(intent.getAction())) {
      stopForeground(true);
      stopSelf();
      return START_NOT_STICKY;
    }
    Notification notification = buildNotification();
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
    } else {
      startForeground(NOTIFICATION_ID, notification);
    }
    return START_NOT_STICKY;
  }

  @Override
  public void onDestroy() {
    stopForeground(true);
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
`;

const backgroundServicePath = path.join(path.dirname(mainActivityPath), 'OmniMailBackgroundService.java');
const existingService = fs.existsSync(backgroundServicePath) ? fs.readFileSync(backgroundServicePath, 'utf8') : '';
if (existingService !== backgroundServiceSource) {
  fs.writeFileSync(backgroundServicePath, backgroundServiceSource, 'utf8');
  console.log(`[android-intents] wrote foreground sync service to ${backgroundServicePath}`);
} else {
  console.log('[android-intents] OmniMailBackgroundService already up to date.');
}

// Keep JavaMail/JavaActivation providers and bridge classes intact under R8 minification.
const proguardPath = path.resolve(root, 'android/app/proguard-rules.pro');
const PROGUARD_MARKER = '# OmniMail native mail engine (generated by patch-android-manifest.mjs)';
const proguardRules = `${PROGUARD_MARKER}
-keep class ${appId}.OmniMailNativeMail { *; }
-keep class ${appId}.OmniMailKeystore { *; }
-keep class ${appId}.MainActivity { *; }
-keep class ${appId}.MainActivity$OmniMailIntentBridge { *; }
-keep class ${appId}.OmniMailBackgroundService { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions
-keep class javax.mail.** { *; }
-keep class javax.activation.** { *; }
-keep class com.sun.mail.** { *; }
-keep class myjava.awt.datatransfer.** { *; }
-dontwarn java.awt.**
-dontwarn javax.security.**
`;
const existingProguard = fs.existsSync(proguardPath) ? fs.readFileSync(proguardPath, 'utf8') : '';
if (!existingProguard.includes(PROGUARD_MARKER)) {
  const nextProguard = `${existingProguard.trimEnd()}\n\n${proguardRules}`;
  fs.writeFileSync(proguardPath, nextProguard, 'utf8');
  console.log(`[android-intents] added JavaMail/bridge keep rules to ${proguardPath}`);
} else if (!existingProguard.includes(`-keep class ${appId}.OmniMailNativeMail`)) {
  // Regenerate the generated block if the applicationId changed.
  const withoutGenerated = existingProguard.replace(
    new RegExp(`\\n*${PROGUARD_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*$`),
    ''
  );
  fs.writeFileSync(proguardPath, `${withoutGenerated.trimEnd()}\n\n${proguardRules}`, 'utf8');
  console.log('[android-intents] refreshed JavaMail/bridge keep rules in proguard-rules.pro');
}

// Copy standalone Java helpers (native mail engine, Android Keystore) from repo.
const javaHelpersDir = path.resolve(root, 'scripts/android');
if (!fs.existsSync(javaHelpersDir)) {
  console.error(`[android-intents] missing native helper sources at ${javaHelpersDir}`);
  process.exit(1);
}
const helperFiles = fs.readdirSync(javaHelpersDir).filter((name) => name.endsWith('.java'));
if (helperFiles.length === 0) {
  console.error(`[android-intents] no .java helper sources found in ${javaHelpersDir}`);
  process.exit(1);
}
{
  const packageDir = path.dirname(mainActivityPath);
  for (const helper of helperFiles) {
    const src = path.join(javaHelpersDir, helper);
    const dst = path.join(packageDir, helper);
    const next = fs.readFileSync(src, 'utf8');
    const prev = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : '';
    if (prev !== next) {
      fs.writeFileSync(dst, next, 'utf8');
      console.log(`[android-intents] copied native helper ${helper}`);
    }
  }
}
