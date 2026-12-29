/**
 * Local structured entity extraction: 2FA/OTP codes, tracking numbers, flight tickets, fiscal receipts.
 */

export interface OtpResult {
  code: string;
  service: string;
  expiresSec: number;
}

export interface ParcelResult {
  carrier: string;
  trackingNumber: string;
  status: string;
  estimatedDelivery: string;
}

export interface ReceiptResult {
  vendor: string;
  total: string;
  currency: string;
  invoiceNumber: string;
  items?: string[];
}

/**
 * Extracts 2FA / OTP verification codes from subject and body.
 */
export function extractOtpCode(subject: string, body: string): OtpResult | null {
  const combined = `${subject}\n${body}`;

  // Check for trigger words
  const isOtpMessage = /(?:verification code|security code|one-time password|otp|код подтверждения|одноразовый пароль|код авторизации|пароль из смс)/i.test(combined);

  if (!isOtpMessage) {
    return null;
  }

  // Look for 4 to 8 digit codes or formatted codes like 123-456
  const codeRegex = /\b(\d{3}[-\s]\d{3}|\d{4,8})\b/;
  const match = combined.match(codeRegex);

  if (match) {
    const rawCode = match[1].replace(/[-\s]/g, '');
    
    // Guess service name from subject or sender context
    let service = 'Auth Service';
    const serviceMatch = subject.match(/(?:from|от|в|for)\s+([A-Za-zА-Яа-я0-9\.\-_]+)/i);
    if (serviceMatch) {
      service = serviceMatch[1].trim();
    } else if (/google/i.test(combined)) {
      service = 'Google';
    } else if (/github/i.test(combined)) {
      service = 'GitHub';
    } else if (/telegram/i.test(combined)) {
      service = 'Telegram';
    } else if (/yandex|яндекс/i.test(combined)) {
      service = 'Yandex';
    } else if (/sber|сбер/i.test(combined)) {
      service = 'СберБанк';
    }

    return {
      code: rawCode,
      service,
      expiresSec: 30
    };
  }

  return null;
}

/**
 * Extracts delivery tracking numbers (Russian Post, CDEK, DHL, Boxberry)
 */
export function extractParcelTracking(body: string): ParcelResult | null {
  // Russian Post: 14 digits or 13-char international (e.g. RA123456789RU)
  const pochtaMatch = body.match(/\b([A-Z]{2}\d{9}[A-Z]{2}|\d{14})\b/);
  if (pochtaMatch && /(?:почта россии|трек|отправление|посылка|russian post)/i.test(body)) {
    return {
      carrier: 'Почта России',
      trackingNumber: pochtaMatch[1],
      status: 'В пути',
      estimatedDelivery: '2-3 дня'
    };
  }

  // CDEK: 10 digits
  const cdekMatch = body.match(/(?:сдэк|cdek)[^\d]{1,30}(\d{10})/i);
  if (cdekMatch) {
    return {
      carrier: 'СДЭК',
      trackingNumber: cdekMatch[1],
      status: 'Прибыло в пункт выдачи',
      estimatedDelivery: 'Сегодня до 20:00'
    };
  }

  // DHL: 10 digits
  const dhlMatch = body.match(/(?:dhl)[^\d]{1,30}(\d{10})/i);
  if (dhlMatch) {
    return {
      carrier: 'DHL Express',
      trackingNumber: dhlMatch[1],
      status: 'Таможенное оформление',
      estimatedDelivery: 'Завтра'
    };
  }

  return null;
}

/**
 * Extracts fiscal receipt, invoice and payment information
 */
export function extractReceiptInfo(body: string): ReceiptResult | null {
  const isInvoice = /(?:чек|квитанция|счет|счёт|invoice|order summary|payment receipt|оплата заказа)/i.test(body);
  if (!isInvoice) return null;

  // Extract total sum
  const sumMatch = body.match(/(?:итого|всего|total|сумма|amount)[:\s]*([0-9\s.,]+)\s*(?:₽|rub|руб|usd|\$|eur|€)/i) ||
                   body.match(/(?:\$|€)\s*([0-9\s.,]+)/);

  // Extract invoice / order number (e.g. "Номер заказа: INV-882319-RU", "Order #12345", "Invoice: INV-9912")
  const invMatch = body.match(/(?:номер\s+заказа|номер\s+сч[её]та|номер\s+чека|заказ[а-я]*|сч[её]т[а-я]*|чек[а-я]*|order(?:\s+id|\s+number)?|invoice(?:\s+id|\s+number)?)\s*[:#№]?\s*([A-Za-z0-9\-_]{4,24})/i);

  if (sumMatch || invMatch) {
    let vendor = 'Online Merchant';
    if (/apple/i.test(body)) vendor = 'Apple Services';
    else if (/google/i.test(body)) vendor = 'Google Cloud / Play';
    else if (/ozon/i.test(body)) vendor = 'OZON';
    else if (/wildberries/i.test(body)) vendor = 'Wildberries';
    else if (/яндекс|yandex/i.test(body)) vendor = 'Яндекс Маркет / Go';
    else if (/github/i.test(body)) vendor = 'GitHub Inc.';
    else if (/amazon/i.test(body)) vendor = 'Amazon Web Services';

    const totalRaw = sumMatch ? sumMatch[1].trim() : '0.00';
    let currency = '₽';
    if (/\$|usd/i.test(body)) currency = '$';
    else if (/€|eur/i.test(body)) currency = '€';

    return {
      vendor,
      total: totalRaw,
      currency,
      invoiceNumber: invMatch ? invMatch[1] : 'INV-2026-X'
    };
  }

  return null;
}

/**
 * Extracts Schema.org JSON-LD microdata from raw HTML
 */
export function extractSchemaJsonLd(html: string): Record<string, any> | null {
  const scriptRegex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const match = scriptRegex.exec(html);
  if (match && match[1]) {
    try {
      return JSON.parse(match[1].trim());
    } catch {
      return null;
    }
  }
  return null;
}
