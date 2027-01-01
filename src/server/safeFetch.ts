/**
 * Server-side HTTP(S) fetch with SSRF protection and DNS pinning.
 *
 * Every URL (including each redirect target) is validated before use, all
 * resolved addresses are checked to be public, and the connection is pinned to
 * the first validated address so DNS rebinding cannot swap in an internal IP.
 * Only Node built-ins are used; undici/fetch is intentionally not involved.
 */

import { lookup } from 'node:dns/promises';
import http, { type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import https, { type RequestOptions as HttpsRequestOptions } from 'node:https';
import net from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from 'node:zlib';
import { isIpv4PrivateOrReserved } from '../logic/networkSafety.ts';

export interface SafeFetchDeps {
  resolveHost?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  request?: (
    url: URL,
    options: RequestInit & {
      pinnedAddress: string;
      pinnedFamily: number;
      onResponse: (res: IncomingMessage) => void;
    }
  ) => {
    abort: () => void;
    on: (event: string, listener: (...args: unknown[]) => void) => void;
  };
}

export interface SafeFetchOptions {
  validateUrl: (url: URL) => { valid: boolean; reason?: string };
  maxRedirects?: number;
  timeoutMs?: number;
  maxBytes?: number;
  deps?: SafeFetchDeps;
}

type ResolvedAddress = { address: string; family: number };
type RequestAdapter = NonNullable<SafeFetchDeps['request']>;
type RequestHandle = ReturnType<RequestAdapter>;
type RawResponseHeaders = IncomingHttpHeaders;

interface BufferedResponse {
  status: number;
  statusText: string;
  headers: Headers;
  body: Buffer | null;
  redirectLocation?: string;
}

class RequestAbortedError extends Error {
  constructor() {
    super('Request aborted.');
    this.name = 'AbortError';
  }
}

class RequestTimedOutError extends Error {
  constructor() {
    super('Request timed out.');
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;

const FORBIDDEN_REQUEST_HEADERS = new Set([
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function toError(value: unknown, fallbackMessage: string): Error {
  if (value instanceof Error) return value;
  if (typeof value === 'string' && value.length > 0) return new Error(value);
  return new Error(fallbackMessage);
}

function isSizeLimitError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ERR_BUFFER_TOO_LARGE'
  );
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

// ---------------------------------------------------------------------------
// IP address classification
// ---------------------------------------------------------------------------

function isPublicIpv4Address(address: string): boolean {
  if (net.isIP(address) !== 4) return false;
  if (isIpv4PrivateOrReserved(address)) return false;
  const octets = address.split('.').map((part) => Number.parseInt(part, 10));
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }
  const [a, b, c, d] = octets;
  if (a === 198 && (b === 18 || b === 19)) return false; // 198.18.0.0/15 benchmarking
  if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return false; // 192.0.2.0/24 TEST-NET-1
  if (a === 198 && b === 51 && c === 100) return false; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // 203.0.113.0/24 TEST-NET-3
  if (a === 255 && b === 255 && c === 255 && d === 255) return false; // limited broadcast
  return true;
}

function parseIpv6(address: string): number[] | null {
  if (address.includes('%')) return null; // reject scope/zone identifiers
  let normalized = address.toLowerCase();
  if (normalized.includes('.')) {
    const lastColon = normalized.lastIndexOf(':');
    if (lastColon === -1) return null;
    const ipv4Part = normalized.slice(lastColon + 1);
    if (net.isIP(ipv4Part) !== 4) return null;
    const octets = ipv4Part.split('.').map((part) => Number.parseInt(part, 10));
    if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
      return null;
    }
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const parts = normalized.split('::');
  if (parts.length > 2) return null;
  const parseGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const groups = part.split(':');
    const parsed: number[] = [];
    for (const group of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      parsed.push(Number.parseInt(group, 16));
    }
    return parsed;
  };
  if (parts.length === 2) {
    const head = parseGroups(parts[0]);
    const tail = parseGroups(parts[1]);
    if (!head || !tail) return null;
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    const zeros: number[] = [];
    for (let index = 0; index < missing; index += 1) zeros.push(0);
    return [...head, ...zeros, ...tail];
  }
  const groups = parseGroups(parts[0]);
  if (!groups || groups.length !== 8) return null;
  return groups;
}

function isPublicIpv6Address(address: string): boolean {
  const groups = parseIpv6(address);
  if (!groups || groups.length !== 8) return false;
  const [first, second, third, fourth, fifth, sixth, seventh, eighth] = groups;

  // IPv4-mapped addresses (::ffff:0:0/96), both dotted and hex forms.
  if (first === 0 && second === 0 && third === 0 && fourth === 0 && fifth === 0 && sixth === 0xffff) {
    const embedded = `${seventh >> 8}.${seventh & 0xff}.${eighth >> 8}.${eighth & 0xff}`;
    return isPublicIpv4Address(embedded);
  }

  // Unspecified (::) and loopback (::1).
  if (first === 0 && second === 0 && third === 0 && fourth === 0 && fifth === 0 && sixth === 0) {
    if ((seventh === 0 && (eighth === 0 || eighth === 1))) return false;
    // IPv4-compatible (::/96) and any other zero-prefixed addresses are not global unicast.
    return false;
  }

  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xffc0) === 0xfec0) return false; // fec0::/10 deprecated site-local
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local (fc/fd)
  if ((first & 0xff00) === 0xff00) return false; // ff00::/8 multicast

  if (first === 0x2001 && second === 0x0db8) return false; // 2001:db8::/32 documentation
  if (first === 0x2001 && second === 0x0000) return false; // 2001::/32 Teredo
  if (first === 0x2002) return false; // 2002::/16 6to4 (embeds IPv4)
  if (first === 0x0064 && second === 0xff9b && third === 0 && fourth === 0 && fifth === 0 && sixth === 0) {
    return false; // 64:ff9b::/96 NAT64 (embeds IPv4)
  }

  // Only global unicast (2000::/3) is accepted.
  return (first & 0xe000) === 0x2000;
}

export function isPublicIpAddress(address: string): boolean {
  if (typeof address !== 'string' || address.length === 0) return false;
  const version = net.isIP(address);
  if (version === 4) return isPublicIpv4Address(address);
  if (version === 6) return isPublicIpv6Address(address);
  return false;
}

// ---------------------------------------------------------------------------
// DNS resolution
// ---------------------------------------------------------------------------

async function defaultResolveHost(hostname: string): Promise<ResolvedAddress[]> {
  const entries = await lookup(hostname, { all: true, verbatim: true });
  return entries.map((entry) => ({ address: entry.address, family: entry.family }));
}

export async function resolvePublicAddresses(
  hostname: string,
  resolveHost?: (h: string) => Promise<Array<{ address: string; family: number }>>
): Promise<Array<{ address: string; family: number }>> {
  const raw = typeof hostname === 'string' ? hostname.trim() : '';
  if (raw.length === 0) {
    throw new Error('Hostname is empty.');
  }
  const bracketed = raw.startsWith('[') && raw.endsWith(']');
  const unbracketed = bracketed ? raw.slice(1, -1) : raw;
  const normalizedHost = unbracketed.toLowerCase();
  const literalVersion = net.isIP(normalizedHost);

  if (literalVersion === 4 || literalVersion === 6) {
    if (!isPublicIpAddress(normalizedHost)) {
      throw new Error(`Blocked non-public address ${normalizedHost} for host ${hostname}.`);
    }
    return [{ address: normalizedHost, family: literalVersion }];
  }
  if (bracketed) {
    throw new Error(`Invalid hostname: ${hostname}.`);
  }
  if (normalizedHost.length > 253 || /[\s/\\?#@:%]/.test(normalizedHost)) {
    throw new Error(`Invalid hostname: ${hostname}.`);
  }

  const resolver = resolveHost ?? defaultResolveHost;
  let candidates: Array<{ address: string; family: number }>;
  try {
    candidates = await resolver(normalizedHost);
  } catch (error) {
    throw new Error(`Host ${hostname} did not resolve.`, { cause: error });
  }
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new Error(`Host ${hostname} did not resolve.`);
  }

  const resolved: ResolvedAddress[] = [];
  for (const entry of candidates) {
    const address = entry && typeof entry.address === 'string' ? entry.address : '';
    if (address.length === 0 || !isPublicIpAddress(address)) {
      throw new Error(`Blocked non-public address ${address || 'unknown'} for host ${hostname}.`);
    }
    const family = net.isIP(address);
    if (family !== 4 && family !== 6) {
      throw new Error(`Blocked non-public address ${address} for host ${hostname}.`);
    }
    resolved.push({ address, family });
  }
  return resolved;
}

// ---------------------------------------------------------------------------
// Request / response helpers
// ---------------------------------------------------------------------------

function headersToRecord(init: HeadersInit | undefined): Record<string, string> {
  const record: Record<string, string> = {};
  if (!init) return record;
  const headers = new Headers(init);
  headers.forEach((value, key) => {
    const normalized = key.toLowerCase();
    if (FORBIDDEN_REQUEST_HEADERS.has(normalized)) return;
    record[normalized] = value;
  });
  return record;
}

interface SerializedBody {
  bytes: Uint8Array<ArrayBuffer> | null;
  contentType?: string;
}

function encodeUtf8Bytes(value: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(value);
  const bytes = new Uint8Array(encoded.byteLength);
  bytes.set(encoded);
  return bytes;
}

function serializeRequestBody(body: RequestInit['body'], method: string): SerializedBody {
  if (method === 'GET' || method === 'HEAD' || body === null || body === undefined) {
    return { bytes: null };
  }
  if (typeof body === 'string') {
    return { bytes: encodeUtf8Bytes(body), contentType: 'text/plain;charset=UTF-8' };
  }
  if (body instanceof URLSearchParams) {
    return {
      bytes: encodeUtf8Bytes(body.toString()),
      contentType: 'application/x-www-form-urlencoded;charset=UTF-8',
    };
  }
  if (body instanceof ArrayBuffer) {
    const bytes = new Uint8Array(body.byteLength);
    bytes.set(new Uint8Array(body));
    return { bytes };
  }
  if (ArrayBuffer.isView(body)) {
    const view = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    const bytes = new Uint8Array(view.byteLength);
    bytes.set(view);
    return { bytes };
  }
  throw new Error('Unsupported request body type.');
}

function buildRequestHeaders(baseHeaders: Record<string, string>, serialized: SerializedBody): Record<string, string> {
  const headers: Record<string, string> = { ...baseHeaders };
  if (!Object.prototype.hasOwnProperty.call(headers, 'accept-encoding')) {
    headers['accept-encoding'] = 'gzip, deflate, br';
  }
  if (serialized.bytes !== null) {
    headers['content-length'] = String(serialized.bytes.byteLength);
    if (
      serialized.contentType !== undefined &&
      !Object.prototype.hasOwnProperty.call(headers, 'content-type')
    ) {
      headers['content-type'] = serialized.contentType;
    }
  }
  return headers;
}

function stripSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const blocked = new Set(['authorization', 'cookie', 'proxy-authorization']);
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (blocked.has(key.toLowerCase())) continue;
    result[key] = value;
  }
  return result;
}

function removeBodyHeaders(headers: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (
      key === 'content-length' ||
      key === 'content-type' ||
      key === 'content-encoding' ||
      key === 'content-language' ||
      key === 'content-location'
    ) {
      continue;
    }
    result[key] = value;
  }
  return result;
}

function getRawHeader(headers: RawResponseHeaders, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target || value === undefined) continue;
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (typeof item === 'string' && item.length > 0) return item;
    }
  }
  return undefined;
}

function toResponseHeaders(rawHeaders: RawResponseHeaders): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(rawHeaders)) {
    if (value === undefined) continue;
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (typeof item !== 'string') continue;
      try {
        headers.append(name, item);
      } catch {
        // Skip header entries that the Fetch Headers implementation rejects.
      }
    }
  }
  return headers;
}

function destroyResponse(res: IncomingMessage): void {
  res.on('error', () => {});
  try {
    if (typeof res.destroy === 'function') {
      res.destroy();
    } else if (typeof res.resume === 'function') {
      res.resume();
    }
  } catch {
    // The response is being discarded anyway; cleanup failures are non-fatal.
  }
}

function decompressOnce(input: Buffer, encoding: string, maxBytes: number): Buffer {
  const options = { maxOutputLength: maxBytes };
  let output: Buffer;
  if (encoding === 'gzip' || encoding === 'x-gzip') {
    output = runDecompression(() => gunzipSync(input, options), encoding);
  } else if (encoding === 'deflate') {
    try {
      output = inflateSync(input, options);
    } catch (error) {
      if (isSizeLimitError(error)) throw new Error('Response exceeds size limit.');
      try {
        output = inflateRawSync(input, options);
      } catch (rawError) {
        if (isSizeLimitError(rawError)) throw new Error('Response exceeds size limit.');
        throw new Error('Failed to decompress deflate response.', { cause: rawError });
      }
    }
  } else if (encoding === 'br') {
    output = runDecompression(() => brotliDecompressSync(input, options), encoding);
  } else {
    throw new Error(`Unsupported content-encoding: ${encoding}.`);
  }
  if (output.byteLength > maxBytes) {
    throw new Error('Response exceeds size limit.');
  }
  return output;
}

function runDecompression(operation: () => Buffer, encoding: string): Buffer {
  try {
    return operation();
  } catch (error) {
    if (isSizeLimitError(error)) {
      throw new Error('Response exceeds size limit.');
    }
    throw new Error(`Failed to decompress ${encoding} response.`, { cause: error });
  }
}

function decodeBody(
  rawBody: Buffer,
  encodingHeader: string | undefined,
  maxBytes: number
): { body: Buffer; decoded: boolean } {
  if (encodingHeader === undefined) return { body: rawBody, decoded: false };
  const encodings = encodingHeader
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0 && part !== 'identity');
  if (encodings.length === 0) return { body: rawBody, decoded: false };
  let current = rawBody;
  for (let index = encodings.length - 1; index >= 0; index -= 1) {
    current = decompressOnce(current, encodings[index], maxBytes);
  }
  return { body: current, decoded: true };
}

function collectResponse(
  res: IncomingMessage,
  status: number,
  statusText: string,
  rawHeaders: RawResponseHeaders,
  maxBytes: number
): Promise<BufferedResponse> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const onData = (chunk: unknown): void => {
      if (settled) return;
      let buffer: Buffer;
      if (typeof chunk === 'string') {
        buffer = Buffer.from(chunk, 'utf8');
      } else if (Buffer.isBuffer(chunk)) {
        buffer = chunk;
      } else if (chunk instanceof Uint8Array) {
        buffer = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      } else if (chunk instanceof ArrayBuffer) {
        buffer = Buffer.from(chunk);
      } else {
        settled = true;
        reject(new Error('Received an invalid response chunk.'));
        destroyResponse(res);
        return;
      }
      totalBytes += buffer.byteLength;
      if (totalBytes > maxBytes) {
        settled = true;
        reject(new Error('Response exceeds size limit.'));
        destroyResponse(res);
        return;
      }
      chunks.push(buffer);
    };

    const onEnd = (): void => {
      if (settled) return;
      settled = true;
      try {
        const rawBody = Buffer.concat(chunks, totalBytes);
        const encodingHeader = getRawHeader(rawHeaders, 'content-encoding');
        const { body, decoded } = decodeBody(rawBody, encodingHeader, maxBytes);
        const headers = toResponseHeaders(rawHeaders);
        if (decoded) {
          headers.delete('content-encoding');
          if (headers.has('content-length')) {
            headers.set('content-length', String(body.byteLength));
          }
        }
        resolve({ status, statusText, headers, body });
      } catch (error) {
        reject(toError(error, 'Failed to read response body.'));
      }
    };

    const onError = (error: unknown): void => {
      if (settled) return;
      settled = true;
      reject(toError(error, 'Response stream failed.'));
    };

    const onAborted = (): void => {
      if (settled) return;
      settled = true;
      reject(new Error('Response aborted.'));
    };

    res.on('data', onData);
    res.on('end', onEnd);
    res.on('error', onError);
    res.on('aborted', onAborted);
  });
}

function createDefaultRequest(timeoutMs: number): RequestAdapter {
  return (url, options) => {
    const method = (options.method ?? 'GET').toUpperCase();
    const isHttps = url.protocol === 'https:';
    const hostname = stripIpv6Brackets(url.hostname);
    const pinnedAddress = options.pinnedAddress;
    const pinnedFamily = options.pinnedFamily;
    const requestHeaders: Record<string, string> = {};
    if (options.headers) {
      new Headers(options.headers).forEach((value, key) => {
        requestHeaders[key.toLowerCase()] = value;
      });
    }
    const lookupFn: NonNullable<HttpsRequestOptions['lookup']> = (_host, lookupOptions, callback) => {
      if (lookupOptions && lookupOptions.all) {
        callback(null, [{ address: pinnedAddress, family: pinnedFamily }]);
        return;
      }
      callback(null, pinnedAddress, pinnedFamily);
    };
    const requestOptions: HttpsRequestOptions = {
      method,
      headers: requestHeaders,
      agent: false,
      timeout: timeoutMs,
      lookup: lookupFn,
      rejectUnauthorized: true,
      ...(isHttps && net.isIP(hostname) === 0 ? { servername: hostname } : {}),
    };
    const onResponse = (res: IncomingMessage): void => {
      options.onResponse(res);
    };
    const req = isHttps
      ? https.request(url, requestOptions, onResponse)
      : http.request(url, requestOptions, onResponse);
    req.on('timeout', () => {
      const error: NodeJS.ErrnoException = new Error('Request timed out.');
      error.code = 'ETIMEDOUT';
      req.destroy(error);
    });
    const serialized = serializeRequestBody(options.body ?? null, method);
    if (serialized.bytes !== null && serialized.bytes.byteLength > 0) {
      req.end(serialized.bytes);
    } else {
      req.end();
    }
    return {
      abort: () => {
        if (!req.destroyed) {
          req.destroy(new RequestAbortedError());
        }
      },
      on: (event, listener) => {
        req.on(event, listener);
      },
    };
  };
}

interface HopParams {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: RequestInit['body'];
  hasBody: boolean;
  pinned: ResolvedAddress;
  signal: AbortSignal | undefined;
  deadline: number;
  maxBytes: number;
  request: RequestAdapter;
}

function performHop(params: HopParams): Promise<BufferedResponse> {
  const signal = params.signal;
  return new Promise<BufferedResponse>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new RequestAbortedError());
      return;
    }
    const initialRemaining = params.deadline - Date.now();
    if (initialRemaining <= 0) {
      reject(new RequestTimedOutError());
      return;
    }

    let settled = false;
    let handle: RequestHandle | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let onAbort: (() => void) | null = null;

    const cleanup = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (onAbort !== null) {
        signal?.removeEventListener('abort', onAbort);
        onAbort = null;
      }
    };

    const resolveOnce = (value: BufferedResponse): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const rejectOnce = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const abortWith = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (handle !== null) {
        try {
          handle.abort();
        } catch {
          // Abort is best-effort cleanup; the request promise still rejects.
        }
      }
      reject(error);
    };

    const onResponse = (res: IncomingMessage): void => {
      if (settled) {
        destroyResponse(res);
        return;
      }
      const status = res.statusCode ?? 0;
      if (!Number.isInteger(status) || status < 200 || status > 599) {
        rejectOnce(new Error(`Received invalid response status: ${String(res.statusCode)}.`));
        destroyResponse(res);
        return;
      }
      const rawHeaders: RawResponseHeaders = res.headers ?? {};
      const statusText = res.statusMessage ?? '';
      const location = getRawHeader(rawHeaders, 'location')?.trim();
      if (REDIRECT_STATUSES.has(status) && location !== undefined && location.length > 0) {
        const result: BufferedResponse = {
          status,
          statusText,
          headers: toResponseHeaders(rawHeaders),
          body: null,
          redirectLocation: location,
        };
        resolveOnce(result);
        destroyResponse(res);
        return;
      }
      if (params.method === 'HEAD' || status === 204 || status === 304) {
        const result: BufferedResponse = {
          status,
          statusText,
          headers: toResponseHeaders(rawHeaders),
          body: null,
        };
        resolveOnce(result);
        destroyResponse(res);
        return;
      }
      collectResponse(res, status, statusText, rawHeaders, params.maxBytes).then(
        (result) => resolveOnce(result),
        (error: unknown) => rejectOnce(toError(error, 'Failed to read response body.'))
      );
    };

    const requestOptions: RequestInit & {
      pinnedAddress: string;
      pinnedFamily: number;
      onResponse: (res: IncomingMessage) => void;
    } = {
      method: params.method,
      headers: params.headers,
      ...(params.hasBody ? { body: params.body } : {}),
      pinnedAddress: params.pinned.address,
      pinnedFamily: params.pinned.family,
      onResponse,
    };

    onAbort = () => {
      abortWith(new RequestAbortedError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      abortWith(new RequestTimedOutError());
    }, initialRemaining);

    let created: RequestHandle;
    try {
      created = params.request(params.url, requestOptions);
    } catch (error) {
      rejectOnce(toError(error, 'Request failed.'));
      return;
    }
    handle = created;
    try {
      created.on('error', (error: unknown) => {
        rejectOnce(toError(error, 'Request failed.'));
      });
    } catch (error) {
      rejectOnce(toError(error, 'Request failed.'));
      try {
        created.abort();
      } catch {
        // Ignore abort failures while cleaning up a broken request adapter.
      }
    }
  });
}

// ---------------------------------------------------------------------------
// URL validation and redirect handling
// ---------------------------------------------------------------------------

function validateInitialUrl(rawUrl: string, validateUrl: SafeFetchOptions['validateUrl']): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Blocked URL: only http and https URLs are allowed.');
  }
  const verdict = validateUrl(url);
  if (!verdict.valid) {
    throw new Error(`Blocked URL: ${verdict.reason || 'not allowed'}`);
  }
  return url;
}

function resolveRedirectTarget(
  location: string,
  baseUrl: URL,
  validateUrl: SafeFetchOptions['validateUrl']
): URL {
  let target: URL;
  try {
    target = new URL(location, baseUrl);
  } catch {
    throw new Error('Redirect has an invalid Location header.');
  }
  if (target.username !== '' || target.password !== '') {
    throw new Error(`Blocked redirect to ${target.href}: URLs with embedded credentials are not allowed.`);
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    throw new Error(`Blocked redirect to ${target.href}: only http and https URLs are allowed.`);
  }
  const verdict = validateUrl(target);
  if (!verdict.valid) {
    throw new Error(`Blocked redirect to ${target.href}: ${verdict.reason || 'not allowed'}`);
  }
  return target;
}

function resolveWithControls(
  hostname: string,
  resolveHost: SafeFetchDeps['resolveHost'],
  signal: AbortSignal | undefined,
  deadline: number
): Promise<ResolvedAddress[]> {
  return new Promise<ResolvedAddress[]>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new RequestAbortedError());
      return;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      reject(new RequestTimedOutError());
      return;
    }
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (callback: () => void): void => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener('abort', onAbort);
      callback();
    };
    const onAbort = (): void => {
      finish(() => reject(new RequestAbortedError()));
    };
    timer = setTimeout(() => {
      finish(() => reject(new RequestTimedOutError()));
    }, remaining);
    signal?.addEventListener('abort', onAbort, { once: true });
    resolvePublicAddresses(hostname, resolveHost).then(
      (addresses) => finish(() => resolve(addresses)),
      (error: unknown) => finish(() => reject(toError(error, 'Unable to resolve host.')))
    );
  });
}

function buildFetchResponse(hop: BufferedResponse, method: string): Response {
  if (method === 'HEAD' || hop.status === 204 || hop.status === 304 || hop.body === null) {
    return new Response(null, {
      status: hop.status,
      statusText: hop.statusText,
      headers: hop.headers,
    });
  }
  const bytes = new Uint8Array(hop.body.byteLength);
  bytes.set(hop.body);
  return new Response(bytes, {
    status: hop.status,
    statusText: hop.statusText,
    headers: hop.headers,
  });
}

export function createSafeFetch(options: SafeFetchOptions): (initialUrl: string, init?: RequestInit) => Promise<Response> {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const resolveHost = options.deps?.resolveHost;
  const requestAdapter = options.deps?.request ?? createDefaultRequest(timeoutMs);

  return async (initialUrl: string, init?: RequestInit): Promise<Response> => {
    const signal = init?.signal ?? undefined;
    const deadline = Date.now() + timeoutMs;
    const throwIfAborted = (): void => {
      if (signal?.aborted) throw new RequestAbortedError();
    };

    throwIfAborted();

    let currentUrl = validateInitialUrl(initialUrl, options.validateUrl);
    let addresses = await resolveWithControls(currentUrl.hostname, resolveHost, signal, deadline);
    let pinned = addresses[0];
    if (!pinned) {
      throw new Error(`Host ${currentUrl.hostname} did not resolve.`);
    }
    let method = (init?.method ?? 'GET').toUpperCase();
    let body: RequestInit['body'] = init?.body ?? null;
    let baseHeaders = headersToRecord(init?.headers);
    let redirectCount = 0;

    while (true) {
      throwIfAborted();
      const serialized = serializeRequestBody(body, method);
      const headers = buildRequestHeaders(baseHeaders, serialized);
      const hop = await performHop({
        url: currentUrl,
        method,
        headers,
        body,
        hasBody: serialized.bytes !== null,
        pinned,
        signal,
        deadline,
        maxBytes,
        request: requestAdapter,
      });

      if (hop.redirectLocation === undefined) {
        return buildFetchResponse(hop, method);
      }

      redirectCount += 1;
      if (redirectCount > maxRedirects) {
        throw new Error('Too many redirects.');
      }

      const nextUrl = resolveRedirectTarget(hop.redirectLocation, currentUrl, options.validateUrl);

      // Never forward credentials across origins on redirect (matches browser fetch).
      if (nextUrl.origin !== currentUrl.origin) {
        baseHeaders = stripSensitiveHeaders(baseHeaders);
      }

      if (hop.status === 303) {
        if (method !== 'HEAD') {
          method = 'GET';
        }
        body = null;
        baseHeaders = removeBodyHeaders(baseHeaders);
      } else if ((hop.status === 301 || hop.status === 302) && method === 'POST') {
        method = 'GET';
        body = null;
        baseHeaders = removeBodyHeaders(baseHeaders);
      }

      let nextAddresses: ResolvedAddress[];
      try {
        nextAddresses = await resolveWithControls(nextUrl.hostname, resolveHost, signal, deadline);
      } catch (error) {
        if (error instanceof RequestAbortedError || error instanceof RequestTimedOutError) {
          throw error;
        }
        throw new Error(
          `Blocked redirect to ${nextUrl.href}: ${toError(error, 'Unable to resolve host.').message}`,
          { cause: error }
        );
      }
      const nextPinned = nextAddresses[0];
      if (!nextPinned) {
        throw new Error(`Blocked redirect to ${nextUrl.href}: Host ${nextUrl.hostname} did not resolve.`);
      }
      currentUrl = nextUrl;
      pinned = nextPinned;
    }
  };
}
