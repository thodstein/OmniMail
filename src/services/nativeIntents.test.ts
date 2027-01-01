import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedApkDownloadUrl,
  parseAndroidIntentJson,
  parseMailtoUrl,
  startAndroidBackgroundSync,
  stopAndroidBackgroundSync,
} from './nativeIntents.ts';

test('nativeIntents: parses Android mailto VIEW/launch URL JSON', () => {
  const intent = parseAndroidIntentJson(
    JSON.stringify({ action: 'android.intent.action.VIEW', url: 'mailto:user@example.com?subject=Hi&body=Hello' })
  );
  assert.ok(intent);
  assert.deepEqual(intent?.to, ['user@example.com']);
  assert.equal(intent?.subject, 'Hi');
  assert.equal(intent?.body, 'Hello');
  assert.deepEqual(parseMailtoUrl('mailto:a@b.c, d@e.f?cc=cc@x.y'), {
    to: ['a@b.c', 'd@e.f'],
    cc: ['cc@x.y'],
    bcc: [],
    subject: '',
    body: '',
  });
});

test('nativeIntents: parses Share Target text and base64 attachments', () => {
  const intent = parseAndroidIntentJson(
    JSON.stringify({
      action: 'android.intent.action.SEND',
      subject: 'Shared subject',
      text: 'Shared body',
      attachments: [
        { name: 'photo.png', type: 'image/png', size: 4, base64: 'aGVsbG8=' },
        { name: 'huge.bin', type: 'application/octet-stream', size: 20000000, tooLarge: true },
      ],
    })
  );
  assert.ok(intent);
  assert.equal(intent?.subject, 'Shared subject');
  assert.equal(intent?.body, 'Shared body');
  assert.equal(intent?.attachments?.length, 2);
  assert.equal(intent?.attachments?.[0].contentBase64, 'aGVsbG8=');
  assert.equal(intent?.attachments?.[1].tooLarge, true);
  assert.equal(intent?.attachments?.[1].contentBase64, undefined);
});

test('nativeIntents: parses opened .eml payload and rejects malformed input', () => {
  const intent = parseAndroidIntentJson(
    JSON.stringify({
      action: 'android.intent.action.VIEW',
      mimeType: 'message/rfc822',
      eml: { name: 'message.eml', type: 'message/rfc822', size: 3, base64: 'ZnJvbQ==' },
    })
  );
  assert.ok(intent?.eml);
  assert.equal(intent?.eml?.name, 'message.eml');
  assert.equal(intent?.eml?.contentBase64, 'ZnJvbQ==');
  assert.equal(parseAndroidIntentJson('not-json'), null);
  assert.equal(parseAndroidIntentJson('{}'), null);
  assert.equal(parseAndroidIntentJson(JSON.stringify({ action: 'android.intent.action.VIEW' })), null);
});

test('nativeIntents: APK download URL allowlist only accepts GitHub release hosts', () => {
  assert.equal(isAllowedApkDownloadUrl('https://github.com/thodstein/OmniMail/releases/download/v2.7.0/OmniMail.apk'), true);
  assert.equal(isAllowedApkDownloadUrl('https://objects.githubusercontent.com/assets/OmniMail.apk'), true);
  assert.equal(isAllowedApkDownloadUrl('https://release-assets.githubusercontent.com/asset.apk'), true);
  assert.equal(isAllowedApkDownloadUrl('http://github.com/file.apk'), false);
  assert.equal(isAllowedApkDownloadUrl('https://evil.example/OmniMail.apk'), false);
  assert.equal(isAllowedApkDownloadUrl('https://github.com.evil.example/file.apk'), false);
  assert.equal(isAllowedApkDownloadUrl('not-a-url'), false);
});

test('nativeIntents: background sync bridge is a safe no-op outside Android', () => {
  assert.equal(startAndroidBackgroundSync(), false);
  assert.equal(stopAndroidBackgroundSync(), false);
});
