/**
 * Client-Side Google Workspace Gmail OAuth2 Integration
 * Uses Firebase Auth GoogleAuthProvider with strictly in-memory OAuth Access Token
 * (never stored in localStorage or sessionStorage; cleared on signOut and Panic Lock).
 */

import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  Auth,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { EmailFolder, EmailMessage } from '../types/mail';
import { parseEmlWithPostalMime } from '../logic/emlImporter';
import { buildGmailRawMessage } from '../logic/gmailMime';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.send',
];

export interface GmailProfile {
  emailAddress: string;
  displayName: string;
  photoUrl?: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

// Strictly in-memory OAuth access token (never written to disk/WebStorage)
let cachedGmailAccessToken: string | null = null;
let firebaseAppInstance: FirebaseApp | null = null;
let firebaseAuthInstance: Auth | null = null;

function ensureFirebaseAuth(): Auth {
  if (!firebaseAppInstance) {
    firebaseAppInstance = getApps().length ? getApp() : initializeApp(firebaseConfig);
  }
  if (!firebaseAuthInstance) {
    firebaseAuthInstance = getAuth(firebaseAppInstance);
  }
  return firebaseAuthInstance;
}

export function getGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function clearGmailMemoryToken(): void {
  cachedGmailAccessToken = null;
}

export function subscribeGmailAuthState(cb: (user: User | null) => void): () => void {
  try {
    const auth = ensureFirebaseAuth();
    return onAuthStateChanged(auth, (user) => {
      if (!user) {
        cachedGmailAccessToken = null;
      }
      cb(user);
    });
  } catch {
    cb(null);
    return () => {};
  }
}

export async function signInWithGmailOAuth(): Promise<{
  user: User;
  accessToken: string;
  profile: GmailProfile;
}> {
  const auth = ensureFirebaseAuth();
  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'consent select_account',
  });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;

  if (!accessToken) {
    throw new Error('Google Sign-In completed, but Gmail API access token was not granted.');
  }

  cachedGmailAccessToken = accessToken;

  const profile = await fetchGmailProfile(accessToken, result.user);
  return { user: result.user, accessToken, profile };
}

export async function signOutGmailOAuth(): Promise<void> {
  cachedGmailAccessToken = null;
  try {
    const auth = ensureFirebaseAuth();
    await signOut(auth);
  } catch {
    // Ignore if Firebase auth wasn't initialized yet
  }
}

export async function fetchGmailProfile(
  accessToken: string,
  user?: User | null
): Promise<GmailProfile> {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 401) {
    cachedGmailAccessToken = null;
    throw new Error('Gmail OAuth session expired (401). Please reconnect with Google.');
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gmail profile fetch failed (${res.status}): ${errText.slice(0, 140)}`);
  }

  const data = (await res.json()) as {
    emailAddress?: string;
    messagesTotal?: number;
    threadsTotal?: number;
  };

  return {
    emailAddress: data.emailAddress || user?.email || 'connected@gmail.com',
    displayName: user?.displayName || data.emailAddress?.split('@')[0] || 'Gmail Account',
    photoUrl: user?.photoURL || undefined,
    messagesTotal: data.messagesTotal,
    threadsTotal: data.threadsTotal,
  };
}

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function mapGmailLabelsToFolder(labelIds: string[]): EmailFolder {
  if (labelIds.includes('TRASH')) return 'trash';
  if (labelIds.includes('SPAM')) return 'spam';
  if (labelIds.includes('DRAFT')) return 'drafts';
  if (labelIds.includes('SENT') && !labelIds.includes('INBOX')) return 'sent';
  if (!labelIds.includes('INBOX')) return 'archive';
  return 'inbox';
}

export async function listAndFetchGmailMessages(
  accessToken: string,
  accountId: string,
  maxResults = 15,
  query = ''
): Promise<EmailMessage[]> {
  const params = new URLSearchParams({
    maxResults: String(Math.min(25, Math.max(1, maxResults))),
  });
  if (query.trim()) {
    params.set('q', query.trim());
  }

  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (listRes.status === 401) {
    cachedGmailAccessToken = null;
    throw new Error('Gmail token expired (401). Please click Sign in with Google again.');
  }
  if (!listRes.ok) {
    throw new Error(`Gmail list failed (${listRes.status}).`);
  }

  const listJson = (await listRes.json()) as {
    messages?: Array<{ id: string; threadId?: string }>;
  };
  const refs = listJson.messages || [];
  if (refs.length === 0) return [];

  const fetched = await Promise.all(
    refs.map(async (ref, idx) => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=raw`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!msgRes.ok) return null;
      const msgData = (await msgRes.json()) as {
        id: string;
        threadId?: string;
        labelIds?: string[];
        raw?: string;
      };
      if (!msgData.raw) return null;

      const rawBytes = base64UrlToUint8Array(msgData.raw);
      const parsed = await parseEmlWithPostalMime(rawBytes, accountId, idx);
      const labels = msgData.labelIds || [];
      parsed.id = `gmail_${msgData.id}`;
      parsed.threadId = msgData.threadId ? `gmail_th_${msgData.threadId}` : parsed.threadId;
      parsed.externalProvider = 'gmail';
      parsed.externalId = msgData.id;
      parsed.folder = mapGmailLabelsToFolder(labels);
      parsed.isRead = !labels.includes('UNREAD');
      parsed.isStarred = labels.includes('STARRED');
      return parsed;
    })
  );

  return fetched.filter((m): m is EmailMessage => Boolean(m));
}

export async function modifyGmailMessageLabels(
  accessToken: string,
  gmailMessageId: string,
  addLabelIds: string[],
  removeLabelIds: string[]
): Promise<void> {
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(gmailMessageId)}/modify`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ addLabelIds, removeLabelIds }),
    }
  );
  if (res.status === 401) {
    cachedGmailAccessToken = null;
    throw new Error('Gmail token expired (401). Please reconnect.');
  }
  if (!res.ok) {
    throw new Error(`Gmail label update failed (${res.status}).`);
  }
}

export async function trashGmailMessage(accessToken: string, gmailMessageId: string): Promise<void> {
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(gmailMessageId)}/trash`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (res.status === 401) {
    cachedGmailAccessToken = null;
    throw new Error('Gmail token expired (401). Please reconnect.');
  }
  if (!res.ok) {
    throw new Error(`Gmail trash action failed (${res.status}).`);
  }
}

export async function sendGmailMessage(
  accessToken: string,
  params: {
    fromEmail: string;
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    textBody: string;
    htmlBody?: string;
    isOpenPgpArmored?: boolean;
    attachments?: Array<{ filename: string; contentType?: string; contentBase64: string; cid?: string }>;
  }
): Promise<{ id: string }> {
  const raw = buildGmailRawMessage({
    fromEmail: params.fromEmail,
    to: params.to,
    cc: params.cc,
    bcc: params.bcc,
    subject: params.subject,
    textBody: params.textBody,
    ...(params.htmlBody && !params.isOpenPgpArmored ? { htmlBody: params.htmlBody } : {}),
    attachments: params.attachments,
  });
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (res.status === 401) {
    cachedGmailAccessToken = null;
    throw new Error('Gmail token expired (401). Please reconnect with Google.');
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gmail send failed (${res.status}): ${errText.slice(0, 140)}`);
  }

  return (await res.json()) as { id: string };
}
