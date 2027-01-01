import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import {
  createSafeFetch,
  isPublicIpAddress,
  resolvePublicAddresses,
  type SafeFetchDeps,
} from './safeFetch.ts';

class FakeIncomingMessage extends EventEmitter {
  statusCode: number;
  statusMessage: string;
  headers: Record<string, string | string[]>;
  destroyed = false;
  resumed = false;

  constructor(
    statusCode: number,
    headers: Record<string, string | string[]> = {},
    statusMessage = ''
  ) {
    super();
    this.statusCode = statusCode;
    this.headers = headers;
    this.statusMessage = statusMessage;
  }

  destroy(): this {
    this.destroyed = true;
    return this;
  }

  resume(): this {
    this.resumed = true;
    return this;
  }
}

type RequestOptions = Parameters<NonNullable<SafeFetchDeps['request']>>[1];
type RequestAdapter = NonNullable<SafeFetchDeps['request']>;

interface RecordedRequest {
  url: URL;
  options: RequestOptions;
  aborted: boolean;
  emitError: (error: unknown) => void;
}

type SendResponse = (res: FakeIncomingMessage, chunks?: Array<string | Uint8Array>) => void;
type RequestResponder = (record: RecordedRequest, sendResponse: SendResponse) => void;

function createFakeRequest(respond: RequestResponder): {
  request: RequestAdapter;
  records: RecordedRequest[];
} {
  const records: RecordedRequest[] = [];
  const request: RequestAdapter = (url, options) => {
    const emitter = new EventEmitter();
    const record: RecordedRequest = {
      url,
      options,
      aborted: false,
      emitError: (error: unknown) => {
        emitter.emit('error', error);
      },
    };
    records.push(record);
    const sendResponse: SendResponse = (res, chunks = []) => {
      options.onResponse(res as unknown as IncomingMessage);
      for (const chunk of chunks) {
        res.emit('data', chunk);
      }
      res.emit('end');
    };
    respond(record, sendResponse);
    return {
      abort: () => {
        record.aborted = true;
      },
      on: (event, listener) => {
        emitter.on(event, listener);
      },
    };
  };
  return { request, records };
}

const allowAll = (): { valid: boolean } => ({ valid: true });

function resolveWith(addressByHost: Record<string, Array<{ address: string; family: number }>>) {
  return async (hostname: string): Promise<Array<{ address: string; family: number }>> => {
    const entry = addressByHost[hostname];
    if (!entry) throw new Error(`ENOTFOUND ${hostname}`);
    return entry;
  };
}

test('isPublicIpAddress: classifies IPv4 addresses', () => {
  assert.equal(isPublicIpAddress('8.8.8.8'), true);
  assert.equal(isPublicIpAddress('93.184.216.34'), true);
  const blocked = [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '100.64.0.1',
    '198.18.0.1',
    '198.19.255.254',
    '192.0.0.1',
    '192.0.2.1',
    '198.51.100.1',
    '203.0.113.1',
    '255.255.255.255',
    '0.0.0.0',
    '224.0.0.1',
    'not-an-ip',
    '',
  ];
  for (const address of blocked) {
    assert.equal(isPublicIpAddress(address), false, `expected blocked: ${address}`);
  }
});

test('isPublicIpAddress: classifies IPv6 addresses', () => {
  assert.equal(isPublicIpAddress('2606:4700:4700::1111'), true);
  assert.equal(isPublicIpAddress('2001:4860:4860::8888'), true);
  assert.equal(isPublicIpAddress('::ffff:8.8.8.8'), true);
  assert.equal(isPublicIpAddress('::ffff:0808:0808'), true);

  const blocked = [
    '::',
    '::1',
    'fe80::1',
    'febf:ffff::1',
    'fc00::1',
    'fd00::1',
    'ff02::1',
    '2001:db8::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '::ffff:169.254.169.254',
    '2002:c000:0201::1',
    'not-an-ip',
  ];
  for (const address of blocked) {
    assert.equal(isPublicIpAddress(address), false, `expected blocked: ${address}`);
  }
});

test('resolvePublicAddresses: returns public addresses from injected resolver', async () => {
  const publicAddresses = [
    { address: '93.184.216.34', family: 4 },
    { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
  ];
  const resolved = await resolvePublicAddresses('example.com', async () => publicAddresses);
  assert.deepEqual(resolved, publicAddresses);
});

test('resolvePublicAddresses: rejects private and mixed resolver results', async () => {
  await assert.rejects(
    resolvePublicAddresses('private.example', async () => [{ address: '10.0.0.1', family: 4 }]),
    /Blocked non-public address 10\.0\.0\.1 for host private\.example\./
  );
  await assert.rejects(
    resolvePublicAddresses('mixed.example', async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ]),
    /Blocked non-public address 10\.0\.0\.1 for host mixed\.example\./
  );
  await assert.rejects(
    resolvePublicAddresses('mixed.example', async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '::1', family: 6 },
    ]),
    /Blocked non-public address ::1 for host mixed\.example\./
  );
  await assert.rejects(
    resolvePublicAddresses('empty.example', async () => []),
    /Host empty\.example did not resolve\./
  );
  let called = 0;
  await assert.rejects(
    resolvePublicAddresses('fail.example', async () => {
      called += 1;
      throw new Error('dns down');
    }),
    /Host fail\.example did not resolve\./
  );
  assert.equal(called, 1);
});

test('resolvePublicAddresses: validates IP literals directly without DNS', async () => {
  let called = 0;
  const resolver = async (): Promise<Array<{ address: string; family: number }>> => {
    called += 1;
    return [{ address: '8.8.8.8', family: 4 }];
  };

  assert.deepEqual(await resolvePublicAddresses('8.8.8.8', resolver), [
    { address: '8.8.8.8', family: 4 },
  ]);
  assert.deepEqual(await resolvePublicAddresses('[2606:4700:4700::1111]', resolver), [
    { address: '2606:4700:4700::1111', family: 6 },
  ]);
  await assert.rejects(
    resolvePublicAddresses('169.254.169.254', resolver),
    /Blocked non-public address 169\.254\.169\.254 for host 169\.254\.169\.254\./
  );
  await assert.rejects(
    resolvePublicAddresses('::1', resolver),
    /Blocked non-public address ::1 for host ::1\./
  );
  assert.equal(called, 0);

  await assert.rejects(resolvePublicAddresses('', resolver), /Hostname is empty\./);
  await assert.rejects(resolvePublicAddresses('bad host', resolver), /Invalid hostname/);
});

test('createSafeFetch: rejects non-public resolution before issuing request', async () => {
  let requestCalls = 0;
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({
        'metadata.example': [{ address: '169.254.169.254', family: 4 }],
      }),
      request: () => {
        requestCalls += 1;
        throw new Error('request must not be called');
      },
    },
  });
  await assert.rejects(
    fetchFn('https://metadata.example/latest/meta-data'),
    /Blocked non-public address 169\.254\.169\.254 for host metadata\.example\./
  );
  assert.equal(requestCalls, 0);
});

test('createSafeFetch: rejects invalid URLs, credentials, schemes, and validateUrl failures', async () => {
  let resolveCalls = 0;
  const { request } = createFakeRequest((_record, sendResponse) => {
    sendResponse(new FakeIncomingMessage(200, {}, 'OK'), ['ok']);
  });
  const fetchFn = createSafeFetch({
    validateUrl: (url) => {
      if (url.hostname === 'forbidden.example') return { valid: false, reason: 'host is not allowed' };
      return { valid: true };
    },
    deps: {
      resolveHost: async () => {
        resolveCalls += 1;
        return [{ address: '93.184.216.34', family: 4 }];
      },
      request,
    },
  });

  await assert.rejects(fetchFn('not a url'), /Invalid URL\./);
  await assert.rejects(
    fetchFn('https://user:secret@example.com/'),
    /URLs with embedded credentials are not allowed\./
  );
  await assert.rejects(fetchFn('ftp://example.com/'), /Blocked URL/);
  await assert.rejects(fetchFn('file:///etc/passwd'), /Blocked URL/);
  await assert.rejects(
    fetchFn('https://forbidden.example/'),
    /Blocked URL: host is not allowed/
  );
  assert.equal(resolveCalls, 0);
});

test('createSafeFetch: pins resolved address and returns status, headers, and body', async () => {
  const { request, records } = createFakeRequest((_record, sendResponse) => {
    sendResponse(
      new FakeIncomingMessage(200, { 'content-type': 'text/plain', 'x-custom': 'yes' }, 'OK'),
      ['hello ', new TextEncoder().encode('world')]
    );
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });

  const response = await fetchFn('https://example.com/path?q=1', {
    method: 'GET',
    headers: { Authorization: 'Bearer token', Depth: '1', Host: 'attacker.invalid' },
  });

  assert.equal(response.status, 200);
  assert.equal(response.statusText, 'OK');
  assert.equal(response.headers.get('content-type'), 'text/plain');
  assert.equal(response.headers.get('x-custom'), 'yes');
  assert.equal(await response.text(), 'hello world');

  assert.equal(records.length, 1);
  assert.equal(records[0].url.href, 'https://example.com/path?q=1');
  assert.equal(records[0].options.pinnedAddress, '93.184.216.34');
  assert.equal(records[0].options.pinnedFamily, 4);
  assert.equal(records[0].options.method, 'GET');
  const sentHeaders = records[0].options.headers as Record<string, string>;
  assert.equal(sentHeaders.authorization, 'Bearer token');
  assert.equal(sentHeaders.depth, '1');
  assert.equal(sentHeaders.host, undefined);
  assert.equal(sentHeaders['accept-encoding'], 'gzip, deflate, br');
});

test('createSafeFetch: serializes request bodies and sets content-length', async () => {
  const cases: Array<{ body: RequestInit['body']; expectedLength: number; expectedBytes: string }> = [
    { body: 'héllo', expectedLength: 6, expectedBytes: 'héllo' },
    { body: new URLSearchParams({ a: '1', b: 'two' }), expectedLength: 9, expectedBytes: 'a=1&b=two' },
    { body: new Uint8Array([1, 2, 3, 4]), expectedLength: 4, expectedBytes: '\u0001\u0002\u0003\u0004' },
    { body: new Uint8Array([5, 6, 7]).buffer, expectedLength: 3, expectedBytes: '\u0005\u0006\u0007' },
  ];

  for (let index = 0; index < cases.length; index += 1) {
    const current = cases[index];
    const { request, records } = createFakeRequest((_record, sendResponse) => {
      sendResponse(new FakeIncomingMessage(200, {}, 'OK'), ['ok']);
    });
    const fetchFn = createSafeFetch({
      validateUrl: allowAll,
      deps: {
        resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
        request,
      },
    });
    await fetchFn('https://example.com/upload', { method: 'post', body: current.body });
    assert.equal(records.length, 1);
    assert.equal(records[0].options.method, 'POST');
    assert.equal(records[0].options.body, current.body);
    const headers = records[0].options.headers as Record<string, string>;
    assert.equal(headers['content-length'], String(current.expectedLength));
    if (current.body instanceof URLSearchParams) {
      assert.equal(headers['content-type'], 'application/x-www-form-urlencoded;charset=UTF-8');
    } else if (typeof current.body === 'string') {
      assert.equal(headers['content-type'], 'text/plain;charset=UTF-8');
    } else {
      assert.equal(headers['content-type'], undefined);
    }
  }
});

test('createSafeFetch: GET and HEAD requests do not send a body or content-length', async () => {
  const methods = ['GET', 'HEAD'] as const;
  for (const method of methods) {
    const { request, records } = createFakeRequest((_record, sendResponse) => {
      sendResponse(new FakeIncomingMessage(200, { 'content-type': 'text/plain' }, 'OK'), ['ignored']);
    });
    const fetchFn = createSafeFetch({
      validateUrl: allowAll,
      deps: {
        resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
        request,
      },
    });
    const response = await fetchFn('https://example.com/data', { method, body: 'should drop' });
    assert.equal(records[0].options.method, method);
    assert.equal(records[0].options.body, undefined);
    const headers = records[0].options.headers as Record<string, string>;
    assert.equal(headers['content-length'], undefined);
    if (method === 'HEAD') {
      assert.equal(response.status, 200);
      assert.equal(response.body, null);
      assert.equal(await response.text(), '');
    } else {
      assert.equal(await response.text(), 'ignored');
    }
  }
});

test('createSafeFetch: rejects unsupported request body types', async () => {
  const { request } = createFakeRequest((_record, sendResponse) => {
    sendResponse(new FakeIncomingMessage(200, {}, 'OK'));
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  await assert.rejects(
    fetchFn('https://example.com/upload', { method: 'POST', body: new Blob(['x']) }),
    /Unsupported request body type\./
  );
});

test('createSafeFetch: blocks redirect to a private address', async () => {
  const { request, records } = createFakeRequest((record, sendResponse) => {
    if (record.url.pathname === '/start') {
      sendResponse(new FakeIncomingMessage(302, { location: 'https://internal.example/secret' }, 'Found'));
    } else {
      sendResponse(new FakeIncomingMessage(200, {}, 'OK'), ['should not happen']);
    }
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({
        'example.com': [{ address: '93.184.216.34', family: 4 }],
        'internal.example': [{ address: '10.0.0.5', family: 4 }],
      }),
      request,
    },
  });

  await assert.rejects(fetchFn('https://example.com/start'), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /Blocked redirect to https:\/\/internal\.example\/secret/);
    assert.match(error.message, /Blocked non-public address 10\.0\.0\.5 for host internal\.example\./);
    return true;
  });
  assert.equal(records.length, 1);
});

test('createSafeFetch: rejects redirect target denied by validateUrl', async () => {
  const { request, records } = createFakeRequest((record, sendResponse) => {
    if (record.url.pathname === '/start') {
      sendResponse(new FakeIncomingMessage(302, { location: 'http://evil.example' }, 'Found'));
    } else {
      sendResponse(new FakeIncomingMessage(200, {}, 'OK'));
    }
  });
  const fetchFn = createSafeFetch({
    validateUrl: (url) => {
      if (url.hostname === 'evil.example') return { valid: false, reason: 'policy block' };
      return { valid: true };
    },
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });

  await assert.rejects(
    fetchFn('https://example.com/start'),
    /Blocked redirect to http:\/\/evil\.example\/: policy block/
  );
  assert.equal(records.length, 1);
});

test('createSafeFetch: rejects redirects with credentials or non-http schemes', async () => {
  for (const location of ['https://user:pass@example.com/next', 'ftp://example.com/file']) {
    const { request, records } = createFakeRequest((_record, sendResponse) => {
      sendResponse(new FakeIncomingMessage(302, { location }, 'Found'));
    });
    const fetchFn = createSafeFetch({
      validateUrl: allowAll,
      deps: {
        resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
        request,
      },
    });
    await assert.rejects(fetchFn('https://example.com/start'), /Blocked redirect to/);
    assert.equal(records.length, 1);
  }
});

test('createSafeFetch: follows relative redirects and re-pins every hop', async () => {
  const { request, records } = createFakeRequest((record, sendResponse) => {
    if (record.url.href === 'http://example.com/start') {
      sendResponse(new FakeIncomingMessage(302, { location: '/next' }, 'Found'));
    } else if (record.url.href === 'http://example.com/next') {
      sendResponse(new FakeIncomingMessage(302, { location: 'https://secure.example/final' }, 'Found'));
    } else if (record.url.href === 'https://secure.example/final') {
      sendResponse(new FakeIncomingMessage(200, { 'content-type': 'text/plain' }, 'OK'), ['secure']);
    } else {
      sendResponse(new FakeIncomingMessage(500, {}, 'Unexpected'), ['unexpected']);
    }
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({
        'example.com': [{ address: '93.184.216.34', family: 4 }],
        'secure.example': [{ address: '93.184.216.35', family: 4 }],
      }),
      request,
    },
  });

  const response = await fetchFn('http://example.com/start');
  assert.equal(await response.text(), 'secure');
  assert.equal(records.length, 3);
  assert.equal(records[0].url.href, 'http://example.com/start');
  assert.equal(records[0].options.pinnedAddress, '93.184.216.34');
  assert.equal(records[0].options.pinnedFamily, 4);
  assert.equal(records[1].url.href, 'http://example.com/next');
  assert.equal(records[1].options.pinnedAddress, '93.184.216.34');
  assert.equal(records[1].options.pinnedFamily, 4);
  assert.equal(records[2].url.href, 'https://secure.example/final');
  assert.equal(records[2].options.pinnedAddress, '93.184.216.35');
  assert.equal(records[2].options.pinnedFamily, 4);
});

test('createSafeFetch: strips Authorization on cross-origin redirect but keeps it same-origin', async () => {
  const headerValue = (record: RecordedRequest, name: string): string | undefined => {
    const entries = Object.entries((record.options.headers || {}) as Record<string, string>);
    return entries.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
  };
  const { request, records } = createFakeRequest((record, sendResponse) => {
    if (record.url.pathname === '/start') {
      sendResponse(new FakeIncomingMessage(302, { location: 'https://other.example/next' }, 'Found'));
    } else if (record.url.pathname === '/next') {
      sendResponse(new FakeIncomingMessage(302, { location: '/final' }, 'Found'));
    } else {
      sendResponse(new FakeIncomingMessage(200, {}, 'OK'));
    }
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({
        'example.com': [{ address: '93.184.216.34', family: 4 }],
        'other.example': [{ address: '93.184.216.35', family: 4 }],
      }),
      request,
    },
  });
  const response = await fetchFn('https://example.com/start', {
    headers: { Authorization: 'Bearer secret-token', Cookie: 'sid=1', 'X-Trace': 'keep-me' },
  });
  await response.text();
  assert.equal(records.length, 3);
  assert.equal(headerValue(records[0], 'authorization'), 'Bearer secret-token');
  assert.equal(headerValue(records[1], 'authorization'), undefined);
  assert.equal(headerValue(records[1], 'cookie'), undefined);
  assert.equal(headerValue(records[1], 'x-trace'), 'keep-me');
  assert.equal(headerValue(records[2], 'authorization'), undefined);
  assert.equal(headerValue(records[2], 'x-trace'), 'keep-me');

  const sameOrigin = createFakeRequest((record, sendResponse) => {
    if (record.url.pathname === '/start') {
      sendResponse(new FakeIncomingMessage(302, { location: '/next' }, 'Found'));
    } else {
      sendResponse(new FakeIncomingMessage(200, {}, 'OK'));
    }
  });
  const sameOriginFetch = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request: sameOrigin.request,
    },
  });
  const okRes = await sameOriginFetch('https://example.com/start', {
    headers: { Authorization: 'Bearer same-origin' },
  });
  await okRes.text();
  assert.equal(sameOrigin.records.length, 2);
  assert.equal(headerValue(sameOrigin.records[1], 'authorization'), 'Bearer same-origin');
});

test('createSafeFetch: follows relative https redirect with same host pin', async () => {
  const { request, records } = createFakeRequest((record, sendResponse) => {
    if (record.url.pathname === '/start') {
      sendResponse(new FakeIncomingMessage(302, { location: '/next' }, 'Found'));
    } else {
      sendResponse(new FakeIncomingMessage(200, {}, 'OK'), ['done']);
    }
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  const response = await fetchFn('https://example.com/start');
  assert.equal(await response.text(), 'done');
  assert.equal(records.length, 2);
  assert.equal(records[1].url.href, 'https://example.com/next');
  assert.equal(records[1].options.pinnedAddress, '93.184.216.34');
});

test('createSafeFetch: throws when redirect limit is exceeded', async () => {
  const { request, records } = createFakeRequest((_record, sendResponse) => {
    sendResponse(new FakeIncomingMessage(302, { location: '/loop' }, 'Found'));
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    maxRedirects: 2,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  await assert.rejects(fetchFn('https://example.com/loop'), /Too many redirects\./);
  assert.equal(records.length, 3);
});

test('createSafeFetch: returns redirect response when Location header is missing', async () => {
  const { request } = createFakeRequest((_record, sendResponse) => {
    sendResponse(new FakeIncomingMessage(302, { 'x-note': 'missing' }, 'Found'), ['no location']);
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  const response = await fetchFn('https://example.com/redirect');
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('x-note'), 'missing');
  assert.equal(await response.text(), 'no location');
});

test('createSafeFetch: rewrites POST to GET on 303 and drops body and body headers', async () => {
  const { request, records } = createFakeRequest((record, sendResponse) => {
    if (record.url.pathname === '/submit') {
      sendResponse(new FakeIncomingMessage(303, { location: '/done' }, 'See Other'));
    } else {
      sendResponse(new FakeIncomingMessage(200, {}, 'OK'), ['done']);
    }
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  const response = await fetchFn('https://example.com/submit', {
    method: 'POST',
    body: 'payload',
    headers: { 'content-type': 'application/x-custom' },
  });
  assert.equal(await response.text(), 'done');
  assert.equal(records.length, 2);
  assert.equal(records[0].options.method, 'POST');
  assert.equal(records[0].options.body, 'payload');
  assert.equal(records[1].options.method, 'GET');
  assert.equal(records[1].options.body, undefined);
  const secondHeaders = records[1].options.headers as Record<string, string>;
  assert.equal(secondHeaders['content-length'], undefined);
  assert.equal(secondHeaders['content-type'], undefined);
});

test('createSafeFetch: switches POST to GET on 301/302 and preserves body on 307/308', async () => {
  for (const status of [301, 302]) {
    const { request, records } = createFakeRequest((record, sendResponse) => {
      if (record.url.pathname === '/submit') {
        sendResponse(new FakeIncomingMessage(status, { location: '/after' }, 'Redirect'));
      } else {
        sendResponse(new FakeIncomingMessage(200, {}, 'OK'), ['ok']);
      }
    });
    const fetchFn = createSafeFetch({
      validateUrl: allowAll,
      deps: {
        resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
        request,
      },
    });
    await fetchFn('https://example.com/submit', { method: 'POST', body: 'payload' });
    assert.equal(records.length, 2);
    assert.equal(records[1].options.method, 'GET');
    assert.equal(records[1].options.body, undefined);
  }

  for (const status of [307, 308]) {
    const { request, records } = createFakeRequest((record, sendResponse) => {
      if (record.url.pathname === '/submit') {
        sendResponse(new FakeIncomingMessage(status, { location: '/after' }, 'Redirect'));
      } else {
        sendResponse(new FakeIncomingMessage(200, {}, 'OK'), ['ok']);
      }
    });
    const fetchFn = createSafeFetch({
      validateUrl: allowAll,
      deps: {
        resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
        request,
      },
    });
    await fetchFn('https://example.com/submit', { method: 'POST', body: 'payload' });
    assert.equal(records.length, 2);
    assert.equal(records[1].options.method, 'POST');
    assert.equal(records[1].options.body, 'payload');
    const headers = records[1].options.headers as Record<string, string>;
    assert.equal(headers['content-length'], String('payload'.length));
  }
});

test('createSafeFetch: rejects oversized response bodies and destroys the stream', async () => {
  const responses: FakeIncomingMessage[] = [];
  const { request } = createFakeRequest((record) => {
    const res = new FakeIncomingMessage(200, {}, 'OK');
    responses.push(res);
    record.options.onResponse(res as unknown as IncomingMessage);
    res.emit('data', new Uint8Array(11));
    res.emit('end');
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    maxBytes: 10,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  await assert.rejects(fetchFn('https://example.com/large'), /Response exceeds size limit\./);
  assert.equal(responses.length, 1);
  assert.equal(responses[0].destroyed, true);
});

test('createSafeFetch: decompresses gzip, deflate, and brotli bodies', async () => {
  const plain = 'compressed body payload';
  const cases = [
    { encoding: 'gzip', bytes: gzipSync(Buffer.from(plain)) },
    { encoding: 'deflate', bytes: deflateSync(Buffer.from(plain)) },
    { encoding: 'br', bytes: brotliCompressSync(Buffer.from(plain)) },
  ];
  for (const entry of cases) {
    const { request } = createFakeRequest((_record, sendResponse) => {
      sendResponse(
        new FakeIncomingMessage(
          200,
          {
            'content-encoding': entry.encoding,
            'content-length': String(entry.bytes.byteLength),
            'content-type': 'text/plain',
          },
          'OK'
        ),
        [entry.bytes]
      );
    });
    const fetchFn = createSafeFetch({
      validateUrl: allowAll,
      deps: {
        resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
        request,
      },
    });
    const response = await fetchFn('https://example.com/compressed');
    assert.equal(await response.text(), plain);
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(response.headers.get('content-length'), String(Buffer.byteLength(plain)));
    assert.equal(response.headers.get('content-type'), 'text/plain');
  }
});

test('createSafeFetch: enforces maxBytes on decompressed size', async () => {
  const compressed = gzipSync(Buffer.alloc(200));
  assert.ok(compressed.byteLength < 80);
  const { request } = createFakeRequest((_record, sendResponse) => {
    sendResponse(
      new FakeIncomingMessage(200, { 'content-encoding': 'gzip' }, 'OK'),
      [compressed]
    );
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    maxBytes: 80,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  await assert.rejects(fetchFn('https://example.com/bomb'), /Response exceeds size limit\./);
});

test('createSafeFetch: times out a stalled request and aborts the adapter', async () => {
  const { request, records } = createFakeRequest(() => {
    // Never responds.
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    timeoutMs: 25,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  await assert.rejects(fetchFn('https://example.com/slow'), /Request timed out\./);
  assert.equal(records.length, 1);
  assert.equal(records[0].aborted, true);
});

test('createSafeFetch: rejects immediately when the abort signal is already aborted', async () => {
  const { request, records } = createFakeRequest((_record, sendResponse) => {
    sendResponse(new FakeIncomingMessage(200, {}, 'OK'));
  });
  const controller = new AbortController();
  controller.abort();
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  await assert.rejects(fetchFn('https://example.com/', { signal: controller.signal }), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.name, 'AbortError');
    assert.equal(error.message, 'Request aborted.');
    return true;
  });
  assert.equal(records.length, 0);
});

test('createSafeFetch: aborts an in-flight request when the signal aborts', async () => {
  const { request, records } = createFakeRequest(() => {
    // Never responds.
  });
  const controller = new AbortController();
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    timeoutMs: 5_000,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  const pending = fetchFn('https://example.com/slow', { signal: controller.signal });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(records.length, 1);
  controller.abort();
  await assert.rejects(pending, (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.name, 'AbortError');
    assert.equal(error.message, 'Request aborted.');
    return true;
  });
  assert.equal(records[0].aborted, true);
});

test('createSafeFetch: returns an empty body for 204, 304, and HEAD responses', async () => {
  for (const status of [204, 304]) {
    const { request } = createFakeRequest((_record, sendResponse) => {
      sendResponse(new FakeIncomingMessage(status, { 'x-status': String(status) }, 'No Content'));
    });
    const fetchFn = createSafeFetch({
      validateUrl: allowAll,
      deps: {
        resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
        request,
      },
    });
    const response = await fetchFn('https://example.com/empty');
    assert.equal(response.status, status);
    assert.equal(response.body, null);
    assert.equal(await response.text(), '');
  }

  const { request } = createFakeRequest((_record, sendResponse) => {
    sendResponse(
      new FakeIncomingMessage(200, { 'content-type': 'text/plain' }, 'OK'),
      ['body must be ignored for HEAD']
    );
  });
  const fetchFn = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request,
    },
  });
  const headResponse = await fetchFn('https://example.com/head', { method: 'HEAD' });
  assert.equal(headResponse.status, 200);
  assert.equal(headResponse.body, null);
  assert.equal(await headResponse.text(), '');
});

test('createSafeFetch: propagates response stream errors and adapter errors', async () => {
  const { request: streamRequest } = createFakeRequest((record) => {
    const res = new FakeIncomingMessage(200, {}, 'OK');
    record.options.onResponse(res as unknown as IncomingMessage);
    res.emit('data', new TextEncoder().encode('partial'));
    res.emit('error', new Error('stream exploded'));
  });
  const streamFetch = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request: streamRequest,
    },
  });
  await assert.rejects(streamFetch('https://example.com/stream'), /stream exploded/);

  const { request: errorRequest, records } = createFakeRequest((record) => {
    setTimeout(() => {
      record.emitError(new Error('socket failure'));
    }, 0);
  });
  const errorFetch = createSafeFetch({
    validateUrl: allowAll,
    deps: {
      resolveHost: resolveWith({ 'example.com': [{ address: '93.184.216.34', family: 4 }] }),
      request: errorRequest,
    },
  });
  await assert.rejects(errorFetch('https://example.com/fail'), /socket failure/);
  assert.equal(records.length, 1);
});
