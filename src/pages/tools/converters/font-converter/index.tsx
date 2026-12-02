import { useEffect, useRef, useState } from 'react';
import { Alert, Button, LinearProgress } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import FontDownloadOutlined from '@mui/icons-material/FontDownloadOutlined';
import { convertFont } from './service';
import './style.css';

const modes = [
  {
    id: 'sfnt-woff',
    label: 'TTF / OTF → WOFF',
    detail: 'Compress a font for the web',
    accept: '.ttf,.otf'
  },
  {
    id: 'woff-sfnt',
    label: 'WOFF → TTF / OTF',
    detail: 'Restore an SFNT font',
    accept: '.woff'
  }
] as const;
type Mode = (typeof modes)[number]['id'];
const MAX_BYTES = 20 * 1024 * 1024;

export default function FontConverter() {
  const advancedBase = `${import.meta.env.BASE_URL}font-converter-advanced/`;
  const [mode, setMode] = useState<Mode>('sfnt-woff');
  const [file, setFile] = useState<File | null>(null);
  const [output, setOutput] = useState<{
    url: string;
    filename: string;
    size: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const urlRef = useRef('');
  const active = modes.find((item) => item.id === mode)!;
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    []
  );

  const clear = (next = mode) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = '';
    setOutput(null);
    setFile(null);
    setError('');
    setMode(next);
    setBusy(false);
    if (ref.current) ref.current.value = '';
  };
  const choose = (next?: File) => {
    clear();
    if (!next) return;
    if (next.size > MAX_BYTES) {
      setError('Choose a font no larger than 20 MiB.');
      return;
    }
    setFile(next);
  };
  const run = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = '';
    setOutput(null);
    try {
      const result = await convertFont(file, mode);
      const url = URL.createObjectURL(result.blob);
      urlRef.current = url;
      setOutput({ url, filename: result.filename, size: result.blob.size });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not convert this font.'
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="font-converter">
      <header>
        <span className="eyebrow">LET YOUR TYPE TRAVEL LIGHT</span>
        <h2>Fonts, ready for the web.</h2>
        <p>Convert TTF, OTF, WOFF, and WOFF2 locally in your browser.</p>
      </header>
      <nav className="font-converter-modes" aria-label="Font conversion">
        {modes.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={mode === item.id}
            onClick={() => mode !== item.id && clear(item.id)}
          >
            <strong>{item.label}</strong>
            <span>{item.detail}</span>
          </button>
        ))}
      </nav>
      <section
        className={`font-converter-panel${dragging ? ' is-dragging' : ''}`}
        aria-label="Font file conversion"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length !== 1) {
            setError('Choose one font at a time.');
            return;
          }
          choose(event.dataTransfer.files[0]);
        }}
      >
        <div className="font-converter-drop">
          <FontDownloadOutlined aria-hidden="true" />
          <strong>{file?.name || 'Drop your font here'}</strong>
          <span>{active.accept} · up to 20 MiB</span>
          <Button
            variant="outlined"
            startIcon={<UploadFileOutlined />}
            disabled={busy}
            onClick={() => ref.current?.click()}
          >
            {file ? 'Choose another font' : 'Choose font'}
          </Button>
          <input
            ref={ref}
            hidden
            type="file"
            accept={active.accept}
            aria-label="Choose font file"
            onChange={(event) => {
              choose(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </div>
        <div className="font-converter-actions">
          <Button
            variant="contained"
            disabled={!file || busy}
            onClick={() => void run()}
          >
            {busy
              ? 'Converting…'
              : mode === 'sfnt-woff'
                ? 'Convert to WOFF'
                : 'Restore font'}
          </Button>
          {file && !busy && <Button onClick={() => clear()}>Clear font</Button>}
        </div>
        {busy && <LinearProgress sx={{ mt: 2 }} aria-label="Converting font" />}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
        {output && (
          <div className="font-converter-ready">
            <strong>Your font is ready.</strong>
            <span>
              {output.filename} · {(output.size / 1024).toFixed(1)} KiB
            </span>
            <Button
              component="a"
              href={output.url}
              download={output.filename}
              variant="outlined"
              startIcon={<DownloadOutlined />}
            >
              Download .{output.filename.split('.').pop()}
            </Button>
          </div>
        )}
      </section>
      <section
        className="font-converter-advanced"
        aria-label="Advanced font conversion"
      >
        <h3>WOFF2 and outline conversion</h3>
        <p>
          Convert WOFF2 to and from desktop fonts, or change CFF outlines to
          TrueType for a real OTF → TTF conversion.
        </p>
        <iframe
          title="WOFF2 and OTF to TTF converter"
          src={`${advancedBase}index.html`}
          sandbox="allow-scripts allow-downloads"
          referrerPolicy="no-referrer"
          loading="lazy"
        />
        <p className="font-converter-legal">
          This standalone converter uses Font Flux JS under GPL-3.0-only and
          brotli-wasm under Apache-2.0.{' '}
          <a href={`${advancedBase}converter-source.zip`} download>
            Download source and assets
          </a>
          {' · '}
          <a
            href={`${advancedBase}NOTICE.txt`}
            target="_blank"
            rel="noreferrer"
          >
            Attribution
          </a>
          {' · '}
          <a
            href={`${advancedBase}LICENSE-Font-Flux.txt`}
            target="_blank"
            rel="noreferrer"
          >
            Font Flux license
          </a>
          {' · '}
          <a
            href={`${advancedBase}LICENSE-Brotli.txt`}
            target="_blank"
            rel="noreferrer"
          >
            Brotli license
          </a>
        </p>
      </section>
      <details className="font-converter-help">
        <summary>Supported fonts and privacy</summary>
        <p>
          TTF/OTF SFNT → WOFF 1.0 and WOFF 1.0 → original TTF/OTF flavor are
          processed on this device. Font table lengths and checksums are
          verified. Compressed metadata and private tables are omitted from WOFF
          output. Inputs and expanded fonts are limited to 20 MiB.
        </p>
      </details>
    </div>
  );
}
