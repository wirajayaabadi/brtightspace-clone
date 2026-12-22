/**
 * Minimal PDF writer for text documents: A4 pages, the standard Helvetica fonts, headings,
 * paragraphs, label/value rows and simple tables. No dependency, no network, deterministic output
 * for the same input (no dates or random ids inside the file), so a stored document can be made
 * again and compared.
 *
 * Text is encoded as WinAnsi. Characters outside it are replaced by "?", so that nothing is
 * silently dropped. Streams are left uncompressed: documents are a few pages of text.
 */

// Advance widths per 1000 units, characters 32..126 (Adobe font metrics of Helvetica and Helvetica-Bold).
const REGULAR = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975,
  722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333,
  556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
// Characters above Latin-1 that WinAnsi places between 128 and 159: [unicode, byte, width regular, width bold].
const EXTRA: [number, number, number, number][] = [[0x2022, 0x95, 350, 350], [0x2013, 0x96, 556, 556], [0x2014, 0x97, 1000, 1000], [0x2018, 0x91, 222, 278], [0x2019, 0x92, 222, 278], [0x201c, 0x93, 333, 500], [0x201d, 0x94, 333, 500], [0x2026, 0x85, 1000, 1000], [0x20ac, 0x80, 556, 556]];
const EXTRA_BY_CODE = new Map(EXTRA.map((e) => [e[0], e]));
const NARROW_LATIN1: Record<number, number> = { 0xa0: 278, 0xb0: 400, 0xb2: 333, 0xb3: 333, 0xb7: 278, 0xd7: 584, 0xf7: 584 };

/** Byte of a character in WinAnsi, or the byte of "?" when it has none. */
function byteOf(code: number): number {
  if (code >= 32 && code <= 126) return code;
  if (code >= 0xa0 && code <= 0xff) return code;
  return EXTRA_BY_CODE.get(code)?.[1] ?? 63;
}
function widthOf(code: number, bold: boolean): number {
  if (code >= 32 && code <= 126) return (bold ? BOLD : REGULAR)[code - 32];
  const extra = EXTRA_BY_CODE.get(code);
  if (extra) return bold ? extra[3] : extra[2];
  if (code >= 0xa0 && code <= 0xff) return NARROW_LATIN1[code] ?? (bold ? 611 : 556);
  return bold ? 611 : 556;
}

/** Width of a text in points. */
export function textWidth(text: string, size: number, bold = false): number {
  let units = 0;
  for (const ch of text) units += widthOf(ch.codePointAt(0) ?? 63, bold);
  return (units * size) / 1000;
}

/** Breaks a text into lines no wider than `width`. A word longer than a line is cut. */
export function wrapText(text: string, size: number, width: number, bold = false): string[] {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r/g, "").split("\n")) {
    let line = "";
    for (let word of paragraph.split(/\s+/).filter(Boolean)) {
      if (textWidth(word, size, bold) > width) {
        if (line) { lines.push(line); line = ""; }
        while (textWidth(word, size, bold) > width) {
          let cut = word.length - 1;
          while (cut > 1 && textWidth(word.slice(0, cut), size, bold) > width) cut -= 1;
          lines.push(word.slice(0, cut));
          word = word.slice(cut);
        }
      }
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= width) line = next;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

/** A PDF literal string: WinAnsi bytes with the three special characters escaped. */
function literal(text: string): string {
  let out = "(";
  for (const ch of text) {
    const b = byteOf(ch.codePointAt(0) ?? 63);
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += `\\${String.fromCharCode(b)}`;
    else if (b > 126) out += `\\${b.toString(8).padStart(3, "0")}`;
    else out += String.fromCharCode(b);
  }
  return `${out})`;
}

const PAGE = { width: 595.28, height: 841.89, left: 56, right: 56, top: 60, bottom: 64 };
const n = (v: number): string => (Math.round(v * 100) / 100).toString();
type Rgb = [number, number, number];
const INK: Rgb = [0.13, 0.15, 0.18], MUTED: Rgb = [0.42, 0.45, 0.5], LINE: Rgb = [0.82, 0.85, 0.89], ACCENT: Rgb = [0.02, 0.33, 0.62];

export type PdfOptions = { title: string; author?: string; subject?: string; /** Printed at the foot of every page, left of the page number. */ footer?: string };

export class PdfDocument {
  private pages: string[][] = [[]];
  private y = PAGE.height - PAGE.top;
  private readonly options: PdfOptions;
  readonly contentWidth = PAGE.width - PAGE.left - PAGE.right;

  constructor(options: PdfOptions) { this.options = options; }

  private get ops(): string[] { return this.pages[this.pages.length - 1]; }
  private newPage(): void { this.pages.push([]); this.y = PAGE.height - PAGE.top; }
  /** Starts a new page when fewer than `height` points are left. */
  private need(height: number): void { if (this.y - height < PAGE.bottom) this.newPage(); }
  private text(x: number, y: number, text: string, size: number, bold: boolean, color: Rgb): void {
    this.ops.push(`BT /${bold ? "F2" : "F1"} ${n(size)} Tf ${color.map(n).join(" ")} rg ${n(x)} ${n(y)} Td ${literal(text)} Tj ET`);
  }

  space(height = 8): this { this.y -= height; return this; }

  rule(): this {
    this.need(10);
    this.ops.push(`${LINE.map(n).join(" ")} RG 0.6 w ${n(PAGE.left)} ${n(this.y)} m ${n(PAGE.width - PAGE.right)} ${n(this.y)} l S`);
    this.y -= 10;
    return this;
  }

  heading(text: string, level: 1 | 2 | 3 = 2): this {
    const size = level === 1 ? 18 : level === 2 ? 13 : 11;
    const lines = wrapText(text, size, this.contentWidth, true);
    this.need(lines.length * size * 1.3 + (level === 1 ? 6 : 14) + 24);
    if (level !== 1) this.y -= 8;
    for (const line of lines) { this.y -= size * 1.05; this.text(PAGE.left, this.y, line, size, true, level === 2 ? ACCENT : INK); this.y -= size * 0.25; }
    this.y -= level === 1 ? 6 : 4;
    return this;
  }

  paragraph(text: string, style: { size?: number; bold?: boolean; muted?: boolean; indent?: number } = {}): this {
    const size = style.size ?? 10, indent = style.indent ?? 0;
    for (const line of wrapText(text, size, this.contentWidth - indent, style.bold)) {
      this.need(size * 1.45);
      this.y -= size * 1.1;
      if (line) this.text(PAGE.left + indent, this.y, line, size, style.bold ?? false, style.muted ? MUTED : INK);
      this.y -= size * 0.35;
    }
    this.y -= 3;
    return this;
  }

  /** Label and value side by side, the value wrapped. */
  pairs(rows: [string, string][], labelWidth = 150): this {
    const size = 10;
    for (const [label, value] of rows) {
      const lines = wrapText(value, size, this.contentWidth - labelWidth);
      const labels = wrapText(label, size, labelWidth - 8);
      const count = Math.max(lines.length, labels.length);
      this.need(count * size * 1.45 + 2);
      for (let i = 0; i < count; i += 1) {
        this.y -= size * 1.1;
        if (labels[i]) this.text(PAGE.left, this.y, labels[i], size, false, MUTED);
        if (lines[i]) this.text(PAGE.left + labelWidth, this.y, lines[i], size, false, INK);
        this.y -= size * 0.35;
      }
      this.y -= 2;
    }
    this.y -= 2;
    return this;
  }

  /** Table with a header row. `widths` are shares of the content width. Cells wrap; a row never splits across pages. */
  table(headers: string[], rows: string[][], widths?: number[]): this {
    const size = 9, pad = 4;
    const shares = widths ?? headers.map(() => 1);
    const total = shares.reduce((a, b) => a + b, 0);
    const cols = shares.map((s) => (s / total) * this.contentWidth);
    const draw = (cells: string[], bold: boolean): void => {
      const wrapped = cells.map((c, i) => wrapText(c, size, cols[i] - pad * 2, bold));
      const height = Math.max(...wrapped.map((w) => w.length)) * size * 1.35 + pad * 2;
      this.need(height + 1);
      const top = this.y;
      let x = PAGE.left;
      wrapped.forEach((lines, i) => {
        lines.forEach((line, j) => { if (line) this.text(x + pad, top - pad - size * (1 + j * 1.35) + 1, line, size, bold, bold ? MUTED : INK); });
        x += cols[i];
      });
      this.y -= height;
      this.ops.push(`${LINE.map(n).join(" ")} RG 0.5 w ${n(PAGE.left)} ${n(this.y)} m ${n(PAGE.width - PAGE.right)} ${n(this.y)} l S`);
    };
    draw(headers, true);
    for (const row of rows) draw(row, false);
    this.y -= 6;
    return this;
  }

  /** The finished file. */
  finish(): Buffer {
    const fonts = "<< /F1 3 0 R /F2 4 0 R >>";
    const objects: string[] = [];
    const pageIds = this.pages.map((_, i) => 5 + i * 2);
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${this.pages.length} >>`;
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    this.pages.forEach((ops, i) => {
      const number = `${i + 1} / ${this.pages.length}`;
      const foot = [
        `${LINE.map(n).join(" ")} RG 0.5 w ${n(PAGE.left)} ${n(PAGE.bottom - 14)} m ${n(PAGE.width - PAGE.right)} ${n(PAGE.bottom - 14)} l S`,
        ...(this.options.footer ? [`BT /F1 8 Tf ${MUTED.map(n).join(" ")} rg ${n(PAGE.left)} ${n(PAGE.bottom - 26)} Td ${literal(wrapText(this.options.footer, 8, this.contentWidth - 60)[0] ?? "")} Tj ET`] : []),
        `BT /F1 8 Tf ${MUTED.map(n).join(" ")} rg ${n(PAGE.width - PAGE.right - textWidth(number, 8))} ${n(PAGE.bottom - 26)} Td ${literal(number)} Tj ET`,
      ];
      const stream = [...ops, ...foot].join("\n");
      objects[pageIds[i]] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(PAGE.width)} ${n(PAGE.height)}] /Resources << /Font ${fonts} >> /Contents ${pageIds[i] + 1} 0 R >>`;
      objects[pageIds[i] + 1] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
    });
    const info = objects.length;
    objects[info] = `<< /Title ${literal(this.options.title)}${this.options.author ? ` /Author ${literal(this.options.author)}` : ""}${this.options.subject ? ` /Subject ${literal(this.options.subject)}` : ""} /Producer ${literal("Brightspace replica (prototype)")} >>`;
    let body = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets: number[] = [];
    for (let id = 1; id < objects.length; id += 1) {
      offsets[id] = Buffer.byteLength(body, "latin1");
      body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
    }
    const xref = Buffer.byteLength(body, "latin1");
    body += `xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
    body += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(body, "latin1");
  }

  get pageCount(): number { return this.pages.length; }
}

/** Text of a PDF made by this writer, in reading order of the content streams. For tests and checks, not a general parser. */
export function pdfText(pdf: Buffer): string {
  const raw = pdf.toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/\((?:\\.|[^\\()])*\) Tj/g)) {
    const s = m[0].slice(1, -4).replace(/\\([0-7]{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8))).replace(/\\([()\\])/g, "$1");
    out.push(s);
  }
  return out.join("\n");
}
