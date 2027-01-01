/**
 * Pro Mail & P2P Backend Routes:
 *   - POST /api/mail/auth-verify    Real DKIM/SPF/DMARC/ARC verification (mailauth + Node DNS)
 *   - POST /api/mail/imap/idle      Real-time IMAP IDLE push via Server-Sent Events (SSE)
 *   - POST /api/caldav/sync         Real CalDAV calendar sync parsed with ical.js
 *   - POST /api/p2p/signal/create   Create ephemeral WebRTC pairing room (6-char code)
 *   - POST /api/p2p/signal/post     Post SDP offer/answer or ICE candidate
 *   - GET  /api/p2p/signal/poll     Poll WebRTC signaling messages for a room
 */

import type { Express } from 'express';
import dns from 'node:dns/promises';
import crypto from 'node:crypto';
import { ImapFlow } from 'imapflow';
import { authenticate as mailAuthenticate } from 'mailauth';
import {
  sanitizeProxyUrl,
  validateCustomAiEndpointUrl,
  validateExternalMailHost,
} from '../logic/networkSafety';
import { parseIcsContent } from '../logic/icsParser';
import { parseVCardContent } from '../logic/vcardParser';
import {
  DAV_PROPFIND_COLLECTIONS,
  DAV_PROPFIND_HOME,
  DAV_PROPFIND_PRINCIPAL,
  buildCollectionItemUrl,
  buildVCard,
  buildVEventIcs,
  parseDavMultistatus,
  resolveDavUrl,
  validateDavUid,
} from '../logic/davHelpers';
import { createSafeFetch } from './safeFetch';

type PublicHostAssertion = (host: string, allowLoopback?: boolean) => Promise<void>;

interface SignalMessage {
  id: string;
  senderRole: 'host' | 'guest';
  type: 'offer' | 'answer' | 'ice';
  payload: unknown;
  createdAt: number;
}

interface P2pRoom {
  code: string;
  token: string;
  createdAt: number;
  expiresAt: number;
  messages: SignalMessage[];
}

function safeTokenEquals(expected: string, provided: unknown): boolean {
  if (typeof provided !== 'string' || provided.length === 0 || provided.length !== expected.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
  } catch {
    return false;
  }
}

const p2pRooms = new Map<string, P2pRoom>();
const ROOM_TTL_MS = 10 * 60 * 1000;

function cleanupExpiredRooms() {
  const now = Date.now();
  for (const [code, room] of p2pRooms.entries()) {
    if (room.expiresAt <= now) {
      p2pRooms.delete(code);
    }
  }
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

function extractDomain(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  const atIdx = cleaned.lastIndexOf('@');
  const candidate = atIdx >= 0 ? cleaned.slice(atIdx + 1).replace(/[>\s'"]/g, '') : cleaned.replace(/^https?:\/\//, '').split('/')[0];
  return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate) ? candidate : '';
}

function unescapeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function buildSyntheticEmlFromHeaders(rawHeaders: Record<string, string>, senderEmail?: string): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(rawHeaders)) {
    const cleanKey = k.replace(/[\r\n:]/g, '').trim();
    const cleanVal = String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
    if (cleanKey && cleanVal) {
      lines.push(`${cleanKey}: ${cleanVal}`);
    }
  }
  if (senderEmail && !lines.some((l) => /^from:/i.test(l))) {
    lines.push(`From: <${senderEmail}>`);
  }
  return `${lines.join('\r\n')}\r\n\r\n`;
}

function parseBimiRecord(txt: string | undefined): {
  record: string;
  logoUrl: string | null;
  authorityUrl: string | null;
} | null {
  if (!txt) return null;
  const lMatch = txt.match(/\bl=([^;\s]+)/i);
  const aMatch = txt.match(/\ba=([^;\s]+)/i);
  const rawLogo = lMatch?.[1]?.trim() || '';
  const rawAuthority = aMatch?.[1]?.trim() || '';
  const safeHttps = (u: string): string | null => {
    try {
      const parsed = new URL(u);
      return parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  };
  return {
    record: txt,
    logoUrl: rawLogo ? safeHttps(rawLogo) : null,
    authorityUrl: rawAuthority ? safeHttps(rawAuthority) : null,
  };
}

export function registerMailProRoutes(app: Express, assertHostResolvesPublic: PublicHostAssertion): void {
  const safeFetch = createSafeFetch({
    validateUrl: (url) => {
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return { valid: false, reason: 'Only HTTP(S) URLs are allowed.' };
      }
      const check = validateCustomAiEndpointUrl(url.toString(), false);
      return { valid: check.valid, reason: check.reason };
    },
    maxRedirects: 3,
    timeoutMs: 12000,
    maxBytes: 8 * 1024 * 1024,
  });

  const basicAuthHeader = (username: string, password: string): string =>
    `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

  const davRequest = async (options: {
    url: string;
    method: string;
    body?: string;
    depth?: string;
    username?: string;
    password?: string;
    signal: AbortSignal;
  }): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (options.depth !== undefined) headers.Depth = options.depth;
    if (options.body) headers['Content-Type'] = 'application/xml; charset=utf-8';
    if (options.username && options.password) {
      headers.Authorization = basicAuthHeader(options.username, options.password);
    }
    return safeFetch(options.url, {
      method: options.method,
      headers,
      ...(options.body ? { body: options.body } : {}),
      signal: options.signal,
    });
  };

  const assertDavUrl = (rawUrl: string): string => {
    const clean = String(rawUrl || '').trim();
    if (!clean) throw Object.assign(new Error('DAV URL is required.'), { httpStatus: 400 });
    let parsed: URL;
    try {
      parsed = new URL(clean);
    } catch {
      throw Object.assign(new Error('Invalid DAV URL.'), { httpStatus: 400 });
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw Object.assign(new Error('DAV URL must use HTTP(S).'), { httpStatus: 400 });
    }
    if (parsed.username || parsed.password) {
      throw Object.assign(new Error('DAV URL must not embed credentials.'), { httpStatus: 400 });
    }
    const check = validateCustomAiEndpointUrl(parsed.toString(), false);
    if (!check.valid) {
      throw Object.assign(new Error(check.reason || 'DAV URL must use HTTPS on a public host.'), {
        httpStatus: 400,
      });
    }
    return parsed.toString();
  };

  const assertWithinCollection = (collectionUrl: string, itemUrl: string): void => {
    const collection = new URL(collectionUrl);
    const item = new URL(itemUrl);
    const basePath = collection.pathname.endsWith('/') ? collection.pathname : `${collection.pathname}/`;
    if (item.origin !== collection.origin || !item.pathname.startsWith(basePath)) {
      throw Object.assign(new Error('DAV item URL must stay within the configured collection.'), {
        httpStatus: 400,
      });
    }
  };

  // 1. Real Cryptographic DKIM / SPF / DMARC / ARC / BIMI verification via mailauth + live DNS
  app.post('/api/mail/auth-verify', async (req, res) => {
    const { rawEml, rawHeaders, senderEmail, senderIp } = req.body as {
      rawEml?: string;
      rawHeaders?: Record<string, string>;
      senderEmail?: string;
      senderIp?: string;
    };

    try {
      const effectiveEml =
        rawEml && typeof rawEml === 'string' && rawEml.length > 20 && rawEml.length < 2_000_000
          ? rawEml
          : rawHeaders && typeof rawHeaders === 'object' && Object.keys(rawHeaders).length > 0
          ? buildSyntheticEmlFromHeaders(rawHeaders, senderEmail)
          : '';

      let mailauthResult: Record<string, unknown> | null = null;
      if (effectiveEml.length > 20 && effectiveEml.length < 2_000_000) {
        const auth = await mailAuthenticate(Buffer.from(effectiveEml, 'utf-8'), {
          ip: senderIp && /^[0-9a-f.:]{3,45}$/i.test(senderIp) ? senderIp : undefined,
          sender: senderEmail && senderEmail.includes('@') ? senderEmail : undefined,
          trustReceived: true,
        });
        mailauthResult = {
          headerFrom: auth.dkim?.headerFrom || senderEmail || null,
          dkim: (auth.dkim?.results || []).map((r) => ({
            signingDomain: r.signingDomain,
            selector: r.selector,
            status: r.status?.result || 'none',
            comment: r.status?.comment || '',
          })),
          spf: auth.spf
            ? {
                domain: auth.spf.domain,
                status: auth.spf.status?.result || 'none',
                comment: auth.spf.status?.comment || '',
              }
            : null,
          dmarc: auth.dmarc
            ? {
                domain: auth.dmarc.domain,
                status: auth.dmarc.status?.result || 'none',
                policy: auth.dmarc.policy || null,
              }
            : null,
          arc: auth.arc
            ? {
                status: auth.arc.status?.result || 'none',
              }
            : null,
        };
      }

      const domain = extractDomain(String(senderEmail || ''));
      let dnsAudit: Record<string, unknown> | null = null;
      if (domain) {
        const [txtRecords, dmarcRecords, mxRecords, bimiRecords] = await Promise.all([
          dns.resolveTxt(domain).catch(() => [] as string[][]),
          dns.resolveTxt(`_dmarc.${domain}`).catch(() => [] as string[][]),
          dns.resolveMx(domain).catch(() => [] as Array<{ exchange: string; priority: number }>),
          dns.resolveTxt(`default._bimi.${domain}`).catch(() => [] as string[][]),
        ]);
        const spfTxt = txtRecords
          .map((chunks) => chunks.join(''))
          .find((entry) => entry.toLowerCase().startsWith('v=spf1'));
        const dmarcTxt = dmarcRecords
          .map((chunks) => chunks.join(''))
          .find((entry) => entry.toLowerCase().startsWith('v=dmarc1'));
        const bimiTxt = bimiRecords
          .map((chunks) => chunks.join(''))
          .find((entry) => entry.toLowerCase().startsWith('v=bimi1'));

        dnsAudit = {
          domain,
          hasMx: mxRecords.length > 0,
          mxHosts: mxRecords.sort((a, b) => a.priority - b.priority).slice(0, 4).map((m) => m.exchange),
          spfRecord: spfTxt || null,
          dmarcRecord: dmarcTxt || null,
          dmarcPolicy: dmarcTxt?.match(/\bp=([a-z]+)/i)?.[1]?.toLowerCase() || 'none',
          bimi: parseBimiRecord(bimiTxt),
        };
      }

      res.json({
        ok: true,
        verifiedAt: new Date().toISOString(),
        engine: 'mailauth + node:dns/promises (DKIM/SPF/DMARC/ARC/BIMI)',
        mailauth: mailauthResult,
        dns: dnsAudit,
      });
    } catch (err: unknown) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'DKIM/SPF/DMARC/BIMI verification failed.',
      });
    }
  });

  // 2. Real-time IMAP IDLE push via Server-Sent Events (SSE)
  app.post('/api/mail/imap/idle', async (req, res) => {
    const { host, port, secure, user, pass, mailbox, proxy } = req.body as {
      host?: string;
      port?: number;
      secure?: boolean;
      user?: string;
      pass?: string;
      mailbox?: string;
      proxy?: string;
    };

    const resolvedPort = Number(port) || 993;
    const hostCheck = validateExternalMailHost(String(host || ''), resolvedPort);
    if (!hostCheck.valid) {
      res.status(400).json({ ok: false, error: hostCheck.reason || 'Invalid IMAP host.' });
      return;
    }
    if (!user || !pass) {
      res.status(400).json({ ok: false, error: 'IMAP username and password/app-password are required.' });
      return;
    }

    try {
      await assertHostResolvesPublic(String(host).trim(), false);
    } catch (err: unknown) {
      res.status(403).json({ ok: false, error: err instanceof Error ? err.message : 'Host rejected.' });
      return;
    }

    // The client may have aborted while the DNS check above was in flight;
    // bail out instead of opening an IMAP connection nobody is listening to.
    if (req.destroyed || req.aborted || res.destroyed) {
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const proxyUrl = sanitizeProxyUrl(proxy);
    const client = new ImapFlow({
      host: String(host).trim(),
      port: Number(port) || 993,
      secure: secure !== false,
      auth: { user: String(user).trim(), pass: String(pass) },
      logger: false,
      connectionTimeout: 12000,
      ...(proxyUrl ? { proxy: proxyUrl } : {}),
    });

    let closed = false;
    let lock: { release: () => void } | null = null;
    const shutdown = async () => {
      if (closed) return;
      closed = true;
      try {
        lock?.release();
      } catch {
        // ignore
      }
      try {
        await client.logout();
      } catch {
        client.close();
      }
      if (!res.writableEnded) res.end();
    };

    const onRequestClose = () => {
      void shutdown();
    };
    req.on('close', onRequestClose);
    res.on('close', onRequestClose);

    // Cap each SSE idle session at 5 minutes so connections rotate cleanly
    const maxSessionTimer = setTimeout(() => {
      sendEvent('rotate', { reason: 'session_timeout' });
      void shutdown();
    }, 5 * 60 * 1000);

    try {
      await client.connect();
      const targetBox = String(mailbox || 'INBOX').trim() || 'INBOX';
      lock = await client.getMailboxLock(targetBox);
      sendEvent('connected', { mailbox: targetBox, exists: client.mailbox ? client.mailbox.exists : 0 });

      client.on('exists', (data) => {
        sendEvent('exists', {
          path: data.path,
          count: data.count,
          prevCount: data.prevCount,
          newMessages: Math.max(0, data.count - data.prevCount),
          at: new Date().toISOString(),
        });
      });

      while (!closed) {
        await client.idle();
      }
    } catch (err: unknown) {
      sendEvent('error', { message: err instanceof Error ? err.message : 'IMAP IDLE connection failed.' });
    } finally {
      clearTimeout(maxSessionTimer);
      await shutdown();
    }
  });

  // 3. Real CalDAV sync endpoint (REPORT calendar-query) parsed with ical.js
  app.post('/api/caldav/sync', async (req, res) => {
    const { url, username, password } = req.body as {
      url?: string;
      username?: string;
      password?: string;
    };

    const cleanUrl = String(url || '').trim();
    const check = validateCustomAiEndpointUrl(cleanUrl, false);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: check.reason || 'CalDAV URL must use HTTPS on a public host.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const parsed = new URL(cleanUrl);
      await assertHostResolvesPublic(parsed.hostname, false);

      const headers: Record<string, string> = {
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
      };
      if (username && password) {
        headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
      }

      const reportBody = `<?xml version="1.0" encoding="utf-8" ?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag />
    <C:calendar-data />
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT" />
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`;

      const calRes = await safeFetch(cleanUrl, {
        method: 'REPORT',
        headers,
        body: reportBody,
        signal: controller.signal,
      });

      if (!calRes.ok) {
        res.status(502).json({ ok: false, error: `CalDAV server responded HTTP ${calRes.status}.` });
        return;
      }

      const xml = await calRes.text();
      const blocks = xml.match(/<(?:[a-z0-9_-]+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?calendar-data>/gi) || [];
      const events = blocks.flatMap((block) => {
        const innerMatch = block.match(/>([\s\S]*)</);
        const icsText = innerMatch ? unescapeXmlEntities(innerMatch[1]).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1') : '';
        return parseIcsContent(icsText, `CalDAV (${parsed.hostname})`);
      });

      res.json({ ok: true, count: events.length, events });
    } catch (err: unknown) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'CalDAV sync failed.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // 4. Ephemeral WebRTC P2P Signaling Relay (zero persistent storage; SDP/ICE only)
  app.post('/api/p2p/signal/create', (_req, res) => {
    cleanupExpiredRooms();
    if (p2pRooms.size >= 500) {
      res.status(429).json({ ok: false, error: 'Too many active pairing rooms — try again shortly.' });
      return;
    }
    let code = generateRoomCode();
    while (p2pRooms.has(code)) code = generateRoomCode();
    const token = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    p2pRooms.set(code, {
      code,
      token,
      createdAt: now,
      expiresAt: now + ROOM_TTL_MS,
      messages: [],
    });
    res.json({
      ok: true,
      code,
      token,
      expiresAt: new Date(now + ROOM_TTL_MS).toISOString(),
    });
  });

  app.post('/api/p2p/signal/post', (req, res) => {
    cleanupExpiredRooms();
    const { code, token, senderRole, type, payload } = req.body as {
      code?: string;
      token?: string;
      senderRole?: 'host' | 'guest';
      type?: 'offer' | 'answer' | 'ice';
      payload?: unknown;
    };

    const roomCode = String(code || '').trim().toUpperCase();
    const room = p2pRooms.get(roomCode);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Pairing room not found or expired.' });
      return;
    }
    if (!safeTokenEquals(room.token, token)) {
      res.status(401).json({ ok: false, error: 'Invalid or missing pairing room token.' });
      return;
    }
    if (senderRole !== 'host' && senderRole !== 'guest') {
      res.status(400).json({ ok: false, error: 'Invalid senderRole.' });
      return;
    }
    if (type !== 'offer' && type !== 'answer' && type !== 'ice') {
      res.status(400).json({ ok: false, error: 'Invalid signal type.' });
      return;
    }
    if (room.messages.length >= 120) {
      res.status(429).json({ ok: false, error: 'Signaling room message cap reached.' });
      return;
    }
    const serialized = JSON.stringify(payload ?? {});
    if (serialized.length > 32_000) {
      res.status(413).json({ ok: false, error: 'Signal payload too large.' });
      return;
    }

    const msg: SignalMessage = {
      id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderRole,
      type,
      payload,
      createdAt: Date.now(),
    };
    room.messages.push(msg);
    res.json({ ok: true, id: msg.id });
  });

  app.get('/api/p2p/signal/poll', (req, res) => {
    cleanupExpiredRooms();
    const roomCode = String(req.query.code || '').trim().toUpperCase();
    const role = String(req.query.role || '');
    const since = Number(req.query.since || 0);
    const room = p2pRooms.get(roomCode);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Pairing room not found or expired.' });
      return;
    }
    if (!safeTokenEquals(room.token, req.query.token)) {
      res.status(401).json({ ok: false, error: 'Invalid or missing pairing room token.' });
      return;
    }
    const messages = room.messages.filter((m) => m.senderRole !== role && m.createdAt > since);
    res.json({ ok: true, messages });
  });

  // 5. Real CardDAV RFC 6352 sync endpoint (REPORT addressbook-query) parsed with RFC 6350 vCard parser
  app.post('/api/carddav/sync', async (req, res) => {
    const { url, username, password } = req.body as {
      url?: string;
      username?: string;
      password?: string;
    };

    const cleanUrl = String(url || '').trim();
    const check = validateCustomAiEndpointUrl(cleanUrl, false);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: check.reason || 'CardDAV URL must use HTTPS on a public host.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const parsed = new URL(cleanUrl);
      await assertHostResolvesPublic(parsed.hostname, false);

      const headers: Record<string, string> = {
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
      };
      if (username && password) {
        headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
      }

      const reportBody = `<?xml version="1.0" encoding="utf-8" ?>
<C:addressbook-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:prop>
    <D:getetag />
    <C:address-data />
  </D:prop>
</C:addressbook-query>`;

      const cardRes = await safeFetch(cleanUrl, {
        method: 'REPORT',
        headers,
        body: reportBody,
        signal: controller.signal,
      });

      if (!cardRes.ok) {
        res.status(502).json({ ok: false, error: `CardDAV server responded HTTP ${cardRes.status}.` });
        return;
      }

      const xml = await cardRes.text();
      const blocks = xml.match(/<(?:[a-z0-9_-]+:)?address-data[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?address-data>/gi) || [];
      const contacts = blocks.flatMap((block) => {
        const innerMatch = block.match(/>([\s\S]*)</);
        const vcfText = innerMatch
          ? unescapeXmlEntities(innerMatch[1]).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
          : '';
        return parseVCardContent(vcfText);
      });

      res.json({ ok: true, count: contacts.length, contacts });
    } catch (err: unknown) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'CardDAV sync failed.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // 6. Real RFC 8058 One-Click Unsubscribe (POST List-Unsubscribe=One-Click with SSRF guard)
  app.post('/api/mail/unsubscribe-oneclick', async (req, res) => {
    const { url } = req.body as { url?: string };
    const cleanUrl = String(url || '').trim();
    const check = validateCustomAiEndpointUrl(cleanUrl, false);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: check.reason || 'Unsubscribe URL must be a valid public HTTPS URL.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const parsed = new URL(cleanUrl);
      if (parsed.protocol !== 'https:') {
        res.status(400).json({ ok: false, error: 'RFC 8058 requires HTTPS for One-Click Unsubscribe.' });
        return;
      }
      await assertHostResolvesPublic(parsed.hostname, false);

      const unsubRes = await safeFetch(cleanUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'OmniMail-RFC8058/1.0',
        },
        body: 'List-Unsubscribe=One-Click',
        signal: controller.signal,
      });

      const accepted = unsubRes.status >= 200 && unsubRes.status < 400;
      res.json({
        ok: accepted,
        status: unsubRes.status,
        host: parsed.hostname,
        message: accepted
          ? `RFC 8058 POST accepted (HTTP ${unsubRes.status}) by ${parsed.hostname}.`
          : `Provider responded HTTP ${unsubRes.status}.`,
      });
    } catch (err: unknown) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'RFC 8058 unsubscribe request failed.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // 7. Real SimpleLogin & Addy.io Alias API Proxy (strict hardcoded allowlisted origins; RAM-only key)
  app.post('/api/aliases/provider', async (req, res) => {
    const { provider, action, apiKey, note, aliasId, enabled } = req.body as {
      provider?: 'SimpleLogin' | 'Addy.io';
      action?: 'list' | 'create' | 'toggle';
      apiKey?: string;
      note?: string;
      aliasId?: string | number;
      enabled?: boolean;
    };

    if (provider !== 'SimpleLogin' && provider !== 'Addy.io') {
      res.status(400).json({ ok: false, error: 'Supported live alias providers: SimpleLogin, Addy.io.' });
      return;
    }
    if (action !== 'list' && action !== 'create' && action !== 'toggle') {
      res.status(400).json({ ok: false, error: 'Action must be list, create, or toggle.' });
      return;
    }

    const resolvedKey =
      (apiKey && typeof apiKey === 'string' && apiKey.trim()) ||
      (provider === 'SimpleLogin' ? process.env.SIMPLELOGIN_API_KEY : process.env.ADDY_API_KEY) ||
      '';

    if (!resolvedKey) {
      res.status(400).json({
        ok: false,
        error: `Missing ${provider} API key. Enter it in the RAM-only field or configure ${
          provider === 'SimpleLogin' ? 'SIMPLELOGIN_API_KEY' : 'ADDY_API_KEY'
        } in server environment.`,
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      if (provider === 'SimpleLogin') {
        const base = 'https://app.simplelogin.io';
        const headers: Record<string, string> = {
          Authentication: resolvedKey,
          'Content-Type': 'application/json',
        };
        if (action === 'list') {
          const r = await safeFetch(`${base}/api/v2/aliases?page_id=0`, { headers, signal: controller.signal });
          const data = (await r.json().catch(() => ({}))) as { aliases?: Array<Record<string, unknown>>; error?: string };
          if (!r.ok) {
            res.status(r.status).json({ ok: false, error: data.error || `SimpleLogin HTTP ${r.status}` });
            return;
          }
          const aliases = (data.aliases || []).map((a) => ({
            remoteId: String(a.id ?? ''),
            address: String(a.email ?? ''),
            label: String(a.note || a.name || a.email || 'SimpleLogin Alias'),
            provider: 'SimpleLogin' as const,
            active: Boolean(a.enabled),
            emailsReceived: Number(a.nb_forward || 0),
          }));
          res.json({ ok: true, provider, aliases });
          return;
        }
        if (action === 'create') {
          const r = await safeFetch(`${base}/api/alias/random/new`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ note: String(note || 'OmniMail Shield').slice(0, 120) }),
            signal: controller.signal,
          });
          const a = (await r.json().catch(() => ({}))) as Record<string, unknown>;
          if (!r.ok || !a.email) {
            res.status(r.status).json({ ok: false, error: String(a.error || `SimpleLogin HTTP ${r.status}`) });
            return;
          }
          res.json({
            ok: true,
            provider,
            alias: {
              remoteId: String(a.id ?? ''),
              address: String(a.email),
              label: String(note || a.note || 'SimpleLogin Alias'),
              provider: 'SimpleLogin' as const,
              active: Boolean(a.enabled ?? true),
              emailsReceived: 0,
            },
          });
          return;
        }
        if (action === 'toggle') {
          const cleanId = encodeURIComponent(String(aliasId || ''));
          if (!cleanId) {
            res.status(400).json({ ok: false, error: 'aliasId is required for toggle.' });
            return;
          }
          const r = await safeFetch(`${base}/api/aliases/${cleanId}/toggle`, {
            method: 'POST',
            headers,
            signal: controller.signal,
          });
          const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
          if (!r.ok) {
            res.status(r.status).json({ ok: false, error: String(d.error || `SimpleLogin HTTP ${r.status}`) });
            return;
          }
          res.json({ ok: true, provider, enabled: Boolean(d.enabled) });
          return;
        }
      } else {
        // Addy.io (AnonAddy) official API
        const base = 'https://app.addy.io';
        const headers: Record<string, string> = {
          Authorization: `Bearer ${resolvedKey}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (action === 'list') {
          const r = await safeFetch(`${base}/api/v1/aliases`, { headers, signal: controller.signal });
          const body = (await r.json().catch(() => ({}))) as { data?: Array<Record<string, unknown>>; message?: string };
          if (!r.ok) {
            res.status(r.status).json({ ok: false, error: body.message || `Addy.io HTTP ${r.status}` });
            return;
          }
          const aliases = (body.data || []).map((a) => ({
            remoteId: String(a.id ?? ''),
            address: String(a.email ?? ''),
            label: String(a.description || a.email || 'Addy.io Alias'),
            provider: 'Addy.io' as const,
            active: Boolean(a.active),
            emailsReceived: Number(a.emails_forwarded || 0),
          }));
          res.json({ ok: true, provider, aliases });
          return;
        }
        if (action === 'create') {
          const r = await safeFetch(`${base}/api/v1/aliases`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              domain: 'anonaddy.me',
              description: String(note || 'OmniMail Shield').slice(0, 120),
            }),
            signal: controller.signal,
          });
          const body = (await r.json().catch(() => ({}))) as { data?: Record<string, unknown>; message?: string };
          if (!r.ok || !body.data?.email) {
            res.status(r.status).json({ ok: false, error: body.message || `Addy.io HTTP ${r.status}` });
            return;
          }
          res.json({
            ok: true,
            provider,
            alias: {
              remoteId: String(body.data.id ?? ''),
              address: String(body.data.email),
              label: String(note || body.data.description || 'Addy.io Alias'),
              provider: 'Addy.io' as const,
              active: Boolean(body.data.active ?? true),
              emailsReceived: 0,
            },
          });
          return;
        }
        if (action === 'toggle') {
          const cleanId = encodeURIComponent(String(aliasId || ''));
          if (!cleanId) {
            res.status(400).json({ ok: false, error: 'aliasId is required for toggle.' });
            return;
          }
          const endpoint = enabled
            ? `${base}/api/v1/active-aliases`
            : `${base}/api/v1/active-aliases/${cleanId}`;
          const r = await safeFetch(endpoint, {
            method: enabled ? 'POST' : 'DELETE',
            headers,
            body: enabled ? JSON.stringify({ id: String(aliasId) }) : undefined,
            signal: controller.signal,
          });
          if (!r.ok) {
            res.status(r.status).json({ ok: false, error: `Addy.io HTTP ${r.status}` });
            return;
          }
          res.json({ ok: true, provider, enabled: Boolean(enabled) });
          return;
        }
      }
    } catch (err: unknown) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : `${provider} API request failed.`,
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // 8. CalDAV/CardDAV discovery (principal -> homes -> collections)
  app.post('/api/dav/discover', async (req, res) => {
    const { url, username, password } = req.body as {
      url?: string;
      username?: string;
      password?: string;
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const startUrl = assertDavUrl(String(url || ''));
      const credentials = {
        username: username ? String(username) : undefined,
        password: password ? String(password) : undefined,
      };
      const principalRes = await davRequest({
        url: startUrl,
        method: 'PROPFIND',
        body: DAV_PROPFIND_PRINCIPAL,
        depth: '0',
        ...credentials,
        signal: controller.signal,
      });
      if (!principalRes.ok) {
        throw Object.assign(new Error(`DAV discovery failed (HTTP ${principalRes.status}).`), {
          httpStatus: 502,
        });
      }
      const principalItems = parseDavMultistatus(await principalRes.text());
      const principalHref = principalItems.map((i) => i.currentUserPrincipalHref).find(Boolean);
      const principalUrl = principalHref ? resolveDavUrl(startUrl, principalHref) : startUrl;
      let homeItems = principalItems;
      if (principalHref) {
        const homeRes = await davRequest({
          url: principalUrl,
          method: 'PROPFIND',
          body: DAV_PROPFIND_HOME,
          depth: '0',
          ...credentials,
          signal: controller.signal,
        });
        if (homeRes.ok) {
          homeItems = parseDavMultistatus(await homeRes.text());
        }
      }
      const calendarHomeHref =
        homeItems.map((i) => i.calendarHomeSetHref).find(Boolean) ||
        principalItems.map((i) => i.calendarHomeSetHref).find(Boolean);
      const addressBookHomeHref =
        homeItems.map((i) => i.addressBookHomeSetHref).find(Boolean) ||
        principalItems.map((i) => i.addressBookHomeSetHref).find(Boolean);
      const calendars: Array<{ url: string; displayName: string; components: string[] }> = [];
      const addressBooks: Array<{ url: string; displayName: string }> = [];

      const collectCollections = async (
        homeHref: string | undefined,
        filter: 'calendar' | 'addressbook'
      ): Promise<void> => {
        if (!homeHref) return;
        const homeUrl = resolveDavUrl(principalUrl, homeHref);
        const collectionsRes = await davRequest({
          url: homeUrl,
          method: 'PROPFIND',
          body: DAV_PROPFIND_COLLECTIONS,
          depth: '1',
          ...credentials,
          signal: controller.signal,
        });
        if (!collectionsRes.ok) return;
        const items = parseDavMultistatus(await collectionsRes.text());
        for (const item of items) {
          let itemUrl: string;
          try {
            itemUrl = resolveDavUrl(homeUrl, item.href);
            assertDavUrl(itemUrl);
          } catch {
            continue;
          }
          if (filter === 'calendar' && item.isCalendar) {
            calendars.push({
              url: itemUrl,
              displayName: item.displayName || 'Calendar',
              components: item.supportedComponents,
            });
          }
          if (filter === 'addressbook' && item.isAddressBook) {
            addressBooks.push({ url: itemUrl, displayName: item.displayName || 'Contacts' });
          }
        }
      };

      await collectCollections(calendarHomeHref, 'calendar');
      await collectCollections(addressBookHomeHref, 'addressbook');
      res.json({ ok: true, principalUrl, calendars, addressBooks });
    } catch (err: unknown) {
      const status = (err as { httpStatus?: number } | null)?.httpStatus || 502;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'DAV discovery failed.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // 9. CalDAV event write/delete (PUT/DELETE .ics item inside a collection)
  app.post('/api/caldav/events', async (req, res) => {
    const { collectionUrl, username, password, action, event, uid, href } = req.body as {
      collectionUrl?: string;
      username?: string;
      password?: string;
      action?: 'upsert' | 'delete';
      event?: {
        uid?: string;
        summary?: string;
        start?: string;
        end?: string;
        description?: string;
        location?: string;
        allDay?: boolean;
      };
      uid?: string;
      href?: string;
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const collection = assertDavUrl(String(collectionUrl || ''));
      if (action !== 'upsert' && action !== 'delete') {
        throw Object.assign(new Error('action must be upsert or delete.'), { httpStatus: 400 });
      }
      let itemUid = typeof uid === 'string' && uid.trim() ? uid.trim() : undefined;
      let itemUrl = '';
      let method = 'PUT';
      let body: string | undefined;
      if (action === 'upsert') {
        if (!event || typeof event !== 'object') {
          throw Object.assign(new Error('event payload is required for upsert.'), { httpStatus: 400 });
        }
        try {
          const built = buildVEventIcs({
            uid: event.uid || itemUid,
            summary: String(event.summary || ''),
            start: String(event.start || ''),
            end: String(event.end || ''),
            ...(event.description ? { description: String(event.description) } : {}),
            ...(event.location ? { location: String(event.location) } : {}),
            ...(event.allDay ? { allDay: true } : {}),
          });
          itemUid = built.uid;
          itemUrl = buildCollectionItemUrl(collection, itemUid, 'ics');
          method = 'PUT';
          body = built.ics;
        } catch (buildErr: unknown) {
          throw Object.assign(
            new Error(buildErr instanceof Error ? buildErr.message : 'Invalid calendar event.'),
            { httpStatus: 400 }
          );
        }
      } else {
        if (href) {
          itemUrl = resolveDavUrl(collection, String(href));
          assertWithinCollection(collection, itemUrl);
        } else {
          if (!itemUid || !validateDavUid(itemUid)) {
            throw Object.assign(new Error('A valid uid or href is required for delete.'), {
              httpStatus: 400,
            });
          }
          itemUrl = buildCollectionItemUrl(collection, itemUid, 'ics');
        }
        method = 'DELETE';
      }
      const headers: Record<string, string> = {};
      if (body) headers['Content-Type'] = 'text/calendar; charset=utf-8';
      if (username && password) headers.Authorization = basicAuthHeader(String(username), String(password));
      const response = await safeFetch(itemUrl, {
        method,
        headers,
        ...(body ? { body } : {}),
        signal: controller.signal,
      });
      if (action === 'delete' && response.status === 404) {
        res.json({ ok: true, action, url: itemUrl, uid: itemUid || null, status: 404, deleted: false });
        return;
      }
      if (!response.ok) {
        throw Object.assign(new Error(`CalDAV ${method} failed (HTTP ${response.status}).`), {
          httpStatus: 502,
        });
      }
      res.json({
        ok: true,
        action,
        url: itemUrl,
        uid: itemUid || null,
        status: response.status,
        deleted: action === 'delete',
      });
    } catch (err: unknown) {
      const status = (err as { httpStatus?: number } | null)?.httpStatus || 502;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'CalDAV write failed.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // 10. CardDAV contact write/delete (PUT/DELETE .vcf item inside a collection)
  app.post('/api/carddav/contacts', async (req, res) => {
    const { collectionUrl, username, password, action, contact, uid, href } = req.body as {
      collectionUrl?: string;
      username?: string;
      password?: string;
      action?: 'upsert' | 'delete';
      contact?: {
        uid?: string;
        fullName?: string;
        email?: string;
        phone?: string;
        organization?: string;
        note?: string;
      };
      uid?: string;
      href?: string;
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const collection = assertDavUrl(String(collectionUrl || ''));
      if (action !== 'upsert' && action !== 'delete') {
        throw Object.assign(new Error('action must be upsert or delete.'), { httpStatus: 400 });
      }
      let itemUid = typeof uid === 'string' && uid.trim() ? uid.trim() : undefined;
      let itemUrl = '';
      let method = 'PUT';
      let body: string | undefined;
      if (action === 'upsert') {
        if (!contact || typeof contact !== 'object') {
          throw Object.assign(new Error('contact payload is required for upsert.'), { httpStatus: 400 });
        }
        try {
          const built = buildVCard({
            uid: contact.uid || itemUid,
            fullName: String(contact.fullName || ''),
            ...(contact.email ? { email: String(contact.email) } : {}),
            ...(contact.phone ? { phone: String(contact.phone) } : {}),
            ...(contact.organization ? { organization: String(contact.organization) } : {}),
            ...(contact.note ? { note: String(contact.note) } : {}),
          });
          itemUid = built.uid;
          itemUrl = buildCollectionItemUrl(collection, itemUid, 'vcf');
          method = 'PUT';
          body = built.vcard;
        } catch (buildErr: unknown) {
          throw Object.assign(
            new Error(buildErr instanceof Error ? buildErr.message : 'Invalid contact.'),
            { httpStatus: 400 }
          );
        }
      } else {
        if (href) {
          itemUrl = resolveDavUrl(collection, String(href));
          assertWithinCollection(collection, itemUrl);
        } else {
          if (!itemUid || !validateDavUid(itemUid)) {
            throw Object.assign(new Error('A valid uid or href is required for delete.'), {
              httpStatus: 400,
            });
          }
          itemUrl = buildCollectionItemUrl(collection, itemUid, 'vcf');
        }
        method = 'DELETE';
      }
      const headers: Record<string, string> = {};
      if (body) headers['Content-Type'] = 'text/vcard; charset=utf-8';
      if (username && password) headers.Authorization = basicAuthHeader(String(username), String(password));
      const response = await safeFetch(itemUrl, {
        method,
        headers,
        ...(body ? { body } : {}),
        signal: controller.signal,
      });
      if (action === 'delete' && response.status === 404) {
        res.json({ ok: true, action, url: itemUrl, uid: itemUid || null, status: 404, deleted: false });
        return;
      }
      if (!response.ok) {
        throw Object.assign(new Error(`CardDAV ${method} failed (HTTP ${response.status}).`), {
          httpStatus: 502,
        });
      }
      res.json({
        ok: true,
        action,
        url: itemUrl,
        uid: itemUid || null,
        status: response.status,
        deleted: action === 'delete',
      });
    } catch (err: unknown) {
      const status = (err as { httpStatus?: number } | null)?.httpStatus || 502;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'CardDAV write failed.',
      });
    } finally {
      clearTimeout(timer);
    }
  });
}
