import PDFDocument from 'pdfkit';
import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import PptxGenJS from 'pptxgenjs';

export interface ExportSection {
  heading?: string;
  meta?: string;
  body: string;
}

type MdBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'code'; lang: string; code: string }
  | { kind: 'quote'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'hr' }
  | { kind: 'paragraph'; text: string };

/** Strip artifact wrapper tags from chat replies so exports contain clean readable prose. */
export function cleanExportMarkdown(raw: string): string {
  return raw
    .replace(/<cortex-artifact\b[^>]*title="([^"]*)"[^>]*>[\s\S]*?<\/cortex-artifact>/gi, (_, title) => `\n> **Artifact:** ${title || 'Untitled'}\n`)
    .replace(/<cortex-artifact\b[^>]*>[\s\S]*?<\/cortex-artifact>/gi, '\n> **Artifact attached**\n')
    .trim();
}

export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .trim();
}

/** Strip invalid XML 1.0 control bytes and repair any unpaired UTF-16 surrogates. */
function xmlSafe(text: string): string {
  const clean = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  let out = '';
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = clean.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += clean[i] + clean[i + 1];
        i++;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // skip unpaired low surrogate
    } else {
      out += clean[i];
    }
  }
  return out;
}

/** Code-point safe truncation so multi-byte emojis are never split mid-surrogate. */
function sliceCodePoints(text: string, maxChars: number): string {
  return Array.from(xmlSafe(text)).slice(0, maxChars).join('');
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export function parseMarkdownBlocks(input: string): MdBlock[] {
  const lines = input.replace(/\r/g, '').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = /^```([^\s`]*)/.exec(trimmed);
    if (fence) {
      const lang = fence[1] || 'text';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ kind: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i++;
      continue;
    }

    // Headings (#, ##, ###)
    const head = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (head) {
      const level = Math.min(3, Math.max(1, head[1].length)) as 1 | 2 | 3;
      blocks.push({ kind: 'heading', level, text: head[2].trim() });
      i++;
      continue;
    }

    // GFM table
    if (trimmed.includes('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim())) {
      const headers = splitTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableCells(lines[i]));
        i++;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ kind: 'quote', text: qLines.join(' ') });
      continue;
    }

    // Lists
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      blocks.push({ kind: 'list', ordered: false, items });
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i++;
      }
      blocks.push({ kind: 'list', ordered: true, items });
      continue;
    }

    // Paragraph
    const pLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        /^```/.test(next) ||
        /^#{1,6}\s+/.test(next) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next) ||
        next.startsWith('>') ||
        /^[-*+]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next)
      ) {
        break;
      }
      pLines.push(next);
      i++;
    }
    blocks.push({ kind: 'paragraph', text: pLines.join(' ') });
  }

  return blocks;
}

// ---------- PDF export ----------

function pdfSafe(text: string): string {
  return text
    .replace(/→|➜|➔/g, '->')
    .replace(/←/g, '<-')
    .replace(/↔/g, '<->')
    .replace(/✓|✔/g, '[ok]')
    .replace(/✗|✘/g, '[x]')
    .replace(/—|–/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/±/g, '+/-')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≈/g, '~=')
    .replace(/≠/g, '!=')
    .replace(/√/g, 'sqrt')
    .replace(/∞/g, 'inf')
    .replace(/∑|Σ/g, 'sum')
    .replace(/∏/g, 'prod')
    .replace(/α/g, 'alpha')
    .replace(/β/g, 'beta')
    .replace(/γ/g, 'gamma')
    .replace(/θ|Θ/g, 'theta')
    .replace(/λ/g, 'lambda')
    .replace(/σ/g, 'sigma')
    .replace(/π/g, 'pi')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

function ensurePdfSpace(doc: PDFDocument, needed: number) {
  const bottom = doc.page.height - doc.page.margins.bottom - 18;
  if (doc.y + needed > bottom) {
    doc.addPage();
  }
}

export async function markdownToPdfBuffer(opts: {
  title: string;
  subtitle?: string;
  sections: ExportSection[];
}): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 52, bottom: 52, left: 50, right: 50 },
      bufferPages: true,
      info: { Title: opts.title, Creator: 'CORTEX 5+' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Document banner
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#6d4aff').text('CORTEX 5+ EXPORT');
    doc.moveDown(0.25);
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#141413').text(pdfSafe(opts.title), { width: contentWidth });
    if (opts.subtitle) {
      doc.moveDown(0.2);
      doc.font('Helvetica').fontSize(10).fillColor('#6b6a65').text(pdfSafe(opts.subtitle), { width: contentWidth });
    }
    doc.moveDown(0.5);
    doc.strokeColor('#e2dfd8').lineWidth(1).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
    doc.moveDown(0.8);

    for (const sec of opts.sections) {
      if (sec.heading) {
        ensurePdfSpace(doc, 38);
        doc.font('Helvetica-Bold').fontSize(12.5).fillColor('#5638d9').text(pdfSafe(sec.heading), { width: contentWidth });
        if (sec.meta) {
          doc.font('Helvetica').fontSize(8.5).fillColor('#7c7a74').text(pdfSafe(sec.meta), { width: contentWidth });
        }
        doc.moveDown(0.35);
      }

      const blocks = parseMarkdownBlocks(cleanExportMarkdown(sec.body));
      for (const b of blocks) {
        if (b.kind === 'hr') {
          ensurePdfSpace(doc, 16);
          doc.moveDown(0.3);
          doc.strokeColor('#e6e3dc').lineWidth(0.75).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
          doc.moveDown(0.5);
          continue;
        }
        if (b.kind === 'heading') {
          const size = b.level === 1 ? 15 : b.level === 2 ? 13 : 11.5;
          ensurePdfSpace(doc, size + 18);
          doc.moveDown(0.25);
          doc.font('Helvetica-Bold').fontSize(size).fillColor('#141413').text(pdfSafe(stripInlineMarkdown(b.text)), { width: contentWidth });
          doc.moveDown(0.25);
          continue;
        }
        if (b.kind === 'paragraph') {
          const text = pdfSafe(stripInlineMarkdown(b.text));
          const h = doc.font('Helvetica').fontSize(10.5).heightOfString(text, { width: contentWidth });
          ensurePdfSpace(doc, Math.min(h, 120));
          doc.font('Helvetica').fontSize(10.5).fillColor('#242320').text(text, { width: contentWidth, lineGap: 2 });
          doc.moveDown(0.45);
          continue;
        }
        if (b.kind === 'quote') {
          const text = pdfSafe(stripInlineMarkdown(b.text));
          const h = doc.font('Helvetica-Oblique').fontSize(10).heightOfString(text, { width: contentWidth - 14 });
          ensurePdfSpace(doc, h + 10);
          const topY = doc.y;
          doc.font('Helvetica-Oblique').fontSize(10).fillColor('#4f4d47').text(text, doc.page.margins.left + 12, topY, { width: contentWidth - 14, lineGap: 2 });
          doc.strokeColor('#7c5cf5').lineWidth(2).moveTo(doc.page.margins.left + 4, topY).lineTo(doc.page.margins.left + 4, doc.y - 2).stroke();
          doc.x = doc.page.margins.left;
          doc.moveDown(0.45);
          continue;
        }
        if (b.kind === 'list') {
          for (const [idx, item] of b.items.entries()) {
            const prefix = b.ordered ? `${idx + 1}. ` : '• ';
            const text = pdfSafe(`${prefix}${stripInlineMarkdown(item)}`);
            const h = doc.font('Helvetica').fontSize(10.5).heightOfString(text, { width: contentWidth - 12 });
            ensurePdfSpace(doc, h + 6);
            doc.font('Helvetica').fontSize(10.5).fillColor('#242320').text(text, doc.page.margins.left + 10, doc.y, { width: contentWidth - 12, lineGap: 2 });
            doc.x = doc.page.margins.left;
            doc.moveDown(0.18);
          }
          doc.moveDown(0.35);
          continue;
        }
        if (b.kind === 'code') {
          const lines = pdfSafe(b.code.slice(0, 4500));
          const textHeight = doc.font('Courier').fontSize(8.8).heightOfString(lines, { width: contentWidth - 18 });
          const boxHeight = Math.min(textHeight + 16, doc.page.height - doc.page.margins.top - doc.page.margins.bottom - 20);
          ensurePdfSpace(doc, boxHeight + 10);
          const boxY = doc.y;
          doc.roundedRect(doc.page.margins.left, boxY, contentWidth, boxHeight, 4).fill('#f4f2ec');
          doc.font('Courier').fontSize(8.8).fillColor('#252420').text(lines, doc.page.margins.left + 9, boxY + 8, { width: contentWidth - 18 });
          doc.x = doc.page.margins.left;
          doc.y = Math.max(doc.y + 8, boxY + boxHeight + 6);
          continue;
        }
        if (b.kind === 'table') {
          const colCount = Math.min(8, Math.max(1, b.headers.length));
          const colW = Math.max(48, contentWidth / colCount);
          ensurePdfSpace(doc, 46);
          const renderRow = (cells: string[], header: boolean) => {
            const sanitized = Array.from({ length: colCount }, (_, idx) => pdfSafe(stripInlineMarkdown(cells[idx] ?? '')));
            doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
            const cellTextW = Math.max(24, colW - 8);
            const maxH = Math.max(18, ...sanitized.map((c) => doc.heightOfString(c || ' ', { width: cellTextW }) + 8));
            ensurePdfSpace(doc, maxH + 4);
            const y = doc.y;
            if (header) {
              doc.rect(doc.page.margins.left, y, contentWidth, maxH).fill('#ece9f8');
            }
            for (let c = 0; c < colCount; c++) {
              doc.fillColor(header ? '#2b1d70' : '#242320').text(sanitized[c] || ' ', doc.page.margins.left + c * colW + 4, y + 4, { width: cellTextW });
            }
            doc.strokeColor('#dcd8cf').lineWidth(0.5).moveTo(doc.page.margins.left, y + maxH).lineTo(doc.page.margins.left + contentWidth, y + maxH).stroke();
            doc.x = doc.page.margins.left;
            doc.y = y + maxH + 2;
          };
          renderRow(b.headers, true);
          for (const row of b.rows.slice(0, 80)) renderRow(row, false);
          doc.moveDown(0.5);
        }
      }
      doc.moveDown(0.55);
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(8).fillColor('#8a877f').text(
        `Page ${i + 1} of ${range.count} · CORTEX 5+`,
        doc.page.margins.left,
        doc.page.height - 34,
        { width: contentWidth, align: 'right' },
      );
    }

    doc.end();
  });
}

// ---------- DOCX export ----------

function parseInlineRuns(text: string): TextRun[] {
  const safe = xmlSafe(text);
  const tokens = safe.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).filter(Boolean);
  if (tokens.length === 0) return [new TextRun('')];
  return tokens.map((tok) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return new TextRun({ text: xmlSafe(tok.slice(2, -2)), bold: true });
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return new TextRun({ text: xmlSafe(tok.slice(1, -1)), font: 'Courier New', size: 20 });
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return new TextRun({ text: xmlSafe(tok.slice(1, -1)), italics: true });
    }
    return new TextRun({ text: xmlSafe(stripInlineMarkdown(tok)) });
  });
}

export async function markdownToDocxBuffer(opts: {
  title: string;
  subtitle?: string;
  sections: ExportSection[];
}): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      text: xmlSafe(opts.title),
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
    }),
  ];

  if (opts.subtitle) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: xmlSafe(opts.subtitle), color: '666666', size: 20 })],
        spacing: { after: 240 },
      }),
    );
  }

  for (const sec of opts.sections) {
    if (sec.heading) {
      children.push(
        new Paragraph({
          text: sec.heading,
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 220, after: 80 },
        }),
      );
      if (sec.meta) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: sec.meta, color: '777777', size: 18 })],
            spacing: { after: 100 },
          }),
        );
      }
    }

    const blocks = parseMarkdownBlocks(cleanExportMarkdown(sec.body));
    for (const b of blocks) {
      if (b.kind === 'hr') {
        children.push(
          new Paragraph({
            border: { bottom: { color: 'DDDDDD', size: 6, style: BorderStyle.SINGLE } },
            spacing: { before: 120, after: 120 },
          }),
        );
        continue;
      }
      if (b.kind === 'heading') {
        const heading = b.level === 1 ? HeadingLevel.HEADING_1 : b.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
        children.push(
          new Paragraph({
            text: xmlSafe(stripInlineMarkdown(b.text)),
            heading,
            spacing: { before: 200, after: 80 },
          }),
        );
        continue;
      }
      if (b.kind === 'paragraph') {
        children.push(
          new Paragraph({
            children: parseInlineRuns(b.text),
            spacing: { after: 120 },
          }),
        );
        continue;
      }
      if (b.kind === 'quote') {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: stripInlineMarkdown(b.text), italics: true, color: '444444' })],
            indent: { left: 360 },
            border: { left: { color: '7C5CF5', size: 12, style: BorderStyle.SINGLE } },
            spacing: { after: 120 },
          }),
        );
        continue;
      }
      if (b.kind === 'list') {
        for (const [idx, item] of b.items.entries()) {
          if (b.ordered) {
            children.push(
              new Paragraph({
                children: [new TextRun({ text: `${idx + 1}. `, bold: true }), ...parseInlineRuns(item)],
                indent: { left: 360 },
                spacing: { after: 60 },
              }),
            );
          } else {
            children.push(
              new Paragraph({
                children: parseInlineRuns(item),
                bullet: { level: 0 },
                spacing: { after: 60 },
              }),
            );
          }
        }
        continue;
      }
      if (b.kind === 'code') {
        for (const line of sliceCodePoints(b.code, 6000).split('\n')) {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: xmlSafe(line) || ' ', font: 'Courier New', size: 18 })],
              shading: { type: ShadingType.CLEAR, fill: 'F3F1EC', color: 'auto' },
              indent: { left: 180, right: 180 },
              spacing: { after: 20 },
            }),
          );
        }
        continue;
      }
      if (b.kind === 'table') {
        const colCount = Math.max(1, b.headers.length);
        const makeRow = (cells: string[], header: boolean) =>
          new TableRow({
            children: Array.from({ length: colCount }, (_, idx) =>
              new TableCell({
                shading: header ? { type: ShadingType.CLEAR, fill: 'EAE6FA', color: 'auto' } : undefined,
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: xmlSafe(stripInlineMarkdown(cells[idx] ?? '')), bold: header, size: 20 })],
                  }),
                ],
              }),
            ),
          });
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [makeRow(b.headers, true), ...b.rows.slice(0, 80).map((r) => makeRow(r, false))],
          }),
        );
      }
    }
  }

  const document = new Document({ sections: [{ children }] });
  return Packer.toBuffer(document);
}

// ---------- PPTX export ----------

export async function markdownToPptxBuffer(opts: {
  title: string;
  subtitle?: string;
  body: string;
}): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'CORTEX 5+';
  pptx.title = xmlSafe(opts.title);

  // Title slide
  const cover = pptx.addSlide();
  cover.background = { color: '17161B' };
  cover.addShape(pptx.ShapeType.rect, { x: 0.7, y: 1.5, w: 0.12, h: 3.1, fill: { color: '7C5CF5' } });
  cover.addText('CORTEX 5+', { x: 1.0, y: 1.45, w: 10, h: 0.4, fontSize: 12, bold: true, color: 'A892FF' });
  cover.addText(sliceCodePoints(opts.title, 140), { x: 1.0, y: 2.0, w: 11.2, h: 1.8, fontSize: 34, bold: true, color: 'FFFFFF', valign: 'top' });
  if (opts.subtitle) {
    cover.addText(sliceCodePoints(opts.subtitle, 200), { x: 1.0, y: 4.0, w: 11.2, h: 0.7, fontSize: 15, color: 'C4C0B8' });
  }

  const blocks = parseMarkdownBlocks(cleanExportMarkdown(opts.body));
  interface SlideSpec {
    title: string;
    bullets: string[];
    code?: string;
    table?: { headers: string[]; rows: string[][] };
  }
  const slides: SlideSpec[] = [];
  let current: SlideSpec = { title: opts.title, bullets: [] };

  const pushCurrent = () => {
    if (current.bullets.length > 0 || current.code || current.table) {
      slides.push(current);
    }
  };

  for (const b of blocks) {
    if (b.kind === 'hr') {
      pushCurrent();
      current = { title: opts.title, bullets: [] };
      continue;
    }
    if (b.kind === 'heading') {
      pushCurrent();
      current = { title: stripInlineMarkdown(b.text), bullets: [] };
      continue;
    }
    if (b.kind === 'paragraph' || b.kind === 'quote') {
      const txt = stripInlineMarkdown(b.text);
      if (txt) current.bullets.push(txt);
    } else if (b.kind === 'list') {
      for (const item of b.items) {
        const txt = stripInlineMarkdown(item);
        if (txt) current.bullets.push(txt);
      }
    } else if (b.kind === 'code') {
      if (current.code) {
        pushCurrent();
        current = { title: `${current.title} (code)`, bullets: [] };
      }
      current.code = b.code.slice(0, 1400);
    } else if (b.kind === 'table') {
      if (current.table) {
        pushCurrent();
        current = { title: `${current.title} (data)`, bullets: [] };
      }
      current.table = { headers: b.headers, rows: b.rows.slice(0, 10) };
    }

    if (current.bullets.length >= 7) {
      const title = current.title;
      pushCurrent();
      current = { title: `${title} (cont.)`, bullets: [] };
    }
  }
  pushCurrent();

  for (const spec of slides) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FAF9F5' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.1, fill: { color: '7C5CF5' } });
    slide.addText(spec.title, { x: 0.7, y: 0.4, w: 11.9, h: 0.7, fontSize: 24, bold: true, color: '17161B' });

    let topY = 1.3;
    if (spec.bullets.length > 0) {
      const bulletRuns = spec.bullets.map((line) => ({
        text: sliceCodePoints(line, 220),
        options: { bullet: true, breakLine: true },
      }));
      const h = spec.table || spec.code ? 2.4 : 5.2;
      slide.addText(bulletRuns, { x: 0.75, y: topY, w: 11.8, h, fontSize: 15, color: '2C2B26', valign: 'top', paraSpaceAfter: 8 });
      topY += h + 0.2;
    }

    if (spec.table) {
      const rows = [
        spec.table.headers.slice(0, 8).map((h) => ({ text: sliceCodePoints(stripInlineMarkdown(h), 120) || ' ', options: { bold: true, fill: { color: 'EAE6FA' }, color: '2B1D70' } })),
        ...spec.table.rows.map((r) =>
          spec.table!.headers.slice(0, 8).map((_, idx) => ({ text: sliceCodePoints(stripInlineMarkdown(r[idx] ?? ''), 240) || ' ', options: { color: '242320' } })),
        ),
      ];
      slide.addTable(rows, { x: 0.7, y: topY, w: 11.9, fontSize: 12, border: { pt: 0.75, color: 'D9D5CC' } });
    } else if (spec.code) {
      slide.addText(sliceCodePoints(spec.code, 1400), {
        x: 0.7,
        y: topY,
        w: 11.9,
        h: Math.max(2.0, 6.7 - topY),
        fontFace: 'Courier New',
        fontSize: 11,
        color: '222222',
        fill: { color: 'EFECE4' },
        valign: 'top',
        margin: 10,
      });
    }

    slide.addText('CORTEX 5+', { x: 0.7, y: 7.05, w: 4, h: 0.3, fontSize: 9, color: '88857D' });
  }

  const out = await pptx.write({ outputType: 'nodebuffer' });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as Uint8Array);
}
