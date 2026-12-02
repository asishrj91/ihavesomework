import { useRef, useState } from 'react';
import { Alert, Button, LinearProgress } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import ViewInArOutlined from '@mui/icons-material/ViewInArOutlined';
import { convertModel } from './service';
import './style.css';

const modes = [
  {
    id: 'obj-stl',
    label: 'OBJ → STL',
    format: '.obj',
    note: 'Export triangular geometry',
    target: 'STL'
  },
  {
    id: 'stl-obj',
    label: 'STL → OBJ',
    format: '.stl',
    note: 'Make a mesh into text',
    target: 'OBJ'
  },
  {
    id: 'gltf-glb',
    label: 'glTF → GLB',
    format: '.gltf',
    note: 'Bundle an embedded scene',
    target: 'GLB'
  },
  {
    id: 'glb-gltf',
    label: 'GLB → glTF',
    format: '.glb',
    note: 'Unpack a binary scene',
    target: 'glTF'
  }
] as const;
type Mode = (typeof modes)[number]['id'];
const MAX_MODEL_BYTES = 25 * 1024 * 1024;

export default function ModelConverter() {
  const [mode, setMode] = useState<Mode>('obj-stl');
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
  const current = modes.find((item) => item.id === mode)!;

  const clear = (next = mode) => {
    if (output) URL.revokeObjectURL(output.url);
    setOutput(null);
    setError('');
    setFile(null);
    setBusy(false);
    setMode(next);
    if (ref.current) ref.current.value = '';
  };
  const choose = (next?: File) => {
    clear();
    if (!next) return;
    if (next.size > MAX_MODEL_BYTES) {
      setError('Choose a 3D model no larger than 25 MiB.');
      return;
    }
    setFile(next);
  };
  const run = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    if (output) URL.revokeObjectURL(output.url);
    setOutput(null);
    try {
      const converted = await convertModel(file, mode);
      const url = URL.createObjectURL(converted.blob);
      setOutput({
        url,
        filename: converted.filename,
        size: converted.blob.size
      });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not convert this model.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="model-converter">
      <header>
        <span className="eyebrow">MESHES MEET IN THE MIDDLE</span>
        <h2>A new format for your 3D model.</h2>
        <p>
          Convert supported model files in your browser. Your model stays on
          your device.
        </p>
      </header>
      <nav className="model-converter-modes" aria-label="3D model conversion">
        {modes.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={mode === item.id}
            onClick={() => mode !== item.id && clear(item.id)}
          >
            <strong>{item.label}</strong>
            <span>{item.note}</span>
          </button>
        ))}
      </nav>
      <section className="model-converter-panel">
        <div
          className={`model-converter-drop${dragging ? ' is-dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (event.dataTransfer.files.length !== 1) {
              setError('Choose one model at a time.');
              return;
            }
            choose(event.dataTransfer.files[0]);
          }}
        >
          <ViewInArOutlined aria-hidden="true" />
          <strong>{file?.name || 'Drop your model here'}</strong>
          <span>{current.format} · up to 25 MiB</span>
          <Button
            variant="outlined"
            startIcon={<UploadFileOutlined />}
            onClick={() => ref.current?.click()}
          >
            {file ? 'Choose another model' : 'Choose model'}
          </Button>
          <input
            ref={ref}
            hidden
            type="file"
            accept={current.format}
            aria-label="Choose 3D model"
            onChange={(event) => {
              choose(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </div>
        {file && (
          <p className="model-converter-note">
            OBJ → STL and STL → OBJ preserve triangle geometry. Materials,
            textures, vertex colors, and scene data are not included in these
            mesh formats.
          </p>
        )}
        <div className="model-converter-actions">
          <Button
            variant="contained"
            disabled={!file || busy}
            onClick={() => void run()}
          >
            {busy ? 'Converting…' : `Convert to ${current.target}`}
          </Button>
          {file && <Button onClick={() => clear()}>Clear model</Button>}
        </div>
        {busy && (
          <LinearProgress sx={{ mt: 2 }} aria-label="Converting model" />
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
        {output && (
          <div className="model-converter-ready">
            <strong>Your model is ready.</strong>
            <span>
              {output.filename} · {(output.size / 1024).toFixed(1)} KiB
            </span>
            <Button
              variant="outlined"
              component="a"
              href={output.url}
              download={output.filename}
              startIcon={<DownloadOutlined />}
            >
              Download .{current.target.toLowerCase()}
            </Button>
          </div>
        )}
      </section>
      <details className="model-converter-help">
        <summary>Supported geometry and model limits</summary>
        <p>
          OBJ ↔ STL handles vertices and polygon faces, triangulating polygons
          into facets. STL output is binary. OBJ/STL does not retain materials
          or textures. Inputs are limited to 25 MiB and 500,000 triangles.
        </p>
        <p>
          glTF/GLB conversion supports glTF 2.0 with embedded data URIs and at
          most one geometry buffer. External image or geometry files, required
          extensions, and multi-file asset folders are not supported. Embedded
          images are retained when converting GLB to glTF.
        </p>
      </details>
    </div>
  );
}
