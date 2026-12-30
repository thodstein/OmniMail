/**
 * Desktop & Web Push Notifications + RFC 6350 vCard (.vcf) Contact Sync Utilities
 */

import { Contact } from '../types/mail';

export async function requestWebNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  return Notification.requestPermission();
}

export async function dispatchDesktopNotification(title: string, body: string): Promise<boolean> {
  // Prefer native Electron IPC bridge when running as Windows/Desktop executable
  if (typeof window !== 'undefined' && window.omnimailUpdater?.showNotification) {
    try {
      await window.omnimailUpdater.showNotification(title, body);
      return true;
    } catch {
      // Fallback to browser Notification API
    }
  }

  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, {
        body,
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        tag: 'omnimail-alert',
      });
      return true;
    }
    new Notification(title, { body });
    return true;
  } catch {
    return false;
  }
}

export function exportContactsToVcf(contacts: Contact[]): string {
  const lines: string[] = [];
  for (const c of contacts) {
    lines.push('BEGIN:VCARD');
    lines.push('VERSION:3.0');
    lines.push(`FN:${c.name.replace(/\r?\n/g, ' ')}`);
    lines.push(`EMAIL;TYPE=INTERNET:${c.email.trim()}`);
    if (c.organization) {
      lines.push(`ORG:${c.organization.replace(/\r?\n/g, ' ')}`);
    }
    if (c.phone) {
      lines.push(`TEL;TYPE=CELL:${c.phone.trim()}`);
    }
    if (c.notes) {
      lines.push(`NOTE:${c.notes.replace(/\r?\n/g, ' ').slice(0, 400)}`);
    }
    if (c.vip) {
      lines.push('CATEGORIES:VIP');
    }
    lines.push('END:VCARD');
  }
  return lines.join('\r\n');
}

export function parseVcfToContacts(rawVcf: string): Contact[] {
  const blocks = rawVcf
    .replace(/\r\n/g, '\n')
    .split(/END:VCARD/i)
    .map((b) => b.trim())
    .filter((b) => /BEGIN:VCARD/i.test(b));

  const parsed: Contact[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].split('\n');
    let fn = '';
    let email = '';
    let org = '';
    let tel = '';
    let note = '';
    let vip = false;

    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).toUpperCase();
      const val = line.slice(idx + 1).trim();
      if (key === 'FN') fn = val;
      else if (key.startsWith('EMAIL') && !email) email = val;
      else if (key.startsWith('ORG')) org = val;
      else if (key.startsWith('TEL') && !tel) tel = val;
      else if (key.startsWith('NOTE')) note = val;
      else if (key.startsWith('CATEGORIES') && /vip/i.test(val)) vip = true;
    }

    if (!email) continue;
    parsed.push({
      id: `cnt_vcf_${Date.now()}_${i}`,
      name: fn || email.split('@')[0],
      email,
      vip,
      notes: note || 'Imported via vCard (.vcf)',
      firstSeen: new Date().toISOString().slice(0, 10),
      totalEmails: 0,
      organization: org || undefined,
      phone: tel || undefined,
    });
  }

  return parsed;
}
