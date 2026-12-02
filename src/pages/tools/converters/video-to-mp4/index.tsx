import { useEffect, useRef, useState } from 'react';
import { Alert, Button, LinearProgress } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import MovieOutlined from '@mui/icons-material/MovieOutlined';
import { convertVideoToMp4, MAX_VIDEO_BYTES } from './service';
import './style.css';

export default function VideoToMp4() {
  const [input, setInput] = useState<File | null>(null);
  const [output, setOutput] = useState<File | null>(null);
  const [outputUrl, setOutputUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef('');
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    []
  );

  const choose = (file?: File) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = '';
    setOutputUrl('');
    setOutput(null);
    setInput(file || null);
    setError('');
    if (file && file.size > MAX_VIDEO_BYTES) {
      setInput(null);
      setError('Choose a video no larger than 150 MiB.');
    }
  };
  const run = async () => {
    if (!input || busy) return;
    setBusy(true);
    setError('');
    setOutput(null);
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = '';
    setOutputUrl('');
    try {
      const result = await convertVideoToMp4(input);
      const url = URL.createObjectURL(result);
      urlRef.current = url;
      setOutput(result);
      setOutputUrl(url);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not convert this video. Try another codec or a smaller file.'
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="video-mp4-tool">
      <header>
        <span className="eyebrow">MAKE IT PLAY JUST ABOUT ANYWHERE</span>
        <h2>Your video, ready for MP4.</h2>
        <p>
          Convert MOV, MKV, or WebM in your browser. Files stay on your device.
        </p>
      </header>
      <section className="video-mp4-panel" aria-label="Video conversion">
        <div
          className={`video-mp4-drop${dragging ? ' is-dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (event.dataTransfer.files.length !== 1) {
              setError('Choose one video at a time.');
              return;
            }
            choose(event.dataTransfer.files[0]);
          }}
        >
          <MovieOutlined aria-hidden="true" />
          <strong>{input?.name || 'Drop your video here'}</strong>
          <span>MOV · MKV · WebM · up to 150 MiB</span>
          <Button
            variant="outlined"
            startIcon={<UploadFileOutlined />}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {input ? 'Choose another video' : 'Choose video'}
          </Button>
          <input
            ref={inputRef}
            hidden
            type="file"
            accept=".mov,.mkv,.webm,video/quicktime,video/x-matroska,video/webm"
            aria-label="Choose video file"
            onChange={(event) => {
              choose(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </div>
        <div className="video-mp4-details">
          <strong>MP4 output</strong>
          <span>
            H.264 video · AAC audio · 128 kb/s · compatible pixel format
          </span>
          <span>
            Video is re-encoded, so processing may take a while. Large files
            need more memory and battery.
          </span>
        </div>
        <div className="video-mp4-actions">
          <Button
            variant="contained"
            disabled={!input || busy}
            onClick={() => void run()}
          >
            {busy ? 'Converting video…' : 'Convert to MP4'}
          </Button>
          {input && !busy && (
            <Button onClick={() => choose()}>Clear video</Button>
          )}
        </div>
        {busy && (
          <>
            <LinearProgress sx={{ mt: 2 }} aria-label="Converting video" />
            <p className="video-mp4-status" role="status">
              Loading the browser video engine and converting. Keep this tab
              open.
            </p>
          </>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
        {output && outputUrl && (
          <div className="video-mp4-ready">
            <strong>Your MP4 is ready.</strong>
            <span>
              {output.name} · {(output.size / (1024 * 1024)).toFixed(1)} MiB
            </span>
            <Button
              variant="outlined"
              component="a"
              href={outputUrl}
              download={output.name}
              startIcon={<DownloadOutlined />}
            >
              Download MP4
            </Button>
          </div>
        )}
      </section>
      <details className="video-mp4-help">
        <summary>Video compatibility and limits</summary>
        <p>
          Conversion uses the bundled FFmpeg WebAssembly engine and re-encodes
          video as H.264 and audio as AAC. Unusual input codecs may not be
          included. Processing happens on this device and is limited to 150 MiB
          per source; available memory, CPU, and battery affect speed and
          success.
        </p>
        <p>
          The FFmpeg core is loaded by the existing app integration on first
          use. An internet connection may be needed the first time it loads.
        </p>
      </details>
    </div>
  );
}
