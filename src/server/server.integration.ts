import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

interface RunningServer {
  base: string;
  dataDir: string;
  stop: () => Promise<void>;
}

async function startServer(envExtra: Record<string, string> = {}): Promise<RunningServer> {
  const port = await getFreePort();
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'omnimail-it-'));
  const child: ChildProcess = spawn(process.execPath, ['dist-server/server.cjs'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      OMNIMAIL_BIND_HOST: '127.0.0.1',
      OMNIMAIL_DATA_DIR: dataDir,
      OMNIMAIL_OUTBOX_FILE: path.join(dataDir, 'outbox.json'),
      OMNIMAIL_API_TOKEN: '',
      OMNIMAIL_MCP_TOKEN: '',
      ...envExtra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout?.on('data', () => undefined);
  child.stderr?.on('data', () => undefined);
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`${base}/api/releases/config`);
      if (res.status > 0) {
        ready = true;
        break;
      }
    } catch {
      // still starting
    }
    await delay(100);
  }
  if (!ready) {
    child.kill();
    throw new Error('Server did not become ready in time.');
  }
  return {
    base,
    dataDir,
    stop: async () => {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        child.once('exit', done);
        try {
          child.kill();
        } catch {
          done();
        }
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // already gone
          }
          done();
        }, 2500);
        timer.unref();
      });
      await delay(150);
      await fs.rm(dataDir, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

interface FakeSmtp {
  port: number;
  messages: string[];
  close: () => Promise<void>;
}

function startFakeSmtp(): Promise<FakeSmtp> {
  const messages: string[] = [];
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.write('220 localhost ESMTP OmniMailTest\r\n');
    let buffer = '';
    let dataMode = false;
    let authStep = 0;
    let current = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx = buffer.indexOf('\r\n');
      while (idx >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        idx = buffer.indexOf('\r\n');
        if (dataMode) {
          if (line === '.') {
            dataMode = false;
            messages.push(current);
            current = '';
            socket.write('250 2.0.0 queued\r\n');
          } else {
            current += `${line}\r\n`;
          }
          continue;
        }
        if (authStep > 0) {
          authStep = 0;
          socket.write('235 2.7.0 Authentication successful\r\n');
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250-AUTH PLAIN\r\n250 SIZE 10485760\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          if (line.length > 'AUTH PLAIN'.length + 1) {
            socket.write('235 2.7.0 Authentication successful\r\n');
          } else {
            authStep = 1;
            socket.write('334 \r\n');
          }
        } else if (upper.startsWith('AUTH LOGIN')) {
          authStep = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper.startsWith('DATA')) {
          dataMode = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper.startsWith('QUIT')) {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else if (upper.startsWith('RSET') || upper.startsWith('NOOP')) {
          socket.write('250 OK\r\n');
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
    socket.on('error', () => undefined);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      resolve({
        port,
        messages,
        close: () =>
          new Promise<void>((done) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

test('server integration: headers, CORS, validation, outbox worker, P2P auth, MCP HITL', { timeout: 60000 }, async () => {
  const server = await startServer({
    OMNIMAIL_TEST_ALLOW_LOCAL_MAIL: '1',
    OMNIMAIL_OUTBOX_TICK_MS: '120',
    OMNIMAIL_RATE_LIMIT: '500',
  });
  const smtp = await startFakeSmtp();
  try {
    // Security headers + CORS preflight
    const status = await fetch(`${server.base}/api/ai/status`);
    assert.equal(status.status, 200);
    assert.match(status.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.equal(status.headers.get('x-content-type-options'), 'nosniff');
    const preflight = await fetch(`${server.base}/api/mail/outbox`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost');
    const evilPreflight = await fetch(`${server.base}/api/mail/outbox`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(evilPreflight.status, 204);
    assert.equal(evilPreflight.headers.get('access-control-allow-origin'), null);

    // SSRF/private host rejection on mail + SMTP routes
    const blockedSync = await fetch(`${server.base}/api/mail/imap/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: '127.0.0.1', port: 993, username: 'u', password: 'p' }),
    });
    assert.equal(blockedSync.status, 400);
    const blockedSmtp = await fetch(`${server.base}/api/mail/smtp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: '10.0.0.1',
        port: 465,
        username: 'u',
        password: 'p',
        to: ['rcpt@example.test'],
        subject: 'x',
      }),
    });
    assert.equal(blockedSmtp.status, 400);

    // Outbox: queue immediate message, worker delivers over SMTP, payload encrypted on disk
    const accepted = await fetch(`${server.base}/api/mail/outbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connection: {
          host: '127.0.0.1',
          port: smtp.port,
          secure: false,
          username: 'sender@example.test',
          password: 'outbox-super-secret-password',
        },
        message: {
          from: 'sender@example.test',
          to: ['rcpt@example.test'],
          subject: 'Integration Outbox Test',
          text: 'secret body that must stay encrypted at rest',
          attachments: [
            {
              filename: 'probe.txt',
              contentType: 'text/plain',
              contentBase64: Buffer.from('attachment-payload').toString('base64'),
            },
          ],
        },
      }),
    });
    const acceptedJson = await readJson(accepted);
    assert.equal(accepted.status, 200);
    assert.equal(acceptedJson.ok, true);
    const queuedItem = acceptedJson.item as { id: string; status: string };
    assert.equal(queuedItem.status, 'pending');

    let sentDoc: Record<string, unknown> | null = null;
    for (let i = 0; i < 80; i++) {
      const listRes = await fetch(`${server.base}/api/mail/outbox`);
      const listJson = await readJson(listRes);
      const items = (listJson.items as Array<Record<string, unknown>>) || [];
      const found = items.find((item) => item.id === queuedItem.id);
      if (found && found.status === 'sent') {
        sentDoc = found;
        break;
      }
      if (found && found.status === 'failed') {
        throw new Error(`Outbox send failed: ${String(found.lastError || 'unknown')}`);
      }
      await delay(100);
    }
    assert.ok(sentDoc, 'outbox worker should deliver the queued message');
    assert.equal(smtp.messages.length, 1);
    assert.match(smtp.messages[0], /probe\.txt/);
    assert.match(smtp.messages[0], /Integration Outbox Test/);
    const disk = await fs.readFile(path.join(server.dataDir, 'outbox.json'), 'utf8');
    assert.equal(disk.includes('outbox-super-secret-password'), false);
    assert.equal(disk.includes('secret body that must stay encrypted at rest'), false);

    // Scheduled item cancel via API
    const future = Date.now() + 60 * 60 * 1000;
    const scheduledRes = await fetch(`${server.base}/api/mail/outbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connection: {
          host: '127.0.0.1',
          port: smtp.port,
          secure: false,
          username: 'sender@example.test',
          password: 'pw',
        },
        message: { to: ['rcpt@example.test'], subject: 'Future send', text: 'x' },
        sendAt: future,
      }),
    });
    const scheduledJson = await readJson(scheduledRes);
    assert.equal(scheduledRes.status, 200);
    const scheduledId = (scheduledJson.item as { id: string }).id;
    const cancelRes = await fetch(`${server.base}/api/mail/outbox/${encodeURIComponent(scheduledId)}`, {
      method: 'DELETE',
    });
    assert.equal(cancelRes.status, 200);
    const cancelAgain = await fetch(`${server.base}/api/mail/outbox/${encodeURIComponent(scheduledId)}`, {
      method: 'DELETE',
    });
    assert.equal(cancelAgain.status, 404);

    // Release scheduled item immediately (send-now route) and verify delivery
    const future2 = Date.now() + 60 * 60 * 1000;
    const sendNowCreate = await fetch(`${server.base}/api/mail/outbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connection: {
          host: '127.0.0.1',
          port: smtp.port,
          secure: false,
          username: 'sender@example.test',
          password: 'pw',
        },
        message: { to: ['rcpt@example.test'], subject: 'Send now test', text: 'now' },
        sendAt: future2,
      }),
    });
    const sendNowJson = await readJson(sendNowCreate);
    assert.equal(sendNowCreate.status, 200);
    const sendNowId = (sendNowJson.item as { id: string }).id;
    const sendNowRes = await fetch(`${server.base}/api/mail/outbox/${encodeURIComponent(sendNowId)}/send-now`, {
      method: 'POST',
    });
    assert.equal(sendNowRes.status, 200);
    let sendNowSent = false;
    for (let i = 0; i < 40; i++) {
      const list = await readJson(await fetch(`${server.base}/api/mail/outbox`));
      const item = ((list.items as Array<Record<string, unknown>>) || []).find((entry) => entry.id === sendNowId);
      if (item && item.status === 'sent') {
        sendNowSent = true;
        break;
      }
      await delay(50);
    }
    assert.equal(sendNowSent, true);
    assert.equal(smtp.messages.length, 2);

    // DAV endpoints reject private hosts and invalid payloads
    const davBlocked = await fetch(`${server.base}/api/dav/discover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://127.0.0.1/dav/', username: 'u', password: 'p' }),
    });
    assert.equal(davBlocked.status, 400);
    const calBlocked = await fetch(`${server.base}/api/caldav/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ collectionUrl: 'https://192.168.1.10/cal/', action: 'delete', uid: 'ev1' }),
    });
    assert.equal(calBlocked.status, 400);
    const calNoAction = await fetch(`${server.base}/api/caldav/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ collectionUrl: 'https://calendar.example.com/cal/', action: 'bogus' }),
    });
    assert.equal(calNoAction.status, 400);
    const cardInvalidEmail = await fetch(`${server.base}/api/carddav/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        collectionUrl: 'https://contacts.example.com/ab/',
        action: 'upsert',
        contact: { fullName: 'Test', email: 'bad\r\nemail' },
      }),
    });
    assert.equal(cardInvalidEmail.status, 400);

    // P2P signed room token enforcement
    const roomRes = await fetch(`${server.base}/api/p2p/signal/create`, { method: 'POST' });
    const roomJson = await readJson(roomRes);
    assert.equal(roomRes.status, 200);
    const roomCode = String(roomJson.code || '');
    const roomToken = String(roomJson.token || '');
    assert.ok(roomCode.length === 6);
    assert.ok(roomToken.length >= 20);
    const unauthorizedPost = await fetch(`${server.base}/api/p2p/signal/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: roomCode, senderRole: 'host', type: 'offer', payload: {} }),
    });
    assert.equal(unauthorizedPost.status, 401);
    const authorizedPost = await fetch(`${server.base}/api/p2p/signal/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: roomCode, token: roomToken, senderRole: 'host', type: 'offer', payload: { sdp: 'x' } }),
    });
    assert.equal(authorizedPost.status, 200);
    const unauthorizedPoll = await fetch(
      `${server.base}/api/p2p/signal/poll?code=${roomCode}&role=guest&since=0`
    );
    assert.equal(unauthorizedPoll.status, 401);
    const pollRes = await fetch(
      `${server.base}/api/p2p/signal/poll?code=${roomCode}&role=guest&since=0&token=${encodeURIComponent(roomToken)}`
    );
    const pollJson = await readJson(pollRes);
    assert.equal(pollRes.status, 200);
    assert.equal(((pollJson.messages as Array<unknown>) || []).length, 1);

    // MCP HITL drafts + per-session context
    const draftRes = await fetch(`${server.base}/api/mcp/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'session-a',
        emails: [
          {
            id: 'm1',
            threadId: 't1',
            subject: 'Quarterly invoice',
            from: { name: 'Alice', email: 'alice@example.test' },
            date: new Date().toISOString(),
            bodyPlain: 'Please pay the invoice by Friday',
          },
        ],
        tool: 'omnimail_create_draft',
        args: { to: 'bob@example.test', subject: 'Re: invoice', body: 'Will do' },
      }),
    });
    const draftJson = await readJson(draftRes);
    assert.equal(draftRes.status, 200);
    const draftResult = draftJson.result as Record<string, unknown>;
    assert.equal(draftResult.requires_human_approval, true);
    const draftId = String((draftResult.draft_preview as { id?: string })?.id || '');
    assert.ok(draftId.startsWith('mcp_draft_'));
    const draftsRes = await fetch(`${server.base}/api/mcp/drafts`);
    const draftsJson = await readJson(draftsRes);
    const drafts = (draftsJson.drafts as Array<Record<string, unknown>>) || [];
    assert.equal(drafts.some((d) => d.id === draftId && d.status === 'pending_approval'), true);
    const approveRes = await fetch(`${server.base}/api/mcp/drafts/${encodeURIComponent(draftId)}/approve`, {
      method: 'POST',
    });
    const approveJson = await readJson(approveRes);
    assert.equal(approveRes.status, 200);
    assert.equal((approveJson.draft as { status?: string }).status, 'approved');
    const approveAgain = await fetch(`${server.base}/api/mcp/drafts/${encodeURIComponent(draftId)}/approve`, {
      method: 'POST',
    });
    assert.equal(approveAgain.status, 409);

    const searchA = await fetch(`${server.base}/api/mcp/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'session-a', tool: 'omnimail_search_emails', args: { query: 'invoice' } }),
    });
    const searchAJson = await readJson(searchA);
    assert.equal(((searchAJson.result as { total_matches?: number })?.total_matches || 0) >= 1, true);
    const searchB = await fetch(`${server.base}/api/mcp/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'session-b', tool: 'omnimail_search_emails', args: { query: 'invoice' } }),
    });
    const searchBJson = await readJson(searchB);
    assert.equal((searchBJson.result as { total_matches?: number })?.total_matches, 0);
  } finally {
    await smtp.close();
    await server.stop();
  }
});

test('server integration: API token auth, query token and per-IP rate limit', { timeout: 45000 }, async () => {
  const tokenServer = await startServer({ OMNIMAIL_API_TOKEN: 'it-secret-token', OMNIMAIL_RATE_LIMIT: '500' });
  try {
    const noToken = await fetch(`${tokenServer.base}/api/mail/outbox`);
    assert.equal(noToken.status, 401);
    const bearer = await fetch(`${tokenServer.base}/api/mail/outbox`, {
      headers: { Authorization: 'Bearer it-secret-token' },
    });
    assert.equal(bearer.status, 200);
    const queryToken = await fetch(`${tokenServer.base}/api/mail/outbox?token=it-secret-token`);
    assert.equal(queryToken.status, 200);
  } finally {
    await tokenServer.stop();
  }

  const rateServer = await startServer({ OMNIMAIL_RATE_LIMIT: '3', OMNIMAIL_API_TOKEN: '' });
  try {
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${rateServer.base}/api/mail/outbox`);
      assert.equal(res.status, 200);
    }
    const limited = await fetch(`${rateServer.base}/api/mail/outbox`);
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) >= 1);
  } finally {
    await rateServer.stop();
  }
});
