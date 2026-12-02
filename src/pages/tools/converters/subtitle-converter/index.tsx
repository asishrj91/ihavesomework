import { useRef, useState } from 'react';
import { Alert, Button } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import {
  convertSubtitles,
  decodeSubtitleFile,
  formatTimestamp,
  MAX_SUBTITLE_BYTES,
  SubtitleMode,
  SubtitleResult
} from './service';
import './style.css';

const modes: {
  id: SubtitleMode;
  label: string;
  source: string;
  target: string;
}[] = [
  { id: 'srt-vtt', label: 'SRT → VTT', source: 'SRT', target: 'VTT' },
  { id: 'vtt-srt', label: 'VTT → SRT', source: 'VTT', target: 'SRT' },
  { id: 'ass-srt', label: 'ASS → SRT', source: 'ASS', target: 'SRT' }
];
const examples: Record<SubtitleMode, string> = {
  'srt-vtt':
    '1\n00:00:01,250 --> 00:00:04,000\nEvery story deserves to be heard.\n\n2\n00:00:04,500 --> 00:00:07,750\nA new format.\nThe same words.\n',
  'vtt-srt':
    'WEBVTT\n\nintro\n00:01.250 --> 00:04.000\nEvery story deserves to be heard.\n\n00:04.500 --> 00:07.750\nA new format.\nThe same words.\n',
  'ass-srt':
    '[Script Info]\nScriptType: v4.00+\nWrapStyle: 0\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.25,0:00:04.00,Default,,0,0,0,,Every story deserves to be heard.\nDialogue: 0,0:00:04.50,0:00:07.75,Default,,0,0,0,,A new format, the same words.\\NLet’s get started.\n'
};
const PREVIEW_LIMIT = 60000;

export default function SubtitleConverter() {
  const [mode, setMode] = useState<SubtitleMode>('srt-vtt');
  const [input, setInput] = useState('');
  const [filename, setFilename] = useState('');
  const [result, setResult] = useState<SubtitleResult | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reading, setReading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const active = modes.find((item) => item.id === mode)!;
  const changeInput = (value: string, name = '') => {
    revision.current++;
    setInput(value);
    setFilename(name);
    setResult(null);
    setError('');
    setNotice('');
    setReading(false);
  };
  const loadFile = async (file?: File) => {
    if (!file) return;
    const current = ++revision.current;
    setResult(null);
    setError('');
    setNotice('');
    setReading(true);
    try {
      if (file.size > MAX_SUBTITLE_BYTES)
        throw new Error('Choose a subtitle file smaller than 5 MB.');
      const decoded = decodeSubtitleFile(
        new Uint8Array(await file.arrayBuffer())
      );
      if (current !== revision.current) return;
      changeInput(decoded, file.name);
    } catch (reason) {
      if (current === revision.current)
        setError(
          reason instanceof Error ? reason.message : 'Could not read this file.'
        );
    } finally {
      if (current === revision.current) setReading(false);
    }
  };
  const convert = () => {
    setError('');
    setNotice('');
    setResult(null);
    try {
      setResult(convertSubtitles(input, mode));
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not convert the subtitles.'
      );
    }
  };
  const download = () => {
    if (!result) return;
    const base =
      filename
        .replace(/\.[^.]+$/, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
        .slice(0, 100) || 'subtitles';
    const url = URL.createObjectURL(
      new Blob([result.text], { type: result.mime })
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${base}.${result.extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = async () => {
    try {
      if (!result || !navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(result.text);
      setNotice('Converted subtitles copied.');
    } catch {
      setNotice('Copy is unavailable in this browser. Use Download instead.');
    }
  };
  return (
    <div className="subtitle-converter">
      <div className="subtitle-intro">
        <span className="eyebrow">SAME STORY. NEW FORMAT.</span>
        <h2>Give your subtitles a new home.</h2>
        <p>
          Convert captions in your browser. No upload to a server, no sign-up.
        </p>
      </div>
      <div className="subtitle-modes" aria-label="Conversion format">
        {modes.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={mode === item.id}
            onClick={() => {
              setMode(item.id);
              changeInput('');
              if (fileRef.current) fileRef.current.value = '';
            }}
          >
            <strong>{item.label}</strong>
            <span>
              {item.source === 'ASS'
                ? 'Dialogue to plain captions'
                : item.target === 'VTT'
                  ? 'Ready for web video'
                  : 'Ready for video players'}
            </span>
          </button>
        ))}
      </div>
      <p className="subtitle-format-note">
        Keeps timing, Unicode text, and line breaks. Produces plain dialogue
        captions; styling, positioning, and effects are removed. Changing format
        clears the editor.
      </p>
      <div className="subtitle-editors">
        <section className="subtitle-panel" aria-label="Source subtitles">
          <div className="subtitle-panel-heading">
            <h3>{active.source} source</h3>
            <Button
              size="small"
              disabled={reading}
              onClick={() => changeInput(examples[mode])}
            >
              Load example
            </Button>
          </div>
          <div className="subtitle-upload">
            <Button
              startIcon={<UploadFileOutlined />}
              variant="outlined"
              disabled={reading}
              onClick={() => fileRef.current?.click()}
            >
              {reading
                ? 'Reading file…'
                : `Choose .${active.source.toLowerCase()} file`}
            </Button>
            <span>Or paste below · up to 5 MB</span>
          </div>
          <input
            hidden
            ref={fileRef}
            type="file"
            aria-label="Choose subtitle file"
            accept={`.${active.source.toLowerCase()}`}
            onChange={(e) => {
              void loadFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <label className="subtitle-editor-label">
            <span>Subtitle source text</span>
            <textarea
              spellCheck={false}
              value={input}
              onChange={(e) => changeInput(e.target.value)}
              placeholder={`Paste your ${active.source} subtitles here…`}
              rows={16}
              maxLength={MAX_SUBTITLE_BYTES}
            />
          </label>
          <div className="subtitle-editor-meta">
            <span>
              {filename || `${input.length.toLocaleString()} characters`}
            </span>
            <button
              type="button"
              onClick={() => changeInput('')}
              disabled={!input && !reading}
            >
              Clear
            </button>
          </div>
          <Button
            variant="contained"
            className="subtitle-convert-button"
            disabled={!input.trim() || reading}
            onClick={convert}
          >
            Convert to {active.target}
          </Button>
        </section>
        <section
          className="subtitle-panel subtitle-result"
          aria-label="Converted subtitles"
        >
          <div className="subtitle-panel-heading">
            <h3>{active.target} result</h3>
            {result && (
              <span className="subtitle-cue-count">
                {result.cues.toLocaleString()} cues
              </span>
            )}
          </div>
          {result ? (
            <>
              <p className="subtitle-result-meta">
                Last cue ends at {formatTimestamp(result.end, '.')}
              </p>
              <label className="subtitle-editor-label">
                <span>Converted subtitle text</span>
                <textarea
                  spellCheck={false}
                  readOnly
                  rows={16}
                  value={result.text.slice(0, PREVIEW_LIMIT)}
                />
              </label>
              {result.text.length > PREVIEW_LIMIT && (
                <p className="subtitle-format-note">
                  Preview shows the first 60,000 characters. Download and copy
                  include every cue.
                </p>
              )}
              <div className="subtitle-download-actions">
                <Button
                  variant="contained"
                  startIcon={<DownloadOutlined />}
                  onClick={download}
                >
                  Download .{result.extension}
                </Button>
                <Button
                  startIcon={<ContentCopyOutlined />}
                  onClick={() => void copy()}
                >
                  Copy
                </Button>
              </div>
            </>
          ) : (
            <div className="subtitle-result-empty">
              <span aria-hidden="true">CC</span>
              <h4>Your captions, converted.</h4>
              <p>
                Add a file or paste subtitles, then select Convert to see the
                result here.
              </p>
            </div>
          )}
        </section>
      </div>
      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}
      {result && result.warnings.length > 0 && (
        <Alert severity="info" sx={{ mt: 2 }}>
          <strong>Conversion notes</strong>
          <ul>
            {result.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      )}
      <p role="status" className="subtitle-status">
        {notice ||
          (result
            ? `Converted ${result.cues} cues. Your download is ready.`
            : '')}
      </p>
      <details className="subtitle-help">
        <summary>Supported files and formatting</summary>
        <p>
          Use UTF-8 text, or UTF-16 files with a byte-order mark. Cue times must
          be valid and end after they start. Overlapping dialogue is kept; cues
          are sorted by start time when needed.
        </p>
        <p>
          ASS conversion reads the Events Format and Dialogue lines. Text must
          be the final field. Drawing-only events and comments are omitted. SRT
          cannot reproduce ASS animation or WebVTT layout and voice metadata.
        </p>
      </details>
    </div>
  );
}
