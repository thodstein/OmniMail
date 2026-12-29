/**
 * Anti-Tracking and Phishing Radar pure logic
 */

const TRACKING_QUERY_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'yclid',
  'msclkid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'vero_id',
  'dclid'
];

/**
 * Strips tracking parameters from a URL string while preserving other legitimate parameters.
 */
export function stripTrackingParams(urlString: string): { cleanUrl: string; stripped: string[] } {
  try {
    const url = new URL(urlString);
    const stripped: string[] = [];

    for (const param of TRACKING_QUERY_PARAMS) {
      if (url.searchParams.has(param)) {
        stripped.push(param);
        url.searchParams.delete(param);
      }
    }

    return {
      cleanUrl: url.toString(),
      stripped
    };
  } catch {
    // If not a full URL (e.g. relative or anchor), return as is
    return { cleanUrl: urlString, stripped: [] };
  }
}

/**
 * Detects and neutralizes 1x1 tracking pixels (web beacons) in HTML email bodies.
 */
export function detectAndNeutralizeTrackingPixels(html: string): {
  sanitizedHtml: string;
  pixelsBlocked: number;
} {
  let count = 0;

  // Regular expression matching <img> tags with width="1" height="1" or 0, or inline style with 1px/0px
  const pixelRegex = /<img\b[^>]*?(?:width=["']?[01](?:px)?["']?[^>]*?height=["']?[01](?:px)?["']?|height=["']?[01](?:px)?["']?[^>]*?width=["']?[01](?:px)?["']?|style=["'][^"']*(?:width:\s*[01]px;?\s*height:\s*[01]px|display:\s*none)[^"']*)[^>]*?>/gi;

  const sanitized = html.replace(pixelRegex, (match) => {
    count++;
    return `<!-- [OmniMail Shield: 1x1 Tracking Beacon Neutralized] -->`;
  });

  return {
    sanitizedHtml: sanitized,
    pixelsBlocked: count
  };
}

/**
 * Checks if a domain mixes Cyrillic / Greek and Latin scripts (Homoglyph / Punycode spoofing attack)
 * e.g., "pаypal.com" where 'а' is Cyrillic U+0430.
 */
export function detectHomoglyphSpoof(domain: string): { isSpoof: boolean; details?: string } {
  const cleanDomain = domain.toLowerCase().trim();
  
  // Exclude punycode prefix if already encoded
  const testString = cleanDomain.startsWith('xn--') ? cleanDomain : cleanDomain;

  let hasLatin = false;
  let hasCyrillic = false;

  for (const char of testString) {
    const code = char.charCodeAt(0);
    // Basic Latin [a-z]
    if (code >= 97 && code <= 122) {
      hasLatin = true;
    }
    // Cyrillic range [U+0400 to U+04FF]
    if (code >= 0x0400 && code <= 0x04ff) {
      hasCyrillic = true;
    }
  }

  if (hasLatin && hasCyrillic) {
    return {
      isSpoof: true,
      details: `Mixed Latin and Cyrillic script detected in domain "${cleanDomain}". Possible Punycode spoofing attack!`
    };
  }

  return { isSpoof: false };
}

/**
 * Checks if From and Reply-To point to different domains, which is a common phishing indicator.
 */
export function checkFromReplyToMismatch(fromEmail: string, replyToEmail?: string): boolean {
  if (!replyToEmail) return false;
  
  const extractDomain = (email: string) => {
    const at = email.lastIndexOf('@');
    return at !== -1 ? email.slice(at + 1).toLowerCase().trim() : '';
  };

  const fromDomain = extractDomain(fromEmail);
  const replyToDomain = extractDomain(replyToEmail);

  if (!fromDomain || !replyToDomain) return false;

  return fromDomain !== replyToDomain;
}
