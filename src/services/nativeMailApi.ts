/**
 * Standalone Android mail transport.
 *
 * On Android builds without a configured remote OmniMail server, the
 * `apiClient` routes the mail endpoints below to the native JavaMail engine
 * (`OmniMailNativeMail`) through the `OmniMailAndroid` JavaScript bridge.
 * Request/response contracts are identical to the Node server routes so the
 * rest of the app does not need to know which transport is active.
 */

export type NativeMailAction =
  | 'folders'
  | 'sync'
  | 'flags'
  | 'move'
  | 'append'
  | 'smtpSend'
  | 'idle';

interface AndroidMailBridge {
  performMailAction?: (requestId: string, action: string, payloadJson: string) => void;
  stopMailStream?: (requestId: string) => void;
}

interface NativeEnvelope {
  status?: number;
  body?: unknown;
}

interface PendingRequest {
  resolve: (rawResult: string) => void;
}

interface ActiveStream {
  controller: ReadableStreamDefaultController<Uint8Array>;
  encoder: TextEncoder;
  closed: boolean;
  cleanup: () => void;
}

const pendingRequests = new Map<string, PendingRequest>();
const activeStreams = new Map<string, ActiveStream>();
let requestCounter = 0;

function androidBridge(): AndroidMailBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { OmniMailAndroid?: AndroidMailBridge }).OmniMailAndroid;
}

export function isNativeMailAvailable(): boolean {
  const bridge = androidBridge();
  return Boolean(bridge && typeof bridge.performMailAction === 'function');
}

export function resolveNativeMailAction(input: string): NativeMailAction | null {
  const pathOnly = String(input || '').split('?')[0].trim();
  switch (pathOnly) {
    case '/api/mail/imap/folders':
      return 'folders';
    case '/api/mail/imap/sync':
      return 'sync';
    case '/api/mail/imap/flags':
      return 'flags';
    case '/api/mail/imap/move':
      return 'move';
    case '/api/mail/imap/append':
      return 'append';
    case '/api/mail/smtp/send':
      return 'smtpSend';
    case '/api/mail/imap/idle':
      return 'idle';
    default:
      return null;
  }
}

function parseJsonBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (typeof body !== 'string') return {};
  try {
    const parsed = JSON.parse(body) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Invalid body is handled by the native engine validation.
  }
  return {};
}

function utf8ToBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function normalizePayload(action: NativeMailAction, body: Record<string, unknown>): Record<string, unknown> {
  if (action === 'append') {
    const rawBase64 =
      typeof body.rawBase64 === 'string' && body.rawBase64.length > 0
        ? body.rawBase64
        : typeof body.raw === 'string' && body.raw.length > 0
          ? utf8ToBase64(body.raw)
          : '';
    const { raw: _raw, ...rest } = body;
    return { ...rest, rawBase64 };
  }
  return body;
}

function nextRequestId(): string {
  requestCounter += 1;
  return `nm_${Date.now().toString(36)}_${requestCounter}`;
}

const NATIVE_ACTION_TIMEOUT_MS: Record<NativeMailAction, number> = {
  folders: 60_000,
  sync: 120_000,
  flags: 60_000,
  move: 60_000,
  append: 120_000,
  smtpSend: 120_000,
  idle: 120_000,
};

function invokeNativeAction(
  action: NativeMailAction,
  payload: Record<string, unknown>
): Promise<{ status: number; body: unknown }> {
  const bridge = androidBridge();
  if (!bridge || typeof bridge.performMailAction !== 'function') {
    return Promise.resolve({ status: 502, body: { ok: false, error: 'Native mail bridge is unavailable.' } });
  }
  const id = nextRequestId();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(id);
      resolve({
        status: 504,
        body: {
          ok: false,
          error: `Native mail engine timed out after ${Math.round(NATIVE_ACTION_TIMEOUT_MS[action] / 1000)}s.`,
        },
      });
    }, NATIVE_ACTION_TIMEOUT_MS[action]);
    pendingRequests.set(id, {
      resolve: (rawResult: string) => {
        clearTimeout(timer);
        try {
          const envelope = JSON.parse(rawResult) as NativeEnvelope;
          const status = typeof envelope.status === 'number' ? envelope.status : 200;
          resolve({ status, body: envelope.body ?? {} });
        } catch {
          resolve({ status: 502, body: { ok: false, error: 'Invalid response from native mail engine.' } });
        }
      },
    });
    try {
      bridge.performMailAction!(id, action, JSON.stringify(payload));
    } catch (err: unknown) {
      clearTimeout(timer);
      pendingRequests.delete(id);
      resolve({
        status: 502,
        body: { ok: false, error: err instanceof Error ? err.message : 'Native mail bridge call failed.' },
      });
    }
  });
}

function emitStreamEvent(requestId: string, eventName: string, dataJson: string): void {
  const stream = activeStreams.get(requestId);
  if (!stream || stream.closed) return;
  let data = '{}';
  try {
    data = JSON.stringify(JSON.parse(dataJson || '{}'));
  } catch {
    data = '{}';
  }
  try {
    stream.controller.enqueue(stream.encoder.encode(`event: ${eventName}\ndata: ${data}\n\n`));
  } catch {
    stream.cleanup();
    return;
  }
  if (eventName === 'close') {
    setTimeout(() => stream.cleanup(), 0);
  } else if (eventName === 'error') {
    setTimeout(() => {
      try {
        androidBridge()?.stopMailStream?.(requestId);
      } catch {
        // ignore bridge stop errors
      }
      stream.cleanup();
    }, 0);
  }
}

function createIdleResponse(payload: Record<string, unknown>, signal?: AbortSignal | null): Response {
  const id = nextRequestId();
  let cleanupRef: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      let abortHandler: (() => void) | null = null;
      let abortSignal: AbortSignal | null = null;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (abortSignal && abortHandler) {
          abortSignal.removeEventListener('abort', abortHandler);
        }
        abortSignal = null;
        abortHandler = null;
        activeStreams.delete(id);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      const stop = () => {
        if (closed) return;
        try {
          androidBridge()?.stopMailStream?.(id);
        } catch {
          // ignore bridge stop errors
        }
        cleanup();
      };
      cleanupRef = stop;
      activeStreams.set(id, {
        controller,
        encoder,
        get closed() {
          return closed;
        },
        cleanup,
      });
      if (signal) {
        if (signal.aborted) {
          stop();
          return;
        }
        abortSignal = signal;
        abortHandler = stop;
        signal.addEventListener('abort', stop, { once: true });
      }
      const bridge = androidBridge();
      if (!bridge || typeof bridge.performMailAction !== 'function') {
        emitStreamEvent(id, 'error', JSON.stringify({ message: 'Native mail bridge is unavailable.' }));
        return;
      }
      try {
        bridge.performMailAction(id, 'idle', JSON.stringify(payload));
      } catch (err: unknown) {
        emitStreamEvent(
          id,
          'error',
          JSON.stringify({ message: err instanceof Error ? err.message : 'Native IDLE start failed.' })
        );
      }
    },
    cancel() {
      cleanupRef?.();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  });
}

/**
 * Handles a mail API call in standalone Android mode. Returns null when the
 * route is unrelated or the native bridge is not available.
 */
export async function nativeMailFetch(input: string, init: RequestInit = {}): Promise<Response | null> {
  if (/^https?:\/\//i.test(input)) return null;
  const action = resolveNativeMailAction(input);
  if (!action || !isNativeMailAvailable()) return null;
  const body = normalizePayload(action, parseJsonBody(init.body));
  if (action === 'idle') {
    return createIdleResponse(body, init.signal ?? null);
  }
  const result = await invokeNativeAction(action, body);
  return new Response(JSON.stringify(result.body ?? {}), {
    status: result.status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Installs the Java→JS bridge callbacks on the current window (idempotent). */
export function installNativeMailBridgeCallbacks(): void {
  if (typeof window === 'undefined') return;
  const bridgeHost = window as unknown as {
    __omniNativeMailResolve?: (requestId: string, resultJson: string) => void;
    __omniNativeMailEvent?: (requestId: string, eventName: string, dataJson: string) => void;
  };
  bridgeHost.__omniNativeMailResolve = (requestId: string, resultJson: string) => {
    const pending = pendingRequests.get(requestId);
    if (!pending) return;
    pendingRequests.delete(requestId);
    pending.resolve(String(resultJson ?? '{}'));
  };
  bridgeHost.__omniNativeMailEvent = (requestId: string, eventName: string, dataJson: string) => {
    emitStreamEvent(requestId, eventName, dataJson);
  };
}

// Install bridge callbacks once per page load.
installNativeMailBridgeCallbacks();
