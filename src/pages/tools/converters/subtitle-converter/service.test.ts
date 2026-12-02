import {
  convertSubtitles,
  decodeSubtitleFile,
  MAX_SUBTITLE_BYTES
} from './service';

const srt = '1\n00:00:01,250 --> 00:00:03,040\nHello, 世界!\nSecond line.\n';
const assHeader =
  '[Script Info]\nWrapStyle: 0\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';

describe('subtitle conversion', () => {
  it('converts BOM/CRLF SRT with precise milliseconds and Unicode line breaks', () => {
    const result = convertSubtitles(
      '\uFEFF' + srt.replace(/\n/g, '\r\n'),
      'srt-vtt'
    );
    expect(result.text).toBe(
      'WEBVTT\n\n1\n00:00:01.250 --> 00:00:03.040\nHello, 世界!\nSecond line.\n'
    );
    expect(result.cues).toBe(1);
    expect(result.end).toBe(3040);
    expect(result.warnings).toEqual([]);
  });
  it('round-trips plain captions through VTT', () => {
    expect(
      convertSubtitles(convertSubtitles(srt, 'srt-vtt').text, 'vtt-srt').text
    ).toBe(srt);
  });
  it('handles VTT identifiers, minute timestamps, metadata and layout settings', () => {
    const result = convertSubtitles(
      'WEBVTT sample\nLanguage: en\n\nNOTE a comment\nSkip me\n\nSTYLE\n::cue { color: red; }\n\nintro\n01:02.005 --> 01:04.010 line:90%\n<v Alex><c.red>Hello</c> &amp; <i>welcome</i>.\n',
      'vtt-srt'
    );
    expect(result.text).toBe(
      '1\n00:01:02,005 --> 00:01:04,010\nHello &amp; welcome.\n'
    );
    expect(result.warnings.length).toBe(4);
  });
  it('does not interpret escaped markup as styling or execute subtitle markup', () => {
    const result = convertSubtitles(
      'WEBVTT\n\n00:01.000 --> 00:02.000\n&lt;b&gt;literal&lt;/b&gt; <script>alert(1)</script>',
      'vtt-srt'
    );
    expect(result.text).toContain(
      '&lt;b&gt;literal&lt;/b&gt; &lt;script&gt;alert(1)&lt;/script&gt;'
    );
  });
  it('sorts unsorted cues while keeping overlaps and long hours', () => {
    const result = convertSubtitles(
      '2\n100:00:02,000 --> 100:00:05,000\nLater\n\n1\n100:00:01,000 --> 100:00:04,000\nEarlier',
      'srt-vtt'
    );
    expect(result.text.indexOf('Earlier')).toBeLessThan(
      result.text.indexOf('Later')
    );
    expect(result.text).toContain('100:00:02.000 --> 100:00:05.000');
    expect(result.warnings[0]).toContain('sorted');
  });
  it.each([
    ['1\n00:60:00,000 --> 01:01:00,000\nBad', 'out of range'],
    ['1\n00:00:05,000 --> 00:00:01,000\nBad', 'later'],
    ['1\n00:00:01,000 --> 00:00:01,000\nBad', 'later'],
    ['1\n00:00:01,000 --> bad\nBad', 'timestamp'],
    [
      '1\n00:00:01,000 --> 00:00:02,000\nFirst\n2\n00:00:02,000 --> 00:00:03,000\nSecond',
      'blank line'
    ],
    ['garbage', 'cue number']
  ])('rejects malformed SRT rather than losing cues: %s', (input, message) => {
    expect(() => convertSubtitles(input, 'srt-vtt')).toThrow(message);
  });
  it('requires the VTT header and its separator', () => {
    expect(() =>
      convertSubtitles('00:01.000 --> 00:02.000\nHello', 'vtt-srt')
    ).toThrow('WEBVTT');
    expect(() =>
      convertSubtitles('WEBVTT\n00:01.000 --> 00:02.000\nHello', 'vtt-srt')
    ).toThrow('blank line');
  });
  it('extracts ASS dialogue, preserving commas and forced breaks, stripping effects', () => {
    const input =
      assHeader +
      'Comment: 0,0:00:00.00,0:00:00.10,Default,,0,0,0,,Ignored\nDialogue: 0,0:00:01.23,0:00:04.56,Default,Alex,0,0,0,,{\\i1}Hello, world!{\\i0}\\NNext\\hline\\nsoft break.';
    const result = convertSubtitles(input, 'ass-srt');
    expect(result.text).toBe(
      '1\n00:00:01,230 --> 00:00:04,560\nHello, world!\nNext\u00a0line soft break.\n'
    );
    expect(result.warnings[0]).toContain('ASS styles');
  });
  it('uses the ASS Format declaration rather than assuming column positions', () => {
    const result = convertSubtitles(
      '[Events]\nFormat: End, Name, Start, Text\nDialogue: 0:00:02.00,Alex,0:00:01.00,Words, with commas',
      'ass-srt'
    );
    expect(result.text).toBe(
      '1\n00:00:01,000 --> 00:00:02,000\nWords, with commas\n'
    );
  });
  it('omits ASS drawings while preserving dialogue after drawing mode ends', () => {
    const input =
      assHeader +
      'Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,{\\p1}m 0 0 l 10 10\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\p1}m 0 0{\\p0}Visible';
    const result = convertSubtitles(input, 'ass-srt');
    expect(result.cues).toBe(1);
    expect(result.text).toContain('Visible');
    expect(result.text).not.toContain('m 0 0');
    expect(
      result.warnings.some((warning) => warning.includes('drawing-only'))
    ).toBe(true);
  });
  it('respects ASS soft line breaks in wrap style 2', () => {
    expect(
      convertSubtitles(
        assHeader.replace('WrapStyle: 0', 'WrapStyle: 2') +
          'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,First\\nSecond',
        'ass-srt'
      ).text
    ).toContain('First\nSecond');
  });
  it('rejects ASS with missing or unusable Format declarations', () => {
    expect(() =>
      convertSubtitles(
        '[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Hi',
        'ass-srt'
      )
    ).toThrow('Format');
    expect(() =>
      convertSubtitles('[Events]\nFormat: Text, Start, End', 'ass-srt')
    ).toThrow('Text last');
  });
  it('rejects oversized, binary and empty input', () => {
    expect(() =>
      convertSubtitles('x'.repeat(MAX_SUBTITLE_BYTES + 1), 'srt-vtt')
    ).toThrow('5 MB');
    expect(() => convertSubtitles('\0test', 'srt-vtt')).toThrow('binary');
    expect(() => convertSubtitles(' ', 'srt-vtt')).toThrow('Paste');
    expect(() => convertSubtitles('WEBVTT\n\nNOTE hello', 'vtt-srt')).toThrow(
      'No dialogue'
    );
  });
  it('decodes UTF-8 and BOM-marked UTF-16, rejecting corrupt encodings', () => {
    expect(decodeSubtitleFile(new TextEncoder().encode('こんにちは'))).toBe(
      'こんにちは'
    );
    expect(
      decodeSubtitleFile(new Uint8Array([0xff, 0xfe, 72, 0, 105, 0]))
    ).toBe('Hi');
    expect(
      decodeSubtitleFile(new Uint8Array([0xfe, 0xff, 0, 72, 0, 105]))
    ).toBe('Hi');
    expect(() => decodeSubtitleFile(new Uint8Array([0xff, 12]))).toThrow(
      'UTF-8'
    );
  });
});
