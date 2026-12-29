/**
 * Pre-Send Guardrails: prevents embarrassing mistakes and security leaks before sending.
 */

const ATTACHMENT_KEYWORDS_EN = [
  'attached',
  'attachment',
  'attaching',
  'enclosed',
  'enclosing',
  'find the file',
  'see attached'
];

const ATTACHMENT_KEYWORDS_RU = [
  'во вложении',
  'прикрепил',
  'прикрепила',
  'прикрепляю',
  'прилагаю',
  'прикрепленном',
  'прикреплен',
  'во вложенном файле',
  'высылаю файл',
  'прикрепив'
];

/**
 * Checks if the email body mentions attachments while no files are attached.
 */
export function checkForgottenAttachments(body: string, attachmentCount: number): {
  hasForgottenAttachment: boolean;
  triggerPhrase?: string;
} {
  if (attachmentCount > 0) {
    return { hasForgottenAttachment: false };
  }

  const lower = body.toLowerCase();

  for (const keyword of [...ATTACHMENT_KEYWORDS_EN, ...ATTACHMENT_KEYWORDS_RU]) {
    if (lower.includes(keyword)) {
      return {
        hasForgottenAttachment: true,
        triggerPhrase: keyword
      };
    }
  }

  return { hasForgottenAttachment: false };
}

/**
 * Checks if the email body contains leaked credentials, tokens, or private keys.
 */
export function checkSecretLeaks(body: string): {
  hasSecretLeak: boolean;
  leakType?: string;
  matchedSnippet?: string;
} {
  // Check for PEM Private Keys
  if (/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/.test(body)) {
    return {
      hasSecretLeak: true,
      leakType: 'Cryptographic Private Key (PEM format)',
      matchedSnippet: '-----BEGIN PRIVATE KEY-----'
    };
  }

  // AWS Access Key ID
  const awsMatch = body.match(/\b(AKIA[0-9A-Z]{16})\b/);
  if (awsMatch) {
    return {
      hasSecretLeak: true,
      leakType: 'Amazon Web Services (AWS) Access Key ID',
      matchedSnippet: awsMatch[1]
    };
  }

  // GitHub Personal Access Token (classic or fine-grained)
  const ghMatch = body.match(/\b(gh[pousr]_[A-Za-z0-9_]{36,255})\b/);
  if (ghMatch) {
    return {
      hasSecretLeak: true,
      leakType: 'GitHub Personal Access Token',
      matchedSnippet: ghMatch[1]
    };
  }

  // Stripe Live Secret Key
  const stripeMatch = body.match(/\b(sk_live_[0-9a-zA-Z]{24,32})\b/);
  if (stripeMatch) {
    return {
      hasSecretLeak: true,
      leakType: 'Stripe Live Secret Key',
      matchedSnippet: stripeMatch[1]
    };
  }

  // Password / Secret in clear text (e.g. "password: secret123" or "пароль: 123456")
  const pwdMatch = body.match(/\b(?:password|passwd|пароль|secret_key)\s*[:=]\s*["']?([^\s"']{6,})["']?/i);
  if (pwdMatch) {
    return {
      hasSecretLeak: true,
      leakType: 'Plaintext Password or Secret Assignment',
      matchedSnippet: pwdMatch[0]
    };
  }

  return { hasSecretLeak: false };
}

/**
 * Warns if sending an email from an internal enterprise domain to external domains.
 */
export function checkExternalDomainWarning(
  fromEmail: string,
  toEmails: string[],
  internalDomains: string[] = ['corp.internal', 'company.com', 'omnicore.net']
): { hasExternalRecipients: boolean; externalList: string[] } {
  const fromDomain = fromEmail.split('@')[1]?.toLowerCase().trim();
  if (!fromDomain || !internalDomains.includes(fromDomain)) {
    return { hasExternalRecipients: false, externalList: [] };
  }

  const externalList: string[] = [];

  for (const recipient of toEmails) {
    const domain = recipient.split('@')[1]?.toLowerCase().trim();
    if (domain && !internalDomains.includes(domain)) {
      externalList.push(recipient);
    }
  }

  return {
    hasExternalRecipients: externalList.length > 0,
    externalList
  };
}
