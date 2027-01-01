/**
 * Extracts embedded `data:image/...;base64,...` images from HTML `<img>` tags into
 * content-id inline attachments (for multipart/related MIME parts).
 *
 * DOM-free so it runs both in the browser (Vite client) and in Node tests/helpers:
 * base64 uses Buffer when present and falls back to atob/btoa, hashing uses Web Crypto.
 */

export interface InlineImage {
  cid: string;
  filename: string;
  contentType: string;
  contentBase64: string;
}

export interface InlineExtractionResult {
  html: string;
  images: InlineImage[];
}

const DEFAULT_MAX_IMAGES = 20;
const DEFAULT_MAX_BYTES_PER_IMAGE = 10 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES: Record<string, { extension: string; contentType: string }> = {
  'image/png': { extension: 'png', contentType: 'image/png' },
  'image/jpeg': { extension: 'jpg', contentType: 'image/jpeg' },
  'image/jpg': { extension: 'jpg', contentType: 'image/jpeg' },
  'image/gif': { extension: 'gif', contentType: 'image/gif' },
  'image/webp': { extension: 'webp', contentType: 'image/webp' },
};

const DATA_URL_RE = /^data:(image\/(?:png|jpeg|jpg|gif|webp));base64,([\s\S]*)$/i;
const BASE64_CHARS_RE = /^[A-Za-z0-9+/]+={0,2}$/;

interface Replacement {
  start: number;
  end: number;
  value: string;
}

interface SourceAttribute {
  valueStart: number;
  valueEnd: number;
  value: string;
}

function resolveLimit(value: number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.floor(value);
  return fallback;
}

function formatByteLimit(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const megabytes = bytes / (1024 * 1024);
    return `${Number(megabytes.toFixed(1))} MB`;
  }
  if (bytes >= 1024) {
    const kilobytes = bytes / 1024;
    return `${Number(kilobytes.toFixed(1))} KB`;
  }
  return `${bytes} bytes`;
}

function normalizeBase64(payload: string): string | null {
  const compact = payload.replace(/\s+/g, '');
  if (!compact) return null;
  if (compact.length % 4 !== 0) return null;
  if (!BASE64_CHARS_RE.test(compact)) return null;
  return compact;
}

function decodeBase64(compact: string): Uint8Array<ArrayBuffer> | null {
  try {
    if (typeof Buffer !== 'undefined') {
      const buffer = Buffer.from(compact, 'base64');
      const bytes = new Uint8Array(buffer.length);
      bytes.set(buffer);
      return bytes;
    }
    if (typeof atob === 'function') {
      const binary = atob(compact);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }
  } catch {
    return null;
  }
  return null;
}

function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  if (typeof btoa !== 'function') {
    throw new Error('No base64 encoder available in this environment.');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.length);
    for (let i = offset; i < end; i++) binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function computeCid(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable: cannot hash inline image.');
  }
  const digest = await subtle.digest('SHA-256', bytes);
  let hashHex = '';
  for (const byte of new Uint8Array(digest)) {
    hashHex += byte.toString(16).padStart(2, '0');
  }
  return `${hashHex.slice(0, 16)}@omnimail.local`;
}

function isHtmlWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isAsciiLetter(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function readTagName(html: string, start: number): { name: string; end: number } | null {
  if (start >= html.length || !isAsciiLetter(html[start])) return null;
  let end = start + 1;
  while (end < html.length) {
    const ch = html[end];
    const code = ch.charCodeAt(0);
    const isNameChar =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      ch === ':' ||
      ch === '-';
    if (!isNameChar) break;
    end++;
  }
  return { name: html.slice(start, end).toLowerCase(), end };
}

/** Finds the closing `>` of a tag starting at `<` while ignoring quoted attribute values. */
function findTagEnd(html: string, start: number): number {
  let quote = '';
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function findClosingTagStart(lowerHtml: string, tagName: string, from: number): number {
  const needle = `</${tagName}`;
  let pos = lowerHtml.indexOf(needle, from);
  while (pos !== -1) {
    const after = lowerHtml[pos + needle.length];
    if (after === undefined || after === '>' || after === '/' || isHtmlWhitespace(after)) return pos;
    pos = lowerHtml.indexOf(needle, pos + needle.length);
  }
  return -1;
}

function findSrcAttribute(html: string, tagStart: number, tagEnd: number): SourceAttribute | null {
  let i = tagStart + 1;
  // Skip the tag name (`img`).
  while (i < tagEnd && !isHtmlWhitespace(html[i]) && html[i] !== '/') i++;

  while (i < tagEnd) {
    while (i < tagEnd && (isHtmlWhitespace(html[i]) || html[i] === '/')) i++;
    if (i >= tagEnd) break;

    const nameStart = i;
    while (i < tagEnd && !isHtmlWhitespace(html[i]) && html[i] !== '=' && html[i] !== '/' && html[i] !== '>') i++;
    if (i === nameStart) {
      i++;
      continue;
    }
    const name = html.slice(nameStart, i).toLowerCase();

    while (i < tagEnd && isHtmlWhitespace(html[i])) i++;
    if (i >= tagEnd || html[i] !== '=') continue;
    i++;
    while (i < tagEnd && isHtmlWhitespace(html[i])) i++;
    if (i >= tagEnd) break;

    let valueStart: number;
    let valueEnd: number;
    const quote = html[i];
    if (quote === '"' || quote === "'") {
      valueStart = i + 1;
      const close = html.indexOf(quote, valueStart);
      if (close === -1 || close > tagEnd) break;
      valueEnd = close;
      i = close + 1;
    } else {
      valueStart = i;
      while (i < tagEnd && !isHtmlWhitespace(html[i]) && html[i] !== '>') i++;
      valueEnd = i;
    }

    if (name === 'src') {
      return { valueStart, valueEnd, value: html.slice(valueStart, valueEnd) };
    }
  }
  return null;
}

/**
 * Replaces `<img src="data:image/...;base64,...">` sources with `cid:` references and returns
 * the decoded images once each (deduplicated by content hash). Invalid, empty or disallowed
 * data is left untouched; exceeding the count or byte guards throws an Error.
 */
export async function extractInlineImages(
  html: string,
  options?: { maxImages?: number; maxBytesPerImage?: number }
): Promise<InlineExtractionResult> {
  if (typeof html !== 'string' || html.length === 0) {
    return { html: typeof html === 'string' ? html : '', images: [] };
  }

  const maxImages = resolveLimit(options?.maxImages, DEFAULT_MAX_IMAGES);
  const maxBytesPerImage = resolveLimit(options?.maxBytesPerImage, DEFAULT_MAX_BYTES_PER_IMAGE);
  const lowerHtml = html.toLowerCase();
  const images: InlineImage[] = [];
  const imagesByCid = new Map<string, InlineImage>();
  const replacements: Replacement[] = [];

  let cursor = 0;
  while (cursor < html.length) {
    const tagStart = html.indexOf('<', cursor);
    if (tagStart === -1) break;

    if (html.startsWith('<!--', tagStart)) {
      const commentEnd = html.indexOf('-->', tagStart + 4);
      if (commentEnd === -1) break;
      cursor = commentEnd + 3;
      continue;
    }

    const marker = html[tagStart + 1];
    if (marker === '!' || marker === '?') {
      const end = findTagEnd(html, tagStart);
      if (end === -1) break;
      cursor = end + 1;
      continue;
    }
    if (marker === '/') {
      const end = findTagEnd(html, tagStart);
      if (end === -1) break;
      cursor = end + 1;
      continue;
    }

    const tag = readTagName(html, tagStart + 1);
    if (!tag) {
      cursor = tagStart + 1;
      continue;
    }

    const tagEnd = findTagEnd(html, tagStart);
    if (tagEnd === -1) break;

    if (tag.name === 'img') {
      const src = findSrcAttribute(html, tagStart, tagEnd);
      if (src) {
        const dataUrl = src.value.trim();
        const match = DATA_URL_RE.exec(dataUrl);
        const meta = match ? ALLOWED_IMAGE_TYPES[match[1].toLowerCase()] : undefined;
        if (match && meta) {
          const compact = normalizeBase64(match[2]);
          if (compact) {
            const bytes = decodeBase64(compact);
            if (bytes) {
              if (bytes.length > maxBytesPerImage) {
                throw new Error(`Inline image exceeds ${formatByteLimit(maxBytesPerImage)} limit.`);
              }
              const cid = await computeCid(bytes);
              let image = imagesByCid.get(cid);
              if (!image) {
                if (images.length >= maxImages) {
                  throw new Error(`Too many inline images (max ${maxImages}).`);
                }
                image = {
                  cid,
                  filename: `inline-${images.length + 1}.${meta.extension}`,
                  contentType: meta.contentType,
                  contentBase64: encodeBase64(bytes),
                };
                imagesByCid.set(cid, image);
                images.push(image);
              }
              replacements.push({ start: src.valueStart, end: src.valueEnd, value: `cid:${image.cid}` });
            }
          }
        }
      }
      cursor = tagEnd + 1;
    } else if (
      tag.name === 'script' ||
      tag.name === 'style' ||
      tag.name === 'textarea' ||
      tag.name === 'title'
    ) {
      const closingStart = findClosingTagStart(lowerHtml, tag.name, tagEnd + 1);
      if (closingStart === -1) break;
      const closingEnd = findTagEnd(html, closingStart);
      cursor = closingEnd === -1 ? html.length : closingEnd + 1;
    } else {
      cursor = tagEnd + 1;
    }
  }

  if (replacements.length === 0) {
    return { html, images };
  }

  let result = '';
  let lastIndex = 0;
  for (const replacement of replacements) {
    result += html.slice(lastIndex, replacement.start) + replacement.value;
    lastIndex = replacement.end;
  }
  result += html.slice(lastIndex);

  return { html: result, images };
}
