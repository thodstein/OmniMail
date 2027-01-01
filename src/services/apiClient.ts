/**
 * Single transport for all backend calls.
 *
 * On desktop/web the OmniMail Node server is same-origin (Electron forks it on
 * 127.0.0.1 and the dev server serves the API). On Android (Capacitor WebView,
 * origin https://localhost) there is no Node runtime, so the user can point the
 * app at a self-hosted / desktop OmniMail server via `omnimail_api_base`.
 * An optional bearer token protects remotely exposed deployments
 * (OMNIMAIL_API_TOKEN on the server).
 */

import { isNativeMailAvailable, nativeMailFetch } from './nativeMailApi';

const BASE_KEY = 'omnimail_api_base';
const TOKEN_KEY = 'omnimail_api_token';

export function getApiBase(): string {
  try {
    const raw = window.localStorage.getItem(BASE_KEY);
    if (raw) return raw.trim().replace(/\/+$/, '');
  } catch {
    /* storage unavailable */
  }
  return '';
}

export function setApiBase(base: string): void {
  try {
    window.localStorage.setItem(BASE_KEY, (base || '').trim().replace(/\/+$/, ''));
  } catch {
    /* ignore */
  }
}

export function getApiToken(): string {
  try {
    return window.localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setApiToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_KEY, (token || '').trim());
  } catch {
    /* ignore */
  }
}

/** Build an absolute URL for an API path (or pass absolute http(s) through). */
export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBase();
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${base}${suffix}`;
}

/** True when mail routes should run through the standalone Android JavaMail engine. */
export function isNativeMailMode(): boolean {
  return !getApiBase() && isNativeMailAvailable();
}

/** fetch() replacement that prefixes the configured API base and auth token. */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  if (isNativeMailMode()) {
    const nativeResponse = await nativeMailFetch(input, init);
    if (nativeResponse) return nativeResponse;
  }
  const url = apiUrl(input);
  const headers = new Headers(init.headers || {});
  const token = getApiToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(url, { ...init, headers });
}
