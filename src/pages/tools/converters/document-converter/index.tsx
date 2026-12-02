import { useEffect, useRef, useState } from 'react';
import { Alert, Button, LinearProgress } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import ArticleOutlined from '@mui/icons-material/ArticleOutlined';
import { convertDocument, DocumentMode, MAX_DOCUMENT_BYTES } from './service';
import './style.css';

const modes: {
  id: DocumentMode;
  label: string;
  detail: string;
  accept: string;
  target: string;
}[] = [
  {
    id: 'md-docx',
    label: 'Markdown → DOCX',
    detail: 'Headings, lists, and emphasis',
    accept: '.md,.markdown',
    target: 'DOCX'
  },
  {
    id: 'html-docx',
    label: 'HTML → DOCX',
    detail: 'Common text formatting',
    accept: '.html,.htm',
    target: 'DOCX'
  },
  {
    id: 'rtf-docx',
    label: 'RTF → DOCX',
    detail: 'Text and basic styling',
    accept: '.rtf',
    target: 'DOCX'
  },
  {
    id: 'txt-epub',
    label: 'TXT → EPUB',
    detail: 'Create a simple reflowable ebook',
    accept: '.txt',
    target: 'EPUB'
  }
];

export default function DocumentConverter() {
  const [mode, setMode] = useState<DocumentMode>('md-docx');
  const [file, setFile] = useState<File | null>(null);
  const [output, setOutput] = useState<{
    url: string;
    filename: string;
    size: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const outputUrl = useRef('');
  const active = modes.find((item) => item.id === mode)!;
  useEffect(
    () => () => {
      if (outputUrl.current) URL.revokeObjectURL(outputUrl.current);
    },
    []
  );

  const clear = (next = mode) => {
    if (outputUrl.current) URL.revokeObjectURL(outputUrl.current);
    outputUrl.current = '';
    setOutput(null);
    setFile(null);
    setError('');
    setNotice('');
    setMode(next);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
  };
  const choose = (next?: File) => {
    clear();
    if (!next) return;
    if (next.size > MAX_DOCUMENT_BYTES) {
      setError('Choose a document no larger than 10 MiB.');
      return;
    }
    setFile(next);
  };
  const run = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    setNotice('Converting on this device…');
    if (outputUrl.current) URL.revokeObjectURL(outputUrl.current);
    outputUrl.current = '';
    setOutput(null);
    try {
      const converted = await convertDocument(file, mode);
      const url = URL.createObjectURL(converted.blob);
      outputUrl.current = url;
      setOutput({
        url,
        filename: converted.filename,
        size: converted.blob.size
      });
      setNotice('Your document is ready to download.');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not convert this document.'
      );
      setNotice('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="document-converter">
      <header>
        <span className="eyebrow">GOOD WORDS, NEW WRAPPING</span>
        <h2>A fresh format for your writing.</h2>
        <p>
          Convert everyday documents and create a simple EPUB ebook in your
          browser.
        </p>
      </header>
      <nav
        className="document-converter-modes"
        aria-label="Document conversion"
      >
        {modes.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={mode === item.id}
            onClick={() => mode !== item.id && clear(item.id)}
          >
            <strong>{item.label}</strong>
            <span>{item.detail}</span>
          </button>
        ))}
      </nav>
      <section
        className="document-converter-panel"
        aria-label="Document input and conversion"
      >
        <h3>1. Choose a source document</h3>
        <div
          className={`document-converter-drop${dragging ? ' is-dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (event.dataTransfer.files.length !== 1) {
              setError('Choose one document at a time.');
              return;
            }
            choose(event.dataTransfer.files[0]);
          }}
        >
          <ArticleOutlined aria-hidden="true" />
          <strong>{file?.name || 'Drop your document here'}</strong>
          <span>{active.accept} · up to 10 MiB</span>
          <Button
            variant="outlined"
            startIcon={<UploadFileOutlined />}
            onClick={() => inputRef.current?.click()}
          >
            {file ? 'Choose another document' : 'Choose document'}
          </Button>
          <input
            ref={inputRef}
            hidden
            type="file"
            accept={active.accept}
            aria-label="Choose source document"
            onChange={(event) => {
              choose(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </div>
        {file && (
          <p className="document-converter-note">
            {mode === 'txt-epub'
              ? 'Blank lines split the text into paragraphs. The EPUB includes a title, one chapter, and a simple table of contents.'
              : 'Common text formatting is preserved. Complex layouts, images, tables, embedded media, and page styling may be simplified or omitted.'}
          </p>
        )}
        <div className="document-converter-actions">
          <Button
            variant="contained"
            disabled={!file || busy}
            onClick={() => void run()}
          >
            {busy ? 'Converting…' : `Convert to ${active.target}`}
          </Button>
          {file && <Button onClick={() => clear()}>Clear document</Button>}
        </div>
        {busy && (
          <LinearProgress sx={{ mt: 2 }} aria-label="Converting document" />
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
        <p role="status" className="document-converter-status">
          {notice}
        </p>
        {output && (
          <div className="document-converter-ready">
            <strong>Your {active.target} file is ready.</strong>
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
              Download .{active.target.toLowerCase()}
            </Button>
          </div>
        )}
      </section>
      <details className="document-converter-help">
        <summary>Formatting and file limits</summary>
        <p>
          Markdown, HTML, and RTF conversions preserve common paragraphs,
          headings, lists, links as text, and basic emphasis. Page layout,
          comments, tracked changes, images, and embedded objects are not
          carried over. HTML is sanitized before conversion.
        </p>
        <p>
          TXT to EPUB makes a simple reflowable EPUB 3 book with one chapter. It
          does not import images, styling, or metadata from another book. Files
          are limited to 10 MiB. Processing stays on this device.
        </p>
      </details>
    </div>
  );
}
