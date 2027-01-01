import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSmtpTransportOptions } from './smtpConfig.ts';
import { cycleFocusIndex } from './focusTrap.ts';

test('smtpConfig: auto-detects implicit TLS on 465 and STARTTLS on 587', () => {
  const implicit = resolveSmtpTransportOptions('smtp.yandex.ru', 465);
  assert.deepEqual(implicit, { host: 'smtp.yandex.ru', port: 465, secure: true, requireTLS: false });

  const starttls = resolveSmtpTransportOptions('smtp.mail.ru', 587);
  assert.deepEqual(starttls, { host: 'smtp.mail.ru', port: 587, secure: false, requireTLS: true });

  const fallback = resolveSmtpTransportOptions('smtp.example.com', 'not-a-port');
  assert.equal(fallback.port, 465);
  assert.equal(fallback.secure, true);

  const explicit = resolveSmtpTransportOptions('smtp.example.com', 2525, false);
  assert.equal(explicit.secure, false);
  assert.equal(explicit.requireTLS, true);

  const explicitTls = resolveSmtpTransportOptions('smtp.example.com', 587, true);
  assert.equal(explicitTls.secure, true);
  assert.equal(explicitTls.requireTLS, false);
});

test('focusTrap: cycleFocusIndex wraps forward and backward', () => {
  assert.equal(cycleFocusIndex(-1, 3, false), 0);
  assert.equal(cycleFocusIndex(-1, 3, true), 2);
  assert.equal(cycleFocusIndex(2, 3, false), 0);
  assert.equal(cycleFocusIndex(0, 3, true), 2);
  assert.equal(cycleFocusIndex(1, 1, false), 0);
  assert.equal(cycleFocusIndex(0, 0, false), -1);
});
