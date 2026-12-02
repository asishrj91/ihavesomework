import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';

export type PageAction = 'remove' | 'extract' | 'number' | 'watermark' | 'crop';

export async function processPdfPages(
  file: File,
  action: PageAction,
  ranges: string,
  text: string,
  margin: number
): Promise<File> {
  const pdf = await PDFDocument.load(await file.arrayBuffer());
  const pages = pdf.getPages();
  const selected = parseRanges(ranges, pages.length);
  if (!selected.length)
    throw new Error('Enter at least one valid page number or range.');
  if (action === 'remove' || action === 'extract') {
    if (action === 'remove' && selected.length === pages.length)
      throw new Error('You cannot remove every page.');
    const output = await PDFDocument.create();
    const keep = pages
      .map((_, i) => i)
      .filter((i) =>
        action === 'remove'
          ? !selected.includes(i + 1)
          : selected.includes(i + 1)
      );
    const copied = await output.copyPages(pdf, keep);
    copied.forEach((page) => output.addPage(page));
    const bytes = await output.save();
    return new File(
      [new Uint8Array(bytes)],
      file.name.replace(/\.pdf$/i, `-${action}d-pages.pdf`),
      { type: 'application/pdf' }
    );
  }
  if ((action === 'number' || action === 'watermark') && !text.trim())
    throw new Error('Enter the text to add.');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const pageNumber of selected) {
    const page = pages[pageNumber - 1];
    const { width, height } = page.getSize();
    if (action === 'number') {
      const label = text.replaceAll('{page}', String(pageNumber));
      page.drawText(label, {
        x: margin,
        y: margin,
        size: 11,
        font,
        color: rgb(0.25, 0.25, 0.3)
      });
    } else if (action === 'watermark') {
      const size = Math.max(12, Math.min(72, width / (text.length * 0.65)));
      page.drawText(text, {
        x: width * 0.15,
        y: height * 0.48,
        size,
        font,
        color: rgb(0.55, 0.55, 0.58),
        opacity: 0.32,
        rotate: degrees(35)
      });
    } else if (action === 'crop') {
      const inset = Math.min(margin, width * 0.2, height * 0.2);
      page.setCropBox(inset, inset, width - inset * 2, height - inset * 2);
    }
  }
  const bytes = await pdf.save();
  return new File(
    [new Uint8Array(bytes)],
    file.name.replace(/\.pdf$/i, `-${action}.pdf`),
    { type: 'application/pdf' }
  );
}

export function parseRanges(value: string, total: number): number[] {
  const result = new Set<number>();
  for (const part of value.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!match) throw new Error(`Invalid page range: ${part.trim()}`);
    const start = Number(match[1]),
      end = Number(match[2] || match[1]);
    if (start < 1 || end < 1 || start > total || end > total)
      throw new Error(`Page numbers must be between 1 and ${total}.`);
    for (let i = Math.min(start, end); i <= Math.max(start, end); i++)
      result.add(i);
  }
  return [...result].sort((a, b) => a - b);
}
