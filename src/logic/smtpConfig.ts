/**
 * SMTP transport option resolution shared by the server and the UI.
 * Auto-detects implicit TLS on port 465 and STARTTLS on submission ports
 * (587/2525/25) while honouring an explicit user override.
 */

export interface SmtpTransportOptions {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
}

const STARTTLS_PORTS = new Set([25, 587, 2525]);

export function resolveSmtpTransportOptions(
  rawHost: string,
  rawPort?: unknown,
  explicitSecure?: unknown
): SmtpTransportOptions {
  const host = String(rawHost || '').trim();
  const parsedPort = Number(rawPort);
  const port = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 465;
  const secure =
    typeof explicitSecure === 'boolean' ? explicitSecure : port === 465;
  const requireTLS = !secure && (STARTTLS_PORTS.has(port) || port === 465);
  return { host, port, secure, requireTLS };
}
