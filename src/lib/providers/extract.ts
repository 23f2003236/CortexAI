import { readStoredFile } from '@/lib/storage';

/**
 * Document text extraction for chat attachments and project knowledge.
 * Supports: txt, md, csv, json, html, xml, source code, PDF, DOCX, XLSX/XLS.
 * Operates directly on in-memory Buffers so it works across local disk,
 * Vercel Blob, and database-backed storage backends.
 */

export const MAX_EXTRACT_CHARS = 400_000;

export interface ExtractResult {
  text: string;
  truncated: boolean;
}

function looksBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 4000));
  let suspicious = 0;
  for (const b of sample) {
    if (b === 0 || (b < 0x09 && b !== 0x00) || (b > 0x0d && b < 0x20 && b !== 0x1b)) suspicious++;
  }
  return suspicious / Math.max(1, sample.length) > 0.1;
}

export async function extractTextFromBuffer(buf: Buffer, fileName: string, mimeType: string): Promise<ExtractResult> {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';

  if (ext === 'pdf' || mimeType === 'application/pdf') {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      const out = await parser.getText();
      const text = (out.text ?? '').trim();
      if (!text) throw new Error('The PDF contains no extractable text (it may be a scan — try uploading page images instead)');
      return cap(text);
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  if (ext === 'docx' || mimeType.includes('wordprocessingml')) {
    const mammoth = await import('mammoth');
    const out = await mammoth.extractRawText({ buffer: buf });
    return cap(out.value ?? '');
  }

  if (['xlsx', 'xls', 'xlsm'].includes(ext) || mimeType.includes('spreadsheetml')) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(buf, { type: 'buffer' });
    const parts: string[] = [];
    for (const sheetName of wb.SheetNames) {
      const csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheetName], { blankrows: false });
      if (csv.trim()) parts.push(`# Sheet: ${sheetName}\n${csv}`);
    }
    return cap(parts.join('\n\n'));
  }

  if (looksBinary(buf)) {
    throw new Error(`Unsupported or binary file type: ${fileName}. Supported: txt, md, csv, json, html, code files, pdf, docx, xlsx.`);
  }
  return cap(buf.toString('utf8'));
}

export async function extractText(filePath: string, fileName: string, mimeType: string): Promise<ExtractResult> {
  const buf = await readStoredFile(filePath);
  return extractTextFromBuffer(buf, fileName, mimeType);
}

function cap(text: string): ExtractResult {
  const truncated = text.length > MAX_EXTRACT_CHARS;
  return { text: truncated ? text.slice(0, MAX_EXTRACT_CHARS) : text, truncated };
}

export function isImageMime(mime: string, fileName: string): boolean {
  if (mime.startsWith('image/')) {
    return ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(mime.toLowerCase());
  }
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  return ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);
}
