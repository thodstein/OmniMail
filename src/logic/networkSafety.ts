/**
 * Server & Client Network Safety Validators (SSRF Defense)
 * Blocks private RFC1918 networks, link-local cloud metadata IPs (169.254.169.254),
 * and untrusted schemes on custom IMAP/SMTP/JMAP hosts and remote AI endpoints.
 */

const HOSTNAME_RE = /^[a-z0-9.-]{1,253}$/i;

export function isIpv4PrivateOrReserved(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true; // Cloud metadata / link-local
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

export function isLoopbackHostname(host: string): boolean {
  const h = host.toLowerCase().trim().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.localhost');
}

export function isBlockedInternalHostname(host: string): boolean {
  const clean = host.toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (isLoopbackHostname(clean)) return true;
  if (clean === 'metadata.google.internal' || clean.endsWith('.internal') || clean.endsWith('.local')) {
    return true;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) {
    return isIpv4PrivateOrReserved(clean);
  }
  if (clean.includes(':')) {
    // Block IPv6 loopback, ULA (fc00::/7), link-local (fe80::/10)
    if (clean === '::' || clean === '::1' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
      return true;
    }
  }
  return false;
}

export function validateExternalMailHost(host: string, port: number): { valid: boolean; reason?: string } {
  const cleanHost = host.trim();
  if (!cleanHost || !HOSTNAME_RE.test(cleanHost)) {
    return { valid: false, reason: 'Invalid mail server hostname.' };
  }
  if (isBlockedInternalHostname(cleanHost)) {
    return { valid: false, reason: 'Private, loopback, or cloud metadata hosts are blocked for mail connections.' };
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, reason: 'Port must be between 1 and 65535.' };
  }
  return { valid: true };
}

export function validateCustomAiEndpointUrl(
  rawUrl: string,
  allowLocalLoopback = true
): { valid: boolean; isLocalLoopback: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, isLocalLoopback: false, reason: 'Invalid AI endpoint URL.' };
  }

  const isLocal = isLoopbackHostname(parsed.hostname);
  if (isLocal) {
    if (!allowLocalLoopback) {
      return { valid: false, isLocalLoopback: true, reason: 'Local loopback AI endpoint is disabled.' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, isLocalLoopback: true, reason: 'Local Ollama/LM Studio URL must use http:// or https://.' };
    }
    return { valid: true, isLocalLoopback: true };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, isLocalLoopback: false, reason: 'Remote custom AI endpoints must use HTTPS.' };
  }
  if (isBlockedInternalHostname(parsed.hostname)) {
    return { valid: false, isLocalLoopback: false, reason: 'Private or cloud metadata hosts are blocked.' };
  }
  return { valid: true, isLocalLoopback: false };
}

/**
 * Validate and normalize a per-account proxy URL for IMAP/SMTP transports.
 * Accepts SOCKS4/5 and HTTP(S) CONNECT proxies with an explicit host and port.
 * Local proxy hosts (e.g. sing-box on 127.0.0.1:10808) are allowed because the
 * proxy is configured by the account owner.
 */
export function sanitizeProxyUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  if (!value || value.length > 512) return undefined;
  try {
    const parsed = new URL(value);
    const scheme = parsed.protocol.toLowerCase();
    if (!['socks5:', 'socks4:', 'socks4a:', 'socks:', 'http:', 'https:'].includes(scheme)) return undefined;
    if (!parsed.hostname || !parsed.port) return undefined;
    return value;
  } catch {
    return undefined;
  }
}

/**
 * fetch() that validates every redirect hop instead of following blindly.
 * Used for user-supplied DAV/JMAP URLs so a 302 to a private or cloud-metadata
 * host cannot bypass the initial SSRF validation.
 */
export async function fetchWithSafeRedirects(
  initialUrl: string,
  init: RequestInit,
  isAllowedUrl: (candidate: string) => boolean,
  maxRedirects = 3
): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return res;
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        throw new Error('Redirect has an invalid Location header.');
      }
      if (!isAllowedUrl(nextUrl)) {
        throw new Error('Redirect blocked by SSRF protection.');
      }
      currentUrl = nextUrl;
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects.');
}
