import { useEffect, useRef, useState } from 'react';
import { Alert, Button, LinearProgress } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import ImageOutlined from '@mui/icons-material/ImageOutlined';
import { convertImage, ImageMode, ImageOutput } from './service';
import './style.css';

const modes: {
  id: ImageMode;
  label: string;
  detail: string;
  accept: string;
  target: string;
}[] = [
  {
    id: 'webp-png',
    label: 'WebP → PNG',
    detail: 'Convert a WebP image',
    accept: 'image/webp,.webp',
    target: 'PNG'
  },
  {
    id: 'avif-png',
    label: 'AVIF → PNG',
    detail: 'Make an AVIF image easier to share',
    accept: 'image/avif,.avif',
    target: 'PNG'
  },
  {
    id: 'svg-png',
    label: 'SVG → PNG',
    detail: 'Turn a vector image into a PNG',
    accept: 'image/svg+xml,.svg',
    target: 'PNG'
  },
  {
    id: 'gif-webp',
    label: 'GIF → WebP',
    detail: 'Create WebP from the first GIF frame',
    accept: 'image/gif,.gif',
    target: 'WebP'
  },
  {
    id: 'base64',
    label: 'Image → Base64',
    detail: 'Encode any supported image as text',
    accept: 'image/*',
    target: 'Base64'
  }
];
const PREVIEW_LIMIT = 60000;

export default function ImageFormatTools() {
  const [mode, setMode] = useState<ImageMode>('webp-png');
  const [input, setInput] = useState<File | null>(null);
  const [result, setResult] = useState<ImageOutput | null>(null);
  const [resultUrl, setResultUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const resultUrlRef = useRef('');
  const active = modes.find((item) => item.id === mode)!;

  useEffect(
    () => () => {
      revision.current++;
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    },
    []
  );

  const reset = (nextMode = mode) => {
    revision.current++;
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = '';
    setResultUrl('');
    setMode(nextMode);
    setInput(null);
    setResult(null);
    setBusy(false);
    setError('');
    setNotice('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const convert = async () => {
    if (!input || busy) return;
    const current = ++revision.current;
    setBusy(true);
    setError('');
    setNotice('Converting on this device…');
    setResult(null);
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = '';
    setResultUrl('');
    try {
      const output = await convertImage(input, mode);
      if (current !== revision.current) return;
      const url = URL.createObjectURL(output.blob);
      resultUrlRef.current = url;
      setResult(output);
      setResultUrl(url);
      setNotice(`Your ${active.target} file is ready to download.`);
    } catch (reason) {
      if (current === revision.current) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'Could not convert this image.'
        );
        setNotice('');
      }
    } finally {
      if (current === revision.current) setBusy(false);
    }
  };

  const copy = async () => {
    if (!result?.text) return;
    try {
      if (!navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(result.text);
      setNotice('Full Base64 text copied to the clipboard.');
    } catch {
      setNotice(
        'Copy is unavailable in this browser. Download the full Base64 text instead.'
      );
    }
  };

  return (
    <div className="image-format-tools">
      <div className="image-format-intro">
        <span className="eyebrow">YOUR IMAGE. YOUR FORMAT.</span>
        <h2>Images, ready for what’s next.</h2>
        <p>Convert images in your browser. Files stay on your device.</p>
      </div>
      <div className="image-format-modes" aria-label="Image conversion">
        {modes.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={mode === item.id}
            onClick={() => mode !== item.id && reset(item.id)}
          >
            <strong>{item.label}</strong>
            <span>{item.detail}</span>
          </button>
        ))}
      </div>
      <div className="image-format-workspace">
        <section className="image-format-panel" aria-label="Source image">
          <h3>1. Choose your image</h3>
          <div
            className={`image-format-dropzone${dragging ? ' is-dragging' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (event.dataTransfer.files.length !== 1) {
                setError('Choose one image at a time.');
                return;
              }
              reset();
              setInput(event.dataTransfer.files[0]);
            }}
          >
            <ImageOutlined aria-hidden="true" />
            <strong>{input?.name || 'Drop your image here'}</strong>
            <span>
              {active.accept
                .split(',')
                .map((x) =>
                  x.replace('image/', '').replace('.', '').toUpperCase()
                )
                .join(' · ')}{' '}
              · up to 25 MiB
            </span>
            <Button
              variant="outlined"
              startIcon={<UploadFileOutlined />}
              onClick={() => inputRef.current?.click()}
            >
              {input ? 'Choose another image' : 'Choose image'}
            </Button>
            <input
              ref={inputRef}
              hidden
              type="file"
              accept={active.accept}
              aria-label="Choose image file"
              onChange={(event) => {
                reset();
                setInput(event.target.files?.[0] || null);
              }}
            />
          </div>
          <p className="image-format-note">
            Choosing another format or image clears the previous result.
          </p>
          {input && (
            <Button size="small" onClick={() => reset()}>
              Clear image
            </Button>
          )}
          {busy && (
            <LinearProgress
              aria-label="Converting image"
              sx={{ my: 2, borderRadius: 2 }}
            />
          )}
        </section>
        <section
          className="image-format-panel image-format-result"
          aria-label="Converted image"
        >
          <h3>2. Your {active.target} file</h3>
          {result && resultUrl ? (
            <>
              {result.text ? (
                <label className="image-format-preview-label">
                  <span>
                    Base64 preview · {result.text.length.toLocaleString()}{' '}
                    characters
                  </span>
                  <textarea
                    readOnly
                    spellCheck={false}
                    value={result.text.slice(0, PREVIEW_LIMIT)}
                    aria-label="Base64 text preview"
                  />
                  {result.text.length > PREVIEW_LIMIT && (
                    <p className="image-format-note">
                      Showing the first 60,000 characters. Download or copy to
                      get the complete result.
                    </p>
                  )}
                </label>
              ) : (
                <div className="image-format-image-preview">
                  <img
                    src={resultUrl}
                    alt={`Converted preview of ${input?.name || 'image'}`}
                  />
                </div>
              )}
              {mode === 'gif-webp' && (
                <Alert severity="info" sx={{ mt: 2 }}>
                  This browser converter uses the first GIF frame. Animation is
                  not preserved.
                </Alert>
              )}
              <div className="image-format-actions">
                <Button
                  variant="contained"
                  startIcon={<DownloadOutlined />}
                  component="a"
                  href={resultUrl}
                  download={result.filename}
                >
                  Download .
                  {mode === 'base64' ? 'txt' : active.target.toLowerCase()}
                </Button>
                {result.text && (
                  <Button
                    startIcon={<ContentCopyOutlined />}
                    onClick={() => void copy()}
                  >
                    Copy Base64
                  </Button>
                )}
              </div>
            </>
          ) : (
            <div className="image-format-empty">
              <ImageOutlined aria-hidden="true" />
              <span>Your converted image will appear here.</span>
            </div>
          )}
        </section>
      </div>
      <div className="image-format-convert-row">
        <Button
          variant="contained"
          disabled={!input || busy}
          onClick={() => void convert()}
        >
          {busy ? 'Converting…' : `Convert to ${active.target}`}
        </Button>
      </div>
      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}
      <p role="status" className="image-format-status">
        {notice}
      </p>
      <details className="image-format-help">
        <summary>Formats, privacy, and limits</summary>
        <p>
          WebP → PNG, AVIF → PNG, SVG → PNG, GIF → WebP, and image → Base64 run
          in your browser. AVIF decoding depends on your browser. SVG external
          resources and active content are removed before it is rasterized.
          Output is limited to images up to 12,000 × 12,000 pixels and 40
          megapixels; input files can be up to 25 MiB.
        </p>
        <p>
          GIF → WebP converts the first frame to a still image. Animation and
          timing are not preserved. Use the animated preview elsewhere if you
          need to check the original GIF before conversion.
        </p>
      </details>
    </div>
  );
}
