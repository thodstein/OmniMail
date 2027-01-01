import test from 'node:test';
import assert from 'node:assert/strict';
import {
  installNativeMailBridgeCallbacks,
  isNativeMailAvailable,
  nativeMailFetch,
  resolveNativeMailAction,
} from './nativeMailApi.ts';

interface BridgeCall {
  id: string;
  action: string;
  payload: Record<string, unknown>;
}

interface MockWindow {
  OmniMailAndroid: {
    performMailAction: (id: string, action: string, payloadJson: string) => void;
    stopMailStream: (id: string) => void;
  };
  __omniNativeMailResolve?: (requestId: string, resultJson: string) => void;
  __omniNativeMailEvent?: (requestId: string, eventName: string, dataJson: string) => void;
}

function installMockWindow(): { mock: MockWindow; calls: BridgeCall[]; stopped: string[] } {
  const calls: BridgeCall[] = [];
  const stopped: string[] = [];
  const mock: MockWindow = {
    OmniMailAndroid: {
      performMailAction(id, action, payloadJson) {
        calls.push({ id, action, payload: JSON.parse(payloadJson) as Record<string, unknown> });
      },
      stopMailStream(id) {
        stopped.push(id);
      },
    },
  };
  (globalThis as unknown as { window?: MockWindow }).window = mock;
  installNativeMailBridgeCallbacks();
  return { mock, calls, stopped };
}

function clearMockWindow(): void {
  delete (globalThis as unknown as { window?: MockWindow }).window;
}

test('nativeMailApi: maps server mail routes to native actions', () => {
  assert.equal(resolveNativeMailAction('/api/mail/imap/folders'), 'folders');
  assert.equal(resolveNativeMailAction('/api/mail/imap/sync?x=1'), 'sync');
  assert.equal(resolveNativeMailAction('/api/mail/imap/flags'), 'flags');
  assert.equal(resolveNativeMailAction('/api/mail/imap/move'), 'move');
  assert.equal(resolveNativeMailAction('/api/mail/imap/append'), 'append');
  assert.equal(resolveNativeMailAction('/api/mail/imap/idle'), 'idle');
  assert.equal(resolveNativeMailAction('/api/mail/smtp/send'), 'smtpSend');
  assert.equal(resolveNativeMailAction('/api/mail/outbox'), null);
  assert.equal(resolveNativeMailAction('/api/ai/task'), null);
  assert.equal(resolveNativeMailAction('https://mail.example.com/api/mail/imap/sync'), null);
});

test('nativeMailApi: bridge detection is a safe no-op outside Android', async () => {
  assert.equal(isNativeMailAvailable(), false);
  assert.equal(await nativeMailFetch('/api/mail/imap/sync', { method: 'POST', body: '{}' }), null);
  assert.equal(await nativeMailFetch('https://example.com/api/mail/imap/sync'), null);
});

test('nativeMailApi: resolves native envelopes and preserves status codes', async () => {
  const { mock, calls } = installMockWindow();
  try {
    const pending = nativeMailFetch('/api/mail/imap/sync', {
      method: 'POST',
      body: JSON.stringify({ host: 'imap.example.test', port: 993, tls: true, username: 'u', password: 'p' }),
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, 'sync');
    assert.equal(calls[0].payload.host, 'imap.example.test');
    mock.__omniNativeMailResolve?.(
      calls[0].id,
      JSON.stringify({ status: 200, body: { ok: true, count: 1, messages: [{ uid: 9 }] } })
    );
    const response = await pending;
    assert.ok(response);
    assert.equal(response.status, 200);
    const json = (await response.json()) as { ok: boolean; count: number; messages: Array<{ uid: number }> };
    assert.equal(json.ok, true);
    assert.equal(json.count, 1);
    assert.equal(json.messages[0].uid, 9);

    const failing = nativeMailFetch('/api/mail/imap/flags', { method: 'POST', body: '{}' });
    mock.__omniNativeMailResolve?.(
      calls[1].id,
      JSON.stringify({ status: 502, body: { ok: false, error: 'IMAP login failed' } })
    );
    const failedResponse = await failing;
    assert.ok(failedResponse);
    assert.equal(failedResponse.status, 502);
    assert.equal(((await failedResponse.json()) as { error: string }).error, 'IMAP login failed');

    const invalid = nativeMailFetch('/api/mail/imap/folders', { method: 'POST', body: '{}' });
    mock.__omniNativeMailResolve?.(calls[2].id, 'not-json');
    const invalidResponse = await invalid;
    assert.ok(invalidResponse);
    assert.equal(invalidResponse.status, 502);
    assert.match(((await invalidResponse.json()) as { error: string }).error, /Invalid response/);
  } finally {
    clearMockWindow();
  }
});

test('nativeMailApi: append normalizes raw MIME text into rawBase64', async () => {
  const { mock, calls } = installMockWindow();
  try {
    const pending = nativeMailFetch('/api/mail/imap/append', {
      method: 'POST',
      body: JSON.stringify({ host: 'imap.example.test', username: 'u', password: 'p', folder: 'Sent', raw: 'Hello' }),
    });
    assert.equal(calls[0].action, 'append');
    assert.equal(calls[0].payload.raw, undefined);
    assert.equal(calls[0].payload.rawBase64, Buffer.from('Hello', 'utf8').toString('base64'));
    mock.__omniNativeMailResolve?.(calls[0].id, JSON.stringify({ status: 200, body: { ok: true, folder: 'Sent' } }));
    const response = await pending;
    assert.ok(response);
    assert.equal(response.status, 200);
  } finally {
    clearMockWindow();
  }
});

test('nativeMailApi: idle stream forwards SSE events, stops on abort and releases the abort listener', async () => {
  const { mock, calls, stopped } = installMockWindow();
  try {
    const controller = new AbortController();
    const signal = controller.signal;
    let removedListeners = 0;
    const originalRemove = signal.removeEventListener.bind(signal);
    const patchedSignal = signal as AbortSignal & { removeEventListener: typeof signal.removeEventListener };
    patchedSignal.removeEventListener = ((...args: Parameters<AbortSignal['removeEventListener']>) => {
      removedListeners += 1;
      return originalRemove(...args);
    }) as typeof signal.removeEventListener;

    const response = await nativeMailFetch('/api/mail/imap/idle', {
      method: 'POST',
      body: JSON.stringify({ host: 'imap.example.test', user: 'u', pass: 'p', mailbox: 'INBOX' }),
      signal,
    });
    assert.ok(response);
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, 'idle');
    const idleId = calls[0].id;
    const reader = response.body?.getReader();
    assert.ok(reader);

    mock.__omniNativeMailEvent?.(idleId, 'connected', JSON.stringify({ mailbox: 'INBOX', exists: 2 }));
    const first = await reader!.read();
    assert.equal(first.done, false);
    const text = new TextDecoder().decode(first.value);
    assert.match(text, /event: connected\ndata: \{"mailbox":"INBOX","exists":2\}\n\n/);

    controller.abort();
    assert.deepEqual(stopped, [idleId]);
    assert.ok(removedListeners >= 1, 'abort listener must be removed on cleanup');
    const end = await reader!.read();
    assert.equal(end.done, true);
  } finally {
    clearMockWindow();
  }
});

test('nativeMailApi: idle error event stops the native stream and closes SSE', async () => {
  const { mock, calls, stopped } = installMockWindow();
  try {
    const controller = new AbortController();
    const response = await nativeMailFetch('/api/mail/imap/idle', {
      method: 'POST',
      body: '{}',
      signal: controller.signal,
    });
    assert.ok(response);
    const idleId = calls[0].id;
    const reader = response.body?.getReader();
    assert.ok(reader);
    mock.__omniNativeMailEvent?.(idleId, 'error', JSON.stringify({ message: 'IMAP server does not support IDLE.' }));
    const errorChunk = await reader!.read();
    assert.equal(errorChunk.done, false);
    const errorText = new TextDecoder().decode(errorChunk.value);
    assert.match(errorText, /event: error\ndata: \{"message":"IMAP server does not support IDLE\."\}/);
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(stopped, [idleId]);
    const end = await reader!.read();
    assert.equal(end.done, true);
  } finally {
    clearMockWindow();
  }
});

test('nativeMailApi: idle stream aborted before start never calls the bridge', async () => {
  const { calls } = installMockWindow();
  try {
    const controller = new AbortController();
    controller.abort();
    const response = await nativeMailFetch('/api/mail/imap/idle', {
      method: 'POST',
      body: '{}',
      signal: controller.signal,
    });
    assert.ok(response);
    assert.equal(calls.length, 0);
    const reader = response.body?.getReader();
    const result = await reader!.read();
    assert.equal(result.done, true);
  } finally {
    clearMockWindow();
  }
});
