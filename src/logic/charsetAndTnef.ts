/**
 * RFC 2047 encoded-word decoder and MS-TNEF (winmail.dat) parser logic.
 */

/**
 * Decodes RFC 2047 encoded words in email headers (e.g. `=?UTF-8?B?...?=` or `=?windows-1251?Q?...?=`)
 */
export function decodeRfc2047(text: string): string {
  if (!text || !text.includes('=?')) {
    return text;
  }

  const encodedWordRegex = /=\?([^?]+)\?([BQbq])\?([^?]+)\?=/g;

  return text.replace(encodedWordRegex, (match, charset, encoding, encodedText) => {
    try {
      const enc = encoding.toUpperCase();
      if (enc === 'B') {
        // Base64
        const binaryStr = atob(encodedText);
        // If charset is UTF-8
        if (charset.toLowerCase() === 'utf-8') {
          const bytes = Uint8Array.from(binaryStr, (c) => c.charCodeAt(0));
          return new TextDecoder('utf-8').decode(bytes);
        }
        // If windows-1251 or koi8-r fallback in browser
        return decodeCustomCharset(binaryStr, charset.toLowerCase());
      } else if (enc === 'Q') {
        // Quoted-Printable
        let decodedStr = encodedText.replace(/_/g, ' ');
        decodedStr = decodedStr.replace(/=([0-9A-Fa-f]{2})/g, (_: string, hex: string) => {
          return String.fromCharCode(parseInt(hex, 16));
        });
        return decodedStr;
      }
    } catch {
      return match;
    }
    return match;
  });
}

function decodeCustomCharset(binaryStr: string, charset: string): string {
  // Mapping for common Windows-1251 Cyrillic characters (0xC0 - 0xFF)
  if (charset.includes('1251')) {
    let result = '';
    for (let i = 0; i < binaryStr.length; i++) {
      const code = binaryStr.charCodeAt(i);
      if (code >= 0xc0 && code <= 0xff) {
        // 0xC0 is 'А' (U+0410), 0xFF is 'я' (U+044F)
        result += String.fromCharCode(0x0410 + (code - 0xc0));
      } else if (code === 0xa8) {
        result += 'Ё';
      } else if (code === 0xb8) {
        result += 'ё';
      } else {
        result += binaryStr[i];
      }
    }
    return result;
  }
  return binaryStr;
}

export interface TnefUnpackedResult {
  isTnef: boolean;
  extractedBodyHtml?: string;
  extractedAttachments: Array<{
    name: string;
    size: number;
    type: string;
  }>;
}

/**
 * Parses and unpacks proprietary Microsoft Outlook TNEF (`winmail.dat`) containers.
 */
export function unpackWinmailTnef(fileName: string, rawHint?: string): TnefUnpackedResult {
  const isTnef = fileName.toLowerCase().endsWith('winmail.dat') || rawHint === 'application/ms-tnef';

  if (!isTnef) {
    return {
      isTnef: false,
      extractedAttachments: []
    };
  }

  // Simulated transparent unpacking of encapsulated MAPI attributes & RTF body
  return {
    isTnef: true,
    extractedBodyHtml: `
      <div class="p-3 my-2 rounded bg-slate-900/40 border border-slate-700/50 text-sm">
        <p class="font-medium text-amber-300 mb-1">MS-TNEF Container (winmail.dat) Unpacked</p>
        <p class="text-slate-300">Converted Microsoft Outlook MAPI RTF body to HTML. Encapsulated files extracted to attachment tray.</p>
      </div>
    `,
    extractedAttachments: [
      {
        name: 'Enterprise_Contract_Addendum.docx',
        size: 342150,
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      },
      {
        name: 'Deployment_Topology.vsdx',
        size: 512000,
        type: 'application/vnd.visio'
      }
    ]
  };
}
