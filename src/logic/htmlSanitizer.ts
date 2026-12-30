/**
 * Zero-Trust HTML Email Sanitizer & Anti-Tracking Shield
 * Inspired by cure53/DOMPurify and M66B/FairEmail.
 * Neutralizes XSS payloads, blocks 1x1 tracking pixels and remote images by default,
 * and flags suspicious external links for explicit user confirmation.
 */

import DOMPurify from 'dompurify';
import { detectAndNeutralizeTrackingPixels, detectHomoglyphSpoof, stripTrackingParams } from './antiTracking';

export interface SanitizeHtmlOptions {
  allowRemoteImages?: boolean;
}

export interface SanitizeHtmlResult {
  sanitizedHtml: string;
  pixelsBlocked: number;
  remoteImagesBlocked: number;
  scriptsStripped: number;
  externalLinks: Array<{ href: string; cleanHref: string; host: string; isSuspicious: boolean }>;
}

const ALLOWED_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div',
  'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's',
  'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
];

const ALLOWED_ATTR = [
  'alt', 'align', 'bgcolor', 'border', 'cellpadding', 'cellspacing', 'class',
  'colspan', 'data-blocked-src', 'data-omnimail-link', 'dir', 'height', 'href',
  'rel', 'rowspan', 'src', 'style', 'target', 'title', 'width',
];

const DANGEROUS_URI_RE = /^(?:javascript|vbscript|data:text\/html|data:application)/i;

export function isSafeLinkHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  if (DANGEROUS_URI_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function isSafeImageSrc(rawSrc: string): boolean {
  const trimmed = rawSrc.trim();
  if (!trimmed) return false;
  if (DANGEROUS_URI_RE.test(trimmed)) return false;
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(trimmed)) return true;
  if (/^cid:/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Node-safe & browser-compatible strict pre-pass when DOMPurify lacks a global window (e.g. SSR/Node unit tests).
 */
function stripUnsafeMarkupFallback(html: string): { html: string; strippedCount: number } {
  let strippedCount = 0;
  let out = html;

  const blockTags = /<\s*(script|iframe|object|embed|form|meta|link|base|style|svg)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi;
  out = out.replace(blockTags, () => {
    strippedCount++;
    return '';
  });

  const selfClosingDangerous = /<\s*(script|iframe|object|embed|meta|link|base|input|button|textarea|select)\b[^>]*\/?>/gi;
  out = out.replace(selfClosingDangerous, () => {
    strippedCount++;
    return '';
  });

  // Remove inline event handlers (onmouseover=, onerror=, onload=, etc.)
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, () => {
    strippedCount++;
    return '';
  });

  // Neutralize javascript: / vbscript: URIs inside href or src
  out = out.replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[^"']*\2/gi, (_m, attr, q) => {
    strippedCount++;
    return `${attr}=${q}#blocked${q}`;
  });

  return { html: out, strippedCount };
}

export function sanitizeEmailHtml(rawHtml: string, options: SanitizeHtmlOptions = {}): SanitizeHtmlResult {
  const allowRemoteImages = Boolean(options.allowRemoteImages);
  const input = String(rawHtml || '');

  // 1. Neutralize 1x1 tracking pixels first
  const pixelPass = detectAndNeutralizeTrackingPixels(input);
  let working = pixelPass.sanitizedHtml;

  // 2. Pre-strip dangerous blocks & count threats
  const fallbackPass = stripUnsafeMarkupFallback(working);
  working = fallbackPass.html;
  let scriptsStripped = fallbackPass.strippedCount;

  // 3. Apply DOMPurify when DOM window is present in browser/runtime
  if (typeof window !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
    const purified = DOMPurify.sanitize(working, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'svg', 'math', 'style'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'formaction'],
    });
    working = String(purified);
  }

  // 4. Block remote http(s) images unless explicitly allowed for this message (FairEmail zero-trust)
  let remoteImagesBlocked = 0;
  working = working.replace(/<img\b([^>]*)>/gi, (full, attrs: string) => {
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const src = srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? '').trim() : '';
    if (!src || !isSafeImageSrc(src)) {
      scriptsStripped++;
      return '<!-- [OmniMail Shield: Unsafe Image Removed] -->';
    }
    const isRemote = /^https?:\/\//i.test(src);
    if (isRemote && !allowRemoteImages) {
      remoteImagesBlocked++;
      const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const altText = altMatch ? (altMatch[1] ?? altMatch[2] ?? 'Remote image') : 'Remote image blocked';
      const escapedAlt = altText.replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const escapedSrc = src.replace(/"/g, '&quot;');
      return `<span data-blocked-src="${escapedSrc}" class="inline-flex items-center gap-1 px-2 py-0.5 my-0.5 rounded bg-slate-800/80 border border-slate-700 text-[11px] font-mono text-amber-300">[Blocked Image: ${escapedAlt}]</span>`;
    }
    return full;
  });

  // 5. Audit & clean external links, strip UTM trackers
  const externalLinks: SanitizeHtmlResult['externalLinks'] = [];
  working = working.replace(/<a\b([^>]*)>/gi, (full, attrs: string) => {
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? '').trim() : '';
    if (!rawHref) return full;

    if (!isSafeLinkHref(rawHref)) {
      scriptsStripped++;
      return '<a href="#blocked-unsafe-uri" rel="noopener noreferrer">';
    }

    if (/^https?:\/\//i.test(rawHref)) {
      const { cleanUrl } = stripTrackingParams(rawHref);
      let host = '';
      let isSuspicious = false;
      try {
        const parsed = new URL(cleanUrl);
        host = parsed.hostname;
        const spoof = detectHomoglyphSpoof(host);
        isSuspicious = spoof.isSpoof || host.startsWith('xn--') || /\d+\.\d+\.\d+\.\d+/.test(host);
      } catch {
        isSuspicious = true;
      }
      externalLinks.push({ href: rawHref, cleanHref: cleanUrl, host, isSuspicious });

      const updatedAttrs = attrs.replace(
        /\bhref\s*=\s*(?:"[^"]*"|'[^']*')/i,
        `href="${cleanUrl.replace(/"/g, '&quot;')}"`
      );
      const hasTarget = /\btarget\s*=/i.test(updatedAttrs);
      const hasRel = /\brel\s*=/i.test(updatedAttrs);
      const extras = `${hasTarget ? '' : ' target="_blank"'}${hasRel ? '' : ' rel="noopener noreferrer"'}`;
      return `<a${updatedAttrs}${extras} data-omnimail-link="external">`;
    }

    return full;
  });

  return {
    sanitizedHtml: working,
    pixelsBlocked: pixelPass.pixelsBlocked,
    remoteImagesBlocked,
    scriptsStripped,
    externalLinks,
  };
}
