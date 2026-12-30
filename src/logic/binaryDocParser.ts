/**
 * Real binary document text extraction engine for browser & Node.
 * Uses Mozilla PDF.js (`pdfjs-dist`), Mammoth (`mammoth`), ExcelJS (`exceljs`),
 * and the real MS-TNEF (`winmail.dat`) binary parser.
 */

import { decodeBytesWithCharset, unpackWinmailTnef } from './charsetAndTnef';

export interface ExtractedBinaryDocument {
  text: string;
  format: 'pdf' | 'docx' | 'xlsx' | 'tnef' | 'text';
  pageCount?: number;
  sheetCount?: number;
  embeddedAttachments?: Array<{ name: string; size: number; type: string }>;
  warnings: string[];
}

function getFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function isPlainTextLike(fileName: string, mimeType: string): boolean {
  const ext = getFileExtension(fileName);
  const textExts = new Set([
    'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'html', 'htm',
    'eml', 'ics', 'vcf', 'log', 'yaml', 'yml', 'ini', 'sql', 'js', 'ts', 'tsx', 'py', 'rs', 'go',
  ]);
  return textExts.has(ext) || mimeType.startsWith('text/') || mimeType.includes('json') || mimeType.includes('xml');
}

async function extractPdfText(buffer: ArrayBuffer): Promise<{ text: string; pageCount: number }> {
  const pdfjs = await import('pdfjs-dist');
  // Use locally bundled worker served from /assets/pdf.worker.min.mjs (zero CDN dependency)
  if (typeof window !== 'undefined' && pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = '/assets/pdf.worker.min.mjs';
  }
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];
  const maxPages = Math.min(pdf.numPages, 60);
  for (let i = 1; i <= maxPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = item.str;
      } else {
        currentLine += (currentLine && !currentLine.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
      }
      if (y !== null) lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    if (lines.length > 0) {
      pages.push(`--- Page ${i} ---\n${lines.join('\n')}`);
    }
  }
  return { text: pages.join('\n\n').trim(), pageCount: pdf.numPages };
}

async function extractDocxText(buffer: ArrayBuffer): Promise<{ text: string; warnings: string[] }> {
  const mammothMod = await import('mammoth');
  const mammoth = ('extractRawText' in mammothMod ? mammothMod : (mammothMod as unknown as { default: typeof mammothMod }).default) || mammothMod;
  const isNode = typeof window === 'undefined' && typeof Buffer !== 'undefined';
  const result = isNode
    ? await mammoth.extractRawText({ buffer: Buffer.from(buffer) })
    : await mammoth.extractRawText({ arrayBuffer: buffer });
  return {
    text: String(result.value || '').trim(),
    warnings: Array.isArray(result.messages) ? result.messages.map((m) => String(m.message || '')) : [],
  };
}

async function extractXlsxText(buffer: ArrayBuffer): Promise<{ text: string; sheetCount: number }> {
  const excelMod = await import('exceljs');
  const ExcelJS = (excelMod as unknown as { default?: typeof excelMod }).default || excelMod;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheetBlocks: string[] = [];

  workbook.eachSheet((worksheet) => {
    const rows: string[] = [];
    worksheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell) => {
        const val = cell.text ?? (cell.value !== null && cell.value !== undefined ? String(cell.value) : '');
        cells.push(val.trim());
      });
      const joined = cells.join(' | ').trim();
      if (joined && joined.replace(/[|\s]/g, '').length > 0) {
        rows.push(joined);
      }
    });
    if (rows.length > 0) {
      sheetBlocks.push(`=== Sheet: ${worksheet.name} ===\n${rows.slice(0, 500).join('\n')}`);
    }
  });

  return { text: sheetBlocks.join('\n\n').trim(), sheetCount: workbook.worksheets.length };
}

/**
 * Extracts real readable text and metadata from PDF, DOCX, XLSX, MS-TNEF (winmail.dat),
 * or UTF-8 / Windows-1251 text files.
 */
export async function extractDocumentTextFromBytes(
  fileName: string,
  mimeType: string,
  buffer: ArrayBuffer
): Promise<ExtractedBinaryDocument> {
  const ext = getFileExtension(fileName);
  const lowerMime = (mimeType || '').toLowerCase();
  const warnings: string[] = [];

  try {
    if (ext === 'pdf' || lowerMime === 'application/pdf') {
      const { text, pageCount } = await extractPdfText(buffer);
      if (!text) warnings.push('PDF contains no selectable text layer (it may be a scanned image).');
      return { text, format: 'pdf', pageCount, warnings };
    }

    if (
      ext === 'docx' ||
      lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const { text, warnings: w } = await extractDocxText(buffer);
      return { text, format: 'docx', warnings: w };
    }

    if (
      ext === 'xlsx' ||
      lowerMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ) {
      const { text, sheetCount } = await extractXlsxText(buffer);
      return { text, format: 'xlsx', sheetCount, warnings };
    }

    if (fileName.toLowerCase().endsWith('winmail.dat') || lowerMime.includes('ms-tnef')) {
      const unpacked = unpackWinmailTnef(fileName, new Uint8Array(buffer));
      if (unpacked.error) warnings.push(unpacked.error);
      const summaryLines: string[] = [];
      if (unpacked.subject) summaryLines.push(`Subject: ${unpacked.subject}`);
      if (unpacked.messageClass) summaryLines.push(`Message Class: ${unpacked.messageClass}`);
      if (unpacked.extractedBodyText) summaryLines.push('', unpacked.extractedBodyText);
      if (unpacked.extractedAttachments.length > 0) {
        summaryLines.push(
          '',
          `Extracted MS-TNEF Attachments (${unpacked.extractedAttachments.length}):`,
          ...unpacked.extractedAttachments.map((a) => `- ${a.name} (${a.size} bytes, ${a.type})`)
        );
      }
      return {
        text: summaryLines.join('\n').trim(),
        format: 'tnef',
        embeddedAttachments: unpacked.extractedAttachments.map(({ name, size, type }) => ({ name, size, type })),
        warnings,
      };
    }

    if (isPlainTextLike(fileName, lowerMime)) {
      const bytes = new Uint8Array(buffer);
      const utf8 = decodeBytesWithCharset(bytes, 'utf-8');
      // If replacement char appears frequently, retry with Windows-1251 for Russian legacy files
      const replacementCount = (utf8.match(/\uFFFD/g) || []).length;
      if (replacementCount > 2) {
        warnings.push('Decoded using windows-1251 fallback due to non-UTF-8 byte sequences.');
        return { text: decodeBytesWithCharset(bytes, 'windows-1251'), format: 'text', warnings };
      }
      return { text: utf8, format: 'text', warnings };
    }

    // Best-effort UTF-8 fallback for unknown file extensions
    const fallback = decodeBytesWithCharset(new Uint8Array(buffer), 'utf-8');
    warnings.push(`Unsupported binary format (.${ext || 'unknown'}); attempted plain text decode.`);
    return { text: fallback, format: 'text', warnings };
  } catch (err: unknown) {
    warnings.push(err instanceof Error ? err.message : 'Binary document extraction failed.');
    return { text: '', format: 'text', warnings };
  }
}

export async function computeSha256HexAsync(content: string | ArrayBuffer): Promise<string | null> {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) return null;
  try {
    const data = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
