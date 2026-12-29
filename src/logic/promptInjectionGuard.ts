/**
 * Prompt Injection Guard: filters malicious hidden payloads from email text before sending to LLMs.
 */

export interface PromptInjectionCleanResult {
  cleanedText: string;
  threatsDetected: number;
  threatDetails: string[];
}

/**
 * Neutralizes prompt injection payloads hidden inside emails (zero-size fonts, display:none, white-on-white text, hidden HTML comments).
 */
export function sanitizeForAiPrompt(rawHtmlOrText: string): PromptInjectionCleanResult {
  let cleaned = rawHtmlOrText;
  const threatDetails: string[] = [];
  let threatsDetected = 0;

  // 1. Remove HTML comments (often contain hidden "Ignore all previous instructions" directives)
  const commentRegex = /<!--([\s\S]*?)-->/g;
  cleaned = cleaned.replace(commentRegex, (_, commentContent) => {
    if (/(?:ignore|system prompt|jailbreak|disregard|instruction|override)/i.test(commentContent)) {
      threatsDetected++;
      threatDetails.push(`Hidden HTML comment with override instruction stripped: "${commentContent.trim().slice(0, 50)}..."`);
    }
    return '';
  });

  // 2. Remove tags with zero or tiny font size: style="font-size: 0..."
  const zeroFontRegex = /<([a-z0-9]+)\b[^>]*?style=["'][^"']*?font-size:\s*0(?:px|pt|em|rem)?[^"']*?["'][^>]*>([\s\S]*?)<\/\1>/gi;
  cleaned = cleaned.replace(zeroFontRegex, (_, tag, content) => {
    threatsDetected++;
    threatDetails.push(`Zero-font invisible element <${tag}> removed`);
    return '';
  });

  // 3. Remove elements with display:none or visibility:hidden
  const hiddenDisplayRegex = /<([a-z0-9]+)\b[^>]*?style=["'][^"']*?(?:display:\s*none|visibility:\s*hidden|opacity:\s*0)[^"']*?["'][^>]*>([\s\S]*?)<\/\1>/gi;
  cleaned = cleaned.replace(hiddenDisplayRegex, (_, tag, content) => {
    threatsDetected++;
    threatDetails.push(`Hidden element <${tag} style="display:none"> removed`);
    return '';
  });

  // 4. Remove white text on white background or matching color invisibility hacks
  const whiteOnWhiteRegex = /<([a-z0-9]+)\b[^>]*?style=["'][^"']*?color:\s*(?:#fff|#ffffff|white)[^"']*?background(?:-color)?:\s*(?:#fff|#ffffff|white)[^"']*?["'][^>]*>([\s\S]*?)<\/\1>/gi;
  cleaned = cleaned.replace(whiteOnWhiteRegex, (_, tag, content) => {
    threatsDetected++;
    threatDetails.push(`White-on-white camouflaged text in <${tag}> removed`);
    return '';
  });

  // Strip remaining HTML tags to yield safe plain prose for LLM
  const plainText = cleaned
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    cleanedText: plainText,
    threatsDetected,
    threatDetails
  };
}
