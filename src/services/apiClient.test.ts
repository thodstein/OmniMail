import test from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, isNativeMailMode, setApiBase } from './apiClient.ts';
import { installNativeMailBridgeCallbacks } from './nativeMailApi.ts';

interface MockStorage {
  store: Map<string, string>;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function createStorage(): MockStorage {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => (store.has(key) ? store.get(key)! : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

test('apiClient: native mail mode is active only with a bridge and an empty API base', async () => {
  const localStorage = createStorage();
  const calls: Array<{ id: string; action: string; payload: string }> = [];
  const mockWindow = {
    localStorage,
    OmniMailAndroid: {
      performMailAction: (id: string, action: string, payload: string) => {
        calls.push({ id, action, payload });
      },
    },
    __omniNativeMailResolve: undefined as ((id: string, result: string) => void) | undefined,
  };
  (globalThis as unknown as { window?: typeof mockWindow }).window = mockWindow;
  installNativeMailBridgeCallbacks();
  try {
    assert.equal(isNativeMailMode(), true);
    const pending = apiFetch('/api/mail/imap/folders', {
      method: 'POST',
      body: JSON.stringify({ host: 'imap.example.test', username: 'u', password: 'p' }),
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, 'folders');
    mockWindow.__omniNativeMailResolve?.(
      calls[0].id,
      JSON.stringify({ status: 200, body: { ok: true, folders: [{ path: 'INBOX' }] } })
    );
    const response = await pending;
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, folders: [{ path: 'INBOX' }] });

    setApiBase('https://omnimail.example.test');
    assert.equal(isNativeMailMode(), false);
    localStorage.removeItem('omnimail_api_base');

    delete (mockWindow as { OmniMailAndroid?: unknown }).OmniMailAndroid;
    assert.equal(isNativeMailMode(), false);
  } finally {
    delete (globalThis as unknown as { window?: typeof mockWindow }).window;
  }
});
