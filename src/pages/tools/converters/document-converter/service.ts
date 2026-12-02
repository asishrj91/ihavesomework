import DOMPurify from 'dompurify';
import JSZip from 'jszip';

export type DocumentMode = 'md-docx' | 'html-docx' | 'rtf-docx' | 'txt-epub';
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export interface DocumentOutput {
  blob: Blob;
  filename: string;
}
interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  code?: boolean;
}
interface Paragraph {
  runs: Run[];
  style?: string;
  list?: 'bullet' | 'number';
}

function baseName(name: string) {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .slice(0, 100) || 'document'
  );
}
function xml(text: string) {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
function plain(text: string): Paragraph {
  return { runs: text ? [{ text }] : [] };
}

function inlineMarkdown(input: string): Run[] {
  const runs: Run[] = [];
  const pattern =
    /\*\*(.+?)\*\*|__(.+?)__|\*(.+?)\*|_(.+?)_|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
  let index = 0;
  for (const match of input.matchAll(pattern)) {
    const start = match.index!;
    if (start > index) runs.push({ text: input.slice(index, start) });
    if (match[1] || match[2])
      runs.push({ text: match[1] || match[2], bold: true });
    else if (match[3] || match[4])
      runs.push({ text: match[3] || match[4], italic: true });
    else if (match[5]) runs.push({ text: match[5], code: true });
    else runs.push({ text: match[6] });
    index = start + match[0].length;
  }
  if (index < input.length) runs.push({ text: input.slice(index) });
  return runs;
}

function markdown(source: string): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let code = false;
  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*```/.test(line) || /^\s*~~~/.test(line)) {
      code = !code;
      continue;
    }
    if (code) {
      paragraphs.push({ runs: [{ text: line, code: true }] });
      continue;
    }
    if (!line.trim()) continue;
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      paragraphs.push({
        runs: inlineMarkdown(heading[2]),
        style: `Heading${Math.min(4, heading[1].length)}`
      });
      continue;
    }
    if (/^\s*>/.test(line)) {
      paragraphs.push({
        runs: inlineMarkdown(line.replace(/^\s*>\s?/, '')),
        style: 'Quote'
      });
      continue;
    }
    const list = /^\s*(?:[-+*]|\d+[.)])\s+(.+)$/.exec(line);
    if (list) {
      paragraphs.push({
        runs: inlineMarkdown(list[1]),
        list: /^\s*\d/.test(line) ? 'number' : 'bullet'
      });
      continue;
    }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) continue;
    paragraphs.push({ runs: inlineMarkdown(line) });
  }
  return paragraphs.length ? paragraphs : [plain('')];
}

function htmlParagraphs(source: string): Paragraph[] {
  const clean = DOMPurify.sanitize(source, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'script',
      'style',
      'iframe',
      'object',
      'embed',
      'svg',
      'math',
      'img',
      'video',
      'audio',
      'form'
    ],
    FORBID_ATTR: ['style']
  });
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  const out: Paragraph[] = [];
  const blocks = new Set([
    'P',
    'DIV',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'LI',
    'BLOCKQUOTE',
    'PRE',
    'TR'
  ]);
  const textOf = (node: Node, state: Omit<Run, 'text'> = {}): Run[] => {
    if (node.nodeType === Node.TEXT_NODE)
      return node.textContent ? [{ text: node.textContent, ...state }] : [];
    if (!(node instanceof Element)) return [];
    const tag = node.tagName.toLowerCase();
    const next = {
      ...state,
      bold: state.bold || ['b', 'strong'].includes(tag),
      italic: state.italic || ['i', 'em'].includes(tag),
      underline: state.underline || tag === 'u',
      code: state.code || ['code', 'pre'].includes(tag)
    };
    if (tag === 'br') return [{ text: '\n', ...state }];
    return Array.from(node.childNodes).flatMap((child) => textOf(child, next));
  };
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase();
      if (['ul', 'ol'].includes(tag)) {
        for (const li of Array.from(child.children).filter(
          (item) => item.tagName === 'LI'
        ))
          out.push({
            runs: textOf(li),
            list: tag === 'ol' ? 'number' : 'bullet'
          });
      } else if (blocks.has(child.tagName)) {
        const heading = /^H([1-6])$/.exec(child.tagName);
        out.push({
          runs: textOf(child),
          ...(heading
            ? { style: `Heading${Math.min(4, Number(heading[1]))}` }
            : {}),
          ...(tag === 'blockquote' ? { style: 'Quote' } : {})
        });
      } else if (child.children.length) walk(child);
      else if (child.textContent?.trim()) out.push({ runs: textOf(child) });
    }
  };
  walk(doc.body);
  return out.length ? out : [plain(doc.body.textContent || '')];
}

function parseRtf(source: string): Paragraph[] {
  const result: Paragraph[] = [];
  let runs: Run[] = [];
  let state = {
    bold: false,
    italic: false,
    underline: false,
    skip: false,
    uc: 1
  };
  const stack: (typeof state)[] = [];
  let fallback = 0;
  const append = (text: string) => {
    if (!text || state.skip || fallback) {
      if (fallback) fallback--;
      return;
    }
    const last = runs[runs.length - 1];
    if (
      last &&
      last.bold === state.bold &&
      last.italic === state.italic &&
      last.underline === state.underline
    )
      last.text += text;
    else
      runs.push({
        text,
        bold: state.bold,
        italic: state.italic,
        underline: state.underline
      });
  };
  const newline = () => {
    result.push({ runs });
    runs = [];
  };
  const destinations = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'object',
    'header',
    'footer',
    'filetbl',
    'listtable',
    'listoverridetable',
    'generator',
    'xmlnstbl'
  ]);
  const textDecoder = new TextDecoder('windows-1252');
  for (let i = 0; i < source.length; ) {
    const char = source[i++];
    if (char === '{') {
      stack.push({ ...state });
      continue;
    }
    if (char === '}') {
      state = stack.pop() || state;
      continue;
    }
    if (char !== '\\') {
      if (char === '\n' || char === '\r') continue;
      append(char);
      continue;
    }
    if (i >= source.length) break;
    const next = source[i++];
    if (next === '\\' || next === '{' || next === '}') {
      append(next);
      continue;
    }
    if (next === "'") {
      const hex = source.slice(i, i + 2);
      i += 2;
      if (/^[0-9a-f]{2}$/i.test(hex))
        append(textDecoder.decode(new Uint8Array([parseInt(hex, 16)])));
      continue;
    }
    if (next === '*') {
      state.skip = true;
      continue;
    }
    if (!/[a-z]/i.test(next)) {
      if (next === '~') append('\u00a0');
      else if (next === '-') append('\u00ad');
      else if (next === '_') append('\u2011');
      continue;
    }
    let word = next;
    while (i < source.length && /[a-z]/i.test(source[i])) word += source[i++];
    let sign = 1;
    if (source[i] === '-') {
      sign = -1;
      i++;
    }
    let digits = '';
    while (i < source.length && /\d/.test(source[i])) digits += source[i++];
    const parameter = digits ? sign * Number(digits) : undefined;
    if (source[i] === ' ') i++;
    if (destinations.has(word)) {
      state.skip = true;
      continue;
    }
    if (state.skip) continue;
    if (word === 'par' || word === 'line') newline();
    else if (word === 'tab') append('\t');
    else if (word === 'b') state.bold = parameter !== 0;
    else if (word === 'i') state.italic = parameter !== 0;
    else if (word === 'ul' || word === 'uld') state.underline = parameter !== 0;
    else if (word === 'ulnone') state.underline = false;
    else if (word === 'plain') {
      state.bold = false;
      state.italic = false;
      state.underline = false;
    } else if (word === 'uc' && parameter !== undefined)
      state.uc = Math.max(0, Math.min(16, parameter));
    else if (word === 'u' && parameter !== undefined) {
      append(
        String.fromCharCode(parameter < 0 ? parameter + 65536 : parameter)
      );
      fallback = state.uc;
    } else if (word === 'emdash') append('\u2014');
    else if (word === 'endash') append('\u2013');
    else if (word === 'bullet') append('\u2022');
    else if (word === '~') append('\u00a0');
  }
  if (runs.length || !result.length) newline();
  return result;
}

function runXml(run: Run) {
  const props = `${run.bold ? '<w:b/>' : ''}${run.italic ? '<w:i/>' : ''}${
    run.underline ? '<w:u w:val="single"/>' : ''
  }${run.code ? '<w:rStyle w:val="Code"/>' : ''}`;
  return `<w:r>${
    props ? `<w:rPr>${props}</w:rPr>` : ''
  }<w:t xml:space="preserve">${xml(run.text)}</w:t></w:r>`;
}
function docxXml(paragraphs: Paragraph[]) {
  const body = paragraphs
    .map((p) => {
      const style = p.style
        ? `<w:pPr><w:pStyle w:val="${p.style}"/></w:pPr>`
        : '';
      const runs = p.list
        ? [{ text: p.list === 'bullet' ? '• ' : '1. ' }, ...p.runs]
        : p.runs;
      return `<w:p>${style}${
        runs.map(runXml).join('') || '<w:r><w:t></w:t></w:r>'
      }</w:p>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
}
async function toDocx(paragraphs: Paragraph[]): Promise<Blob> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  );
  zip.file('word/document.xml', docxXml(paragraphs));
  zip.file(
    'word/_rels/document.xml.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
  );
  const headingStyles = [1, 2, 3, 4]
    .map(
      (n) =>
        `<w:style w:type="paragraph" w:styleId="Heading${n}" w:basedOn="Normal"><w:name w:val="heading ${n}"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="${
          36 - n * 4
        }"/></w:rPr></w:style>`
    )
    .join('');
  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:sz w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:pPr><w:ind w:left="360"/></w:pPr><w:rPr><w:i/></w:rPr></w:style><w:style w:type="character" w:styleId="Code"><w:name w:val="Code"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/></w:rPr></w:style>${headingStyles}</w:styles>`
  );
  return zip.generateAsync({
    type: 'blob',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });
}

function xhtmlText(text: string) {
  return xml(text).replace(/\n/g, '<br/>');
}
async function toEpub(source: string, title: string): Promise<Blob> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  );
  const paragraphs = source
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .filter((block) => block.trim());
  const content = paragraphs
    .map((block) => `<p>${xhtmlText(block.trim())}</p>`)
    .join('\n');
  zip.file(
    'EPUB/text/chapter.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>${xml(
      title
    )}</title><meta charset="utf-8"/><link rel="stylesheet" type="text/css" href="../styles/book.css"/></head><body><h1>${xml(
      title
    )}</h1>${content}</body></html>`
  );
  zip.file(
    'EPUB/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en"><head><title>Contents</title><meta charset="utf-8"/></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol><li><a href="text/chapter.xhtml">${xml(
      title
    )}</a></li></ol></nav></body></html>`
  );
  zip.file(
    'EPUB/styles/book.css',
    'body { font-family: serif; line-height: 1.5; margin: 5%; } h1 { text-align: center; margin-bottom: 2em; } p { text-indent: 1em; margin: 0.4em 0; }'
  );
  const identifier = `urn:uuid:${crypto.randomUUID()}`;
  zip.file(
    'EPUB/package.opf',
    `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">${identifier}</dc:identifier><dc:title>${xml(
      title
    )}</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">${new Date()
      .toISOString()
      .replace(
        /\.\d{3}Z$/,
        'Z'
      )}</meta></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/><item id="chapter" href="text/chapter.xhtml" media-type="application/xhtml+xml"/><item id="css" href="styles/book.css" media-type="text/css"/></manifest><spine><itemref idref="chapter"/></spine></package>`
  );
  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });
}

export async function convertDocument(
  file: File,
  mode: DocumentMode
): Promise<DocumentOutput> {
  if (!file.size || file.size > MAX_DOCUMENT_BYTES)
    throw new Error('Choose a document between 1 byte and 10 MiB.');
  const name = baseName(file.name);
  if (mode === 'txt-epub') {
    if (!file.name.toLowerCase().endsWith('.txt'))
      throw new Error('Choose a .txt file.');
    return {
      blob: await toEpub(await file.text(), name),
      filename: `${name}.epub`
    };
  }
  const expected =
    mode === 'md-docx' ? '.md' : mode === 'html-docx' ? '.html' : '.rtf';
  if (
    !file.name.toLowerCase().endsWith(expected) &&
    !(expected === '.md' && file.name.toLowerCase().endsWith('.markdown')) &&
    !(expected === '.html' && file.name.toLowerCase().endsWith('.htm'))
  )
    throw new Error(`Choose a ${expected} file.`);
  const source = await file.text();
  const paragraphs =
    mode === 'md-docx'
      ? markdown(source)
      : mode === 'html-docx'
        ? htmlParagraphs(source)
        : parseRtf(source);
  return { blob: await toDocx(paragraphs), filename: `${name}.docx` };
}
