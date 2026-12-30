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
import { validateCustomAiEndpointUrl, validateExternalMailHost } from '../logic/networkSafety';
import { parseIcsContent } from '../logic/icsParser';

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
  createdAt: number;
  expiresAt: number;
  messages: SignalMessage[];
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

export function registerMailProRoutes(app: Express, assertHostResolvesPublic: PublicHostAssertion): void {
  // 1. Real Cryptographic DKIM / SPF / DMARC / ARC verification via mailauth + live DNS
  app.post('/api/mail/auth-verify', async (req, res) => {
    const { rawEml, senderEmail, senderIp } = req.body as {
      rawEml?: string;
      senderEmail?: string;
      senderIp?: string;
    };

    try {
      let mailauthResult: Record<string, unknown> | null = null;
      if (rawEml && typeof rawEml === 'string' && rawEml.length > 20 && rawEml.length < 2_000_000) {
        const auth = await mailAuthenticate(Buffer.from(rawEml, 'utf-8'), {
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
        const [txtRecords, dmarcRecords, mxRecords] = await Promise.all([
          dns.resolveTxt(domain).catch(() => [] as string[][]),
          dns.resolveTxt(`_dmarc.${domain}`).catch(() => [] as string[][]),
          dns.resolveMx(domain).catch(() => [] as Array<{ exchange: string; priority: number }>),
        ]);
        const spfTxt = txtRecords
          .map((chunks) => chunks.join(''))
          .find((entry) => entry.toLowerCase().startsWith('v=spf1'));
        const dmarcTxt = dmarcRecords
          .map((chunks) => chunks.join(''))
          .find((entry) => entry.toLowerCase().startsWith('v=dmarc1'));

        dnsAudit = {
          domain,
          hasMx: mxRecords.length > 0,
          mxHosts: mxRecords.sort((a, b) => a.priority - b.priority).slice(0, 4).map((m) => m.exchange),
          spfRecord: spfTxt || null,
          dmarcRecord: dmarcTxt || null,
          dmarcPolicy: dmarcTxt?.match(/\bp=([a-z]+)/i)?.[1]?.toLowerCase() || 'none',
        };
      }

      res.json({
        ok: true,
        verifiedAt: new Date().toISOString(),
        engine: 'mailauth + node:dns/promises',
        mailauth: mailauthResult,
        dns: dnsAudit,
      });
    } catch (err: unknown) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'DKIM/SPF/DMARC verification failed.',
      });
    }
  });

  // 2. Real-time IMAP IDLE push via Server-Sent Events (SSE)
  app.post('/api/mail/imap/idle', async (req, res) => {
    const { host, port, secure, user, pass, mailbox } = req.body as {
      host?: string;
      port?: number;
      secure?: boolean;
      user?: string;
      pass?: string;
      mailbox?: string;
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

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const client = new ImapFlow({
      host: String(host).trim(),
      port: Number(port) || 993,
      secure: secure !== false,
      auth: { user: String(user).trim(), pass: String(pass) },
      logger: false,
      connectionTimeout: 12000,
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

    req.on('close', () => {
      void shutdown();
    });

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

      const calRes = await fetch(cleanUrl, {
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
    let code = generateRoomCode();
    while (p2pRooms.has(code)) code = generateRoomCode();
    const now = Date.now();
    p2pRooms.set(code, {
      code,
      createdAt: now,
      expiresAt: now + ROOM_TTL_MS,
      messages: [],
    });
    res.json({ ok: true, code, expiresAt: new Date(now + ROOM_TTL_MS).toISOString() });
  });

  app.post('/api/p2p/signal/post', (req, res) => {
    cleanupExpiredRooms();
    const { code, senderRole, type, payload } = req.body as {
      code?: string;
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
    const messages = room.messages.filter((m) => m.senderRole !== role && m.createdAt > since);
    res.json({ ok: true, messages });
  });
}
