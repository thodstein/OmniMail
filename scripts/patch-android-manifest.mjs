/**
 * Inject mailto: intent-filters into the generated Capacitor AndroidManifest.
 *
 * The intent-filter blocks are copied from the FairEmail manifest
 * (M66B/FairEmail, app/src/main/AndroidManifest.xml) — a donor named in the
 * project's master spec. Capacitor's template only registers the launcher
 * intent, so without this patch Android never offers OmniMail for mailto: links.
 *
 * Idempotent: re-running leaves the manifest unchanged.
 * Usage: node scripts/patch-android-manifest.mjs (from the repo root, after `npx cap add android`)
 */
import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.error(`[android-intents] AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

let xml = fs.readFileSync(manifestPath, 'utf8');

if (xml.includes('android.intent.action.SENDTO') && xml.includes('android:scheme="mailto"')) {
  console.log('[android-intents] mailto intent-filters already present — nothing to do.');
  process.exit(0);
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
if (!openTag.includes('android:launchMode=')) {
  openTag = openTag.replace(/\s*>$/, '\n            android:launchMode="singleTask" >');
  xml = xml.slice(0, activityStart) + openTag + xml.slice(activityOpenEnd + 1);
  // activity positions shifted by the inserted attribute; recompute closing index
}
const closeIndex = xml.indexOf('</activity>', xml.indexOf(mainActivityMarker));

// Copied from M66B/FairEmail AndroidManifest.xml (VIEW + SENDTO mailto handlers).
const intentFilters = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="mailto" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SENDTO" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:scheme="mailto" />
            </intent-filter>
`;

xml = xml.slice(0, closeIndex) + intentFilters + xml.slice(closeIndex);
fs.writeFileSync(manifestPath, xml, 'utf8');
console.log('[android-intents] mailto intent-filters injected into MainActivity.');
