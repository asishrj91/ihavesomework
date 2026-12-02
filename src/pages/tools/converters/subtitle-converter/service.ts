export type SubtitleMode = 'srt-vtt' | 'vtt-srt' | 'ass-srt';
export type Cue = { start: number; end: number; text: string };
export type SubtitleResult = {
  text: string;
  extension: 'srt' | 'vtt';
  mime: string;
  cues: number;
  end: number;
  warnings: string[];
};
export const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024;
const MAX_CUES = 50000;

function timestamp(
  value: string,
  format: 'srt' | 'vtt' | 'ass',
  location: string
): number {
  const pattern =
    format === 'srt'
      ? /^(\d{2,}):(\d{2}):(\d{2}),(\d{3})$/
      : format === 'ass'
        ? /^(\d+):(\d{2}):(\d{2})\.(\d{2})$/
        : /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/;
  const parts = value.match(pattern);
  if (!parts)
    throw new Error(
      `${location}: invalid ${format.toUpperCase()} timestamp “${value}”.`
    );
  const [, hours = '0', minutes, seconds, fraction] = parts;
  const result =
    ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 +
    Number(fraction) * (format === 'ass' ? 10 : 1);
  if (
    Number(minutes) > 59 ||
    Number(seconds) > 59 ||
    !Number.isSafeInteger(result)
  )
    throw new Error(`${location}: timestamp is out of range.`);
  return result;
}

export function formatTimestamp(ms: number, separator = ','): string {
  return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(
    Math.floor(ms / 60000) % 60
  ).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(
    2,
    '0'
  )}${separator}${String(ms % 1000).padStart(3, '0')}`;
}

function addCue(
  cues: Cue[],
  cue: Cue,
  location: string,
  warnings: Set<string>
) {
  if (cue.end <= cue.start)
    throw new Error(`${location}: end time must be later than start time.`);
  if (!cue.text.trim()) {
    warnings.add('Empty cues and drawing-only ASS events were omitted.');
    return;
  }
  if (cues.length >= MAX_CUES)
    throw new Error(`The input exceeds ${MAX_CUES.toLocaleString()} cues.`);
  // Blank lines delimit cues in both output formats.
  cue.text = cue.text
    .split('\n')
    .filter((line) => line.trim())
    .join('\n');
  cues.push(cue);
}

function plainCueText(text: string, warnings: Set<string>): string {
  const clean = text.replace(
    /<\/?(?:b|i|u|s|font|c|v|lang|ruby|rt)(?:[.\s][^<>]*)?>|<(?:(?:\d{2,}:)?\d{2}:\d{2}\.\d{3})>/gi,
    ''
  );
  if (clean !== text)
    warnings.add(
      'Inline subtitle markup was removed; the output contains plain dialogue text.'
    );
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    nbsp: '\u00a0',
    lrm: '\u200e',
    rlm: '\u200f',
    quot: '"',
    apos: "'"
  };
  return clean.replace(
    /&(amp|lt|gt|nbsp|lrm|rlm|quot|apos|#\d+|#x[\da-f]+);/gi,
    (match, key: string) => {
      if (!key.startsWith('#')) return entities[key.toLowerCase()];
      const code =
        key[1].toLowerCase() === 'x'
          ? parseInt(key.slice(2), 16)
          : Number(key.slice(1));
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : match;
    }
  );
}

function parseTimedCues(
  source: string,
  format: 'srt' | 'vtt',
  warnings: Set<string>
): Cue[] {
  const lines = source.split('\n');
  let offset = 0;
  if (format === 'vtt') {
    if (!/^WEBVTT(?:[ \t].*)?$/.test(lines[0]) || lines[0].includes('-->'))
      throw new Error('A WebVTT file must start with the WEBVTT header.');
    offset = 1;
    while (offset < lines.length && lines[offset].trim()) {
      if (lines[offset].includes('-->'))
        throw new Error('Add a blank line after the WEBVTT header.');
      warnings.add(
        'WebVTT header metadata was omitted; cue timestamps remain relative to the file.'
      );
      offset++;
    }
  }
  const cues: Cue[] = [];
  while (offset < lines.length) {
    if (!lines[offset].trim()) {
      offset++;
      continue;
    }
    const blockStart = offset;
    const block: string[] = [];
    while (offset < lines.length && lines[offset].trim())
      block.push(lines[offset++]);
    if (
      format === 'vtt' &&
      /^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(block[0])
    ) {
      warnings.add(
        'WebVTT comments, styles, and regions are not included in SRT.'
      );
      continue;
    }
    const timingIndex = block[0].includes('-->') ? 0 : 1;
    const where = `Line ${blockStart + timingIndex + 1}`;
    if (format === 'srt' && timingIndex === 1 && !/^\d+$/.test(block[0].trim()))
      throw new Error(
        `Line ${blockStart + 1}: expected a cue number or timing line.`
      );
    const match = block[timingIndex]
      ?.trim()
      .match(/^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t]+(.*))?$/);
    if (!match)
      throw new Error(
        `${where}: expected a start --> end timing line. Separate cues with a blank line.`
      );
    if (match[3])
      warnings.add('Cue positioning and layout settings were omitted.');
    const text = block.slice(timingIndex + 1).join('\n');
    if (text.split('\n').some((line) => /^\s*\d[\d:.,]*\s+-->/.test(line)))
      throw new Error(`${where}: cues must be separated by a blank line.`);
    addCue(
      cues,
      {
        start: timestamp(match[1], format, where),
        end: timestamp(match[2], format, where),
        text: plainCueText(text, warnings)
      },
      where,
      warnings
    );
  }
  return cues;
}

function assText(input: string, wrapStyle: number): string {
  let drawing = false;
  let wrap = wrapStyle;
  let out = '';
  for (const part of input.split(/(\{[^}]*\})/g)) {
    if (part.startsWith('{') && part.endsWith('}')) {
      for (const tag of part.matchAll(/\\(p(\d+)|q([0-3])|r(?:[^\\}]*)?)/g)) {
        if (tag[1].startsWith('p')) drawing = Number(tag[2]) > 0;
        else if (tag[1].startsWith('q')) wrap = Number(tag[3]);
        else {
          drawing = false;
          wrap = wrapStyle;
        }
      }
    } else if (!drawing)
      out += part
        .replace(/\\N/g, '\n')
        .replace(/\\n/g, wrap === 2 ? '\n' : ' ')
        .replace(/\\h/g, '\u00a0');
  }
  return out;
}

function parseAss(source: string, warnings: Set<string>): Cue[] {
  const cues: Cue[] = [];
  let inEvents = false;
  let columns: string[] | null = null;
  const wrap = Number(source.match(/^WrapStyle\s*:\s*([0-3])/im)?.[1] ?? 0);
  warnings.add(
    'ASS styles, positions, karaoke effects, drawings, and actor metadata are not preserved in SRT.'
  );
  source.split('\n').forEach((line, index) => {
    const trimmed = line.trim();
    if (/^\[.*\]$/.test(trimmed)) {
      inEvents = /^\[events\]$/i.test(trimmed);
      columns = null;
      return;
    }
    if (!inEvents || !trimmed || trimmed.startsWith(';')) return;
    if (/^Format\s*:/i.test(trimmed)) {
      columns = trimmed
        .slice(trimmed.indexOf(':') + 1)
        .split(',')
        .map((col) => col.trim().toLowerCase());
      if (
        !columns.includes('start') ||
        !columns.includes('end') ||
        columns[columns.length - 1] !== 'text'
      )
        throw new Error(
          `Line ${
            index + 1
          }: the ASS Events Format must include Start and End, with Text last.`
        );
      return;
    }
    if (!/^Dialogue\s*:/i.test(trimmed)) return;
    if (!columns)
      throw new Error(
        `Line ${index + 1}: an Events Format line must appear before Dialogue.`
      );
    const remaining = trimmed.slice(trimmed.indexOf(':') + 1).trimStart();
    const fields: string[] = [];
    let cursor = 0;
    for (let i = 0; i < columns.length - 1; i++) {
      const end = remaining.indexOf(',', cursor);
      if (end === -1)
        throw new Error(
          `Line ${
            index + 1
          }: the Dialogue fields do not match the Events Format.`
        );
      fields.push(remaining.slice(cursor, end).trim());
      cursor = end + 1;
    }
    fields.push(remaining.slice(cursor));
    const where = `Line ${index + 1}`;
    addCue(
      cues,
      {
        start: timestamp(fields[columns.indexOf('start')], 'ass', where),
        end: timestamp(fields[columns.indexOf('end')], 'ass', where),
        text: assText(fields[fields.length - 1], wrap)
      },
      where,
      warnings
    );
  });
  return cues;
}

export function convertSubtitles(
  input: string,
  mode: SubtitleMode
): SubtitleResult {
  if (
    input.length > MAX_SUBTITLE_BYTES ||
    new TextEncoder().encode(input).length > MAX_SUBTITLE_BYTES
  )
    throw new Error('Use a subtitle file or pasted text smaller than 5 MB.');
  const source = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trimEnd();
  if (!source.trim())
    throw new Error('Paste subtitles or choose a file first.');
  if (source.includes('\0'))
    throw new Error(
      'The file contains binary data. Choose a text subtitle file.'
    );
  const warnings = new Set<string>();
  const cues =
    mode === 'ass-srt'
      ? parseAss(source, warnings)
      : parseTimedCues(source, mode === 'srt-vtt' ? 'srt' : 'vtt', warnings);
  if (!cues.length)
    throw new Error(
      'No dialogue cues were found. Check the selected conversion and input format.'
    );
  if (cues.some((cue, i) => i > 0 && cue.start < cues[i - 1].start)) {
    cues.sort((a, b) => a.start - b.start);
    warnings.add(
      'Cues were sorted by start time. Overlapping cues are preserved.'
    );
  }
  const extension = mode === 'srt-vtt' ? 'vtt' : 'srt';
  // Encode text after stripping input markup so literal angle brackets are not interpreted as tags.
  const escape = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const text =
    (extension === 'vtt' ? 'WEBVTT\n\n' : '') +
    cues
      .map(
        (cue, i) =>
          `${i + 1}\n${formatTimestamp(
            cue.start,
            extension === 'vtt' ? '.' : ','
          )} --> ${formatTimestamp(
            cue.end,
            extension === 'vtt' ? '.' : ','
          )}\n${escape(cue.text)}`
      )
      .join('\n\n') +
    '\n';
  return {
    text,
    extension,
    mime:
      extension === 'vtt'
        ? 'text/vtt;charset=utf-8'
        : 'application/x-subrip;charset=utf-8',
    cues: cues.length,
    end: Math.max(...cues.map((cue) => cue.end)),
    warnings: [...warnings]
  };
}

export function decodeSubtitleFile(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_SUBTITLE_BYTES)
    throw new Error('Choose a subtitle file smaller than 5 MB.');
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error(
      'This file is not valid UTF-8 or BOM-marked UTF-16. Save it as UTF-8 in a text editor, then try again.'
    );
  }
}
