import JSZip from 'jszip';
import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';

export type Conversion =
  | 'csv-json'
  | 'json-csv'
  | 'xml-json'
  | 'json-xml'
  | 'yaml-json'
  | 'json-yaml'
  | 'sql-csv'
  | 'tsv-csv'
  | 'csv-tsv'
  | 'csv-xlsx'
  | 'json-xlsx'
  | 'xlsx-csv';

export function parseDelimited(input: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"') {
      if (quoted && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (quoted)
    throw new Error('The delimited file has an unclosed quoted field.');
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

function csvCell(value: unknown): string {
  const text =
    value == null
      ? ''
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
export function makeCsv(rows: unknown[][], delimiter = ','): string {
  return rows.map((row) => row.map(csvCell).join(delimiter)).join('\r\n');
}
function toRows(value: unknown): unknown[][] {
  const items = Array.isArray(value) ? value : [value];
  if (!items.length) throw new Error('The JSON contains no rows.');
  if (
    !items.every(
      (item) => item && typeof item === 'object' && !Array.isArray(item)
    )
  )
    throw new Error('Use a JSON object or an array of objects.');
  const headers = [
    ...new Set(items.flatMap((item) => Object.keys(item as object)))
  ];
  if (!headers.length) throw new Error('No object fields were found.');
  return [
    headers,
    ...items.map((item) =>
      headers.map((key) => (item as Record<string, unknown>)[key] ?? '')
    )
  ];
}
export function csvToJson(input: string, delimiter = ','): string {
  const [headers, ...rows] = parseDelimited(input, delimiter);
  if (!headers?.length) throw new Error('The input has no column headers.');
  const records = rows.map((row) =>
    Object.fromEntries(headers.map((header, i) => [header, row[i] ?? '']))
  );
  return JSON.stringify(records, null, 2);
}
export function jsonToCsv(input: string, delimiter = ','): string {
  return makeCsv(toRows(JSON.parse(input)), delimiter);
}
export function xmlToJson(input: string): string {
  const valid = XMLValidator.validate(input);
  if (valid !== true) throw new Error('Invalid XML: ' + valid.err.msg);
  const data = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: true,
    trimValues: true
  }).parse(input);
  return JSON.stringify(data, null, 2);
}
export function jsonToXml(input: string): string {
  const value: unknown = JSON.parse(input);
  if (!value || typeof value !== 'object')
    throw new Error('XML needs a JSON object or array.');
  return new XMLBuilder({
    ignoreAttributes: false,
    format: true,
    suppressEmptyNode: false
  }).build({ root: value });
}

function yamlScalar(raw: string): unknown {
  const value = raw.trim();
  if (!value) return '';
  if (value === 'null' || value === '~') return null;
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))
    return Number(value);
  if (value.startsWith('[') || value.startsWith('{')) {
    try {
      return JSON.parse(value.replace(/'/g, '"'));
    } catch {
      throw new Error(
        'Inline YAML collections must use JSON-compatible syntax.'
      );
    }
  }
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      throw new Error('Invalid quoted YAML string.');
    }
  }
  if (value.startsWith("'"))
    return value
      .slice(1, value.endsWith("'") ? -1 : undefined)
      .replace(/''/g, "'");
  return value.replace(/\s+#.*$/, '');
}
export function yamlToJson(input: string): string {
  const lines = input
    .split(/\r?\n/)
    .map((raw, index) => ({ raw, index: index + 1 }))
    .filter((line) => line.raw.trim() && !line.raw.trimStart().startsWith('#'));
  if (!lines.length) throw new Error('The YAML input is empty.');
  let cursor = 0;
  const parseBlock = (indent: number): unknown => {
    if (cursor >= lines.length) return null;
    const isArray =
      lines[cursor].raw.trimStart().startsWith('- ') ||
      lines[cursor].raw.trim() === '-';
    const result: unknown[] | Record<string, unknown> = isArray ? [] : {};
    while (cursor < lines.length) {
      const { raw, index } = lines[cursor];
      const pad = raw.match(/^ */)![0].length;
      if (pad < indent) break;
      if (pad > indent)
        throw new Error(`Unexpected indentation on YAML line ${index}.`);
      const content = raw.trim();
      if (isArray) {
        if (!content.startsWith('-')) break;
        const rest = content.slice(1).trim();
        cursor++;
        if (!rest) {
          (result as unknown[]).push(
            cursor < lines.length &&
              lines[cursor].raw.match(/^ */)![0].length > indent
              ? parseBlock(indent + 2)
              : null
          );
          continue;
        }
        const colon = rest.indexOf(':');
        if (colon > 0 && !rest.startsWith('{')) {
          const obj: Record<string, unknown> = {};
          const key = rest.slice(0, colon).trim();
          const value = rest.slice(colon + 1).trim();
          obj[key] = value ? yamlScalar(value) : null;
          if (
            cursor < lines.length &&
            lines[cursor].raw.match(/^ */)![0].length > indent
          ) {
            const child = parseBlock(indent + 2);
            if (child && !Array.isArray(child) && typeof child === 'object')
              Object.assign(obj, child);
          }
          (result as unknown[]).push(obj);
        } else (result as unknown[]).push(yamlScalar(rest));
      } else {
        if (content.startsWith('-')) break;
        const colon = content.indexOf(':');
        if (colon <= 0)
          throw new Error(`Expected a key and value on YAML line ${index}.`);
        const key = yamlScalar(content.slice(0, colon));
        if (typeof key !== 'string')
          throw new Error(`Invalid YAML key on line ${index}.`);
        const rest = content.slice(colon + 1).trim();
        cursor++;
        (result as Record<string, unknown>)[key] = rest
          ? yamlScalar(rest)
          : cursor < lines.length &&
              lines[cursor].raw.match(/^ */)![0].length > indent
            ? parseBlock(indent + 2)
            : null;
      }
    }
    return result;
  };
  const result = parseBlock(lines[0].raw.match(/^ */)![0].length);
  if (cursor !== lines.length)
    throw new Error(`Could not parse YAML near line ${lines[cursor].index}.`);
  return JSON.stringify(result, null, 2);
}
function yamlString(value: string): string {
  if (
    !value ||
    /^(?:true|false|null|~|-?\d+(?:\.\d+)?)$/i.test(value) ||
    /[:#\n\r]|^\s|\s$|^[\[\]{}&,*!|>'"%@`]/.test(value)
  )
    return JSON.stringify(value);
  return value;
}
export function jsonToYaml(input: string): string {
  const value: unknown = JSON.parse(input);
  const write = (node: unknown, indent: number): string => {
    const pad = ' '.repeat(indent);
    if (Array.isArray(node))
      return node
        .map((item) => {
          if (item && typeof item === 'object')
            return `${pad}-\n${write(item, indent + 2)}`;
          return `${pad}- ${
            typeof item === 'string' ? yamlString(item) : JSON.stringify(item)
          }`;
        })
        .join('\n');
    if (node && typeof node === 'object')
      return Object.entries(node)
        .map(([key, item]) => {
          const safeKey = /^[A-Za-z_][\w-]*$/.test(key)
            ? key
            : JSON.stringify(key);
          if (item && typeof item === 'object')
            return `${pad}${safeKey}:\n${write(item, indent + 2)}`;
          return `${pad}${safeKey}: ${
            typeof item === 'string' ? yamlString(item) : JSON.stringify(item)
          }`;
        })
        .join('\n');
    return `${pad}${JSON.stringify(node)}`;
  };
  return write(value, 0);
}

function parseSqlLiteral(text: string): unknown {
  const value = text.trim();
  if (/^null$/i.test(value)) return null;
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (value.startsWith("'") && value.endsWith("'"))
    return value.slice(1, -1).replace(/''/g, "'").replace(/\\'/g, "'");
  return value;
}
export function sqlToCsv(input: string): string {
  const inserts = [
    ...input.matchAll(
      /INSERT\s+INTO\s+[`"\[]?[^`"\](\s]+[`"\]]?\s*\(([^)]*)\)\s*VALUES\s*([\s\S]*?);/gi
    )
  ];
  if (!inserts.length)
    throw new Error(
      'No INSERT statements with explicit column names were found.'
    );
  const columns = inserts[0][1]
    .split(',')
    .map((x) => x.trim().replace(/^[`"\[]|[`"\]]$/g, ''));
  const output: unknown[][] = [columns];
  for (const match of inserts) {
    const names = match[1]
      .split(',')
      .map((x) => x.trim().replace(/^[`"\[]|[`"\]]$/g, ''));
    if (names.join('\0') !== columns.join('\0'))
      throw new Error('INSERT statements use different column lists.');
    const text = match[2];
    let i = 0;
    while (i < text.length) {
      while (/[\s,]/.test(text[i] ?? '')) i++;
      if (text[i] !== '(') {
        i++;
        continue;
      }
      i++;
      const values: unknown[] = [];
      let cell = '',
        quote = false,
        depth = 0;
      while (i < text.length) {
        const c = text[i++];
        if (quote) {
          cell += c;
          if (c === "'" && text[i] === "'") cell += text[i++];
          else if (c === "'") quote = false;
          continue;
        }
        if (c === "'") {
          quote = true;
          cell += c;
        } else if (c === '(') {
          depth++;
          cell += c;
        } else if (c === ')' && depth) {
          depth--;
          cell += c;
        } else if ((c === ',' || c === ')') && depth === 0) {
          values.push(parseSqlLiteral(cell));
          cell = '';
          if (c === ')') break;
        } else cell += c;
      }
      if (values.length !== columns.length)
        throw new Error('An INSERT row does not match the column count.');
      output.push(values);
    }
  }
  return makeCsv(output);
}

const xmlEscape = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const colName = (index: number) => {
  let n = index + 1,
    out = '';
  while (n) {
    n--;
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
};
export async function rowsToXlsx(rows: unknown[][]): Promise<Blob> {
  if (!rows.length) throw new Error('There is no table data to export.');
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
  );
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>'
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
  );
  const sheet = rows
    .map(
      (row, r) =>
        `<row r="${r + 1}">${row
          .map((value, c) => {
            const ref = `${colName(c)}${r + 1}`;
            if (typeof value === 'number' && Number.isFinite(value))
              return `<c r="${ref}"><v>${value}</v></c>`;
            if (typeof value === 'boolean')
              return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
            return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(
              String(value ?? '')
            )}</t></is></c>`;
          })
          .join('')}</row>`
    )
    .join('');
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`
  );
  return zip.generateAsync({
    type: 'blob',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}
export async function xlsxToRows(file: ArrayBuffer): Promise<unknown[][]> {
  const zip = await JSZip.loadAsync(file);
  const sheetPath = 'xl/worksheets/sheet1.xml';
  const sheetText = await zip.file(sheetPath)?.async('string');
  if (!sheetText) throw new Error('This workbook has no first worksheet.');
  const doc = new DOMParser().parseFromString(sheetText, 'application/xml');
  if (doc.querySelector('parsererror'))
    throw new Error('The worksheet XML is invalid.');
  const sharedFile = zip.file('xl/sharedStrings.xml');
  const sharedDoc = sharedFile
    ? new DOMParser().parseFromString(
        await sharedFile.async('string'),
        'application/xml'
      )
    : null;
  const shared = sharedDoc
    ? [...sharedDoc.getElementsByTagName('si')].map((si) =>
        [...si.getElementsByTagName('t')]
          .map((t) => t.textContent ?? '')
          .join('')
      )
    : [];
  const rows = [...doc.getElementsByTagName('row')].map((row) => {
    const cells = [...row.getElementsByTagName('c')];
    const out: unknown[] = [];
    for (const cell of cells) {
      const ref = cell.getAttribute('r') ?? '';
      const letters = ref.match(/[A-Z]+/)?.[0] ?? 'A';
      let index = 0;
      for (const ch of letters) index = index * 26 + ch.charCodeAt(0) - 64;
      index--;
      while (out.length < index) out.push('');
      const type = cell.getAttribute('t');
      const value = cell.getElementsByTagName('v')[0]?.textContent ?? '';
      out[index] =
        type === 'inlineStr'
          ? [...cell.getElementsByTagName('t')]
              .map((t) => t.textContent ?? '')
              .join('')
          : type === 's'
            ? shared[Number(value)] ?? ''
            : type === 'b'
              ? value === '1'
              : value !== '' && Number.isFinite(Number(value))
                ? Number(value)
                : value;
    }
    return out;
  });
  if (!rows.length) throw new Error('The first worksheet is empty.');
  return rows;
}
