import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RU_PHRASES, RU_RULES, translatePhrase } from './translations.ts';

/**
 * Brand names and acronyms intentionally kept identical to the English key.
 * Everything else in RU_PHRASES must differ from its English source phrase.
 */
const IDENTICAL_VALUE_ALLOWLIST = [
  'AES-256-GCM',
  'E2EE',
  'Fastmail',
  'Gmail',
  'Gmail OAuth2',
  'IMAP / SMTP',
  'JMAP',
  'Mail.ru',
  'TLS',
];

const normalize = (s: string): string => s.trim().replace(/\s+/g, ' ');

test('RU_PHRASES loads and covers the deep modals and core screens', () => {
  const keys = Object.keys(RU_PHRASES);
  // The dictionary started at 328 entries; the W6 i18n tail grows it far past 1000.
  assert.ok(keys.length >= 1000, `expected >= 1000 dictionary entries, got ${keys.length}`);
  assert.ok(keys.length >= 350);
  assert.ok(RU_RULES.length >= 18, `expected runtime rules to be present, got ${RU_RULES.length}`);
});

test('RU_PHRASES keys are normalized and values are non-empty Russian strings', () => {
  for (const [key, value] of Object.entries(RU_PHRASES)) {
    assert.equal(typeof value, 'string', `value for ${JSON.stringify(key)} must be a string`);
    assert.ok(value.length > 0, `value for ${JSON.stringify(key)} must not be empty`);
    assert.equal(value, value.trim(), `value for ${JSON.stringify(key)} must be trimmed`);
    assert.equal(key, normalize(key), `key ${JSON.stringify(key)} must be trimmed and single-spaced`);
  }
});

test('only allowlisted brand/acronym entries equal their English key', () => {
  const identical = Object.keys(RU_PHRASES)
    .filter((key) => RU_PHRASES[key] === key)
    .sort();
  assert.deepEqual(identical, [...IDENTICAL_VALUE_ALLOWLIST].sort());
  for (const key of IDENTICAL_VALUE_ALLOWLIST) {
    assert.equal(RU_PHRASES[key], key, `allowlisted key ${JSON.stringify(key)} must exist`);
  }
});

test('representative deep-modal and core-screen phrases map to Russian', () => {
  const samples: Record<string, string> = {
    'Sieve Rules': 'Правила Sieve',
    'Create Manual Sieve Rule': 'Создать правило Sieve вручную',
    'MCP Server': 'MCP-сервер',
    'Generate Keypair': 'Создать пару ключей',
    'Save Draft': 'Сохранить черновик',
    'Snooze Conversation': 'Отложить беседу',
    'Send Test Alert': 'Отправить тестовое оповещение',
    'Panic Lock & Zeroize': 'Panic Lock и зачистка',
    'Create Masked Alias': 'Создать маскированный алиас',
    'Live Runtime Watchdog & System Diagnostics':
      'Runtime Watchdog и системная диагностика в реальном времени',
    'P2P WebRTC & Encrypted Vault Sync (.omnivault)':
      'P2P WebRTC и синхронизация зашифрованного хранилища (.omnivault)',
    'Import .ics': 'Импорт .ics',
    'Re-Probe': 'Повторить проверку',
    'Email Action Board (Kanban)': 'Доска действий из писем (Kanban)',
    'The Screener (Hey-Style Gatekeeper)': 'Скринер (привратник в стиле HEY)',
    'The Feed & Subscriptions': 'Лента и подписки',
    'Storage Space Analyzer & Newsletter Cleaner': 'Анализатор места и очистка рассылок',
    'Ask Your Mail': 'Спросите свою почту',
    'Contact name:': 'Имя контакта:',
    'Follow-Ups & Scheduled Outbox': 'Напоминания и отложенные письма',
    'AI Changelog Digest': 'ИИ-дайджест изменений',
    'Alias Shield (SimpleLogin / Addy.io / +Suffix)': 'Защита алиасов (SimpleLogin / Addy.io / +суффикс)',
    'Connect Claude Desktop, Cursor or External Agents':
      'Подключите Claude Desktop, Cursor или внешних агентов',
    'Document Inspector': 'Инспектор документов',
    'Event / .ics': 'Событие / .ics',
  };

  for (const [en, ru] of Object.entries(samples)) {
    assert.equal(RU_PHRASES[en], ru, `missing/mismatched translation for ${JSON.stringify(en)}`);
    assert.equal(translatePhrase(en), ru, `translatePhrase failed for ${JSON.stringify(en)}`);
    assert.match(ru, /[\u0400-\u04FF]/, `translation for ${JSON.stringify(en)} must be Russian`);
  }
});

test('translatePhrase normalizes surrounding and repeated whitespace before lookup', () => {
  assert.equal(translatePhrase('  Sieve   Rules  '), 'Правила Sieve');
  assert.equal(translatePhrase('Save Draft'), 'Сохранить черновик');
});

test('unknown phrases are returned unchanged', () => {
  const unknown = 'Totally unknown phrase 12345';
  assert.equal(translatePhrase(unknown), unknown);
  assert.equal(translatePhrase(''), '');
});

test('runtime regex rules translate interpolated UI messages', () => {
  assert.equal(
    translatePhrase('Zero-Trust Shield blocked 2 remote image(s) and 5 tracking pixel(s).'),
    'Zero-Trust Shield заблокировал удалённых изображений: 2 и трекерных пикселей: 5.'
  );
  assert.equal(
    translatePhrase('New version available (current: v2.6.0) — click to update'),
    'Доступна новая версия (текущая: v2.6.0) — нажмите, чтобы обновить'
  );
  assert.equal(
    translatePhrase('Room A7K9P2 active. Enter this code on your second device.'),
    'Комната A7K9P2 активна. Введите этот код на втором устройстве.'
  );
  assert.equal(translatePhrase('AI extracted from "Q4 plan"'), 'ИИ извлёк из «Q4 plan»');
  assert.equal(
    translatePhrase('Imported 3 calendar event(s) from invite.ics.'),
    'Импортировано событий календаря: 3 из invite.ics.'
  );
  assert.equal(
    translatePhrase('Offline Orama + Semantic Vector Search found 2 relevant email(s) across 10 messages (Cloud AI bypassed under AirgappedLocalOnly). Top match: "x".'),
    'Офлайн-поиск Orama + семантический векторный поиск нашёл писем: 2 среди 10 (облачный ИИ обойдён в режиме AirgappedLocalOnly). Лучшее совпадение: «x».'
  );
});

test('RU_PHRASES source has no duplicate raw keys', () => {
  const sourcePath = fileURLToPath(new URL('./translations.ts', import.meta.url));
  const source = readFileSync(sourcePath, 'utf8');
  const start = source.indexOf('export const RU_PHRASES');
  const end = source.indexOf('\n};', start);
  assert.ok(start >= 0 && end > start, 'could not locate RU_PHRASES object literal');

  const body = source.slice(start, end);
  const seen = new Map<string, number>();
  for (const line of body.split('\n')) {
    const match = line.match(/^ {2}('((?:[^'\\]|\\.)*)'|([A-Za-z_$][A-Za-z0-9_$]*)):/);
    if (!match) continue;
    const rawKey =
      match[2] !== undefined
        ? match[2].replace(/\\'/g, "'").replace(/\\\\/g, '\\')
        : (match[3] as string);
    seen.set(rawKey, (seen.get(rawKey) ?? 0) + 1);
  }

  const duplicates = [...seen.entries()].filter(([, count]) => count > 1).map(([key]) => key);
  assert.deepEqual(duplicates, [], `duplicate raw keys: ${duplicates.join(', ')}`);
  assert.equal(
    seen.size,
    Object.keys(RU_PHRASES).length,
    'source key parser must find every runtime dictionary key'
  );
});
