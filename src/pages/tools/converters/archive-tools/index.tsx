import { useEffect, useRef, useState } from 'react';
import { Alert, Button, LinearProgress } from '@mui/material';
import FolderZipOutlined from '@mui/icons-material/FolderZipOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import FolderOutlined from '@mui/icons-material/FolderOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import { MAX_INPUT_BYTES } from './shared';
import {
  ArchiveMode,
  ArchiveSummary,
  ExportFormat,
  WorkerRequest,
  WorkerResponse
} from './types';
import './style.css';

const modes: {
  id: ArchiveMode;
  label: string;
  description: string;
  accept: string;
  target: ExportFormat;
}[] = [
  {
    id: 'zip-tar',
    label: 'ZIP → TAR',
    description: 'Keep your files together',
    accept: '.zip',
    target: 'tar'
  },
  {
    id: 'tar-zip',
    label: 'TAR → ZIP',
    description: 'Pack, compress, and share',
    accept: '.tar',
    target: 'zip'
  },
  {
    id: 'tar-gz',
    label: 'TAR → GZ',
    description: 'Compress to .tar.gz',
    accept: '.tar',
    target: 'tar.gz'
  },
  {
    id: 'extract',
    label: 'Extract files',
    description: 'Open ZIP, TAR, or TAR.GZ',
    accept: '.zip,.tar,.tar.gz,.tgz',
    target: 'zip'
  }
];
const PAGE_SIZE = 50;

function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function downloadFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ArchiveTools() {
  const [mode, setMode] = useState<ArchiveMode>('zip-tar');
  const [filename, setFilename] = useState('');
  const [summary, setSummary] = useState<ArchiveSummary | null>(null);
  const [result, setResult] = useState<{
    url: string;
    filename: string;
    size: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const resultUrl = useRef('');
  const active = modes.find((item) => item.id === mode)!;
  const entries = summary?.entries || [];
  const filtered = entries.filter((entry) =>
    entry.path.toLowerCase().includes(search.toLowerCase())
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const fileCount = entries.filter((entry) => !entry.directory).length;

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    },
    []
  );

  const clearResult = () => {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    resultUrl.current = '';
    setResult(null);
  };
  const reset = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    clearResult();
    setSummary(null);
    setFilename('');
    setError('');
    setStatus('');
    setBusy(false);
    setSearch('');
    setPage(0);
    setDragging(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const openFile = (file?: File) => {
    if (!file) return;
    reset();
    if (file.size > MAX_INPUT_BYTES) {
      setError('Choose an archive no larger than 50 MiB.');
      return;
    }
    setFilename(file.name);
    setBusy(true);
    setStatus('Opening your archive…');
    try {
      const worker = new Worker(
        new URL('./archive.worker.ts', import.meta.url),
        { type: 'module' }
      );
      workerRef.current = worker;
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (workerRef.current !== worker) return;
        if (data.type === 'progress') {
          setStatus(data.message);
          return;
        }
        setBusy(false);
        if (data.type === 'opened') {
          setSummary(data.summary);
          setStatus(
            'Archive checked. Browse the contents or create your download.'
          );
        } else if (data.type === 'result') {
          clearResult();
          const url = URL.createObjectURL(data.blob);
          resultUrl.current = url;
          setResult({ url, filename: data.filename, size: data.blob.size });
          setStatus('Your archive is ready to download.');
        } else if (data.type === 'file') {
          downloadFile(data.blob, data.filename);
          setStatus(`Download prepared: ${data.filename}`);
        } else {
          setError(data.message);
          setStatus('');
        }
      };
      worker.onerror = () => {
        if (workerRef.current !== worker) return;
        reset();
        setError(
          'Archive processing stopped. Try a smaller archive or reload this page.'
        );
      };
      worker.postMessage({ type: 'open', file, mode } satisfies WorkerRequest);
    } catch {
      reset();
      setError(
        'Background processing is unavailable. Try a current browser with web workers enabled.'
      );
    }
  };

  const send = (request: WorkerRequest) => {
    if (!workerRef.current || busy || !summary) return;
    setError('');
    if (request.type === 'export') clearResult();
    setBusy(true);
    setStatus(
      request.type === 'download'
        ? 'Preparing file download…'
        : 'Creating your archive…'
    );
    workerRef.current.postMessage(request);
  };

  return (
    <div className="archive-tools">
      <div className="archive-intro">
        <span className="eyebrow">LESS PACKING. MORE DOING.</span>
        <h2>A new format for your files.</h2>
        <p>
          Convert archives or take out just what you need. Your files stay on
          your device.
        </p>
      </div>
      <div className="archive-modes" aria-label="Archive action">
        {modes.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={mode === item.id}
            onClick={() => {
              if (mode !== item.id) {
                reset();
                setMode(item.id);
              }
            }}
          >
            <strong>{item.label}</strong>
            <span>{item.description}</span>
          </button>
        ))}
      </div>
      <div className="archive-workspace">
        <section className="archive-panel" aria-label="Source archive">
          <h3>1. Choose your archive</h3>
          <div
            className={`archive-dropzone${dragging ? ' is-dragging' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (event.dataTransfer.files.length !== 1) {
                setError('Choose one archive at a time.');
                return;
              }
              openFile(event.dataTransfer.files[0]);
            }}
          >
            <FolderZipOutlined
              className="archive-upload-icon"
              aria-hidden="true"
            />
            <strong>{filename || 'Drop your archive here'}</strong>
            <span>{active.accept.replace(/,/g, ' · ')} · up to 50 MiB</span>
            <Button
              variant="outlined"
              startIcon={<UploadFileOutlined />}
              onClick={() => inputRef.current?.click()}
            >
              {filename ? 'Choose another file' : 'Choose file'}
            </Button>
            <input
              ref={inputRef}
              hidden
              type="file"
              accept={active.accept}
              aria-label="Choose archive file"
              onChange={(event) => {
                openFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </div>
          <p className="archive-note">
            Choosing another file or action clears the current result.
          </p>
          {busy && (
            <LinearProgress
              aria-label="Processing archive"
              sx={{ my: 2, borderRadius: 2 }}
            />
          )}
          {(filename || busy) && (
            <Button
              size="small"
              onClick={() => {
                reset();
                setStatus('Archive cleared.');
              }}
            >
              {busy ? 'Cancel processing' : 'Clear archive'}
            </Button>
          )}
        </section>
        <section
          className="archive-panel archive-output"
          aria-label="Archive download"
        >
          <h3>
            2. {mode === 'extract' ? 'Get your files' : 'Create your download'}
          </h3>
          <p>
            {mode === 'extract'
              ? 'Download individual files from the list below, or bundle everything into a ZIP with folders preserved.'
              : mode === 'tar-gz'
                ? 'Compress your TAR into a .tar.gz archive. The original TAR contents and metadata are kept.'
                : 'Keep file contents, folder paths, and empty folders together in a new archive.'}
          </p>
          {summary ? (
            <div className="archive-stats">
              <div>
                <strong>{fileCount.toLocaleString()}</strong>
                <span>files</span>
              </div>
              <div>
                <strong>{(entries.length - fileCount).toLocaleString()}</strong>
                <span>folders</span>
              </div>
              <div>
                <strong>{sizeLabel(summary.totalBytes)}</strong>
                <span>file contents</span>
              </div>
            </div>
          ) : (
            <div className="archive-empty-output">
              <FolderZipOutlined aria-hidden="true" />
              <span>Your archive summary will appear here.</span>
            </div>
          )}
          <Button
            variant="contained"
            disabled={!summary || busy}
            onClick={() => send({ type: 'export', format: active.target })}
          >
            {mode === 'extract'
              ? 'Bundle all as ZIP'
              : `Convert to ${active.target.toUpperCase()}`}
          </Button>
          {result && (
            <div className="archive-ready">
              <strong>Ready to download</strong>
              <span>
                {result.filename} · {sizeLabel(result.size)}
              </span>
              <Button
                component="a"
                href={result.url}
                download={result.filename}
                variant="outlined"
                startIcon={<DownloadOutlined />}
              >
                Download .{active.target}
              </Button>
            </div>
          )}
        </section>
      </div>
      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}
      <p className="archive-status" role="status">
        {status}
      </p>
      {summary && (
        <section
          className="archive-panel archive-contents"
          aria-label="Archive contents"
        >
          <div className="archive-contents-heading">
            <div>
              <h3>Inside your archive</h3>
              <p>
                {summary.format.toUpperCase()} ·{' '}
                {entries.length.toLocaleString()} entries
              </p>
            </div>
            <label>
              <span>Find a file or folder</span>
              <input
                type="search"
                value={search}
                placeholder="Search by name…"
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
              />
            </label>
          </div>
          {entries.length === 0 ? (
            <p className="archive-note">
              This is an empty archive. You can still convert it.
            </p>
          ) : filtered.length === 0 ? (
            <p className="archive-note">
              No files or folders match your search.
            </p>
          ) : (
            <ul className="archive-file-list">
              {visible.map((entry) => (
                <li key={entry.path}>
                  {entry.directory ? (
                    <FolderOutlined aria-hidden="true" />
                  ) : (
                    <DescriptionOutlined aria-hidden="true" />
                  )}
                  <span className="archive-file-path">{entry.path}</span>
                  <span className="archive-file-size">
                    {entry.directory ? 'Folder' : sizeLabel(entry.size)}
                  </span>
                  {!entry.directory && (
                    <Button
                      size="small"
                      disabled={busy}
                      aria-label={`Download ${entry.path}`}
                      onClick={() =>
                        send({ type: 'download', path: entry.path })
                      }
                    >
                      <DownloadOutlined fontSize="small" />
                      <span className="archive-file-download-label">
                        Download
                      </span>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {filtered.length > PAGE_SIZE && (
            <div className="archive-pagination">
              <Button
                disabled={page === 0}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous
              </Button>
              <span>
                Page {page + 1} of {pageCount}
              </span>
              <Button
                disabled={page + 1 >= pageCount}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </Button>
            </div>
          )}
          <p className="archive-note">
            Individual downloads use the file name only. Download as ZIP to keep
            the folder structure.
          </p>
        </section>
      )}
      <details className="archive-help">
        <summary>Supported archives and limits</summary>
        <p>
          Open ZIP, TAR, TAR.GZ, and TGZ files. GZ here means a compressed TAR
          archive, not a standalone compressed file. RAR, 7Z, ZIP64, split
          archives, and password-protected files are not supported.
        </p>
        <p>
          Each input can be up to 50 MiB, with at most 2,000 entries and 100 MiB
          of file contents. The expanded TAR or generated archive can be up to
          110 MiB. File names must be UTF-8 and portable across operating
          systems. Unsafe paths, duplicate names, links, special files, and
          sparse files are rejected.
        </p>
        <p>
          ZIP ↔ TAR keeps regular files and folders. Permissions, ownership,
          archive comments, and extended file attributes are not carried over;
          modification times may be rounded. TAR → GZ preserves the original TAR
          bytes. GZIP requires browser compression support.
        </p>
      </details>
    </div>
  );
}
