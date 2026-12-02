import { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  IconButton,
  LinearProgress,
  Menu,
  MenuItem,
  Slider,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import MovieCreationOutlined from '@mui/icons-material/MovieCreationOutlined';
import MusicNoteOutlined from '@mui/icons-material/MusicNoteOutlined';
import ImageOutlined from '@mui/icons-material/ImageOutlined';
import UndoOutlined from '@mui/icons-material/UndoOutlined';
import RedoOutlined from '@mui/icons-material/RedoOutlined';
import CropFreeOutlined from '@mui/icons-material/CropFreeOutlined';
import CropOutlined from '@mui/icons-material/CropOutlined';
import TextFieldsOutlined from '@mui/icons-material/TextFieldsOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { ToolComponentProps } from '@tools/defineTool';
import JSZip from 'jszip';
import { resetFFmpeg } from 'lib/ffmpeg';
import {
  AudioLayer,
  ExportSettings,
  ImageLayer,
  MotionKeyframe,
  ImageShape,
  ImageStyle,
  exportTimeline,
  createPreviewProxy,
  MAX_PROJECT_BYTES,
  MAX_TIMELINE_SECONDS,
  MAX_AUDIO_LAYERS,
  MAX_VIDEO_LAYERS,
  MAX_IMAGE_LAYERS,
  TextLayer,
  TimelineProject,
  VideoLayer,
  VideoEffect,
  TransitionEffect
} from './service';
import './style.css';

type VideoTrack = VideoLayer & { url: string; previewUrl?: string };
type AudioTrack = AudioLayer & { url: string };
type ImageTrack = ImageLayer & { url: string };
type EditorSnapshot = { primary: VideoTrack | null; overlay: VideoTrack | null; extraVideos: VideoTrack[]; image: ImageTrack | null; extraImages: ImageTrack[]; audio: (AudioTrack | null)[]; text: TextLayer[] };
type TimelineClipTarget = { kind: 'video'; track: 'primary' } | { kind: 'video'; track: 'overlay' } | { kind: 'video'; track: 'extra'; index: number } | { kind: 'image'; index?: number } | { kind: 'audio'; index: number } | { kind: 'text'; id: string };
type TimelineClipDrag = { target: TimelineClipTarget; edge: 'move' | 'start' | 'end'; pointerId: number; startX: number; railWidth: number; timelineDuration: number; initialStart: number; initialEnd: number; initialTrimStart: number; initialTrimEnd: number; sourceDuration: number };
type CropGeometry = { left: number; top: number; width: number; height: number; contentWidth: number; contentHeight: number };

function getCropGeometry(videoWidth: number, videoHeight: number, zoom: number, cropX: number, cropY: number, frameWidth: number, frameHeight: number, cropWidth?: number, cropHeight?: number, canvasAspect = 9 / 16): CropGeometry {
  const targetAspect = canvasAspect * frameWidth / frameHeight;
  const aspect = videoWidth > 0 && videoHeight > 0 ? videoWidth / videoHeight : targetAspect;
  const contentWidth = Math.min(100, (aspect / targetAspect) * 100);
  const contentHeight = Math.min(100, (targetAspect / aspect) * 100);
  const size = Math.min(contentWidth, contentHeight) / Math.max(1, zoom);
  const width = Math.min(contentWidth, cropWidth || size);
  const height = Math.min(contentHeight, cropHeight || size);
  return {
    left: (100 - contentWidth) / 2 + (contentWidth - width) * cropX / 100,
    top: (100 - contentHeight) / 2 + (contentHeight - height) * cropY / 100,
    width,
    height,
    contentWidth,
    contentHeight
  };
}

const MAX_CAPTIONS = 20;
const EXPORT_PRESETS: Array<{ id: string; label: string; settings: ExportSettings }> = [
  { id: 'vertical-hd', label: 'YouTube Shorts · 9:16 · 1080 × 1920 · 30 fps', settings: { width: 1080, height: 1920, fps: 30 } },
  { id: 'instagram-reels', label: 'Instagram Reels · 9:16 · 1080 × 1920 · 30 fps', settings: { width: 1080, height: 1920, fps: 30 } },
  { id: 'tiktok', label: 'TikTok · 9:16 · 1080 × 1920 · 30 fps', settings: { width: 1080, height: 1920, fps: 30 } },
  { id: 'whatsapp-status', label: 'WhatsApp Status · 9:16 · 1080 × 1920 · 30 fps', settings: { width: 1080, height: 1920, fps: 30 } },
  { id: 'vertical-720', label: 'Vertical · 720 × 1280 · 30 fps', settings: { width: 720, height: 1280, fps: 30 } },
  { id: 'vertical-60', label: 'Vertical smooth · 1080 × 1920 · 60 fps', settings: { width: 1080, height: 1920, fps: 60 } },
  { id: 'portrait-feed', label: 'Portrait feed · 4:5 · 1080 × 1350 · 30 fps', settings: { width: 1080, height: 1350, fps: 30 } },
  { id: 'square', label: 'Square · 1080 × 1080 · 30 fps', settings: { width: 1080, height: 1080, fps: 30 } },
  { id: 'landscape', label: 'Landscape · 1920 × 1080 · 30 fps', settings: { width: 1920, height: 1080, fps: 30 } }
];
const MAX_TRACK_ASSET_BYTES = 150 * 1024 * 1024;

function formatTime(value: number): string {
  const safe = Math.max(0, Math.floor(value));
  return Math.floor(safe / 60) + ':' + String(safe % 60).padStart(2, '0');
}

function sizeLabel(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1) + ' MiB';
}

function imageShapeClip(shape: ImageShape | undefined, frameWidth = 100, frameHeight = 100): string {
  if (shape === 'rounded') return 'inset(0 round 14%)';
  if (shape === 'circle') {
    const aspect = frameWidth * 9 / (frameHeight * 16);
    const rx = 50 * Math.min(1, 1 / aspect);
    const ry = 50 * Math.min(1, aspect);
    return 'ellipse(' + rx + '% ' + ry + '% at 50% 50%)';
  }
  if (shape === 'oval') return 'ellipse(50% 50% at 50% 50%)';
  if (shape === 'diamond') return 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)';
  if (shape === 'hexagon') return 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)';
  return 'inset(0)';
}

function imageShapePath(shape: ImageShape | undefined, frameWidth = 100, frameHeight = 100): string {
  if (shape === 'rounded') return 'M14 2 H86 Q98 2 98 14 V86 Q98 98 86 98 H14 Q2 98 2 86 V14 Q2 2 14 2 Z';
  if (shape === 'circle' || shape === 'oval') {
    const aspect = frameWidth * 9 / (frameHeight * 16);
    const rx = shape === 'circle' ? 47 * Math.min(1, 1 / aspect) : 47;
    const ry = shape === 'circle' ? 47 * Math.min(1, aspect) : 47;
    return 'M50 ' + (50 - ry) + ' A' + rx + ' ' + ry + ' 0 1 0 50 ' + (50 + ry) + ' A' + rx + ' ' + ry + ' 0 1 0 50 ' + (50 - ry) + ' Z';
  }
  if (shape === 'diamond') return 'M50 3 L97 50 L50 97 L3 50 Z';
  if (shape === 'hexagon') return 'M26 3 H74 L97 50 L74 97 H26 L3 50 Z';
  return 'M2 2 H98 V98 H2 Z';
}

function imageStyleFilter(style: ImageStyle | undefined, borderColor = '#ffffff'): string {
  if (style === 'shadow') return 'drop-shadow(0 4px 8px rgba(12, 12, 25, .42))';
  if (style === 'polaroid') return 'contrast(1.04) saturate(.86) sepia(.08) drop-shadow(0 4px 7px rgba(12, 12, 25, .35))';
  if (style === 'glow') return 'drop-shadow(0 0 7px ' + borderColor + ')';
  return 'none';
}

function imageBorderWidth(layer: ImageTrack): number {
  return Math.max(layer.imageBorderWidth || 0, layer.imageStyle === 'polaroid' ? 3 : 0);
}

export default function ReelsCreator(_props: ToolComponentProps) {
  const [primary, setPrimary] = useState<VideoTrack | null>(null);
  const [overlay, setOverlay] = useState<VideoTrack | null>(null);
  const [extraVideos, setExtraVideos] = useState<VideoTrack[]>([]);
  const [imageLayer, setImageLayer] = useState<ImageTrack | null>(null);
  const [extraImages, setExtraImages] = useState<ImageTrack[]>([]);
  const [selectedImage, setSelectedImage] = useState(false);
  const [audioTracks, setAudioTracks] = useState<(AudioTrack | null)[]>([null, null, null, null]);
  const [textTracks, setTextTracks] = useState<TextLayer[]>([]);
  const [selectedTextTrackId, setSelectedTextTrackId] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [selectedTimelineClips, setSelectedTimelineClips] = useState<string[]>([]);
  const [previewQuality, setPreviewQuality] = useState<'full' | 'half' | 'quarter'>('full');
  const [coverImage, setCoverImage] = useState('');
  const [coverFrameTime, setCoverFrameTime] = useState<number | null>(null);
  const [proxyBusy, setProxyBusy] = useState(false);
  const [proxyProgress, setProxyProgress] = useState(0);
  const [exportPresetId, setExportPresetId] = useState('vertical-hd');
  const [exportQuality, setExportQuality] = useState<'high' | 'balanced' | 'compact'>('balanced');
  const [backgroundMode, setBackgroundMode] = useState<'color' | 'image' | 'blur'>('color');
  const [backgroundColor, setBackgroundColor] = useState('#111018');
  const [backgroundImage, setBackgroundImage] = useState<{ file: File; url: string } | null>(null);
  const [estimatedExportBytes, setEstimatedExportBytes] = useState(0);
  const backgroundVideoRef = useRef<HTMLVideoElement>(null);
  const bundleInputRef = useRef<HTMLInputElement>(null);
  const [projectStatus, setProjectStatus] = useState('');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapToBeats, setSnapToBeats] = useState(true);
  const [motionEasing, setMotionEasing] = useState<'linear' | 'ease-in' | 'ease-out' | 'ease-in-out'>('linear');
  const cancelRequested = useRef(false);
  const timelineClockRef = useRef<{ from: number; startedAt: number } | null>(null);
  const [timelineClockActive, setTimelineClockActive] = useState(false);
  const [showGuides, setShowGuides] = useState(false);
  const [selectedVideoTrack, setSelectedVideoTrack] = useState<'primary' | 'overlay'>('primary');
  const [activeEditorTab, setActiveEditorTab] = useState<'video' | 'image' | 'audio' | 'text'>('video');
  const [editorMode, setEditorMode] = useState<'quick' | 'full'>('full');
  const [showPlatformSafeZones, setShowPlatformSafeZones] = useState(false);
  const [primaryDimensions, setPrimaryDimensions] = useState({ width: 0, height: 0 });
  const [overlayDimensions, setOverlayDimensions] = useState({ width: 0, height: 0 });
  const extraVideoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const [selectedExtraVideo, setSelectedExtraVideo] = useState<number | null>(null);
  const [selectedExtraImage, setSelectedExtraImage] = useState<number | null>(null);
  const extraLayerDrag = useRef<{ kind: 'video' | 'image'; index: number; pointerId: number; x: number; y: number; positionX: number; positionY: number; width: number; height: number; stageWidth: number; stageHeight: number; frameWidth: number; frameHeight: number; resize: boolean } | null>(null);
  const [outputUrl, setOutputUrl] = useState('');
  const [outputName, setOutputName] = useState('');
  const [outputSize, setOutputSize] = useState(0);
  const [renderedVersions, setRenderedVersions] = useState<Array<{ url: string; name: string; size: number; presetId: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [error, setError] = useState('');
  const [historyAvailability, setHistoryAvailability] = useState({ undo: false, redo: false });
  const [layerMenu, setLayerMenu] = useState<{ x: number; y: number; target: TimelineClipTarget } | null>(null);
  const urls = useRef(new Set<string>());
  const outputUrlRef = useRef('');
  const mainVideoRef = useRef<HTMLVideoElement>(null);
  const overlayVideoRef = useRef<HTMLVideoElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const cropDrag = useRef<{ track: 'primary' | 'overlay' | 'image'; pointerId: number; x: number; y: number; cropX: number; cropY: number; maxX: number; maxY: number } | null>(null);
  const cropResize = useRef<{ track: 'primary' | 'overlay' | 'image'; edge: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'; pointerId: number; x: number; y: number; left: number; top: number; width: number; height: number; cropX: number; cropY: number; contentWidth: number; contentHeight: number; frameWidth: number; frameHeight: number } | null>(null);
  const layerMove = useRef<{ track: 'primary' | 'overlay'; pointerId: number; x: number; y: number; positionX: number; positionY: number; availableX: number; availableY: number } | null>(null);
  const layerResize = useRef<{ track: 'primary' | 'overlay'; pointerId: number; x: number; y: number; width: number; height: number; stageWidth: number; stageHeight: number } | null>(null);
  const audioRefs = useRef<(HTMLAudioElement | null)[]>([]);
  const timelineClipDrag = useRef<TimelineClipDrag | null>(null);
  const pastEdits = useRef<EditorSnapshot[]>([]);
  const futureEdits = useRef<EditorSnapshot[]>([]);
  const lastSnapshot = useRef<EditorSnapshot | null>(null);
  const lastSnapshotKey = useRef('');
  const restoringHistory = useRef(false);
  const lastHistoryAt = useRef(0);
  const imageDrag = useRef<{ pointerId: number; x: number; y: number; positionX: number; positionY: number; width: number; height: number; frameWidth: number; frameHeight: number; resize: boolean } | null>(null);
  const captionMove = useRef<{ id: string; pointerId: number; x: number; y: number; positionX: number; positionY: number; width: number; height: number } | null>(null);

  const makeUrl = (file: File) => {
    const url = URL.createObjectURL(file);
    urls.current.add(url);
    return url;
  };
  const revokeUrl = (url?: string) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  };
  const createLowResolutionPreviews = async () => {
    const layers = [primary, overlay, ...extraVideos].filter((layer): layer is VideoTrack => Boolean(layer));
    if (!layers.length || proxyBusy) return;
    setProxyBusy(true); setProxyProgress(0); setError('');
    try {
      const width = previewQuality === 'quarter' ? 320 : previewQuality === 'half' ? 640 : 960;
      const generated: Record<string, string> = {};
      for (let index = 0; index < layers.length; index += 1) {
        const layer = layers[index];
        if (layer.previewUrl) { setProxyProgress(Math.round((index + 1) / layers.length * 100)); continue; }
        const proxy = await createPreviewProxy(layer.file, width, (progress) => setProxyProgress(Math.round((index + progress / 100) / layers.length * 100)));
        generated[layer.file.name + ':' + layer.file.size] = makeUrl(proxy);
      }
      const attach = (layer: VideoTrack | null) => layer ? { ...layer, previewUrl: layer.previewUrl || generated[layer.file.name + ':' + layer.file.size] } : layer;
      setPrimary((current) => attach(current)); setOverlay((current) => attach(current));
      setExtraVideos((current) => current.map((layer) => attach(layer) as VideoTrack));
      setProjectStatus('Low-resolution preview proxies are ready. Rendering still uses the original files.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not prepare preview proxies.'); }
    finally { setProxyBusy(false); }
  };
  const clearLowResolutionPreviews = () => {
    [primary, overlay, ...extraVideos].forEach((layer) => revokeUrl(layer?.previewUrl));
    const strip = (layer: VideoTrack | null) => { if (!layer) return layer; const { previewUrl: _previewUrl, ...original } = layer; return original; };
    setPrimary((current) => strip(current)); setOverlay((current) => strip(current)); setExtraVideos((current) => current.map((layer) => strip(layer) as VideoTrack));
  };

  useEffect(() => {
    if (selectedExtraVideo !== null && !extraVideos[selectedExtraVideo]) setSelectedExtraVideo(null);
  }, [selectedExtraVideo, extraVideos]);

  useEffect(() => {
    if (selectedExtraImage !== null && !extraImages[selectedExtraImage]) setSelectedExtraImage(null);
  }, [selectedExtraImage, extraImages]);

  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
    },
    []
  );

  const clearOutput = (preserveVersions = false) => {
    if (outputUrlRef.current && !preserveVersions) URL.revokeObjectURL(outputUrlRef.current);
    outputUrlRef.current = '';
    setOutputUrl('');
    setOutputName('');
    setOutputSize(0);
    if (!preserveVersions) {
      renderedVersions.forEach((version) => URL.revokeObjectURL(version.url));
      setRenderedVersions([]);
    }
  };

  const projectRecord = () => ({ primary, overlay, extraVideos, imageLayer, extraImages, audioTracks, textTracks, exportPresetId, exportQuality, backgroundMode, backgroundColor, backgroundImage, savedAt: Date.now() });
  const openProjectDb = () => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ihavesomework-reels-projects', 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('projects')) request.result.createObjectStore('projects'); };
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  const persistProject = async (showStatus: boolean) => {
    const db = await openProjectDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('projects', 'readwrite');
      transaction.objectStore('projects').put(projectRecord(), 'latest');
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error);
    });
    db.close(); if (showStatus) setProjectStatus('Project saved in this browser.');
  };
  const saveProject = async () => {
    try { await persistProject(true); }
    catch { setProjectStatus('Could not save locally. Check browser storage permissions and available space.'); }
  };
  const applyProjectRecord = (record: any) => {
    const withUrl = <T extends { file: File; url?: string }>(layer: T | null): (T & { url: string }) | null => {
      if (!layer) return null;
      const { previewUrl: _previewUrl, ...fields } = layer as T & { previewUrl?: string };
      return { ...fields, url: makeUrl(layer.file) } as T & { url: string };
    };
    setPrimary(withUrl(record.primary)); setOverlay(withUrl(record.overlay)); setExtraVideos((record.extraVideos || []).map((layer: VideoTrack) => withUrl(layer)!));
    setImageLayer(withUrl(record.imageLayer)); setExtraImages((record.extraImages || []).map((layer: ImageTrack) => withUrl(layer)!)); setAudioTracks((record.audioTracks || [null, null, null, null]).map((track: AudioTrack | null) => withUrl(track)));
    setTextTracks(record.textTracks || []); setExportPresetId(record.exportPresetId || 'vertical-hd'); setExportQuality(record.exportQuality || 'balanced');
    setBackgroundMode(record.backgroundMode || 'color'); setBackgroundColor(record.backgroundColor || '#111018'); setBackgroundImage(withUrl(record.backgroundImage));
    setPlayhead(0); setPreviewPlaying(false); setSelectedImage(false); setSelectedExtraImage(null); setSelectedExtraVideo(null); setSelectedTextTrackId(null); clearOutput(); setError('');
  };
  const loadProject = async () => {
    try {
      const db = await openProjectDb();
      const record = await new Promise<any>((resolve, reject) => { const request = db.transaction('projects', 'readonly').objectStore('projects').get('latest'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      db.close(); if (!record) { setProjectStatus('No saved project in this browser yet.'); return; }
      applyProjectRecord(record); setProjectStatus('Saved project opened.');
    } catch { setProjectStatus('Could not open the saved project from this browser.'); }
  };
  const exportProjectBundle = async () => {
    try {
      const zip = new JSZip(); const assets = new Map<File, string>(); let counter = 0;
      const encode = async <T extends { file: File; url?: string }>(layer: T | null) => {
        if (!layer) return null;
        let path = assets.get(layer.file);
        if (!path) { path = 'media/asset-' + (++counter) + '-' + layer.file.name.replace(/[^a-zA-Z0-9._-]/g, '_'); assets.set(layer.file, path); zip.file(path, layer.file); }
        const { file, url, ...fields } = layer; const portableFields = { ...fields } as typeof fields & { previewUrl?: string }; delete portableFields.previewUrl; return { ...portableFields, assetPath: path, fileName: file.name, fileType: file.type };
      };
      const manifest = { schema: 1, exportPresetId, exportQuality, backgroundMode, backgroundColor, backgroundImage: await encode(backgroundImage), primary: await encode(primary), overlay: await encode(overlay), extraVideos: await Promise.all(extraVideos.map(encode)), imageLayer: await encode(imageLayer), extraImages: await Promise.all(extraImages.map(encode)), audioTracks: await Promise.all(audioTracks.map(encode)), textTracks };
      zip.file('project.json', JSON.stringify(manifest));
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'ihavesomework-project.ihsw.zip'; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1500); setProjectStatus('Portable project bundle downloaded.');
    } catch { setProjectStatus('Could not create the project bundle. Check available memory and storage.'); }
  };
  const importProjectBundle = async (file?: File) => {
    if (!file) return;
    try {
      const zip = await JSZip.loadAsync(file); const manifestFile = zip.file('project.json'); if (!manifestFile) throw new Error('Missing project manifest.');
      const manifest = JSON.parse(await manifestFile.async('string')); if (manifest.schema !== 1) throw new Error('Unsupported project version.');
      if ((manifest.extraVideos || []).length + Number(Boolean(manifest.primary)) + Number(Boolean(manifest.overlay)) > MAX_VIDEO_LAYERS || (manifest.extraImages || []).length + Number(Boolean(manifest.imageLayer)) > MAX_IMAGE_LAYERS || (manifest.audioTracks || []).length > MAX_AUDIO_LAYERS || (manifest.textTracks || []).length > MAX_CAPTIONS) throw new Error('This project has more tracks than the editor supports.');
      const mediaLayers = [manifest.primary, manifest.overlay, manifest.imageLayer, manifest.backgroundImage, ...(manifest.extraVideos || []), ...(manifest.extraImages || []), ...(manifest.audioTracks || [])].filter(Boolean);
      const mediaPaths = [...new Set(mediaLayers.map((layer: any) => layer.assetPath).filter((path: unknown): path is string => typeof path === 'string'))];
      const mediaBytes = mediaPaths.reduce((sum: number, path: string) => sum + ((zip.file(path) as any)?._data?.uncompressedSize || 0), 0);
      if (mediaBytes > MAX_PROJECT_BYTES) throw new Error('The project bundle is larger than the 200 MiB browser project limit.');
      const decode = async (layer: any) => {
        if (!layer) return null;
        const blobFile = zip.file(layer.assetPath); if (!blobFile) throw new Error('A media file is missing from the bundle.');
        const blob = await blobFile.async('blob'); const { assetPath, fileName, fileType, ...fields } = layer;
        const mediaFile = new File([blob], fileName || 'media', { type: fileType || blob.type });
        return { ...fields, file: mediaFile, url: makeUrl(mediaFile) };
      };
      const record = { ...manifest, primary: await decode(manifest.primary), overlay: await decode(manifest.overlay), extraVideos: await Promise.all((manifest.extraVideos || []).map(decode)), imageLayer: await decode(manifest.imageLayer), extraImages: await Promise.all((manifest.extraImages || []).map(decode)), audioTracks: await Promise.all((manifest.audioTracks || [null, null, null, null]).map(decode)), backgroundImage: await decode(manifest.backgroundImage) };
      applyProjectRecord(record); setProjectStatus('Portable project opened.');
    } catch { setProjectStatus('Could not open that project bundle. Check that it is a valid ihavesomework project.'); }
  };
  const snapshotKey = (snapshot: EditorSnapshot) => JSON.stringify(snapshot);
  const restoreSnapshot = (snapshot: EditorSnapshot) => {
    setPrimary(snapshot.primary);
    setOverlay(snapshot.overlay);
    setExtraVideos(snapshot.extraVideos || []);
    setImageLayer(snapshot.image);
    setExtraImages(snapshot.extraImages || []);
    setAudioTracks(snapshot.audio);
    setTextTracks(snapshot.text);
    clearOutput();
  };
  const updateHistoryAvailability = () => setHistoryAvailability({ undo: pastEdits.current.length > 0, redo: futureEdits.current.length > 0 });
  const pruneHistoryUrls = () => {
    const retained = new Set<string>();
    [lastSnapshot.current, ...pastEdits.current, ...futureEdits.current].forEach((snapshot) => {
      if (!snapshot) return;
      [snapshot.primary?.url, snapshot.primary?.previewUrl, snapshot.overlay?.url, snapshot.overlay?.previewUrl, ...snapshot.extraVideos.flatMap((track) => [track.url, track.previewUrl]), snapshot.image?.url, ...snapshot.extraImages.map((track) => track.url), ...snapshot.audio.map((track) => track?.url)].forEach((url) => { if (url) retained.add(url); });
    });
    urls.current.forEach((url) => {
      if (!retained.has(url)) { URL.revokeObjectURL(url); urls.current.delete(url); }
    });
  };

  useEffect(() => {
    const snapshot: EditorSnapshot = { primary, overlay, extraVideos, image: imageLayer, extraImages, audio: audioTracks, text: textTracks };
    const key = snapshotKey(snapshot);
    if (!lastSnapshot.current) {
      lastSnapshot.current = snapshot;
      lastSnapshotKey.current = key;
      return;
    }
    if (restoringHistory.current) {
      lastSnapshot.current = snapshot;
      lastSnapshotKey.current = key;
      restoringHistory.current = false;
      updateHistoryAvailability();
      pruneHistoryUrls();
      return;
    }
    if (key === lastSnapshotKey.current) return;
    const now = Date.now();
    futureEdits.current = [];
    if (now - lastHistoryAt.current >= 700) {
      pastEdits.current.push(lastSnapshot.current);
      if (pastEdits.current.length > 50) pastEdits.current.shift();
      lastHistoryAt.current = now;
    }
    lastSnapshot.current = snapshot;
    lastSnapshotKey.current = key;
    updateHistoryAvailability();
    pruneHistoryUrls();
  }, [primary, overlay, extraVideos, imageLayer, extraImages, audioTracks, textTracks]);

  const undoEdit = () => {
    const previous = pastEdits.current.pop();
    const current = lastSnapshot.current;
    if (!previous || !current) return;
    futureEdits.current.push(current);
    restoringHistory.current = true;
    restoreSnapshot(previous);
    lastSnapshot.current = previous;
    lastSnapshotKey.current = snapshotKey(previous);
    updateHistoryAvailability();
    pruneHistoryUrls();
  };
  const redoEdit = () => {
    const next = futureEdits.current.pop();
    if (!next || !lastSnapshot.current) return;
    pastEdits.current.push(lastSnapshot.current);
    restoringHistory.current = true;
    restoreSnapshot(next);
    lastSnapshot.current = next;
    lastSnapshotKey.current = snapshotKey(next);
    updateHistoryAvailability();
    pruneHistoryUrls();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (busy || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      const target = event.target as HTMLElement | null;
      if (target && /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redoEdit(); else undoEdit();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoEdit, redoEdit, busy]);

  const activeLayer = selectedVideoTrack === 'primary' ? primary : overlay;

  const exportPreset = EXPORT_PRESETS.find((preset) => preset.id === exportPresetId) || EXPORT_PRESETS[0];
  useEffect(() => {
    const video = backgroundVideoRef.current;
    if (!video || backgroundMode !== 'blur' || !primary) return;
    const target = Math.max(primary.trimStart, Math.min(primary.trimEnd, playhead - primary.start + primary.trimStart));
    if (Math.abs(video.currentTime - target) > 0.25) { try { video.currentTime = target; } catch { /* video metadata is loading */ } }
    if (previewPlaying && playhead >= primary.start && playhead < primary.start + primary.trimEnd - primary.trimStart) void video.play().catch(() => {});
    else video.pause();
  }, [backgroundMode, primary, playhead, previewPlaying]);

  const effectCss = (effect?: VideoEffect) => effect === 'grayscale' ? 'grayscale(1)' : effect === 'warm' ? 'sepia(.22) saturate(1.1) hue-rotate(-8deg)' : effect === 'vivid' ? 'saturate(1.25) contrast(1.12)' : effect === 'sepia' ? 'sepia(1)' : effect === 'cinematic' ? 'contrast(1.08) saturate(.9) brightness(.98)' : effect === 'bright' ? 'brightness(1.08) saturate(1.1)' : effect === 'blur' ? 'blur(2px)' : effect === 'invert' ? 'invert(1)' : effect === 'soft' ? 'blur(.7px) contrast(1.04) saturate(1.06)' : 'none';
  const hasProjectContent = Boolean(primary || overlay || extraVideos.length || imageLayer || extraImages.length || audioTracks.some(Boolean) || textTracks.length);
  useEffect(() => {
    if (!hasProjectContent) return;
    const timer = window.setTimeout(() => { void persistProject(false).catch(() => setProjectStatus('Autosave is unavailable. Use Download project bundle to keep a copy.')); }, 1400);
    return () => window.clearTimeout(timer);
  }, [primary, overlay, extraVideos, imageLayer, extraImages, audioTracks, textTracks, exportPresetId, exportQuality, backgroundMode, backgroundColor, backgroundImage, hasProjectContent]);


  const totalDuration = Math.max(
    primary ? primary.start + primary.trimEnd - primary.trimStart : 0,
    overlay ? overlay.start + overlay.trimEnd - overlay.trimStart : 0,
    imageLayer?.end || 0,
    ...extraVideos.map((track) => track.start + track.trimEnd - track.trimStart),
    ...extraImages.map((track) => track.end),
    ...audioTracks.map((track) => track ? track.start + track.trimEnd - track.trimStart : 0),
    ...textTracks.map((track) => track.end),
    0
  );
  const qualityBitrate = exportQuality === 'high' ? 8000 : exportQuality === 'compact' ? 2000 : 4500;
  const pixelFactor = exportPreset.settings.width * exportPreset.settings.height * exportPreset.settings.fps / (1080 * 1920 * 30);
  const estimatedBytes = Math.max(0, Math.round(totalDuration * (qualityBitrate * pixelFactor + 192) * 1000 / 8));
  useEffect(() => setEstimatedExportBytes(estimatedBytes), [estimatedBytes]);
  const trackBytes = [
    primary?.file.size || 0,
    overlay?.file.size || 0,
    imageLayer?.file.size || 0,
    ...extraVideos.map((track) => track.file.size),
    ...extraImages.map((track) => track.file.size),
    ...audioTracks.map((track) => track?.file.size || 0),
    backgroundMode === 'image' ? backgroundImage?.file.size || 0 : 0
  ].reduce((sum, size) => sum + size, 0);

  const updateVideo = (which: 'primary' | 'overlay', patch: Partial<VideoTrack>) => {
    const setter = which === 'primary' ? setPrimary : setOverlay;
    setter((current) => current ? { ...current, ...patch } : current);
    clearOutput();
  };

  const chooseVideo = (which: 'primary' | 'overlay', file?: File, startAt = 0, fullFrame = false) => {
    setError('');
    clearOutput();
    setPreviewPlaying(false);
    const current = which === 'primary' ? primary : overlay;
    if (file && (!file.size || file.size > MAX_TRACK_ASSET_BYTES)) {
      setError('Each video must be no larger than 150 MiB.');
      return;
    }
    if (!file) {
      if (which === 'overlay') {
        setOverlay(null);
        if (primary) setPrimary({ ...primary, frameWidth: 100, frameHeight: 100, positionX: 0, positionY: 0, fitMode: 'fit', zoom: 1 });
        setSelectedVideoTrack('primary');
      } else if (overlay) {
        setOverlay(null);
        setPrimary({ ...overlay, frameWidth: 100, frameHeight: 100, positionX: 0, positionY: 0, fitMode: 'fit', zoom: 1 });
        setSelectedVideoTrack('primary');
      } else {
        setPrimary(null);
      }
      return;
    }

    const next: VideoTrack = {
      file,
      url: makeUrl(file),
      duration: 0,
      trimStart: 0,
      trimEnd: 0,
      start: startAt,
      zoom: 1,
      cropX: 50,
      cropY: 50,
      positionX: 0,
      positionY: 0,
      frameWidth: 100,
      frameHeight: 100,
      fitMode: 'fit',
      effect: 'none',
      stackOrder: nextStackOrder()
    };

    if (which === 'overlay') {
      if (!fullFrame) {
        next.frameHeight = 50;
        next.positionY = 100;
        const primaryHasDefaultFrame = primary && primary.frameWidth === 100 && primary.frameHeight === 100 && primary.positionX === 0 && primary.positionY === 0 && primary.fitMode === 'fit' && primary.zoom === 1 && primary.cropX === 50 && primary.cropY === 50 && primary.cropWidth === undefined && primary.cropHeight === undefined && !primary.stretchCrop;
        if (primaryHasDefaultFrame) setPrimary({ ...primary, frameHeight: 50, positionY: 0 });
      }
      setOverlay(next); setSelectedVideoTrack('overlay');
    } else if (overlay) {
      next.frameHeight = 50;
      setPrimary(next);
      setSelectedVideoTrack('primary');
    } else {
      setPrimary(next);
      setSelectedVideoTrack('primary');
    }
  };

  const chooseImage = (file?: File) => {
    if (file && !imageLayer && extraImages.length >= MAX_IMAGE_LAYERS) { setError('You can add up to ten image layers.'); return; }
    if (file && (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024)) {
      setError('Choose a PNG, JPG, or WebP image under 20 MiB.');
      return;
    }
    setError('');
    clearOutput();
    setSelectedExtraImage(null); setSelectedExtraVideo(null);
    setImageLayer(file ? { file, url: makeUrl(file), start: 0, end: Math.min(MAX_TIMELINE_SECONDS, Math.max(5, totalDuration)), positionX: 50, positionY: 50, frameWidth: 55, frameHeight: 35, zoom: 1, cropX: 50, cropY: 50, fitMode: 'fit', stretchCrop: false, cropPreview: false, imageShape: 'rectangle', imageStyle: 'clean', imageBorderColor: '#ffffff', imageBorderWidth: 0, stackOrder: nextStackOrder() } : null);
    setSelectedImage(Boolean(file));
    setActiveEditorTab('image');
  };

  const updateImage = (patch: Partial<ImageTrack>) => {
    setImageLayer((current) => current ? { ...current, ...patch } : current);
    clearOutput();
  };

  const chooseExtraVideo = (file?: File, startAt = 0, fullFrame = false) => {
    if (!file) return;
    if (primary === null || overlay === null) { setError('Add the main and second video first.'); return; }
    if (Number(Boolean(primary)) + Number(Boolean(overlay)) + extraVideos.length >= MAX_VIDEO_LAYERS) { setError('You can add up to four video layers.'); return; }
    if (!file.size || file.size > MAX_TRACK_ASSET_BYTES) { setError('Each video must be no larger than 150 MiB.'); return; }
    const index = extraVideos.length;
    const layer: VideoTrack = { file, url: makeUrl(file), duration: 0, trimStart: 0, trimEnd: 0, start: startAt, zoom: 1, cropX: 50, cropY: 50, positionX: fullFrame ? 0 : index % 2 ? 0 : 52, positionY: fullFrame ? 0 : index > 1 ? 100 : 0, frameWidth: fullFrame ? 100 : 48, frameHeight: fullFrame ? 100 : 27, fitMode: 'fit', effect: 'none', stackOrder: nextStackOrder() };
    setExtraVideos((previous) => [...previous, layer]);
    setSelectedExtraVideo(index); setSelectedExtraImage(null); setSelectedImage(false); setActiveEditorTab('video'); setError(''); clearOutput();
  };

  const updateExtraVideo = (index: number, patch: Partial<VideoTrack>) => {
    setExtraVideos((previous) => previous.map((track, i) => i === index ? { ...track, ...patch } : track)); clearOutput();
  };

  const removeExtraVideo = (index: number) => {
    setExtraVideos((previous) => previous.filter((_, i) => i !== index));
    setSelectedExtraVideo(null); clearOutput();
  };

  const chooseExtraImage = (file?: File, startAt = 0, duration = 5, fullFrame = false) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) { setError('Choose a PNG, JPG, or WebP image under 20 MiB.'); return; }
    if ((imageLayer ? 1 : 0) + extraImages.length >= MAX_IMAGE_LAYERS) { setError('You can add up to ten image layers.'); return; }
    const index = extraImages.length;
    const safeStart = Math.max(0, Math.min(MAX_TIMELINE_SECONDS - .1, startAt));
    const layer: ImageTrack = { file, url: makeUrl(file), start: safeStart, end: Math.min(MAX_TIMELINE_SECONDS, safeStart + Math.max(.1, duration)), positionX: fullFrame ? 0 : index % 2 ? 0 : 56, positionY: fullFrame ? 0 : index > 1 ? 52 : 5, frameWidth: fullFrame ? 100 : 40, frameHeight: fullFrame ? 100 : 24, zoom: 1, cropX: 50, cropY: 50, fitMode: 'fit', stretchCrop: false, cropPreview: false, imageShape: 'rectangle', imageStyle: 'clean', imageBorderColor: '#ffffff', imageBorderWidth: 0, stackOrder: nextStackOrder() };
    setExtraImages((previous) => [...previous, layer]); setSelectedExtraImage(index); setSelectedImage(false); setSelectedExtraVideo(null); setActiveEditorTab('image'); setError(''); clearOutput();
  };

  const updateExtraImage = (index: number, patch: Partial<ImageTrack>) => {
    setExtraImages((previous) => previous.map((track, i) => i === index ? { ...track, ...patch } : track)); clearOutput();
  };

  const removeExtraImage = (index: number) => {
    setExtraImages((previous) => previous.filter((_, i) => i !== index)); setSelectedExtraImage(null); clearOutput();
  };

  const moveExtraLayer = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = extraLayerDrag.current; if (!drag || drag.pointerId !== event.pointerId) return;
    const layer = drag.kind === 'video' ? extraVideos[drag.index] : extraImages[drag.index]; if (!layer) return;
    const patch = drag.resize ? { frameWidth: Math.max(10, Math.min(100, drag.frameWidth + (event.clientX - drag.x) / drag.stageWidth * 100)), frameHeight: Math.max(10, Math.min(100, drag.frameHeight + (event.clientY - drag.y) / drag.stageHeight * 100)) } : (layer.keyframes?.length ? putKeyframe(layer, snapPosition(Math.max(0, Math.min(100, drag.positionX + (event.clientX - drag.x) / Math.max(1, drag.stageWidth - drag.width) * 100))), snapPosition(Math.max(0, Math.min(100, drag.positionY + (event.clientY - drag.y) / Math.max(1, drag.stageHeight - drag.height) * 100)))) : { positionX: snapPosition(Math.max(0, Math.min(100, drag.positionX + (event.clientX - drag.x) / Math.max(1, drag.stageWidth - drag.width) * 100))), positionY: snapPosition(Math.max(0, Math.min(100, drag.positionY + (event.clientY - drag.y) / Math.max(1, drag.stageHeight - drag.height) * 100))) });
    if (drag.kind === 'video') updateExtraVideo(drag.index, patch); else updateExtraImage(drag.index, patch);
  };

  const startExtraLayerDrag = (event: ReactPointerEvent<HTMLElement>, kind: 'video' | 'image', index: number, resize = false) => {
    if (!phoneRef.current || event.button !== 0) return; event.preventDefault(); event.stopPropagation();
    const layer = kind === 'video' ? extraVideos[index] : extraImages[index]; if (!layer) return;
    const stage = phoneRef.current.getBoundingClientRect(); const box = event.currentTarget.getBoundingClientRect();
    extraLayerDrag.current = { kind, index, pointerId: event.pointerId, x: event.clientX, y: event.clientY, positionX: interpolatePosition(layer).x, positionY: interpolatePosition(layer).y, width: box.width, height: box.height, stageWidth: stage.width, stageHeight: stage.height, frameWidth: layer.frameWidth, frameHeight: layer.frameHeight, resize };
    if (kind === 'video') { setSelectedExtraVideo(index); setSelectedExtraImage(null); setSelectedVideoTrack('primary'); setSelectedImage(false); setActiveEditorTab('video'); }
    else { setSelectedExtraImage(index); setSelectedExtraVideo(null); setSelectedImage(false); setActiveEditorTab('image'); }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const renderVideoSettings = (which: 'primary' | 'overlay', layer: VideoTrack) => (
    <details className="timeline-inline-settings">
      <summary><AutoAwesomeOutlined /><span>Effects &amp; transitions</span></summary>
      <div className="timeline-inline-settings-body">
        <TextField select fullWidth size="small" label="Color effect" value={layer.effect || 'none'} onChange={(event) => updateVideo(which, { effect: event.target.value as VideoEffect })} disabled={busy}>
          <MenuItem value="none">Original</MenuItem><MenuItem value="grayscale">Grayscale</MenuItem><MenuItem value="warm">Warm</MenuItem><MenuItem value="vivid">Vivid</MenuItem><MenuItem value="sepia">Sepia</MenuItem><MenuItem value="cinematic">Cinematic</MenuItem><MenuItem value="bright">Bright</MenuItem><MenuItem value="blur">Blur</MenuItem><MenuItem value="soft">Soft focus</MenuItem><MenuItem value="invert">Invert</MenuItem>
        </TextField>
        <div className="timeline-transition-controls">
          <TextField select size="small" label="Fade in" value={layer.transitionIn || 0} onChange={(event) => updateVideo(which, { transitionIn: Number(event.target.value) })} disabled={busy}>
            <MenuItem value={0}>Off</MenuItem><MenuItem value={0.25}>0.25 sec</MenuItem><MenuItem value={0.5}>0.5 sec</MenuItem><MenuItem value={1}>1 sec</MenuItem><MenuItem value={2}>2 sec</MenuItem>
          </TextField>
          <TextField select size="small" label="Fade out" value={layer.transitionOut || 0} onChange={(event) => updateVideo(which, { transitionOut: Number(event.target.value) })} disabled={busy}>
            <MenuItem value={0}>Off</MenuItem><MenuItem value={0.25}>0.25 sec</MenuItem><MenuItem value={0.5}>0.5 sec</MenuItem><MenuItem value={1}>1 sec</MenuItem><MenuItem value={2}>2 sec</MenuItem>
          </TextField>
          <TextField select fullWidth size="small" label="Transition style" value={layer.transitionInEffect || 'fade'} onChange={(event) => updateVideo(which, { transitionInEffect: event.target.value as TransitionEffect, transitionOutEffect: event.target.value as TransitionEffect })} disabled={busy}>
            <MenuItem value="fade">Fade</MenuItem><MenuItem value="dissolve">Cross dissolve</MenuItem><MenuItem value="slide-left">Slide from left</MenuItem><MenuItem value="slide-right">Slide from right</MenuItem><MenuItem value="slide-up">Slide from top</MenuItem><MenuItem value="slide-down">Slide from bottom</MenuItem>
          </TextField>
        </div>
      </div>
    </details>
  );

  const renderImageSettings = (layer: ImageTrack) => (
    <details className="timeline-inline-settings">
      <summary><AutoAwesomeOutlined /><span>Effects, style &amp; border</span></summary>
      <div className="timeline-inline-settings-body">
        <TextField select fullWidth size="small" label="Color effect" value={layer.effect || 'none'} onChange={(event) => updateImage({ effect: event.target.value as VideoEffect })} disabled={busy}>
          <MenuItem value="none">Original</MenuItem><MenuItem value="grayscale">Grayscale</MenuItem><MenuItem value="warm">Warm</MenuItem><MenuItem value="vivid">Vivid</MenuItem><MenuItem value="sepia">Sepia</MenuItem><MenuItem value="cinematic">Cinematic</MenuItem><MenuItem value="bright">Bright</MenuItem><MenuItem value="blur">Blur</MenuItem><MenuItem value="soft">Soft focus</MenuItem><MenuItem value="invert">Invert</MenuItem>
        </TextField>
        <div className="timeline-image-style-controls">
          <TextField select size="small" label="Shape" value={layer.imageShape || 'rectangle'} onChange={(event) => updateImage({ imageShape: event.target.value as ImageShape })} disabled={busy}>
            <MenuItem value="rectangle">Rectangle</MenuItem><MenuItem value="rounded">Rounded</MenuItem><MenuItem value="circle">Circle</MenuItem><MenuItem value="oval">Oval</MenuItem><MenuItem value="diamond">Diamond</MenuItem><MenuItem value="hexagon">Hexagon</MenuItem>
          </TextField>
          <TextField select size="small" label="Style" value={layer.imageStyle || 'clean'} onChange={(event) => updateImage({ imageStyle: event.target.value as ImageStyle })} disabled={busy}>
            <MenuItem value="clean">Clean</MenuItem><MenuItem value="shadow">Soft shadow</MenuItem><MenuItem value="polaroid">Polaroid</MenuItem><MenuItem value="glow">Glow</MenuItem>
          </TextField>
          <TextField select size="small" label="Border width" value={layer.imageBorderWidth || 0} onChange={(event) => updateImage({ imageBorderWidth: Number(event.target.value) })} disabled={busy}>
            <MenuItem value={0}>None</MenuItem><MenuItem value={1}>Thin</MenuItem><MenuItem value={2}>Medium</MenuItem><MenuItem value={4}>Thick</MenuItem>
          </TextField>
          <TextField type="color" size="small" label="Border color" value={layer.imageBorderColor || '#ffffff'} onChange={(event) => updateImage({ imageBorderColor: event.target.value })} disabled={busy} InputLabelProps={{ shrink: true }} />
        </div>
        <div className="timeline-transition-controls">
          <TextField select size="small" label="Fade in" value={layer.transitionIn || 0} onChange={(event) => updateImage({ transitionIn: Number(event.target.value) })} disabled={busy}>
            <MenuItem value={0}>Off</MenuItem><MenuItem value={0.25}>0.25 sec</MenuItem><MenuItem value={0.5}>0.5 sec</MenuItem><MenuItem value={1}>1 sec</MenuItem><MenuItem value={2}>2 sec</MenuItem>
          </TextField>
          <TextField select size="small" label="Fade out" value={layer.transitionOut || 0} onChange={(event) => updateImage({ transitionOut: Number(event.target.value) })} disabled={busy}>
            <MenuItem value={0}>Off</MenuItem><MenuItem value={0.25}>0.25 sec</MenuItem><MenuItem value={0.5}>0.5 sec</MenuItem><MenuItem value={1}>1 sec</MenuItem><MenuItem value={2}>2 sec</MenuItem>
          </TextField>
          <TextField select fullWidth size="small" label="Transition style" value={layer.transitionInEffect || 'fade'} onChange={(event) => updateImage({ transitionInEffect: event.target.value as TransitionEffect, transitionOutEffect: event.target.value as TransitionEffect })} disabled={busy}>
            <MenuItem value="fade">Fade</MenuItem><MenuItem value="dissolve">Cross dissolve</MenuItem><MenuItem value="slide-left">Slide from left</MenuItem><MenuItem value="slide-right">Slide from right</MenuItem><MenuItem value="slide-up">Slide from top</MenuItem><MenuItem value="slide-down">Slide from bottom</MenuItem>
          </TextField>
        </div>
      </div>
    </details>
  );

  const startImageDrag = (event: ReactPointerEvent<HTMLElement>, resize: boolean) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (!imageLayer || !phoneRef.current) return;
    if (!resize && imageLayer.fitMode === 'fill' && !imageLayer.cropPreview && !previewPlaying) return;
    const bounds = phoneRef.current.getBoundingClientRect();
    setSelectedImage(true);
    setActiveEditorTab('image');
    imageDrag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, positionX: interpolatePosition(imageLayer).x, positionY: interpolatePosition(imageLayer).y, frameWidth: imageLayer.frameWidth, frameHeight: imageLayer.frameHeight, width: bounds.width, height: bounds.height, resize };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveImageDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = imageDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = (event.clientX - drag.x) / drag.width * 100;
    const dy = (event.clientY - drag.y) / drag.height * 100;
    if (drag.resize) updateImage({ frameWidth: Math.max(10, Math.min(100, drag.frameWidth + dx)), frameHeight: Math.max(10, Math.min(100, drag.frameHeight + dy)) });
    else { const x=snapPosition(Math.max(0, Math.min(100, drag.positionX + dx * 100 / Math.max(1, 100 - drag.frameWidth)))); const y=snapPosition(Math.max(0, Math.min(100, drag.positionY + dy * 100 / Math.max(1, 100 - drag.frameHeight)))); updateImage(imageLayer?.keyframes?.length && selectedImage ? putKeyframe(imageLayer, x, y) : { positionX:x, positionY:y }); }
  };

  const analyzeAudio = async (file: File) => {
    try {
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextCtor) return { waveform: [] as number[], beatMarkers: [] as number[] };
      const context = new AudioContextCtor();
      const buffer = await context.decodeAudioData(await file.arrayBuffer());
      const channel = buffer.getChannelData(0);
      const bars = 120; const block = Math.max(1, Math.floor(channel.length / bars));
      const waveform = Array.from({ length: bars }, (_, i) => { let peak = 0; const end = Math.min(channel.length, (i + 1) * block); const stride = Math.max(16, Math.floor(block / 64)); for (let p = i * block; p < end; p += stride) peak = Math.max(peak, Math.abs(channel[p])); return Math.max(0.06, Math.min(1, peak)); });
      const windowSize = Math.max(1, Math.floor(buffer.sampleRate * 0.04)); const energy: number[] = [];
      for (let p = 0; p < channel.length; p += windowSize) { let sum = 0; const end = Math.min(channel.length, p + windowSize); for (let q = p; q < end; q += 32) sum += channel[q] * channel[q]; energy.push(Math.sqrt(sum / Math.max(1, Math.ceil((end - p) / 32)))); }
      const avg = energy.reduce((sum, value) => sum + value, 0) / Math.max(1, energy.length); const beatMarkers: number[] = []; let last = -1;
      energy.forEach((value, i) => { if (value > avg * 1.65 && i - last >= 8 && i > 1 && value >= energy[i - 1] && value >= energy[i + 1]) { beatMarkers.push(i * 0.04); last = i; } });
      await context.close(); return { waveform, beatMarkers };
    } catch { return { waveform: [] as number[], beatMarkers: [] as number[] }; }
  };

  const chooseAudio = (index: number, file?: File, startAt = 0) => {
    setError('');
    clearOutput();
    if (file && (!file.size || file.size > MAX_TRACK_ASSET_BYTES)) {
      setError('Each audio file must be no larger than 150 MiB.');
      return;
    }
    const current = audioTracks[index];
    if (!file) {
      setAudioTracks((previous) => previous.map((track, i) => i === index ? null : track));
      return;
    }
    const next: AudioTrack = {
      file,
      url: makeUrl(file),
      duration: 0,
      trimStart: 0,
      trimEnd: 0,
      start: startAt,
      volume: 70,
      gainDb: 0,
      fadeIn: 0,
      fadeOut: 0,
      waveform: [],
      beatMarkers: []
    };
    setAudioTracks((previous) => previous.map((track, i) => i === index ? next : track));
    void analyzeAudio(file).then((analysis) => setAudioTracks((previous) => previous.map((track, i) => i === index && track?.file === file ? { ...track, ...analysis } : track)));
  };

  const updateAudio = (index: number, patch: Partial<AudioTrack>) => {
    setAudioTracks((previous) =>
      previous.map((track, i) => i === index && track ? { ...track, ...patch } : track)
    );
    clearOutput();
  };

  const addCaption = () => {
    if (textTracks.length >= MAX_CAPTIONS) return;
    const start = Math.min(playhead, Math.max(0, totalDuration - 1));
    const id = crypto.randomUUID();
    setSelectedTextTrackId(id);
    setSelectedImage(false);
    setActiveEditorTab('text');
    setTextTracks((previous) => [
      ...previous,
      { id, text: '', fontFamily: 'Arial', fontSize: 64, color: '#ffffff', outlineColor: '#171722', outlineWidth: 2, backgroundColor: 'rgba(10, 12, 20, 0.68)', backgroundShape: 'box', textEffect: 'shadow', entranceAnimation: 'none', textAlign: 'center', positionX: 50, positionY: 75, start, end: Math.min(totalDuration || 5, start + 5) }
    ]);
  };

  const updateCaption = (id: string, patch: Partial<TextLayer>) => {
    setTextTracks((previous) =>
      previous.map((track) => track.id === id ? { ...track, ...patch } : track)
    );
    clearOutput();
  };
  const applyCaptionPreset = (id: string, preset: string) => {
    const presets: Record<string, Partial<TextLayer>> = {
      subtitle: { fontFamily: 'Arial', fontSize: 58, color: '#ffffff', outlineColor: '#101018', outlineWidth: 4, backgroundShape: 'pill', backgroundColor: 'rgba(14, 14, 24, .82)', textEffect: 'shadow', entranceAnimation: 'fade' },
      banner: { fontFamily: 'Arial Black', fontSize: 68, color: '#191525', outlineColor: '#ffffff', outlineWidth: 0, backgroundShape: 'banner', backgroundColor: '#ffd86b', textEffect: 'shadow', entranceAnimation: 'rise' },
      neon: { fontFamily: 'Impact', fontSize: 72, color: '#9ffcff', outlineColor: '#1b1451', outlineWidth: 2, backgroundShape: 'none', backgroundColor: 'transparent', textEffect: 'neon', entranceAnimation: 'fade' },
      speech: { fontFamily: 'Trebuchet MS', fontSize: 58, color: '#ffffff', outlineColor: '#241f39', outlineWidth: 1, backgroundShape: 'speech', backgroundColor: '#6543d7', textEffect: 'shadow', entranceAnimation: 'rise' },
      minimal: { fontFamily: 'Georgia', fontSize: 64, color: '#ffffff', outlineColor: '#171722', outlineWidth: 0, backgroundShape: 'none', backgroundColor: 'transparent', textEffect: 'shadow', entranceAnimation: 'fade' }
    };
    if (presets[preset]) updateCaption(id, presets[preset]);
  };

  const removeCaption = (id: string) => {
    setTextTracks((previous) => previous.filter((track) => track.id !== id));
    if (selectedTextTrackId === id) setSelectedTextTrackId(null);
    clearOutput();
  };

  const visualLayerEntries = () => [
    ...(primary ? [{ target: { kind: 'video' as const, track: 'primary' as const }, layer: primary, fallback: 0 }] : []),
    ...(overlay ? [{ target: { kind: 'video' as const, track: 'overlay' as const }, layer: overlay, fallback: 1 }] : []),
    ...extraVideos.map((layer, index) => ({ target: { kind: 'video' as const, track: 'extra' as const, index }, layer, fallback: index + 2 })),
    ...(imageLayer ? [{ target: { kind: 'image' as const }, layer: imageLayer, fallback: MAX_VIDEO_LAYERS }] : []),
    ...extraImages.map((layer, index) => ({ target: { kind: 'image' as const, index: index + 1 }, layer, fallback: MAX_VIDEO_LAYERS + index + 1 }))
  ];
  const layerTargetKey = (target: TimelineClipTarget) => target.kind === 'video' ? 'video:' + target.track + (target.track === 'extra' ? ':' + target.index : '') : target.kind === 'image' ? 'image:' + (target.index || 0) : '';
  const stackOrderFor = (target: TimelineClipTarget) => {
    const entry = visualLayerEntries().find((item) => layerTargetKey(item.target) === layerTargetKey(target));
    return entry ? entry.layer.stackOrder ?? entry.fallback : 0;
  };
  const nextStackOrder = () => Math.max(-1, ...visualLayerEntries().map((entry) => entry.layer.stackOrder ?? entry.fallback)) + 1;
  const updateLayerStackOrder = (target: TimelineClipTarget, stackOrder: number) => {
    if (target.kind === 'video') {
      if (target.track === 'primary' || target.track === 'overlay') updateVideo(target.track, { stackOrder });
      else updateExtraVideo(target.index, { stackOrder });
    } else if (target.kind === 'image') {
      if (target.index === undefined) updateImage({ stackOrder }); else updateExtraImage(target.index - 1, { stackOrder });
    }
  };
  const openLayerMenu = (event: ReactMouseEvent, target: TimelineClipTarget) => {
    if (busy) return;
    event.preventDefault(); event.stopPropagation();
    selectLayerTarget(target);
    setLayerMenu({ x: event.clientX, y: event.clientY, target });
  };
  const selectLayerTarget = (target: TimelineClipTarget) => {
    if (target.kind === 'video') {
      const layer = target.track === 'primary' ? primary : target.track === 'overlay' ? overlay : extraVideos[target.index];
      if (!layer) return;
      if (target.track === 'extra') { setSelectedExtraVideo(target.index); setSelectedVideoTrack('primary'); }
      else { setSelectedVideoTrack(target.track); setSelectedExtraVideo(null); }
      setSelectedImage(false); setSelectedExtraImage(null); setSelectedTextTrackId(null); setActiveEditorTab('video'); seekPreview(layer.start);
    } else if (target.kind === 'image') {
      const layer = target.index === undefined ? imageLayer : extraImages[target.index - 1];
      if (!layer) return;
      setSelectedImage(target.index === undefined); setSelectedExtraImage(target.index === undefined ? null : target.index - 1); setSelectedExtraVideo(null); setSelectedTextTrackId(null); setActiveEditorTab('image'); seekPreview(layer.start);
    } else if (target.kind === 'audio') {
      setSelectedImage(false); setSelectedExtraImage(null); setSelectedExtraVideo(null); setActiveEditorTab('audio');
    } else {
      setSelectedTextTrackId(target.id); setSelectedImage(false); setSelectedExtraImage(null); setSelectedExtraVideo(null); setActiveEditorTab('text');
      const track = textTracks.find((item) => item.id === target.id); if (track) seekPreview(track.start);
    }
  };
  const duplicateLayerTarget = (target: TimelineClipTarget) => {
    if (target.kind === 'video') {
      if (Number(Boolean(primary)) + Number(Boolean(overlay)) + extraVideos.length >= MAX_VIDEO_LAYERS) return;
      const source = target.track === 'primary' ? primary : target.track === 'overlay' ? overlay : extraVideos[target.index]; if (!source) return;
      const index = extraVideos.length; const videoLength = source.trimEnd - source.trimStart; const videoOffset = source.start + videoLength + 0.5 <= MAX_TIMELINE_SECONDS ? 0.5 : 0; setExtraVideos((previous) => [...previous, { ...source, start: Math.min(MAX_TIMELINE_SECONDS - videoLength, source.start + videoOffset), positionX: Math.min(100, source.positionX + 8), positionY: Math.min(100, source.positionY + 8), stackOrder: nextStackOrder() }]);
      setSelectedExtraVideo(index); setSelectedExtraImage(null); setSelectedImage(false); setActiveEditorTab('video');
    } else if (target.kind === 'image') {
      if ((imageLayer ? 1 : 0) + extraImages.length >= MAX_IMAGE_LAYERS) return;
      const source = target.index === undefined ? imageLayer : extraImages[target.index - 1]; if (!source) return;
      const index = extraImages.length; const imageOffset = source.end + 0.5 <= MAX_TIMELINE_SECONDS ? 0.5 : 0; setExtraImages((previous) => [...previous, { ...source, start: source.start + imageOffset, end: source.end + imageOffset, positionX: Math.min(100, source.positionX + 8), positionY: Math.min(100, source.positionY + 8), stackOrder: nextStackOrder() }]);
      setSelectedExtraImage(index); setSelectedExtraVideo(null); setSelectedImage(false); setActiveEditorTab('image');
    } else if (target.kind === 'audio') {
      const source = audioTracks[target.index]; const slot = audioTracks.findIndex((track) => !track); if (!source || slot < 0) return;
      const audioLength = source.trimEnd - source.trimStart; const audioStart = Math.min(MAX_TIMELINE_SECONDS - audioLength, source.start + (source.start + audioLength + 0.5 <= MAX_TIMELINE_SECONDS ? 0.5 : 0)); setAudioTracks((previous) => previous.map((track, index) => index === slot ? { ...source, start: audioStart } : track)); setActiveEditorTab('audio');
    } else {
      if (textTracks.length >= MAX_CAPTIONS) return;
      const source = textTracks.find((track) => track.id === target.id); if (!source) return;
      const id = crypto.randomUUID(); const textOffset = source.end + 0.5 <= MAX_TIMELINE_SECONDS ? 0.5 : 0; setTextTracks((previous) => [...previous, { ...source, id, start: source.start + textOffset, end: source.end + textOffset, positionX: Math.min(95, source.positionX + 3), positionY: Math.min(95, source.positionY + 3) }]); setSelectedTextTrackId(id); setActiveEditorTab('text');
    }
    clearOutput();
  };
  const deleteLayerTarget = (target: TimelineClipTarget) => {
    if (target.kind === 'video') {
      if (target.track === 'primary') chooseVideo('primary');
      else if (target.track === 'overlay') chooseVideo('overlay');
      else removeExtraVideo(target.index);
      setSelectedExtraVideo(null); clearOutput();
    } else if (target.kind === 'image') {
      if (target.index === undefined) chooseImage(); else removeExtraImage(target.index - 1);
    } else if (target.kind === 'audio') chooseAudio(target.index);
    else removeCaption(target.id);
    setLayerMenu(null);
  };
  const splitTimelineTarget = (target: TimelineClipTarget) => {
    const t = playhead;
    const splitVideo = (layer: VideoTrack): VideoTrack | null => {
      const relative = t - layer.start;
      const sourceTime = layer.trimStart + relative;
      if (relative < 0.1 || relative >= layer.trimEnd - layer.trimStart - 0.1) return null;
      return { ...layer, start: t, trimStart: sourceTime };
    };
    if (target.kind === 'video') {
      const layer = target.track === 'primary' ? primary : target.track === 'overlay' ? overlay : extraVideos[target.index];
      if (!layer) return false;
      const second = splitVideo(layer); if (!second) return false;
      if (2 + extraVideos.length >= MAX_VIDEO_LAYERS) { setProjectStatus('Splitting needs one free video layer. Remove a layer to make room.'); return false; }
      const firstEnd = layer.trimStart + (t - layer.start);
      if (target.track === 'primary') setPrimary({ ...layer, trimEnd: firstEnd });
      else if (target.track === 'overlay') setOverlay({ ...layer, trimEnd: firstEnd });
      else setExtraVideos((current) => current.map((item, index) => index === target.index ? { ...item, trimEnd: firstEnd } : item));
      setExtraVideos((current) => [...current, { ...second, stackOrder: layer.stackOrder }]);
      setSelectedExtraVideo(extraVideos.length); setSelectedExtraImage(null); setSelectedImage(false); setProjectStatus('Video split at the playhead.');
    } else if (target.kind === 'image') {
      const layer = target.index === undefined ? imageLayer : extraImages[target.index - 1];
      if (!layer || t <= layer.start + 0.05 || t >= layer.end - 0.05) return false;
      if ((imageLayer ? 1 : 0) + extraImages.length >= MAX_IMAGE_LAYERS) { setProjectStatus('Splitting needs one free image layer. Remove a layer to make room.'); return false; }
      const second = { ...layer, start: t };
      if (target.index === undefined) setImageLayer({ ...layer, end: t });
      else setExtraImages((current) => current.map((item, index) => index === target.index! - 1 ? { ...item, end: t } : item));
      setExtraImages((current) => [...current, second]); setSelectedExtraImage(extraImages.length); setSelectedExtraVideo(null); setProjectStatus('Image clip split at the playhead.');
    } else if (target.kind === 'audio') {
      const layer = audioTracks[target.index]; if (!layer || t <= layer.start + 0.05 || t >= layer.start + layer.trimEnd - layer.trimStart - 0.05) return false;
      const freeIndex = audioTracks.findIndex((item) => item === null);
      if (freeIndex < 0) { setProjectStatus('Splitting needs one free audio track. Remove a clip to make room.'); return false; }
      const sourceTime = layer.trimStart + (t - layer.start);
      setAudioTracks((current) => current.map((item, index) => index === target.index ? { ...item!, trimEnd: sourceTime } : index === freeIndex ? { ...layer, start: t, trimStart: sourceTime } : item));
      setProjectStatus('Audio clip split at the playhead.');
    } else {
      const layer = textTracks.find((item) => item.id === target.id); if (!layer || t <= layer.start + 0.05 || t >= layer.end - 0.05) return false;
      const second = { ...layer, id: crypto.randomUUID(), start: t };
      setTextTracks((current) => [...current.map((item) => item.id === layer.id ? { ...item, end: t } : item), second]); setSelectedTextTrackId(second.id); setProjectStatus('Text clip split at the playhead.');
    }
    setLayerMenu(null); clearOutput(); return true;
  };
  const canSplitTarget = (target: TimelineClipTarget) => {
    if (target.kind === 'video') { if (2 + extraVideos.length >= MAX_VIDEO_LAYERS) return false; const layer = target.track === 'primary' ? primary : target.track === 'overlay' ? overlay : extraVideos[target.index]; return Boolean(layer && playhead > layer.start + 0.1 && playhead < layer.start + layer.trimEnd - layer.trimStart - 0.1); }
    if (target.kind === 'image') { if ((imageLayer ? 1 : 0) + extraImages.length >= MAX_IMAGE_LAYERS) return false; const layer = target.index === undefined ? imageLayer : extraImages[target.index - 1]; return Boolean(layer && playhead > layer.start + 0.05 && playhead < layer.end - 0.05); }
    if (target.kind === 'audio') { if (!audioTracks.some((item) => item === null)) return false; const layer = audioTracks[target.index]; return Boolean(layer && playhead > layer.start + 0.05 && playhead < layer.start + layer.trimEnd - layer.trimStart - 0.05); }
    const layer = textTracks.find((item) => item.id === target.id); return Boolean(layer && playhead > layer.start + 0.05 && playhead < layer.end - 0.05);
  };
  const moveLayerTarget = (target: TimelineClipTarget, direction: 'front' | 'back') => {
    if (target.kind !== 'video' && target.kind !== 'image') return;
    const orders = visualLayerEntries().map((entry) => entry.layer.stackOrder ?? entry.fallback);
    const next = direction === 'front' ? Math.max(...orders, 0) + 1 : Math.min(...orders, 0) - 1;
    updateLayerStackOrder(target, next); setLayerMenu(null);
  };

  const startCaptionMove = (event: ReactPointerEvent<HTMLDivElement>, track: TextLayer) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const stage = phoneRef.current?.getBoundingClientRect();
    if (!stage) return;
    setSelectedTextTrackId(track.id);
    setSelectedImage(false);
    setActiveEditorTab('text');
    captionMove.current = { id: track.id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, positionX: interpolatePosition(track).x, positionY: interpolatePosition(track).y, width: stage.width, height: stage.height };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const snapPosition = (value: number) => { if (!snapEnabled) return value; const marks = [0, 50, 100]; const nearest = marks.reduce((best, mark) => Math.abs(mark - value) < Math.abs(best - value) ? mark : best, value); return Math.abs(nearest - value) <= 2.5 ? nearest : value; };
  const putKeyframe = <T extends { positionX: number; positionY: number; keyframes?: MotionKeyframe[]; scale?: number; rotation?: number; opacity?: number }>(layer: T, x = layer.positionX, y = layer.positionY, values?: { scale?: number; rotation?: number; opacity?: number }): T => {
    const current = interpolatePosition(layer);
    const keyframe = { time: playhead, positionX: x, positionY: y, scale: values?.scale ?? current.scale, rotation: values?.rotation ?? current.rotation, opacity: values?.opacity ?? current.opacity, easing: motionEasing };
    const frames = [...(layer.keyframes || []).filter((item) => Math.abs(item.time - playhead) > 0.03), keyframe].sort((a,b) => a.time - b.time);
    return { ...layer, keyframes: frames };
  };
  const interpolatePosition = (layer: { positionX: number; positionY: number; keyframes?: MotionKeyframe[]; scale?: number; rotation?: number; opacity?: number }) => {
    const frames = [...(layer.keyframes || [])].sort((a,b) => a.time - b.time);
    const base = { x: layer.positionX, y: layer.positionY, scale: layer.scale ?? 1, rotation: layer.rotation ?? 0, opacity: layer.opacity ?? 100 };
    if (!frames.length) return base;
    let before = frames[0], after = frames[frames.length - 1];
    for (let i=0;i<frames.length;i++) { if (frames[i].time <= playhead) before=frames[i]; if (frames[i].time >= playhead) { after=frames[i]; break; } }
    const a = { x: before.positionX, y: before.positionY, scale: before.scale ?? base.scale, rotation: before.rotation ?? base.rotation, opacity: before.opacity ?? base.opacity };
    if (before === after || after.time <= before.time) return a;
    const b = { x: after.positionX, y: after.positionY, scale: after.scale ?? base.scale, rotation: after.rotation ?? base.rotation, opacity: after.opacity ?? base.opacity };
    let p=Math.max(0,Math.min(1,(playhead-before.time)/(after.time-before.time))); if(before.easing==='ease-in')p=p*p;else if(before.easing==='ease-out')p=1-(1-p)*(1-p);else if(before.easing==='ease-in-out')p=p<.5?2*p*p:1-Math.pow(-2*p+2,2)/2;
    return { x:a.x+(b.x-a.x)*p, y:a.y+(b.y-a.y)*p, scale:a.scale+(b.scale-a.scale)*p, rotation:a.rotation+(b.rotation-a.rotation)*p, opacity:a.opacity+(b.opacity-a.opacity)*p };
  };
  const updateSelectedMotion = (patch: { scale?: number; rotation?: number; opacity?: number }) => {
    const apply = <T extends { positionX:number; positionY:number; keyframes?:MotionKeyframe[]; scale?:number; rotation?:number; opacity?:number }>(layer:T, update:(value:Partial<T>)=>void) => {
      if (layer.keyframes?.length) { const p=interpolatePosition(layer); update(putKeyframe(layer,p.x,p.y,{ scale:patch.scale ?? p.scale, rotation:patch.rotation ?? p.rotation, opacity:patch.opacity ?? p.opacity })); }
      else update(patch as Partial<T>);
    };
    if(selectedImage && imageLayer) { apply(imageLayer,(v)=>updateImage(v)); return; }
    if(selectedExtraVideo !== null && extraVideos[selectedExtraVideo]) { const n=selectedExtraVideo; apply(extraVideos[n],(v)=>updateExtraVideo(n,v)); return; }
    if(selectedExtraImage !== null && extraImages[selectedExtraImage]) { const n=selectedExtraImage; apply(extraImages[n],(v)=>updateExtraImage(n,v)); return; }
    const layer=selectedVideoTrack==='primary'?primary:overlay; if(layer) apply(layer,(v)=>updateVideo(selectedVideoTrack,v));
  };
  const addSelectedKeyframe = () => {
    if(selectedImage && imageLayer) { const p=interpolatePosition(imageLayer); updateImage(putKeyframe(imageLayer,p.x,p.y)); return; }
    if(selectedExtraVideo !== null && extraVideos[selectedExtraVideo]) { const t=extraVideos[selectedExtraVideo],p=interpolatePosition(t); updateExtraVideo(selectedExtraVideo,putKeyframe(t,p.x,p.y)); return; }
    if(selectedExtraImage !== null && extraImages[selectedExtraImage]) { const t=extraImages[selectedExtraImage],p=interpolatePosition(t); updateExtraImage(selectedExtraImage,putKeyframe(t,p.x,p.y)); return; }
    const t=selectedVideoTrack==='primary'?primary:overlay; if(t) { const p=interpolatePosition(t); updateVideo(selectedVideoTrack,putKeyframe(t,p.x,p.y)); }
  };
  const moveCaption = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = captionMove.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    updateCaption(drag.id, {
      ...(selectedTextTrackId && textTracks.find((item) => item.id === drag.id)?.keyframes?.length ? putKeyframe(textTracks.find((item) => item.id === drag.id)!, snapPosition(Math.max(5, Math.min(95, drag.positionX + (event.clientX - drag.x) / drag.width * 100))), snapPosition(Math.max(5, Math.min(95, drag.positionY + (event.clientY - drag.y) / drag.height * 100)))) : { positionX: snapPosition(Math.max(5, Math.min(95, drag.positionX + (event.clientX - drag.x) / drag.width * 100))), positionY: snapPosition(Math.max(5, Math.min(95, drag.positionY + (event.clientY - drag.y) / drag.height * 100))) })
    });
  };

  const nudgeCaption = (track: TextLayer, key: string) => {
    const step = 1;
    const shift = key === 'ArrowLeft' ? [-step, 0] : key === 'ArrowRight' ? [step, 0] : key === 'ArrowUp' ? [0, -step] : [0, step];
    updateCaption(track.id, { positionX: Math.max(5, Math.min(95, track.positionX + shift[0])), positionY: Math.max(5, Math.min(95, track.positionY + shift[1])) });
  };

  const syncAudio = (time: number, playing: boolean) => {
    audioTracks.forEach((track, index) => {
      const element = audioRefs.current[index];
      if (!track || !element) return;
      const localTime = time - track.start + track.trimStart;
      if (time >= track.start && time < track.start + track.trimEnd - track.trimStart) {
        const elapsed = time - track.start;
        const remaining = track.trimEnd - track.trimStart - elapsed;
        const fadeInLevel = track.fadeIn ? Math.min(1, elapsed / track.fadeIn) : 1;
        const fadeOutLevel = track.fadeOut ? Math.min(1, remaining / track.fadeOut) : 1;
        const points = (track.volumePoints || []).slice().sort((a, b) => a.time - b.time);
        let automation = track.volume;
        if (points.length) {
          const previous = points.filter((point) => point.time <= elapsed).slice(-1)[0] || { time: 0, volume: track.volume };
          const next = points.find((point) => point.time > elapsed);
          const ratio = next ? Math.max(0, Math.min(1, (elapsed - previous.time) / Math.max(.01, next.time - previous.time))) : 0;
          automation = next ? previous.volume + (next.volume - previous.volume) * ratio : previous.volume;
        }
        const duckLevel = track.duckUnderOtherTracks && audioTracks.some((other, otherIndex) => otherIndex !== index && other && time >= other.start && time < other.start + other.trimEnd - other.trimStart) ? .28 : 1;
        element.volume = Math.max(0, Math.min(1, automation / 100 * Math.pow(10, (track.gainDb || 0) / 20) * duckLevel * Math.min(fadeInLevel, fadeOutLevel)));
        if (Math.abs(element.currentTime - localTime) > 0.45) {
          try { element.currentTime = localTime; } catch { /* metadata is still loading */ }
        }
        if (playing && element.paused) void element.play().catch(() => {});
        if (!playing && !element.paused) element.pause();
      } else if (!element.paused) {
        element.pause();
      }
    });
  };

  const syncOverlayVideo = (time: number, playing: boolean) => {
    const element = overlayVideoRef.current;
    if (!overlay || !element) return;
    const localTime = time - overlay.start + overlay.trimStart;
    const active = time >= overlay.start &&
      time < overlay.start + (overlay.trimEnd - overlay.trimStart);
    if (!active) {
      if (selectedVideoTrack === 'overlay' &&
        (element.currentTime < overlay.trimStart || element.currentTime > overlay.trimEnd)) {
        try { element.currentTime = overlay.trimStart; } catch { /* metadata is still loading */ }
      }
      if (!element.paused) element.pause();
      return;
    }
    if (Math.abs(element.currentTime - localTime) > 0.5) {
      try { element.currentTime = localTime; } catch { /* metadata is still loading */ }
    }
    if (playing && element.paused) void element.play().catch(() => {});
    if (!playing && !element.paused) element.pause();
  };

  const syncExtraVideos = (time: number, playing: boolean) => {
    extraVideos.forEach((track, index) => {
      const element = extraVideoRefs.current[index]; if (!element) return;
      const active = time >= track.start && time < track.start + track.trimEnd - track.trimStart;
      if (!active) { if (!element.paused) element.pause(); return; }
      const local = time - track.start + track.trimStart;
      if (Math.abs(element.currentTime - local) > 0.5) { try { element.currentTime = local; } catch { /* metadata is loading */ } }
      if (playing && element.paused) void element.play().catch(() => {});
      if (!playing && !element.paused) element.pause();
    });
  };

  const cropValues = (track: 'primary' | 'overlay' | 'image') => {
    const layer = track === 'image' ? imageLayer : track === 'primary' ? primary : overlay;
    const dimensions = track === 'image' ? { width: imageLayer?.sourceWidth || 0, height: imageLayer?.sourceHeight || 0 } : track === 'primary' ? primaryDimensions : overlayDimensions;
    return layer ? getCropGeometry(dimensions.width, dimensions.height, layer.zoom, layer.cropX, layer.cropY, layer.frameWidth, layer.frameHeight, layer.cropWidth, layer.cropHeight, exportPreset.settings.width / exportPreset.settings.height) : null;
  };

  const updateCropLayer = (track: 'primary' | 'overlay' | 'image', patch: { zoom?: number; cropX?: number; cropY?: number; cropWidth?: number; cropHeight?: number }) => {
    if (track === 'image') updateImage(patch);
    else updateVideo(track, patch);
  };

  const imagePreviewStyle = () => {
    if (!imageLayer) return {};
    if (imageLayer.fitMode === 'fill') {
      const crop = cropValues('image');
      if (crop && (previewPlaying || imageLayer.cropPreview)) {
        const centerX = crop.left + crop.width / 2;
        const centerY = crop.top + crop.height / 2;
        const fitScale = Math.min(100 / crop.width, 100 / crop.height);
        const scaleX = imageLayer.stretchCrop ? 100 / crop.width : fitScale;
        const scaleY = imageLayer.stretchCrop ? 100 / crop.height : fitScale;
        return { objectFit: 'contain' as const, transform: 'translate(' + (50 - centerX) + '%, ' + (50 - centerY) + '%) scaleX(' + scaleX + ') scaleY(' + scaleY + ')', transformOrigin: centerX + '% ' + centerY + '%', filter: effectCss(imageLayer.effect) };
      }
    }
    return { objectFit: 'contain' as const, transform: 'none', filter: effectCss(imageLayer.effect) };
  };

  const videoPreviewStyle = (track: 'primary' | 'overlay') => {
    const video = track === 'primary' ? primary : overlay;
    if (!video) return {};
    const filter = effectCss(video.effect);
    if (video.fitMode === 'fill') {
      const crop = cropValues(track);
      if (crop && (previewPlaying || video.cropPreview)) {
        const centerX = crop.left + crop.width / 2;
        const centerY = crop.top + crop.height / 2;
        const fitScale = Math.min(100 / crop.width, 100 / crop.height);
        const scaleX = video.stretchCrop ? 100 / crop.width : fitScale;
        const scaleY = video.stretchCrop ? 100 / crop.height : fitScale;
        return { transform: 'translate(' + (50 - centerX) + '%, ' + (50 - centerY) + '%) scaleX(' + scaleX + ') scaleY(' + scaleY + ')', transformOrigin: centerX + '% ' + centerY + '%', filter };
      }
    }
    return { transform: 'scale(' + video.zoom + ')', transformOrigin: video.cropX + '% ' + video.cropY + '%', filter };
  };

  const transitionOpacity = (start: number, end: number, fadeIn = 0, fadeOut = 0) => {
    if (playhead < start || playhead > end) return 1;
    const elapsed = playhead - start;
    const remaining = end - playhead;
    const inOpacity = fadeIn > 0 && elapsed < fadeIn ? Math.max(0, elapsed / fadeIn) : 1;
    const outOpacity = fadeOut > 0 && remaining < fadeOut ? Math.max(0, remaining / fadeOut) : 1;
    return Math.min(inOpacity, outOpacity);
  };

  const transitionMotion = (start: number, end: number, fadeIn = 0, fadeOut = 0, inEffect?: TransitionEffect, outEffect?: TransitionEffect) => {
    const effect = playhead < start + fadeIn ? inEffect : playhead > end - fadeOut ? outEffect : undefined;
    if (!effect || effect === 'fade' || effect === 'dissolve') return {};
    const entering = playhead < start + fadeIn; const progress = entering ? Math.max(0, Math.min(1, (playhead - start) / Math.max(0.01, fadeIn))) : Math.max(0, Math.min(1, (end - playhead) / Math.max(0.01, fadeOut)));
    const sign = effect === 'slide-left' || effect === 'slide-up' ? -1 : 1; const distance = (1 - progress) * 100 * sign;
    return { translate: effect === 'slide-left' || effect === 'slide-right' ? distance + '% 0' : '0 ' + distance + '%' };
  };

  const startCropDrag = (event: ReactPointerEvent<HTMLDivElement>, track: 'primary' | 'overlay' | 'image') => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const video = track === 'image' ? imageLayer : track === 'primary' ? primary : overlay;
    const geometry = cropValues(track);
    const frame = event.currentTarget.parentElement;
    if (!video || !geometry || !frame) return;
    const bounds = frame.getBoundingClientRect();
    cropDrag.current = {
      track,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      cropX: video.cropX,
      cropY: video.cropY,
      maxX: bounds.width * (geometry.contentWidth - geometry.width) / 100,
      maxY: bounds.height * (geometry.contentHeight - geometry.height) / 100
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveCropDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = cropDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const cropX = drag.maxX > 0 ? Math.max(0, Math.min(100, drag.cropX + (event.clientX - drag.x) / drag.maxX * 100)) : drag.cropX;
    const cropY = drag.maxY > 0 ? Math.max(0, Math.min(100, drag.cropY + (event.clientY - drag.y) / drag.maxY * 100)) : drag.cropY;
    updateCropLayer(drag.track, { cropX, cropY });
  };

  const startCropResize = (event: ReactPointerEvent<HTMLSpanElement>, track: 'primary' | 'overlay' | 'image', edge: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw') => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const video = track === 'image' ? imageLayer : track === 'primary' ? primary : overlay;
    const geometry = cropValues(track);
    const frame = event.currentTarget.parentElement?.parentElement;
    if (!video || !geometry || !frame) return;
    const bounds = frame.getBoundingClientRect();
    cropResize.current = {
      track,
      edge,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: geometry.left,
      top: geometry.top,
      cropX: video.cropX,
      cropY: video.cropY,
      width: geometry.width,
      height: geometry.height,
      contentWidth: geometry.contentWidth,
      contentHeight: geometry.contentHeight,
      frameWidth: bounds.width,
      frameHeight: bounds.height
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveCropResize = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const drag = cropResize.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = (event.clientX - drag.x) / drag.frameWidth * 100;
    const dy = (event.clientY - drag.y) / drag.frameHeight * 100;
    const minSize = 6;
    const minLeft = (100 - drag.contentWidth) / 2;
    const minTop = (100 - drag.contentHeight) / 2;
    let left = drag.left; let top = drag.top;
    let right = drag.left + drag.width; let bottom = drag.top + drag.height;
    if (drag.edge.includes('w')) left = Math.max(minLeft, Math.min(right - minSize, drag.left + dx));
    if (drag.edge.includes('e')) right = Math.min(minLeft + drag.contentWidth, Math.max(left + minSize, drag.left + drag.width + dx));
    if (drag.edge.includes('n')) top = Math.max(minTop, Math.min(bottom - minSize, drag.top + dy));
    if (drag.edge.includes('s')) bottom = Math.min(minTop + drag.contentHeight, Math.max(top + minSize, drag.top + drag.height + dy));
    const cropWidth = right - left; const cropHeight = bottom - top;
    const cropX = drag.contentWidth > cropWidth ? Math.max(0, Math.min(100, (left - minLeft) / (drag.contentWidth - cropWidth) * 100)) : drag.cropX;
    const cropY = drag.contentHeight > cropHeight ? Math.max(0, Math.min(100, (top - minTop) / (drag.contentHeight - cropHeight) * 100)) : drag.cropY;
    updateCropLayer(drag.track, { zoom: 1, cropWidth, cropHeight, cropX, cropY });
  };

  const startLayerMove = (event: ReactPointerEvent<HTMLDivElement>, track: 'primary' | 'overlay') => {
    if (event.button !== 0) return;
    event.preventDefault();
    const layer = track === 'primary' ? primary : overlay;
    if (!layer || !phoneRef.current) return;
    setSelectedVideoTrack(track);
    setSelectedExtraVideo(null); setSelectedExtraImage(null);
    setSelectedImage(false);
    setActiveEditorTab('video');
    const stage = phoneRef.current.getBoundingClientRect();
    const box = event.currentTarget.getBoundingClientRect();
    layerMove.current = {
      track,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      positionX: interpolatePosition(layer).x,
      positionY: interpolatePosition(layer).y,
      availableX: Math.max(0, stage.width - box.width),
      availableY: Math.max(0, stage.height - box.height)
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveLayer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = layerMove.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const layer = drag.track === 'primary' ? primary : overlay; if (!layer) return;
    const x = snapPosition(drag.availableX > 0 ? Math.max(0, Math.min(100, drag.positionX + (event.clientX - drag.x) / drag.availableX * 100)) : drag.positionX);
    const y = snapPosition(drag.availableY > 0 ? Math.max(0, Math.min(100, drag.positionY + (event.clientY - drag.y) / drag.availableY * 100)) : drag.positionY);
    updateVideo(drag.track, layer.keyframes?.length ? putKeyframe(layer, x, y) : { positionX: x, positionY: y });
  };

  const startLayerResize = (event: ReactPointerEvent<HTMLSpanElement>, track: 'primary' | 'overlay') => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const layer = track === 'primary' ? primary : overlay;
    if (!layer || !phoneRef.current) return;
    layerResize.current = {
      track,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      width: layer.frameWidth,
      height: layer.frameHeight,
      stageWidth: phoneRef.current.getBoundingClientRect().width,
      stageHeight: phoneRef.current.getBoundingClientRect().height
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveLayerResize = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const drag = layerResize.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const frameWidth = Math.max(20, Math.min(100, drag.width + (event.clientX - drag.x) / drag.stageWidth * 100));
    const frameHeight = Math.max(20, Math.min(100, drag.height + (event.clientY - drag.y) / drag.stageHeight * 100));
    updateVideo(drag.track, { frameWidth, frameHeight });
  };

  const selectVideoTrack = (track: 'primary' | 'overlay') => {
    setSelectedVideoTrack(track);
    setSelectedImage(false);
    setActiveEditorTab('video');
    if (track === 'overlay' && overlayVideoRef.current && overlay) {
      overlayVideoRef.current.pause();
      try { overlayVideoRef.current.currentTime = overlay.trimStart; } catch { /* metadata is still loading */ }
    }
  };

  const handleMainPlay = () => {
    const video = mainVideoRef.current;
    if (video && primary && (video.currentTime < primary.trimStart || video.currentTime >= primary.trimEnd)) {
      video.currentTime = primary.trimStart;
    }
    setPreviewPlaying(true);
    syncAudio(playhead, true);
    syncOverlayVideo(playhead, true);
    syncExtraVideos(playhead, true);
  };

  const handleMainTime = () => {
    const video = mainVideoRef.current;
    if (!video || !primary) return;
    if (video.currentTime >= primary.trimEnd) {
      video.currentTime = primary.trimEnd;
      const boundary = primary.start + primary.trimEnd - primary.trimStart;
      if (boundary < totalDuration - 0.05) {
        timelineClockRef.current = { from: boundary, startedAt: performance.now() };
        setTimelineClockActive(true); setPlayhead(boundary); video.pause();
      } else { setPreviewPlaying(false); video.pause(); }
      return;
    }
    const time = primary.start + video.currentTime - primary.trimStart;
    setPlayhead(time);
    syncAudio(time, !video.paused);
    syncOverlayVideo(time, !video.paused);
    syncExtraVideos(time, !video.paused);
  };

  const seekPreview = (value: number) => {
    const safe = Math.max(0, Math.min(value, totalDuration));
    setPlayhead(safe);
    if (timelineClockRef.current) timelineClockRef.current = { from: safe, startedAt: performance.now() };
    if (primary && mainVideoRef.current) {
      const local = safe - primary.start + primary.trimStart;
      mainVideoRef.current.currentTime = Math.max(
        primary.trimStart,
        Math.min(primary.trimEnd, local)
      );
    }
    syncAudio(safe, false);
    syncOverlayVideo(safe, false);
    syncExtraVideos(safe, false);
  };

  const cancelExport = () => { cancelRequested.current = true; setProjectStatus('Stopping render…'); resetFFmpeg(); };
  const handleExport = async () => {
    if (busy) return;
    if ((imageLayer && imageLayer.end <= imageLayer.start) || extraImages.some((layer) => layer.end <= layer.start)) {
      setError('Set the image out time after its in time.');
      return;
    }
    if ([primary, overlay, ...extraVideos].some((track) => track && track.trimEnd <= track.trimStart)) {
      setError('Wait for the main video to finish loading, then choose a valid trim range.');
      return;
    }
    if (trackBytes > MAX_PROJECT_BYTES) {
      setError('The combined video, image, and audio files must be no larger than 200 MiB.');
      return;
    }
    if (totalDuration > MAX_TIMELINE_SECONDS) {
      setError('Keep the full timeline to 3 minutes or less for browser export.');
      return;
    }
    const activeCaptions = textTracks.filter((track) => track.text.trim() && track.end > track.start);
    const project: TimelineProject = {
      primaryVideo: primary,
      overlayVideo: overlay && overlay.trimEnd > overlay.trimStart ? overlay : null,
      additionalVideos: extraVideos.filter((track) => track.trimEnd > track.trimStart),
      imageLayer: imageLayer && imageLayer.end > imageLayer.start ? imageLayer : null,
      additionalImages: extraImages.filter((layer) => layer.end > layer.start),
      audioTracks: audioTracks.filter(
        (track): track is AudioTrack => Boolean(track && track.duration > 0)
      ),
      textTracks: activeCaptions,
      exportSettings: { ...(EXPORT_PRESETS.find((preset) => preset.id === exportPresetId)?.settings || EXPORT_PRESETS[0].settings), quality: exportQuality },
      backgroundMode, backgroundColor, backgroundImage: backgroundImage?.file || null
    };
    cancelRequested.current = false;
    setBusy(true);
    setError('');
    clearOutput(true);
    try {
      setRenderProgress(0);
      const result = await exportTimeline(project, setRenderProgress);
      const versionFile = new File([result], 'ihavesomework-' + exportPresetId + '.mp4', { type: 'video/mp4' });
      const url = URL.createObjectURL(versionFile);
      outputUrlRef.current = url;
      setOutputUrl(url);
      setOutputName(versionFile.name);
      setOutputSize(versionFile.size);
      setRenderedVersions((current) => {
        const next = [...current, { url, name: versionFile.name, size: versionFile.size, presetId: exportPresetId }];
        if (next.length > 4) URL.revokeObjectURL(next[0].url);
        return next.slice(-4);
      });
    } catch (reason) {
      if (cancelRequested.current) setProjectStatus('Render cancelled.');
      else setError(reason instanceof Error ? reason.message : 'Could not render this timeline. Try smaller media files or another codec.');
    } finally {
      setBusy(false);
    }
  };

  const menuTarget = layerMenu?.target;
  const canDuplicateMenuTarget = menuTarget ? menuTarget.kind === 'video'
    ? Number(Boolean(primary)) + Number(Boolean(overlay)) + extraVideos.length < MAX_VIDEO_LAYERS
    : menuTarget.kind === 'image'
      ? (imageLayer ? 1 : 0) + extraImages.length < MAX_IMAGE_LAYERS
      : menuTarget.kind === 'audio'
        ? audioTracks.some((track) => !track)
        : textTracks.length < MAX_CAPTIONS : false;

  const laneWidth = Math.max(totalDuration, 1);
  const position = (start: number) => Math.max(0, Math.min(100, start / laneWidth * 100));
  const width = (length: number, start = 0) =>
    Math.max(1.5, Math.min(100 - position(start), length / laneWidth * 100));

  const startClipDrag = (event: ReactPointerEvent<HTMLSpanElement>, target: TimelineClipTarget, edge: 'move' | 'start' | 'end') => {
    if (busy || event.button !== 0) return;
    setActiveEditorTab(target.kind === 'video' ? 'video' : target.kind === 'image' ? 'image' : target.kind);
    if (target.kind === 'video') { if (target.track === 'extra') { setSelectedExtraVideo(target.index); setSelectedExtraImage(null); setSelectedVideoTrack('primary'); } else { setSelectedVideoTrack(target.track); setSelectedExtraVideo(null); } setSelectedImage(false); }
    if (target.kind === 'image') { if (target.index === undefined) setSelectedImage(true); else { setSelectedExtraImage(target.index - 1); setSelectedImage(false); } }
    if (target.kind === 'text') { setSelectedTextTrackId(target.id); setSelectedImage(false); setSelectedExtraImage(null); setSelectedExtraVideo(null); }
    if (edge !== 'move') event.stopPropagation();
    event.preventDefault();
    let initialStart = 0;
    let initialEnd = 0;
    let initialTrimStart = 0;
    let initialTrimEnd = 0;
    let sourceDuration = 0;
    if (target.kind === 'video') {
      const track = target.track === 'primary' ? primary : target.track === 'overlay' ? overlay : extraVideos[target.index];
      if (!track) return;
      initialStart = track.start; initialTrimStart = track.trimStart; initialTrimEnd = track.trimEnd; sourceDuration = track.duration;
    } else if (target.kind === 'image') {
      const image = target.index === undefined ? imageLayer : extraImages[target.index - 1];
      if (!image) return;
      initialStart = image.start; initialEnd = image.end;
    } else if (target.kind === 'audio') {
      const track = audioTracks[target.index];
      if (!track) return;
      initialStart = track.start; initialTrimStart = track.trimStart; initialTrimEnd = track.trimEnd; sourceDuration = track.duration;
    } else {
      const track = textTracks.find((item) => item.id === target.id);
      if (!track) return;
      initialStart = track.start; initialEnd = track.end;
    }
    const rail = edge === 'move' ? event.currentTarget.parentElement : event.currentTarget.parentElement?.parentElement;
    const railWidth = rail?.getBoundingClientRect().width || 0;
    if (!railWidth) return;
    timelineClipDrag.current = { target, edge, pointerId: event.pointerId, startX: event.clientX, railWidth, timelineDuration: Math.max(1, totalDuration), initialStart, initialEnd, initialTrimStart, initialTrimEnd, sourceDuration };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const snapTimelineStart = (value: number) => {
    if (!snapToBeats) return value;
    let closest = value; let distance = 0.12;
    audioTracks.forEach((track) => (track?.beatMarkers || []).forEach((marker) => {
      const timelineBeat = track!.start + marker - track!.trimStart;
      const diff = Math.abs(timelineBeat - value); if (diff < distance) { closest = timelineBeat; distance = diff; }
    }));
    return closest;
  };
  const moveClipDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const drag = timelineClipDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = (event.clientX - drag.startX) / drag.railWidth * drag.timelineDuration;
    const minLength = Math.min(0.1, Math.max(0.01, drag.sourceDuration || drag.initialEnd - drag.initialStart));
    if (drag.target.kind === 'video') {
      const layer = drag.target.track === 'primary' ? primary : drag.target.track === 'overlay' ? overlay : extraVideos[drag.target.index];
      if (!layer) return;
      const videoTarget = drag.target;
      const update = (patch: Partial<VideoTrack>) => videoTarget.track === 'extra' ? updateExtraVideo(videoTarget.index, patch) : updateVideo(videoTarget.track, patch);
      if (drag.edge === 'move') update({ start: Math.max(0, snapTimelineStart(drag.initialStart + delta)) });
      else if (drag.edge === 'start') {
        const change = Math.max(-drag.initialStart, Math.min(drag.initialTrimEnd - drag.initialTrimStart - minLength, delta));
        update({ start: drag.initialStart + change, trimStart: drag.initialTrimStart + change });
      } else {
        update({ trimEnd: Math.max(drag.initialTrimStart + minLength, Math.min(drag.sourceDuration, drag.initialTrimEnd + delta)) });
      }
    } else if (drag.target.kind === 'image') {
      const imageTarget = drag.target as Extract<TimelineClipTarget, { kind: 'image' }>;
      const update = (patch: Partial<ImageTrack>) => imageTarget.index === undefined ? updateImage(patch) : updateExtraImage(imageTarget.index - 1, patch);
      const image = imageTarget.index === undefined ? imageLayer : extraImages[imageTarget.index - 1];
      if (!image) return;
      if (drag.edge === 'move') { const start = Math.max(0, snapTimelineStart(drag.initialStart + delta)); update({ start, end: start + drag.initialEnd - drag.initialStart }); }
      else if (drag.edge === 'start') update({ start: Math.max(0, Math.min(drag.initialEnd - 0.1, drag.initialStart + delta)) });
      else update({ end: Math.max(drag.initialStart + 0.1, drag.initialEnd + delta) });
    } else if (drag.target.kind === 'audio') {
      const track = audioTracks[drag.target.index];
      if (!track) return;
      if (drag.edge === 'move') updateAudio(drag.target.index, { start: Math.max(0, snapTimelineStart(drag.initialStart + delta)) });
      else if (drag.edge === 'start') {
        const change = Math.max(-drag.initialStart, Math.min(drag.initialTrimEnd - drag.initialTrimStart - minLength, delta));
        updateAudio(drag.target.index, { start: drag.initialStart + change, trimStart: drag.initialTrimStart + change });
      } else {
        updateAudio(drag.target.index, { trimEnd: Math.max(drag.initialTrimStart + minLength, Math.min(drag.sourceDuration, drag.initialTrimEnd + delta)) });
      }
    } else {
      const textTarget = drag.target as Extract<TimelineClipTarget, { kind: 'text' }>;
      const track = textTracks.find((item) => item.id === textTarget.id);
      if (!track) return;
      if (drag.edge === 'move') {
        const start = Math.max(0, snapTimelineStart(drag.initialStart + delta));
        updateCaption(textTarget.id, { start, end: start + drag.initialEnd - drag.initialStart });
      } else if (drag.edge === 'start') {
        updateCaption(textTarget.id, { start: Math.max(0, Math.min(drag.initialEnd - 0.1, drag.initialStart + delta)) });
      } else {
        updateCaption(textTarget.id, { end: Math.max(drag.initialStart + 0.1, drag.initialEnd + delta) });
      }
    }
  };

  const endClipDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (timelineClipDrag.current?.pointerId === event.pointerId) timelineClipDrag.current = null;
  };

  const clipDragProps = (target: TimelineClipTarget) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLSpanElement>) => startClipDrag(event, target, 'move'),
    onPointerMove: moveClipDrag,
    onPointerUp: endClipDrag,
    onPointerCancel: endClipDrag,
    'data-selected': selectedTimelineClips.includes(clipSelectionKey(target)),
    onClick: (event: ReactMouseEvent<HTMLSpanElement>) => {
      const key = clipSelectionKey(target);
      setSelectedTimelineClips((current) => event.shiftKey ? (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]) : [key]);
    },
    onContextMenu: (event: ReactMouseEvent<HTMLSpanElement>) => openLayerMenu(event, target)
  });
  const clipSelectionKey = (target: TimelineClipTarget) => target.kind === 'video' ? 'video:' + target.track + (target.track === 'extra' ? ':' + target.index : '') : target.kind === 'image' ? 'image:' + (target.index || 0) : target.kind === 'audio' ? 'audio:' + target.index : 'text:' + target.id;
  const targetFromSelectionKey = (key: string): TimelineClipTarget | null => {
    const parts = key.split(':');
    if (parts[0] === 'video' && (parts[1] === 'primary' || parts[1] === 'overlay')) return { kind: 'video', track: parts[1] };
    if (parts[0] === 'video' && parts[1] === 'extra') return { kind: 'video', track: 'extra', index: Number(parts[2]) };
    if (parts[0] === 'image') return { kind: 'image', ...(Number(parts[1]) ? { index: Number(parts[1]) } : {}) };
    if (parts[0] === 'audio') return { kind: 'audio', index: Number(parts[1]) };
    if (parts[0] === 'text') return { kind: 'text', id: parts.slice(1).join(':') };
    return null;
  };
  const timelineTargetTiming = (target: TimelineClipTarget) => {
    if (target.kind === 'video') { const layer = target.track === 'primary' ? primary : target.track === 'overlay' ? overlay : extraVideos[target.index]; return layer ? { start: layer.start, end: layer.start + layer.trimEnd - layer.trimStart } : null; }
    if (target.kind === 'image') { const layer = target.index === undefined ? imageLayer : extraImages[target.index - 1]; return layer ? { start: layer.start, end: layer.end } : null; }
    if (target.kind === 'audio') { const layer = audioTracks[target.index]; return layer ? { start: layer.start, end: layer.start + layer.trimEnd - layer.trimStart } : null; }
    const layer = textTracks.find((item) => item.id === target.id); return layer ? { start: layer.start, end: layer.end } : null;
  };
  const addVideoAfter = (target: TimelineClipTarget, file?: File) => {
    if (!file || target.kind !== 'video') return;
    const timing = timelineTargetTiming(target);
    if (!timing) { setError('Select an existing video clip first.'); return; }
    if (timing.end <= timing.start + .05) { setError('Wait for this video to finish loading before adding after it.'); return; }
    if (timing.end >= MAX_TIMELINE_SECONDS) { setError('There is no room after this clip within the 3-minute timeline limit.'); return; }
    const startAt = Math.min(MAX_TIMELINE_SECONDS - .1, timing.end);
    if (!primary) chooseVideo('primary', file, startAt, true);
    else if (!overlay) chooseVideo('overlay', file, startAt, true);
    else chooseExtraVideo(file, startAt, true);
    seekPreview(startAt); setProjectStatus('New video added after the selected video at ' + formatTime(startAt) + '.');
  };
  const addAudioAfter = (index: number, file?: File) => {
    if (!file) return;
    const source = audioTracks[index]; const timing = source ? { end: source.start + source.trimEnd - source.trimStart, duration: source.trimEnd - source.trimStart } : null;
    const slot = audioTracks.findIndex((track) => !track);
    if (!timing) { setError('Select an existing audio clip first.'); return; }
    if (timing.duration <= .05) { setError('Wait for this audio clip to finish loading before adding after it.'); return; }
    if (timing.end >= MAX_TIMELINE_SECONDS) { setError('There is no room after this clip within the 3-minute timeline limit.'); return; }
    if (slot < 0) { setError('Remove an audio track to make room for another clip.'); return; }
    const startAt = Math.min(MAX_TIMELINE_SECONDS - .1, timing.end); chooseAudio(slot, file, startAt); seekPreview(startAt); setProjectStatus('New audio clip added after A' + (index + 1) + '.');
  };
  const addImageAfter = (target: TimelineClipTarget, file?: File) => {
    if (!file || target.kind !== 'image') return;
    const timing = timelineTargetTiming(target);
    if (!timing) { setError('Select an existing image clip first.'); return; }
    if (timing.end >= MAX_TIMELINE_SECONDS) { setError('There is no room after this image within the 3-minute timeline limit.'); return; }
    const startAt = Math.min(MAX_TIMELINE_SECONDS - .1, timing.end); chooseExtraImage(file, startAt, Math.max(.1, timing.end - timing.start), true); seekPreview(startAt); setProjectStatus('New image added after the selected image.');
  };
  const addTextAfter = (id: string) => {
    if (textTracks.length >= MAX_CAPTIONS) { setError('You can add up to twenty text clips.'); return; }
    const source = textTracks.find((track) => track.id === id); if (!source) return;
    if (source.end >= MAX_TIMELINE_SECONDS) { setError('There is no room after this text clip within the 3-minute timeline limit.'); return; }
    const duration = Math.max(.1, source.end - source.start); const start = Math.min(MAX_TIMELINE_SECONDS - .1, source.end);
    const next: TextLayer = { ...source, id: crypto.randomUUID(), text: '', start, end: Math.min(MAX_TIMELINE_SECONDS, start + duration) };
    setTextTracks((current) => [...current, next]); setSelectedTextTrackId(next.id); setActiveEditorTab('text'); seekPreview(next.start); setProjectStatus('New text clip added after this caption.'); clearOutput();
  };
  const deleteSelectedTimelineClips = (ripple = false) => {
    const targets = selectedTimelineClips.map(targetFromSelectionKey).filter((target): target is TimelineClipTarget => Boolean(target));
    if (!targets.length) return;
    if (ripple && targets.length === 1) {
      const timing = timelineTargetTiming(targets[0]); const gap = timing ? timing.end - timing.start : 0;
      if (timing && gap > 0) {
        const selectedKey = clipSelectionKey(targets[0]); const cutEnd = timing.end;
        const shifted = <T extends { start: number }>(layer: T) => layer.start >= cutEnd - .01 ? { ...layer, start: Math.max(0, layer.start - gap) } : layer;
        setPrimary((layer) => layer && clipSelectionKey({ kind: 'video', track: 'primary' }) !== selectedKey ? shifted(layer) : layer);
        setOverlay((layer) => layer && clipSelectionKey({ kind: 'video', track: 'overlay' }) !== selectedKey ? shifted(layer) : layer);
        setExtraVideos((current) => current.map((layer, index) => clipSelectionKey({ kind: 'video', track: 'extra', index }) !== selectedKey ? shifted(layer) : layer));
        setImageLayer((layer) => layer && clipSelectionKey({ kind: 'image' }) !== selectedKey ? shifted(layer) : layer);
        setExtraImages((current) => current.map((layer, index) => clipSelectionKey({ kind: 'image', index: index + 1 }) !== selectedKey ? shifted(layer) : layer));
        setAudioTracks((current) => current.map((layer, index) => layer && clipSelectionKey({ kind: 'audio', index }) !== selectedKey ? shifted(layer) : layer));
        setTextTracks((current) => current.map((layer) => clipSelectionKey({ kind: 'text', id: layer.id }) !== selectedKey ? shifted(layer) : layer));
      }
    }
    targets.forEach((target) => deleteLayerTarget(target)); setSelectedTimelineClips([]); clearOutput();
  };
  const trimHandle = (target: TimelineClipTarget, edge: 'start' | 'end') => (
    <span className={'timeline-clip-trim-handle timeline-clip-trim-' + edge} role="presentation" aria-label={'Trim clip ' + edge}
      onPointerDown={(event) => startClipDrag(event, target, edge)} onPointerMove={moveClipDrag} onPointerUp={endClipDrag} onPointerCancel={endClipDrag} />
  );

  const activeMotionLayer = selectedImage ? imageLayer : selectedExtraVideo !== null ? extraVideos[selectedExtraVideo] : selectedExtraImage !== null ? extraImages[selectedExtraImage] : activeLayer;
  const activeMotion = activeMotionLayer ? interpolatePosition(activeMotionLayer) : { scale:1, rotation:0, opacity:100, x:50, y:50 };
  useEffect(() => {
    if (!previewPlaying || !timelineClockActive || !timelineClockRef.current) return;
    const timer = window.setInterval(() => {
      const clock = timelineClockRef.current; if (!clock) return;
      const time = clock.from + (performance.now() - clock.startedAt) / 1000;
      if (time >= totalDuration) {
        const end = totalDuration; timelineClockRef.current = null; setTimelineClockActive(false); setPlayhead(end); setPreviewPlaying(false);
        syncAudio(end, false); syncOverlayVideo(end, false); syncExtraVideos(end, false); return;
      }
      setPlayhead(time); syncAudio(time, true); syncOverlayVideo(time, true); syncExtraVideos(time, true);
    }, 33);
    return () => window.clearInterval(timer);
  }, [previewPlaying, timelineClockActive, totalDuration, audioTracks, overlay, extraVideos]);
  return (
    <div className="reels-tool">
      <header className="reels-hero">
        <span className="reels-eyebrow">VIDEO · SHORTS · REELS · STATUS</span>
        <h2>Your video studio.</h2>
        <p>Arrange clips, add captions and audio, then export a version for your destination.</p>
        <div className="reels-mode-switch" role="tablist" aria-label="Editing mode"><Button role="tab" aria-selected={editorMode === 'quick'} size="small" variant={editorMode === 'quick' ? 'contained' : 'outlined'} onClick={() => setEditorMode('quick')}>Quick create</Button><Button role="tab" aria-selected={editorMode === 'full'} size="small" variant={editorMode === 'full' ? 'contained' : 'outlined'} onClick={() => setEditorMode('full')}>Full timeline</Button>{editorMode === 'quick' && <span>Add media, arrange it on the canvas, choose a platform, and render.</span>}</div>
      </header>

          <div className="timeline-project-actions">
            <Button size="small" variant="outlined" onClick={() => void saveProject()} disabled={busy || !hasProjectContent}>Save now</Button>
            <Button size="small" variant="text" onClick={() => void loadProject()} disabled={busy}>Open saved</Button>
            <Button size="small" variant="text" onClick={() => void exportProjectBundle()} disabled={busy || !hasProjectContent}>Download project</Button>
            <Button size="small" variant="text" onClick={() => bundleInputRef.current?.click()} disabled={busy}>Import project</Button>
            <input ref={bundleInputRef} hidden type="file" accept=".zip,.ihsw.zip,application/zip" onChange={(event) => { void importProjectBundle(event.target.files?.[0]); event.target.value = ''; }} />
            <span className="timeline-autosave-note">Autosaves in this browser</span>{projectStatus && <span role="status">{projectStatus}</span>}
          </div>

      <div className="timeline-workspace">
        <section className="timeline-editor" aria-label="Video timeline editor">
          <div className="timeline-editor-tabs" role="tablist" aria-label="Editor settings">
            {(['video', 'image', 'audio', 'text'] as const).map((tab) => <Button key={tab} size="small" role="tab" aria-selected={activeEditorTab === tab} variant={activeEditorTab === tab ? 'contained' : 'text'} onClick={() => setActiveEditorTab(tab)}>{tab === 'video' ? 'Video' : tab === 'image' ? 'Image' : tab === 'audio' ? 'Audio' : 'Text'}</Button>)}
          </div>
          <div className="timeline-editor-panel" role="tabpanel" hidden={activeEditorTab !== 'video'}>
          <div className="timeline-media-heading">
            <span className="timeline-section-icon"><MovieCreationOutlined /></span>
            <div><strong>Video tracks</strong><span>Add clips, then select a layer to edit it</span></div>
          </div>

          <div className={'timeline-track-card video-track-card ' + (selectedVideoTrack === 'primary' ? 'timeline-track-selected' : '')}>
            <div className="timeline-track-top">
              <div className="timeline-track-name" role="button" tabIndex={0} onClick={() => selectVideoTrack('primary')} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') selectVideoTrack('primary'); }}><span className="track-badge video-badge">V1</span><strong>Main video</strong></div>
              {primary && (
                <div className="timeline-track-top-actions"><Button size="small" component="label" disabled={busy || !primary.duration || primary.trimEnd <= primary.trimStart || Number(Boolean(primary)) + Number(Boolean(overlay)) + extraVideos.length >= MAX_VIDEO_LAYERS}>Add after V1<input hidden type="file" accept="video/*,.mkv" onChange={(event) => { addVideoAfter({ kind: 'video', track: 'primary' }, event.target.files?.[0]); event.target.value = ''; }} /></Button><Button size="small" onClick={() => chooseVideo('primary')} disabled={busy}>Remove</Button></div>
              )}
            </div>
            {!primary ? (
              <Button
                component="label"
                className="timeline-add-media"
                variant="outlined"
                startIcon={<UploadFileOutlined />}
                disabled={busy}
              >
                Add main video
                <input hidden type="file" accept="video/*,.mkv" onChange={(event) => {
                  chooseVideo('primary', event.target.files?.[0]);
                  event.target.value = '';
                }} />
              </Button>
            ) : (
              <>
                <div className="timeline-asset-line">
                  <MovieCreationOutlined /><strong title={primary.file.name}>{primary.file.name}</strong>
                  <small>{sizeLabel(primary.file.size)}</small>
                  <Button size="small" component="label" disabled={busy}>Replace<input hidden type="file" accept="video/*,.mkv" onChange={(event) => {
                    chooseVideo('primary', event.target.files?.[0]);
                    event.target.value = '';
                  }} /></Button>
                </div>
                <div className="timeline-track-controls">
                  <div className="timeline-trim-label"><span>Source trim</span><strong>{formatTime(primary.trimStart)} – {formatTime(primary.trimEnd || primary.duration)}</strong></div>
                  <Slider
                    value={[primary.trimStart, primary.trimEnd || primary.duration]}
                    min={0}
                    max={Math.max(primary.duration, 1)}
                    step={0.1}
                    disableSwap
                    disabled={!primary.duration || busy}
                    aria-label="Main video trim"
                    onChange={(_, value) => {
                      const range = value as number[];
                      updateVideo('primary', { trimStart: range[0], trimEnd: range[1] });
                    }}
                  />
                </div>
                <div className="timeline-track-lane">
                  <span className="timeline-clip main-clip timeline-draggable-clip" style={{ left: position(primary.start) + '%', width: width(primary.trimEnd - primary.trimStart, primary.start) + '%' }} {...clipDragProps({ kind: 'video', track: 'primary' })}>
                    {trimHandle({ kind: 'video', track: 'primary' }, 'start')}<MovieCreationOutlined /> {primary.file.name}{trimHandle({ kind: 'video', track: 'primary' }, 'end')}
                  </span>
                </div>
              </>
            )}
            {primary && renderVideoSettings('primary', primary)}
          </div>

          <div className={'timeline-track-card video-track-card ' + (selectedVideoTrack === 'overlay' ? 'timeline-track-selected' : '')}>
            <div className="timeline-track-top">
              <div className="timeline-track-name" role="button" tabIndex={0} onClick={() => selectVideoTrack('overlay')} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') selectVideoTrack('overlay'); }}><span className="track-badge video-badge">V2</span><strong>Second video layer</strong><small>Optional</small></div>
              {overlay && <div className="timeline-track-top-actions"><Button size="small" component="label" disabled={busy || !overlay.duration || overlay.trimEnd <= overlay.trimStart || Number(Boolean(primary)) + Number(Boolean(overlay)) + extraVideos.length >= MAX_VIDEO_LAYERS}>Add after V2<input hidden type="file" accept="video/*,.mkv" onChange={(event) => { addVideoAfter({ kind: 'video', track: 'overlay' }, event.target.files?.[0]); event.target.value = ''; }} /></Button><Button size="small" onClick={() => chooseVideo('overlay')} disabled={busy}>Remove</Button></div>}
            </div>
            {!overlay ? (
              <Button component="label" className="timeline-add-media" variant="outlined" startIcon={<AddOutlined />} disabled={busy}>
                Add overlay video
                <input hidden type="file" accept="video/*,.mkv" onChange={(event) => {
                  chooseVideo('overlay', event.target.files?.[0]);
                  event.target.value = '';
                }} />
              </Button>
            ) : (
              <>
                <div className="timeline-asset-line">
                  <MovieCreationOutlined /><strong title={overlay.file.name}>{overlay.file.name}</strong><small>{sizeLabel(overlay.file.size)}</small>
                  <Button size="small" component="label" disabled={busy}>Replace<input hidden type="file" accept="video/*,.mkv" onChange={(event) => {
                    chooseVideo('overlay', event.target.files?.[0]);
                    event.target.value = '';
                  }} /></Button>
                </div>
                <div className="timeline-track-controls">
                  <div className="timeline-trim-label"><span>Source trim</span><strong>{formatTime(overlay.trimStart)} – {formatTime(overlay.trimEnd || overlay.duration)}</strong></div>
                  <Slider
                    value={[overlay.trimStart, overlay.trimEnd || overlay.duration]}
                    min={0}
                    max={Math.max(overlay.duration, 1)}
                    step={0.1}
                    disableSwap
                    disabled={!overlay.duration || busy}
                    aria-label="Overlay video trim"
                    onChange={(_, value) => {
                      const range = value as number[];
                      updateVideo('overlay', { trimStart: range[0], trimEnd: range[1] });
                    }}
                  />
                  <TextField
                    type="number"
                    size="small"
                    label="Start on timeline (sec)"
                    value={overlay.start}
                    inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.5 }}
                    onChange={(event) => updateVideo('overlay', { start: Math.max(0, Number(event.target.value) || 0) })}
                    disabled={busy}
                  />
                </div>
                <div className="timeline-track-lane">
                  <span className="timeline-clip overlay-clip timeline-draggable-clip" style={{ left: position(overlay.start) + '%', width: width(overlay.trimEnd - overlay.trimStart, overlay.start) + '%' }} {...clipDragProps({ kind: 'video', track: 'overlay' })}>
                    {trimHandle({ kind: 'video', track: 'overlay' }, 'start')}<MovieCreationOutlined /> {overlay.file.name}{trimHandle({ kind: 'video', track: 'overlay' }, 'end')}
                  </span>
                </div>
              </>
            )}
            {overlay && renderVideoSettings('overlay', overlay)}
          </div>
          {extraVideos.map((track, index) => <div className="timeline-track-card video-track-card" key={'extra-video-' + index}>
            <div className="timeline-track-top timeline-extra-video-top"><div className="timeline-track-name" role="button" tabIndex={0} onClick={() => { setSelectedExtraVideo(index); setSelectedExtraImage(null); setSelectedImage(false); setActiveEditorTab('video'); }}><span className="track-badge video-badge">V{index + 3}</span><strong title={track.file.name}>{track.file.name}</strong></div><div className="timeline-extra-track-actions"><Button size="small" component="label" disabled={busy}>Replace<input hidden type="file" accept="video/*,.mkv" onChange={(event) => { const file = event.target.files?.[0]; if (file && file.size <= MAX_TRACK_ASSET_BYTES) updateExtraVideo(index, { file, url: makeUrl(file), duration: 0, trimStart: 0, trimEnd: 0 }); else if (file) setError('Each video must be no larger than 150 MiB.'); event.target.value = ''; }} /></Button><Button size="small" component="label" disabled={busy || !track.duration || track.trimEnd <= track.trimStart || Number(Boolean(primary)) + Number(Boolean(overlay)) + extraVideos.length >= MAX_VIDEO_LAYERS}>Add after V{index + 3}<input hidden type="file" accept="video/*,.mkv" onChange={(event) => { addVideoAfter({ kind: 'video', track: 'extra', index }, event.target.files?.[0]); event.target.value = ''; }} /></Button><Button size="small" onClick={() => removeExtraVideo(index)} disabled={busy}>Remove</Button></div></div>
            <div className="timeline-track-controls timeline-text-times"><TextField type="number" size="small" label="Start (sec)" value={track.start} inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.1 }} onChange={(event) => updateExtraVideo(index, { start: Math.max(0, Number(event.target.value) || 0) })} disabled={busy} /><TextField select size="small" label="Transition" value={track.transitionInEffect || 'fade'} onChange={(event) => updateExtraVideo(index, { transitionIn: 0.5, transitionOut: 0.5, transitionInEffect: event.target.value as TransitionEffect, transitionOutEffect: event.target.value as TransitionEffect })} disabled={busy}><MenuItem value="fade">Fade</MenuItem><MenuItem value="slide-left">Slide from left</MenuItem><MenuItem value="slide-right">Slide from right</MenuItem><MenuItem value="slide-up">Slide from top</MenuItem><MenuItem value="slide-down">Slide from bottom</MenuItem></TextField></div>
            <div className="timeline-track-lane"><span className="timeline-clip overlay-clip timeline-draggable-clip" style={{ left: position(track.start) + '%', width: width(track.trimEnd - track.trimStart, track.start) + '%' }} {...clipDragProps({ kind: 'video', track: 'extra', index })}>{trimHandle({ kind: 'video', track: 'extra', index }, 'start')}{track.file.name}{trimHandle({ kind: 'video', track: 'extra', index }, 'end')}</span></div>
          </div>)}
          {primary && overlay && 2 + extraVideos.length < MAX_VIDEO_LAYERS && <Button component="label" className="timeline-add-media" variant="outlined" startIcon={<AddOutlined />} disabled={busy}>Add video layer<input hidden type="file" accept="video/*,.mkv" onChange={(event) => { chooseExtraVideo(event.target.files?.[0]); event.target.value = ''; }} /></Button>}
          </div>

          <div className="timeline-editor-panel" role="tabpanel" hidden={activeEditorTab !== 'image'}>
<div className="timeline-media-heading timeline-heading-gap">
            <span className="timeline-section-icon image-icon"><ImageOutlined /></span>
            <div><strong>Image layer</strong><span>Place a timed photo or graphic on the canvas</span></div>
          </div>
          <div className={'timeline-track-card ' + (selectedImage ? 'timeline-track-selected' : '')}>
            <div className="timeline-track-top">
              <div className="timeline-track-name"><span className="track-badge image-badge">I1</span><strong>Image</strong></div>
                {imageLayer && <div className="timeline-track-top-actions"><Button size="small" component="label" disabled={busy || (imageLayer ? 1 : 0) + extraImages.length >= MAX_IMAGE_LAYERS}>Add after I1<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { addImageAfter({ kind: 'image' }, event.target.files?.[0]); event.target.value = ''; }} /></Button><Button size="small" onClick={() => chooseImage()} disabled={busy}>Remove</Button></div>}
            </div>
            {!imageLayer ? <Button component="label" className="timeline-add-media" variant="outlined" startIcon={<ImageOutlined />} disabled={busy}>Add image<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { chooseImage(event.target.files?.[0]); event.target.value = ''; }} /></Button> : <>
              <div className="timeline-asset-line"><ImageOutlined /><strong title={imageLayer.file.name}>{imageLayer.file.name}</strong><Button size="small" component="label" disabled={busy}>Replace<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { chooseImage(event.target.files?.[0]); event.target.value = ''; }} /></Button></div>
              <div className="timeline-track-controls timeline-text-times">
                <TextField type="number" size="small" label="In (sec)" value={imageLayer.start} inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.1 }} onChange={(event) => updateImage({ start: Math.max(0, Number(event.target.value) || 0) })} disabled={busy} />
                <TextField type="number" size="small" label="Out (sec)" value={imageLayer.end} inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.1 }} onChange={(event) => updateImage({ end: Math.max(0, Number(event.target.value) || 0) })} disabled={busy} />
              </div>
              <div className="timeline-track-lane"><span className="timeline-clip image-clip timeline-draggable-clip" style={{ left: position(imageLayer.start) + '%', width: width(imageLayer.end - imageLayer.start, imageLayer.start) + '%' }} {...clipDragProps({ kind: 'image' })}>{trimHandle({ kind: 'image' }, 'start')}<ImageOutlined />{imageLayer.file.name}{trimHandle({ kind: 'image' }, 'end')}</span></div>
            </>}
            {imageLayer && renderImageSettings(imageLayer)}
          </div>
          {extraImages.map((track, index) => <div className="timeline-track-card" key={'extra-image-' + index}>
            <div className="timeline-track-top"><div className="timeline-track-name" role="button" tabIndex={0} onClick={() => { setSelectedExtraImage(index); setSelectedExtraVideo(null); setSelectedImage(false); setActiveEditorTab('image'); }}><span className="track-badge image-badge">I{index + 2}</span><strong>{track.file.name}</strong></div><div className="timeline-track-top-actions"><Button size="small" component="label" disabled={busy}>Replace<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file && /^image\/(png|jpeg|webp)$/.test(file.type) && file.size <= 20 * 1024 * 1024) updateExtraImage(index, { file, url: makeUrl(file), sourceWidth: undefined, sourceHeight: undefined }); else if (file) setError('Choose a PNG, JPG, or WebP image under 20 MiB.'); event.target.value = ''; }} /></Button><Button size="small" component="label" disabled={busy || (imageLayer ? 1 : 0) + extraImages.length >= MAX_IMAGE_LAYERS}>Add after I{index + 2}<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { addImageAfter({ kind: 'image', index: index + 1 }, event.target.files?.[0]); event.target.value = ''; }} /></Button><Button size="small" onClick={() => removeExtraImage(index)} disabled={busy}>Remove</Button></div></div>
            <div className="timeline-track-controls timeline-text-times"><TextField type="number" size="small" label="In (sec)" value={track.start} inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.1 }} onChange={(event) => updateExtraImage(index, { start: Math.max(0, Number(event.target.value) || 0) })} disabled={busy} /><TextField type="number" size="small" label="Out (sec)" value={track.end} inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.1 }} onChange={(event) => updateExtraImage(index, { end: Math.max(0, Number(event.target.value) || 0) })} disabled={busy} /><TextField select size="small" label="Transition" value={track.transitionInEffect || 'fade'} onChange={(event) => updateExtraImage(index, { transitionIn: 0.5, transitionOut: 0.5, transitionInEffect: event.target.value as TransitionEffect, transitionOutEffect: event.target.value as TransitionEffect })} disabled={busy}><MenuItem value="fade">Fade</MenuItem><MenuItem value="slide-left">Slide from left</MenuItem><MenuItem value="slide-right">Slide from right</MenuItem><MenuItem value="slide-up">Slide from top</MenuItem><MenuItem value="slide-down">Slide from bottom</MenuItem></TextField></div>
            <div className="timeline-track-lane"><span className="timeline-clip image-clip timeline-draggable-clip" style={{ left: position(track.start) + '%', width: width(track.end - track.start, track.start) + '%' }} {...clipDragProps({ kind: 'image', index: index + 1 })}>{trimHandle({ kind: 'image', index: index + 1 }, 'start')}{track.file.name}{trimHandle({ kind: 'image', index: index + 1 }, 'end')}</span></div>
          </div>)}
          {(imageLayer ? 1 : 0) + extraImages.length < MAX_IMAGE_LAYERS && <Button component="label" className="timeline-add-media" variant="outlined" startIcon={<AddOutlined />} disabled={busy}>Add another image<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { chooseExtraImage(event.target.files?.[0]); event.target.value = ''; }} /></Button>}
          </div>
<div className="timeline-editor-panel" role="tabpanel" hidden={activeEditorTab !== 'audio'}>
          <div className="timeline-media-heading timeline-heading-gap">
            <span className="timeline-section-icon audio-icon"><MusicNoteOutlined /></span>
            <div><strong>Audio tracks</strong><span>Place two audio clips on the timeline and set their levels</span></div><Button size="small" variant={snapToBeats ? 'contained' : 'outlined'} onClick={() => setSnapToBeats(!snapToBeats)} disabled={busy}>Beat snap {snapToBeats ? 'On' : 'Off'}</Button>
          </div>

        {audioTracks.map((track, index) => (
            <div className="timeline-track-card" key={'audio-' + index}>
              <div className="timeline-track-top">
                <div className="timeline-track-name"><span className="track-badge audio-badge">A{index + 1}</span><strong>Audio {index + 1}</strong><small>Optional</small></div>
                {track && <div className="timeline-track-top-actions"><Button size="small" component="label" disabled={busy || !track.duration || !audioTracks.some((item) => !item)}>Add after A{index + 1}<input hidden type="file" accept="audio/*,.m4a,.aac,.mp3,.wav,.ogg,.flac" onChange={(event) => { addAudioAfter(index, event.target.files?.[0]); event.target.value = ''; }} /></Button><Button size="small" onClick={() => chooseAudio(index)} disabled={busy}>Remove</Button></div>}
              </div>
              {!track ? (
                <Button component="label" className="timeline-add-media" variant="outlined" startIcon={<UploadFileOutlined />} disabled={busy}>
                  Add audio clip
                  <input hidden type="file" accept="audio/*,.m4a,.aac,.mp3,.wav,.ogg,.flac" onChange={(event) => {
                    chooseAudio(index, event.target.files?.[0]);
                    event.target.value = '';
                  }} />
                </Button>
              ) : (
                <>
                  <div className="timeline-asset-line">
                    <MusicNoteOutlined /><strong title={track.file.name}>{track.file.name}</strong><small>{track.duration ? formatTime(track.duration) : 'Reading audio…'}</small>
                    <Button size="small" component="label" disabled={busy}>Replace<input hidden type="file" accept="audio/*,.m4a,.aac,.mp3,.wav,.ogg,.flac" onChange={(event) => {
                      chooseAudio(index, event.target.files?.[0]);
                      event.target.value = '';
                    }} /></Button>
                  </div>
                  <audio
                    ref={(element) => { audioRefs.current[index] = element; }}
                    src={track.url}
                    preload="metadata"
                    onLoadedMetadata={(event) => updateAudio(index, { duration: event.currentTarget.duration, trimEnd: track.start > 0 ? Math.min(event.currentTarget.duration, Math.max(.1, MAX_TIMELINE_SECONDS - track.start)) : event.currentTarget.duration })}
                  />
                  <div className="timeline-track-controls timeline-audio-controls">
                    <TextField
                      type="number"
                      size="small"
                      label="Start (sec)"
                      value={track.start}
                      inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.5 }}
                      onChange={(event) => updateAudio(index, { start: Math.max(0, Number(event.target.value) || 0) })}
                      disabled={busy}
                    />
                    <div className="timeline-audio-volume-control">
                      <div className="timeline-trim-label"><span>Track volume</span><strong>{track.volume}%</strong></div>
                      <Slider
                        value={track.volume}
                        min={0}
                        max={100}
                        step={1}
                        aria-label={'Audio ' + (index + 1) + ' volume'}
                        onChange={(_, value) => updateAudio(index, { volume: value as number })}
                        disabled={busy}
                      />
                    </div>
                  </div>
                  <div className="timeline-audio-fade-controls">
                    <TextField type="number" size="small" label="Gain (dB)" value={track.gainDb || 0} inputProps={{ min: -12, max: 12, step: 1 }} onChange={(event) => updateAudio(index, { gainDb: Math.max(-12, Math.min(12, Number(event.target.value) || 0)) })} disabled={busy} />
                    <TextField select size="small" label="Fade in" value={track.fadeIn || 0} onChange={(event) => updateAudio(index, { fadeIn: Number(event.target.value) })} disabled={busy}>
                      <MenuItem value={0}>Off</MenuItem><MenuItem value={0.25}>0.25 sec</MenuItem><MenuItem value={0.5}>0.5 sec</MenuItem><MenuItem value={1}>1 sec</MenuItem><MenuItem value={2}>2 sec</MenuItem>
                    </TextField>
                    <TextField select size="small" label="Fade out" value={track.fadeOut || 0} onChange={(event) => updateAudio(index, { fadeOut: Number(event.target.value) })} disabled={busy}>
                      <MenuItem value={0}>Off</MenuItem><MenuItem value={0.25}>0.25 sec</MenuItem><MenuItem value={0.5}>0.5 sec</MenuItem><MenuItem value={1}>1 sec</MenuItem><MenuItem value={2}>2 sec</MenuItem>
                    </TextField>
                  </div>
                  <div className="timeline-audio-fade-controls">
                    <Button size="small" variant="outlined" onClick={() => { const at = Math.max(0, Math.min(track.trimEnd - track.trimStart, playhead - track.start)); const points = [...(track.volumePoints || []).filter((point) => Math.abs(point.time - at) > .05), { time: at, volume: track.volume }].sort((a, b) => a.time - b.time); updateAudio(index, { volumePoints: points }); setProjectStatus('Volume point added at ' + formatTime(at) + '.'); }} disabled={busy}>Add volume point at playhead</Button>
                    <TextField select size="small" label="Noise reduction" value={track.noiseReduction ? 'on' : 'off'} onChange={(event) => updateAudio(index, { noiseReduction: event.target.value === 'on' })} disabled={busy}><MenuItem value="off">Off</MenuItem><MenuItem value="on">On</MenuItem></TextField>
                    <TextField select size="small" label="Ducking" value={track.duckUnderOtherTracks ? 'on' : 'off'} onChange={(event) => updateAudio(index, { duckUnderOtherTracks: event.target.value === 'on' })} disabled={busy}><MenuItem value="off">Off</MenuItem><MenuItem value="on">Lower when another track plays</MenuItem></TextField>
                    {!!track.volumePoints?.length && <Button size="small" onClick={() => updateAudio(index, { volumePoints: [] })} disabled={busy}>Clear points ({track.volumePoints.length})</Button>}
                  </div>
                  <div className="timeline-track-lane">
                    <span className="timeline-clip audio-clip timeline-draggable-clip" style={{ left: position(track.start) + '%', width: width(track.trimEnd - track.trimStart, track.start) + '%' }} {...clipDragProps({ kind: 'audio', index })}>
                      {trimHandle({ kind: 'audio', index }, 'start')}<MusicNoteOutlined /> {track.file.name}<span className="timeline-audio-waveform" aria-label="Audio waveform">{(track.waveform || []).map((height, bar) => <i key={bar} style={{ height: Math.max(8, height * 100) + '%' }} />)}{(track.beatMarkers || []).filter((time) => time >= track.trimStart && time <= (track.trimEnd || track.duration)).map((time, beat) => <b key={beat} style={{ left: Math.min(100, Math.max(0, (time-track.trimStart) / Math.max(0.01, (track.trimEnd || track.duration)-track.trimStart) * 100)) + '%' }} />)}</span>{trimHandle({ kind: 'audio', index }, 'end')}
                    </span>
                  </div>
                </>
              )}
            </div>
          ))}

          </div>
          <div className="timeline-editor-panel" role="tabpanel" hidden={activeEditorTab !== 'text'}>
          <div className="timeline-media-heading timeline-heading-gap">
            <span className="timeline-section-icon text-icon"><TextFieldsOutlined /></span>
            <div><strong>Text tracks</strong><span>Add up to twenty timed titles or captions</span></div>
            <Button size="small" startIcon={<AddOutlined />} onClick={addCaption} disabled={busy || textTracks.length >= MAX_CAPTIONS}>
              Add text
            </Button>
            <Button size="small" component="label" variant="outlined" disabled={busy || textTracks.length >= MAX_CAPTIONS}>Import SRT/VTT<input hidden type="file" accept=".srt,.vtt,text/plain,text/vtt" onChange={(event) => {
              const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
              void file.text().then((contents) => {
                const parseTime = (value: string) => { const [hours, minutes, seconds] = value.replace(',', '.').split(':').map(Number); return (hours || 0) * 3600 + (minutes || 0) * 60 + (seconds || 0); };
                const parsed: TextLayer[] = contents.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/).flatMap((block) => {
                  const lines = block.split(/\r?\n/); const timingIndex = lines.findIndex((line) => line.includes('-->')); if (timingIndex < 0) return [];
                  const times = lines[timingIndex].match(/(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/); if (!times) return [];
                  const start = Math.max(0, Math.min(MAX_TIMELINE_SECONDS, parseTime(times[1]))); const end = Math.max(start + .1, Math.min(MAX_TIMELINE_SECONDS, parseTime(times[2])));
                  const caption = lines.slice(timingIndex + 1).join('\n').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
                  if (!caption || end <= start) return [];
                  return [{ id: crypto.randomUUID(), text: caption, fontFamily: 'Arial', positionX: 50, positionY: 82, start, end, fontSize: 54, color: '#ffffff', outlineColor: '#000000', outlineWidth: 2 }];
                }).slice(0, Math.max(0, MAX_CAPTIONS - textTracks.length));
                setTextTracks((current) => [...current, ...parsed]); if (parsed.length) { setSelectedTextTrackId(parsed[0].id); setProjectStatus('Imported ' + parsed.length + ' subtitle cues.'); clearOutput(); }
                else setError('No valid subtitle cues were found. Use SRT or WebVTT timestamps.');
              });
            }} /></Button>
            {!!textTracks.length && <Button size="small" variant="outlined" onClick={() => {
              const stamp = (seconds: number) => { const ms = Math.round(seconds * 1000); const h = Math.floor(ms / 3600000); const m = Math.floor(ms % 3600000 / 60000); const s = Math.floor(ms % 60000 / 1000); const milli = ms % 1000; return [h, m, s].map((part) => String(part).padStart(2, '0')).join(':') + '.' + String(milli).padStart(3, '0'); };
              const body = 'WEBVTT\n\n' + textTracks.slice().sort((a, b) => a.start - b.start).map((track, index) => (index + 1) + '\n' + stamp(track.start) + ' --> ' + stamp(track.end) + '\n' + track.text.replace(/-->/g, '→')).join('\n\n');
              const url = URL.createObjectURL(new Blob([body], { type: 'text/vtt;charset=utf-8' })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'ihavesomework-subtitles.vtt'; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }} disabled={busy}>Export VTT</Button>}
          </div>

          {textTracks.length === 0 && (
            <div className="timeline-empty-text">No text clips yet. Add a title, caption, or callout.</div>
          )}
          {textTracks.map((track, index) => (
            <div className="timeline-track-card text-track-card" key={track.id}>
              <div className="timeline-track-top">
                <div className="timeline-track-name"><span className="track-badge text-badge">T{index + 1}</span><strong>Text {index + 1}</strong></div>
                <Button size="small" onClick={() => { setSelectedTextTrackId(track.id); seekPreview(track.start); }} disabled={busy}>{selectedTextTrackId === track.id ? 'Selected' : 'Select on canvas'}</Button>
                <Button size="small" variant="outlined" onClick={() => addTextAfter(track.id)} disabled={busy || textTracks.length >= MAX_CAPTIONS}>Add after T{index + 1}</Button>
                <Button size="small" onClick={() => removeCaption(track.id)} disabled={busy}>Remove</Button>
              </div>
              <TextField
                value={track.text}
                placeholder="Type a title or caption"
                fullWidth
                size="small"
                multiline
                maxRows={3}
                inputProps={{ maxLength: 120, 'aria-label': 'Text track ' + (index + 1) }}
                onChange={(event) => updateCaption(track.id, { text: event.target.value.slice(0, 120) })}
                disabled={busy}
              />
              <div className="timeline-text-style-controls">
                <TextField type="number" size="small" label="Size" value={track.fontSize || 64} inputProps={{ min: 18, max: 160, step: 2 }} onChange={(event) => updateCaption(track.id, { fontSize: Math.max(18, Math.min(160, Number(event.target.value) || 64)) })} disabled={busy} />
                <TextField type="color" size="small" label="Text color" value={track.color || '#ffffff'} onChange={(event) => updateCaption(track.id, { color: event.target.value })} disabled={busy} />
                <TextField type="color" size="small" label="Outline" value={track.outlineColor || '#171722'} onChange={(event) => updateCaption(track.id, { outlineColor: event.target.value })} disabled={busy} />
                <TextField type="number" size="small" label="Outline width" value={track.outlineWidth ?? 2} inputProps={{ min: 0, max: 16, step: 1 }} onChange={(event) => updateCaption(track.id, { outlineWidth: Math.max(0, Math.min(16, Number(event.target.value) || 0)) })} disabled={busy} />
                <TextField select size="small" label="Alignment" value={track.textAlign || 'center'} onChange={(event) => updateCaption(track.id, { textAlign: event.target.value as TextLayer['textAlign'] })} disabled={busy}><MenuItem value="left">Left</MenuItem><MenuItem value="center">Center</MenuItem><MenuItem value="right">Right</MenuItem></TextField>
                <TextField type="color" size="small" label="Background" value={track.backgroundColor || '#171722'} onChange={(event) => updateCaption(track.id, { backgroundColor: event.target.value })} disabled={busy} />
                <TextField select size="small" label="Background shape" value={track.backgroundShape || 'box'} onChange={(event) => updateCaption(track.id, { backgroundShape: event.target.value as TextLayer['backgroundShape'] })} disabled={busy}><MenuItem value="none">No shape</MenuItem><MenuItem value="pill">Pill</MenuItem><MenuItem value="banner">Banner</MenuItem><MenuItem value="box">Rounded box</MenuItem><MenuItem value="speech">Speech bubble</MenuItem></TextField>
                <TextField select size="small" label="Text effect" value={track.textEffect || 'none'} onChange={(event) => updateCaption(track.id, { textEffect: event.target.value as TextLayer['textEffect'] })} disabled={busy}><MenuItem value="none">None</MenuItem><MenuItem value="shadow">Soft shadow</MenuItem><MenuItem value="glow">Glow</MenuItem><MenuItem value="neon">Neon glow</MenuItem></TextField>
              </div>
              <div className="timeline-track-controls timeline-text-times">
                <TextField select size="small" label="Font" value={track.fontFamily} onChange={(event) => updateCaption(track.id, { fontFamily: event.target.value })} disabled={busy}>
                  {['Arial', 'Arial Black', 'Georgia', 'Palatino Linotype', 'Trebuchet MS', 'Impact', 'Courier New', 'Verdana', 'Tahoma', 'Times New Roman', 'Comic Sans MS'].map((font) => <MenuItem key={font} value={font}>{font}</MenuItem>)}
                </TextField>
                <TextField select size="small" label="Style preset" value="preset" onChange={(event) => applyCaptionPreset(track.id, event.target.value)} disabled={busy}><MenuItem value="preset" disabled>Choose a style…</MenuItem><MenuItem value="subtitle">Bold subtitle</MenuItem><MenuItem value="banner">Color banner</MenuItem><MenuItem value="neon">Neon title</MenuItem><MenuItem value="speech">Speech bubble</MenuItem><MenuItem value="minimal">Minimal</MenuItem></TextField>
                <TextField select size="small" label="Entrance" value={track.entranceAnimation || 'none'} onChange={(event) => updateCaption(track.id, { entranceAnimation: event.target.value as TextLayer['entranceAnimation'] })} disabled={busy}><MenuItem value="none">None</MenuItem><MenuItem value="fade">Fade in</MenuItem><MenuItem value="rise">Rise in</MenuItem></TextField>
                <TextField
                  type="number"
                  size="small"
                  label="In (sec)"
                  value={track.start}
                  inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.5 }}
                  onChange={(event) => updateCaption(track.id, { start: Math.max(0, Number(event.target.value) || 0) })}
                  disabled={busy}
                />
                <TextField
                  type="number"
                  size="small"
                  label="Out (sec)"
                  value={track.end}
                  inputProps={{ min: 0, max: MAX_TIMELINE_SECONDS, step: 0.5 }}
                  onChange={(event) => updateCaption(track.id, { end: Math.max(0, Number(event.target.value) || 0) })}
                  disabled={busy}
                />
              </div>
              <div className="timeline-track-lane">
                <span className="timeline-clip text-clip timeline-draggable-clip" style={{ left: position(track.start) + '%', width: width(track.end - track.start, track.start) + '%' }} {...clipDragProps({ kind: 'text', id: track.id })}>
                  {trimHandle({ kind: 'text', id: track.id }, 'start')}<TextFieldsOutlined /> {track.text || 'Untitled caption'}{trimHandle({ kind: 'text', id: track.id }, 'end')}
                </span>
              </div>
            </div>
          ))}

          </div>
        </section>

        <aside className="timeline-preview-column">
          <div className="timeline-preview-label"><span>PLATFORM PREVIEW</span><strong>{exportPreset.settings.width}:{exportPreset.settings.height} · {exportPreset.settings.width} × {exportPreset.settings.height}</strong></div>
          <details className="timeline-preview-settings"><summary>Background & preview settings</summary>
          <div className="timeline-performance-tools"><TextField select size="small" label="Preview proxy size" value={previewQuality} onChange={(event) => { clearLowResolutionPreviews(); setPreviewQuality(event.target.value as typeof previewQuality); }} disabled={proxyBusy || busy}><MenuItem value="full">960 px</MenuItem><MenuItem value="half">640 px</MenuItem><MenuItem value="quarter">320 px</MenuItem></TextField><Button size="small" variant="outlined" onClick={() => void createLowResolutionPreviews()} disabled={proxyBusy || busy || !primary}>Create preview proxies</Button>{[primary, overlay, ...extraVideos].some((layer) => layer?.previewUrl) && <Button size="small" onClick={clearLowResolutionPreviews} disabled={proxyBusy || busy}>Use originals</Button>}<small>{proxyBusy ? 'Preparing proxies ' + proxyProgress + '%' : 'Preview proxies reduce decoding load; export uses original media.'}</small></div>
          <div className="timeline-background-controls">
            <TextField select size="small" label="Canvas background" value={backgroundMode} onChange={(event) => setBackgroundMode(event.target.value as 'color' | 'image' | 'blur')} disabled={busy}>
              <MenuItem value="color">Solid color</MenuItem><MenuItem value="image">Image</MenuItem><MenuItem value="blur">Blurred video</MenuItem>
            </TextField>
            {backgroundMode === 'color' && <TextField type="color" size="small" label="Color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)} InputLabelProps={{ shrink: true }} disabled={busy} />}
            {backgroundMode === 'image' && <Button size="small" component="label" variant="outlined" disabled={busy}>{backgroundImage ? 'Replace background' : 'Choose background'}<input hidden type="file" accept="image/*" onChange={(event) => { const file=event.target.files?.[0]; if(file && file.size <= 20*1024*1024) setBackgroundImage({file,url:makeUrl(file)}); else if(file) setError('Choose a background image under 20 MiB.'); event.target.value=''; }} /></Button>}
            {backgroundMode === 'image' && backgroundImage && <Button size="small" onClick={() => setBackgroundImage(null)} disabled={busy}>Clear</Button>}
          </div>
          </details>
          {hasProjectContent && <div className="canvas-framing-toolbar" aria-label="Canvas editing controls">
            {selectedImage && imageLayer && <>
              <div className="canvas-framing-title"><span className="canvas-framing-icon"><CropOutlined /></span><div><strong>Image · Framing</strong><small>Drag the crop box to reframe</small></div></div>
              <div className="canvas-framing-actions">
                <Button size="small" startIcon={<CropFreeOutlined />} variant={imageLayer.fitMode === 'fit' ? 'contained' : 'outlined'} disabled={busy} onClick={() => updateImage({ fitMode: 'fit', zoom: 1, cropPreview: false })} aria-label="Fit entire image">Fit</Button>
                <Button size="small" startIcon={<CropOutlined />} variant={imageLayer.fitMode === 'fill' && !imageLayer.cropPreview ? 'contained' : 'outlined'} disabled={busy} onClick={() => updateImage({ fitMode: 'fill', zoom: 1, cropPreview: false })} aria-label="Edit image crop boundaries">Crop</Button>
                {imageLayer.fitMode === 'fill' && <>
                  <Button size="small" variant={imageLayer.cropPreview && !imageLayer.stretchCrop ? 'contained' : 'outlined'} disabled={busy} onClick={() => updateImage({ cropPreview: true, stretchCrop: false })} aria-label="Fit cropped image portion inside tile">Fit crop</Button>
                  <Button size="small" variant={imageLayer.cropPreview && imageLayer.stretchCrop ? 'contained' : 'outlined'} disabled={busy} onClick={() => updateImage({ cropPreview: true, stretchCrop: true })} aria-label="Stretch cropped image portion to tile">Stretch</Button>
                </>}
              </div>
            </>}
            {selectedExtraVideo !== null && <div className="canvas-framing-title"><span className="canvas-framing-icon"><MovieCreationOutlined /></span><div><strong>V{selectedExtraVideo + 3} · Video layer</strong><small>Drag to place · pull the corner to resize</small></div></div>}
            {selectedExtraImage !== null && <div className="canvas-framing-title"><span className="canvas-framing-icon"><ImageOutlined /></span><div><strong>I{selectedExtraImage + 2} · Image layer</strong><small>Drag to place · pull the corner to resize</small></div></div>}
            {!selectedImage && activeLayer && selectedExtraVideo === null && selectedExtraImage === null && <>
              <div className="canvas-framing-title"><span className="canvas-framing-icon"><CropOutlined /></span><div><strong>{selectedVideoTrack === 'primary' ? 'V1 · Main video' : 'V2 · Second video'}</strong><small>Framing</small></div></div>
              <div className="canvas-framing-actions">
                <Button size="small" startIcon={<CropFreeOutlined />} variant={activeLayer.fitMode === 'fit' ? 'contained' : 'outlined'} disabled={busy} onClick={() => updateVideo(selectedVideoTrack, { fitMode: 'fit', zoom: 1, cropPreview: false })} aria-label="Fit entire video">Fit</Button>
                <Button size="small" startIcon={<CropOutlined />} variant={activeLayer.fitMode === 'fill' && !activeLayer.cropPreview ? 'contained' : 'outlined'} disabled={busy} onClick={() => updateVideo(selectedVideoTrack, { fitMode: 'fill', zoom: 1, cropPreview: false })} aria-label="Edit crop boundaries">Crop</Button>
                {activeLayer.fitMode === 'fill' && <>
                  <Button size="small" variant={activeLayer.cropPreview && !activeLayer.stretchCrop ? 'contained' : 'outlined'} disabled={busy} onClick={() => updateVideo(selectedVideoTrack, { cropPreview: true, stretchCrop: false })} aria-label="Fit cropped portion inside tile">Fit crop</Button>
                  <Button size="small" variant={activeLayer.cropPreview && activeLayer.stretchCrop ? 'contained' : 'outlined'} disabled={busy} onClick={() => updateVideo(selectedVideoTrack, { cropPreview: true, stretchCrop: true })} aria-label="Stretch cropped portion to tile">Stretch</Button>
                </>}
              </div>
            </>}
            <div className="canvas-guide-actions"><Button size="small" variant={snapEnabled ? 'contained' : 'outlined'} onClick={() => setSnapEnabled(!snapEnabled)} disabled={busy}>Snap {snapEnabled ? 'On' : 'Off'}</Button><Button size="small" variant={showGuides ? 'contained' : 'outlined'} onClick={() => setShowGuides(!showGuides)} disabled={busy}>Grid</Button><Button size="small" variant={showPlatformSafeZones ? 'contained' : 'outlined'} onClick={() => setShowPlatformSafeZones(!showPlatformSafeZones)} disabled={busy}>Safe zones</Button><Button size="small" variant="outlined" onClick={addSelectedKeyframe} aria-label="Add position keyframe" disabled={busy || Boolean(selectedTextTrackId)}>◇ Keyframe</Button>{!selectedTextTrackId && <details className="canvas-motion-controls"><summary>Motion</summary><label>Scale · {Math.round(activeMotion.scale * 100)}%</label><Slider size="small" min={25} max={200} value={Math.round(activeMotion.scale * 100)} onChange={(_,v)=>updateSelectedMotion({scale:(v as number)/100})} disabled={busy || !activeMotionLayer} aria-label="Layer scale" /><label>Rotation · {Math.round(activeMotion.rotation)}°</label><Slider size="small" min={-45} max={45} value={Math.round(activeMotion.rotation)} onChange={(_,v)=>updateSelectedMotion({rotation:v as number})} disabled={busy || !activeMotionLayer} aria-label="Layer rotation" /><label>Opacity · {Math.round(activeMotion.opacity)}%</label><Slider size="small" min={0} max={100} value={Math.round(activeMotion.opacity)} onChange={(_,v)=>updateSelectedMotion({opacity:v as number})} disabled={busy || !activeMotionLayer} aria-label="Layer opacity" /><TextField select size="small" label="Keyframe easing" value={motionEasing} onChange={(event)=>setMotionEasing(event.target.value as typeof motionEasing)} disabled={busy}><MenuItem value="linear">Linear</MenuItem><MenuItem value="ease-in">Ease in</MenuItem><MenuItem value="ease-out">Ease out</MenuItem><MenuItem value="ease-in-out">Ease in and out</MenuItem></TextField></details>}</div>
            {hasProjectContent && <div className="canvas-history-actions" aria-label="Edit history">
              <Tooltip title="Undo (Ctrl/Cmd+Z)"><span><IconButton size="small" onClick={undoEdit} disabled={!historyAvailability.undo || busy} aria-label="Undo"><UndoOutlined /></IconButton></span></Tooltip>
              <Tooltip title="Redo (Ctrl/Cmd+Shift+Z)"><span><IconButton size="small" onClick={redoEdit} disabled={!historyAvailability.redo || busy} aria-label="Redo"><RedoOutlined /></IconButton></span></Tooltip>
            </div>}
          </div>}
          <div className="timeline-stage">
          <div ref={phoneRef} className={'timeline-phone ' + (showGuides ? 'timeline-phone-guides' : '')} style={{ width: 'min(100%, ' + (380 * exportPreset.settings.width / exportPreset.settings.height) + 'px)', aspectRatio: exportPreset.settings.width + ' / ' + exportPreset.settings.height, backgroundColor }}>
            {showGuides && <div className="timeline-safe-guides" aria-hidden="true"><i /><i /><b /></div>}
            {showPlatformSafeZones && <div className="timeline-platform-safe-guides" aria-label="General platform safe area guides" style={{ '--safe-right': exportPreset.settings.height > exportPreset.settings.width ? '18%' : '10%', '--safe-bottom': exportPreset.settings.height > exportPreset.settings.width ? '20%' : '10%' } as React.CSSProperties}><span>KEEP TEXT INSIDE · AVOID APP CONTROLS</span><i /><b /></div>}
            {backgroundMode === 'image' && backgroundImage && <img className="timeline-canvas-background-image" src={backgroundImage.url} alt="" />}
            {backgroundMode === 'blur' && primary && <video ref={backgroundVideoRef} className="timeline-canvas-background-blur" src={primary.previewUrl || primary.url} muted playsInline aria-hidden="true" />}
            {(primary || overlay || extraVideos.length > 0 || imageLayer || extraImages.length > 0 || textTracks.length > 0) ? (
              <>
                {primary && <div
                  className={'timeline-video-layer-frame timeline-main-layer ' + (selectedVideoTrack === 'primary' ? 'timeline-layer-editing ' + (primary.fitMode === 'fill' && !previewPlaying && !primary.cropPreview ? 'timeline-layer-crop-editing' : (primary.fitMode === 'fit' ? 'timeline-layer-fit' : (primary.fitMode === 'fill' ? 'timeline-layer-free-crop' : ''))) : (primary.fitMode === 'fit' ? 'timeline-layer-fit' : (primary.fitMode === 'fill' ? 'timeline-layer-free-crop' : '')))}
                  onContextMenu={(event) => openLayerMenu(event, { kind: 'video', track: 'primary' })}
                  onPointerDown={(event) => startLayerMove(event, 'primary')}
                  onPointerMove={moveLayer}
                  onPointerUp={() => { layerMove.current = null; }}
                  onPointerCancel={() => { layerMove.current = null; }}
                  style={{
                    left: (interpolatePosition(primary).x * (100 - primary.frameWidth * interpolatePosition(primary).scale) / 100) + '%',
                    top: (interpolatePosition(primary).y * (100 - primary.frameHeight * interpolatePosition(primary).scale) / 100) + '%',
                    width: primary.frameWidth * interpolatePosition(primary).scale + '%',
                    height: primary.frameHeight * interpolatePosition(primary).scale + '%',
                    transform: 'rotate(' + interpolatePosition(primary).rotation + 'deg)',
                    zIndex: stackOrderFor({ kind: 'video', track: 'primary' }),
                    opacity: transitionOpacity(primary.start, primary.start + Math.max(0, primary.trimEnd - primary.trimStart), primary.transitionIn, primary.transitionOut) * interpolatePosition(primary).opacity / 100,
                    ...transitionMotion(primary.start, primary.start + Math.max(0, primary.trimEnd - primary.trimStart), primary.transitionIn, primary.transitionOut, primary.transitionInEffect, primary.transitionOutEffect)
                  }}
                >
                <video
                  ref={mainVideoRef}
                  className="timeline-preview-main"
                  src={primary.previewUrl || primary.url}
                  style={videoPreviewStyle('primary')}
                  muted
                  playsInline
                  onLoadedMetadata={(event) => {
                    const length = event.currentTarget.duration;
                    setPrimaryDimensions({ width: primary.sourceWidth || event.currentTarget.videoWidth, height: primary.sourceHeight || event.currentTarget.videoHeight });
                    if (Number.isFinite(length) && length > 0) {
                      updateVideo('primary', { duration: length, trimEnd: primary.start > 0 ? Math.min(length, Math.max(.1, MAX_TIMELINE_SECONDS - primary.start)) : length, ...(!primary.previewUrl ? { sourceWidth: event.currentTarget.videoWidth, sourceHeight: event.currentTarget.videoHeight } : {}) });
                    }
                  }}
                  onTimeUpdate={handleMainTime}
                  onPlay={handleMainPlay}
                  onPause={() => {
                    const clock = timelineClockRef.current;
                    if (!clock) setPreviewPlaying(false);
                    syncAudio(clock ? clock.from : playhead, Boolean(clock));
                    syncOverlayVideo(clock ? clock.from : playhead, Boolean(clock));
                    syncExtraVideos(clock ? clock.from : playhead, Boolean(clock));
                  }}
                />
                {selectedVideoTrack === 'primary' && primary && primary.fitMode === 'fill' && !previewPlaying && !primary.cropPreview && (() => {
                  const crop = cropValues('primary');
                  return crop ? (
                    <div
                      className="timeline-crop-selection"
                      style={{ left: crop.left + '%', top: crop.top + '%', width: crop.width + '%', height: crop.height + '%' }}
                      onPointerDown={(event) => startCropDrag(event, 'primary')}
                      onPointerMove={moveCropDrag}
                      onPointerUp={() => { cropDrag.current = null; }}
                      onPointerCancel={() => { cropDrag.current = null; }}
                      aria-label="Drag crop area to reframe main video"
                    >
                      {(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).map((edge) => <span key={edge} className={'timeline-crop-resize timeline-crop-resize-' + edge} onPointerDown={(event) => startCropResize(event, 'primary', edge)} onPointerMove={moveCropResize} onPointerUp={() => { cropResize.current = null; }} onPointerCancel={() => { cropResize.current = null; }} role="presentation" aria-label={'Resize crop from ' + edge} />)}
                    </div>
                  ) : null;
                })()}
                  {selectedVideoTrack === 'primary' && (
                    <span className="timeline-layer-resize-handle" onPointerDown={(event) => startLayerResize(event, 'primary')} onPointerMove={moveLayerResize} onPointerUp={() => { layerResize.current = null; }} onPointerCancel={() => { layerResize.current = null; }} role="presentation" aria-label="Resize main video tile" />
                  )}
                </div>}
                {overlay && (
                  <div
                  className={'timeline-video-layer-frame timeline-overlay-layer ' + (selectedVideoTrack === 'overlay' ? 'timeline-layer-editing ' + (overlay.fitMode === 'fill' && !previewPlaying && !overlay.cropPreview ? 'timeline-layer-crop-editing' : (overlay.fitMode === 'fit' ? 'timeline-layer-fit' : (overlay.fitMode === 'fill' ? 'timeline-layer-free-crop' : ''))) : (overlay.fitMode === 'fit' ? 'timeline-layer-fit' : (overlay.fitMode === 'fill' ? 'timeline-layer-free-crop' : '')))}
                    onContextMenu={(event) => openLayerMenu(event, { kind: 'video', track: 'overlay' })}
                    onPointerDown={(event) => startLayerMove(event, 'overlay')}
                    onPointerMove={moveLayer}
                    onPointerUp={() => { layerMove.current = null; }}
                    onPointerCancel={() => { layerMove.current = null; }}
                    style={{
                      left: (interpolatePosition(overlay).x * (100 - overlay.frameWidth * interpolatePosition(overlay).scale) / 100) + '%',
                      top: (interpolatePosition(overlay).y * (100 - overlay.frameHeight * interpolatePosition(overlay).scale) / 100) + '%',
                      width: overlay.frameWidth * interpolatePosition(overlay).scale + '%',
                      height: overlay.frameHeight * interpolatePosition(overlay).scale + '%',
                      transform: 'rotate(' + interpolatePosition(overlay).rotation + 'deg)',
                      zIndex: stackOrderFor({ kind: 'video', track: 'overlay' }),
                      opacity: transitionOpacity(overlay.start, overlay.start + Math.max(0, overlay.trimEnd - overlay.trimStart), overlay.transitionIn, overlay.transitionOut) * interpolatePosition(overlay).opacity / 100,
                      ...transitionMotion(overlay.start, overlay.start + Math.max(0, overlay.trimEnd - overlay.trimStart), overlay.transitionIn, overlay.transitionOut, overlay.transitionInEffect, overlay.transitionOutEffect),
                      visibility: (playhead >= overlay.start && playhead < overlay.start + (overlay.trimEnd - overlay.trimStart)) || selectedVideoTrack === 'overlay' ? 'visible' : 'hidden'
                    }}
                  >
                    <video
                      ref={overlayVideoRef}
                      src={overlay.previewUrl || overlay.url}
                      onLoadedMetadata={(event) => {
                        const length = event.currentTarget.duration;
                        setOverlayDimensions({ width: overlay.sourceWidth || event.currentTarget.videoWidth, height: overlay.sourceHeight || event.currentTarget.videoHeight });
                        if (Number.isFinite(length) && length > 0) {
                          updateVideo('overlay', { duration: length, trimEnd: overlay.start > 0 ? Math.min(length, Math.max(.1, MAX_TIMELINE_SECONDS - overlay.start)) : length, ...(!overlay.previewUrl ? { sourceWidth: event.currentTarget.videoWidth, sourceHeight: event.currentTarget.videoHeight } : {}) });
                        }
                        syncOverlayVideo(playhead, false);
                      }}
                      style={videoPreviewStyle('overlay')}
                      muted
                      playsInline
                    />
                    {selectedVideoTrack === 'overlay' && overlay.fitMode === 'fill' && !previewPlaying && !overlay.cropPreview && (() => {
                      const crop = cropValues('overlay');
                      return crop ? (
                        <div
                          className="timeline-crop-selection timeline-overlay-crop-selection"
                          style={{ left: crop.left + '%', top: crop.top + '%', width: crop.width + '%', height: crop.height + '%' }}
                          onPointerDown={(event) => startCropDrag(event, 'overlay')}
                          onPointerMove={moveCropDrag}
                          onPointerUp={() => { cropDrag.current = null; }}
                          onPointerCancel={() => { cropDrag.current = null; }}
                          aria-label="Drag crop area to reframe overlay video"
                        >
                          {(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).map((edge) => <span key={edge} className={'timeline-crop-resize timeline-crop-resize-' + edge} onPointerDown={(event) => startCropResize(event, 'overlay', edge)} onPointerMove={moveCropResize} onPointerUp={() => { cropResize.current = null; }} onPointerCancel={() => { cropResize.current = null; }} role="presentation" aria-label={'Resize crop from ' + edge} />)}
                        </div>
                      ) : null;
                    })()}
                    {selectedVideoTrack === 'overlay' && (
                      <span className="timeline-layer-resize-handle" onPointerDown={(event) => startLayerResize(event, 'overlay')} onPointerMove={moveLayerResize} onPointerUp={() => { layerResize.current = null; }} onPointerCancel={() => { layerResize.current = null; }} role="presentation" aria-label="Resize second video tile" />
                    )}
                  </div>
                )}
                {extraVideos.map((track, index) => ((playhead >= track.start && playhead < track.start + track.trimEnd - track.trimStart) || selectedExtraVideo === index) && <div key={'preview-extra-video-' + index}
                  className={'timeline-video-layer-frame timeline-overlay-layer ' + (selectedExtraVideo === index ? 'timeline-layer-editing' : '')}
                  onContextMenu={(event) => openLayerMenu(event, { kind: 'video', track: 'extra', index })} onPointerDown={(event) => startExtraLayerDrag(event, 'video', index)} onPointerMove={moveExtraLayer} onPointerUp={() => { extraLayerDrag.current = null; }} onPointerCancel={() => { extraLayerDrag.current = null; }}
                  style={{ left: interpolatePosition(track).x * (100 - track.frameWidth * interpolatePosition(track).scale) / 100 + '%', top: interpolatePosition(track).y * (100 - track.frameHeight * interpolatePosition(track).scale) / 100 + '%', width: track.frameWidth * interpolatePosition(track).scale + '%', height: track.frameHeight * interpolatePosition(track).scale + '%', transform: 'rotate(' + interpolatePosition(track).rotation + 'deg)', zIndex: stackOrderFor({ kind: 'video', track: 'extra', index }), visibility: (playhead >= track.start && playhead < track.start + track.trimEnd - track.trimStart) || selectedExtraVideo === index ? 'visible' : 'hidden', opacity: transitionOpacity(track.start, track.start + track.trimEnd - track.trimStart, track.transitionIn, track.transitionOut) * interpolatePosition(track).opacity / 100, ...transitionMotion(track.start, track.start + track.trimEnd - track.trimStart, track.transitionIn, track.transitionOut, track.transitionInEffect, track.transitionOutEffect) }}>
                  <video ref={(element) => { extraVideoRefs.current[index] = element; }} src={track.previewUrl || track.url} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', filter: effectCss(track.effect) }} onLoadedMetadata={(event) => { const duration = event.currentTarget.duration; if (Number.isFinite(duration) && duration > 0) updateExtraVideo(index, { duration, trimEnd: track.start > 0 ? Math.min(duration, Math.max(.1, MAX_TIMELINE_SECONDS - track.start)) : duration, ...(!track.previewUrl ? { sourceWidth: event.currentTarget.videoWidth, sourceHeight: event.currentTarget.videoHeight } : {}) }); syncExtraVideos(playhead, previewPlaying); }} />
                  <span className="timeline-extra-layer-label">V{index + 3}</span>
                  {selectedExtraVideo === index && <span className="timeline-layer-resize-handle" onPointerDown={(event) => startExtraLayerDrag(event, 'video', index, true)} onPointerMove={moveExtraLayer} onPointerUp={() => { extraLayerDrag.current = null; }} onPointerCancel={() => { extraLayerDrag.current = null; }} role="presentation" aria-label={'Resize video layer ' + (index + 3)} />}
                </div>)}
                {imageLayer && (selectedImage || (playhead >= imageLayer.start && playhead <= imageLayer.end)) && <div
                  className={'timeline-image-layer ' + (selectedImage ? 'timeline-image-selected' : '')}
                  style={{ left: interpolatePosition(imageLayer).x * (100 - imageLayer.frameWidth * interpolatePosition(imageLayer).scale) / 100 + '%', top: interpolatePosition(imageLayer).y * (100 - imageLayer.frameHeight * interpolatePosition(imageLayer).scale) / 100 + '%', width: imageLayer.frameWidth * interpolatePosition(imageLayer).scale + '%', height: imageLayer.frameHeight * interpolatePosition(imageLayer).scale + '%', transform: 'rotate(' + interpolatePosition(imageLayer).rotation + 'deg)', zIndex: stackOrderFor({ kind: 'image' }), opacity: transitionOpacity(imageLayer.start, imageLayer.end, imageLayer.transitionIn, imageLayer.transitionOut) * interpolatePosition(imageLayer).opacity / 100, ...transitionMotion(imageLayer.start, imageLayer.end, imageLayer.transitionIn, imageLayer.transitionOut, imageLayer.transitionInEffect, imageLayer.transitionOutEffect) }}
                  onContextMenu={(event) => openLayerMenu(event, { kind: 'image' })} onPointerDown={(event) => startImageDrag(event, false)} onPointerMove={moveImageDrag} onPointerUp={() => { imageDrag.current = null; }} onPointerCancel={() => { imageDrag.current = null; }}
                >
                  <div className={'timeline-image-art timeline-image-art-' + (imageLayer.imageStyle || 'clean')} style={{ clipPath: imageShapeClip(imageLayer.imageShape, imageLayer.frameWidth, imageLayer.frameHeight), filter: imageStyleFilter(imageLayer.imageStyle, imageLayer.imageBorderColor), backgroundColor: imageLayer.imageStyle === 'polaroid' ? '#fff' : 'transparent' }}>
                    <img src={imageLayer.url} alt="Image layer" draggable={false} style={imagePreviewStyle()} onLoad={(event) => updateImage({ sourceWidth: event.currentTarget.naturalWidth, sourceHeight: event.currentTarget.naturalHeight })} />
                    {imageBorderWidth(imageLayer) > 0 && <svg className="timeline-image-border" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={imageShapePath(imageLayer.imageShape, imageLayer.frameWidth, imageLayer.frameHeight)} fill="none" stroke={imageLayer.imageStyle === 'polaroid' ? '#fff' : imageLayer.imageBorderColor || '#fff'} strokeWidth={imageBorderWidth(imageLayer)} /></svg>}
                  </div>
                  {selectedImage && imageLayer.fitMode === 'fill' && !previewPlaying && !imageLayer.cropPreview && (() => {
                    const crop = cropValues('image');
                    return crop ? <div className="timeline-crop-selection" style={{ left: crop.left + '%', top: crop.top + '%', width: crop.width + '%', height: crop.height + '%' }} onPointerDown={(event) => startCropDrag(event, 'image')} onPointerMove={moveCropDrag} onPointerUp={() => { cropDrag.current = null; }} onPointerCancel={() => { cropDrag.current = null; }} aria-label="Drag crop area to reframe image">
                      {(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).map((edge) => <span key={edge} className={'timeline-crop-resize timeline-crop-resize-' + edge} onPointerDown={(event) => startCropResize(event, 'image', edge)} onPointerMove={moveCropResize} onPointerUp={() => { cropResize.current = null; }} onPointerCancel={() => { cropResize.current = null; }} role="presentation" aria-label={'Resize image crop from ' + edge} />)}
                    </div> : null;
                  })()}
                  {selectedImage && imageLayer.fitMode === 'fill' && !previewPlaying && !imageLayer.cropPreview ? null : selectedImage && <span className="timeline-layer-resize-handle" onPointerDown={(event) => startImageDrag(event, true)} onPointerMove={moveImageDrag} onPointerUp={() => { imageDrag.current = null; }} onPointerCancel={() => { imageDrag.current = null; }} role="presentation" aria-label="Resize image tile" />}
                </div>}
                {extraImages.map((track, index) => ((playhead >= track.start && playhead <= track.end) || selectedExtraImage === index) && <div key={'preview-extra-image-' + index}
                  className={'timeline-image-layer ' + (selectedExtraImage === index ? 'timeline-image-selected' : '')}
                  onContextMenu={(event) => openLayerMenu(event, { kind: 'image', index: index + 1 })} onPointerDown={(event) => startExtraLayerDrag(event, 'image', index)} onPointerMove={moveExtraLayer} onPointerUp={() => { extraLayerDrag.current = null; }} onPointerCancel={() => { extraLayerDrag.current = null; }}
                  style={{ left: interpolatePosition(track).x * (100 - track.frameWidth * interpolatePosition(track).scale) / 100 + '%', top: interpolatePosition(track).y * (100 - track.frameHeight * interpolatePosition(track).scale) / 100 + '%', width: track.frameWidth * interpolatePosition(track).scale + '%', height: track.frameHeight * interpolatePosition(track).scale + '%', transform: 'rotate(' + interpolatePosition(track).rotation + 'deg)', zIndex: stackOrderFor({ kind: 'image', index: index + 1 }), opacity: transitionOpacity(track.start, track.end, track.transitionIn, track.transitionOut) * interpolatePosition(track).opacity / 100, ...transitionMotion(track.start, track.end, track.transitionIn, track.transitionOut, track.transitionInEffect, track.transitionOutEffect) }}>
                  <img src={track.url} alt={'Image layer ' + (index + 2)} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'contain', filter: effectCss(track.effect) }} />
                  <span className="timeline-extra-layer-label">I{index + 2}</span>
                  {selectedExtraImage === index && <span className="timeline-layer-resize-handle" onPointerDown={(event) => startExtraLayerDrag(event, 'image', index, true)} onPointerMove={moveExtraLayer} onPointerUp={() => { extraLayerDrag.current = null; }} onPointerCancel={() => { extraLayerDrag.current = null; }} role="presentation" aria-label={'Resize image layer ' + (index + 2)} />}
                </div>)}
                {textTracks
                  .filter((track) => track.text.trim() && ((playhead >= track.start && playhead <= track.end) || track.id === selectedTextTrackId))
                  .map((track) => <div
                    className={'timeline-preview-caption timeline-preview-caption-' + (track.backgroundShape || 'box') + (track.id === selectedTextTrackId ? ' timeline-preview-caption-selected' : '')}
                    key={track.id}
                    onContextMenu={(event) => openLayerMenu(event, { kind: 'text', id: track.id })}
                    style={{ left: interpolatePosition(track).x + '%', top: interpolatePosition(track).y + '%', fontFamily: track.fontFamily, fontSize: Math.max(9, (track.fontSize || 64) * ((phoneRef.current?.getBoundingClientRect().width || 280) / 1080)), color: track.color || '#fff', backgroundColor: track.backgroundShape === 'none' ? 'transparent' : track.backgroundColor || 'rgba(10, 12, 20, .68)', textAlign: track.textAlign || 'center', WebkitTextStroke: Math.max(0, track.outlineWidth || 0) * ((phoneRef.current?.getBoundingClientRect().width || 280) / 1080) + 'px ' + (track.outlineColor || '#171722'), borderRadius: track.backgroundShape === 'pill' ? '999px' : track.backgroundShape === 'box' || track.backgroundShape === 'speech' || !track.backgroundShape ? '8px' : 0, clipPath: track.backgroundShape === 'banner' ? 'polygon(4% 0, 96% 0, 100% 50%, 96% 100%, 4% 100%, 0 50%)' : undefined, padding: track.backgroundShape === 'none' ? 0 : '.14em .42em', textShadow: track.textEffect === 'glow' ? '0 0 5px currentColor, 0 0 14px currentColor' : track.textEffect === 'neon' ? '0 0 4px currentColor, 0 0 12px currentColor, 0 0 24px currentColor' : track.textEffect === 'shadow' ? '0 2px 8px rgba(0,0,0,.85)' : undefined, opacity: track.entranceAnimation === 'fade' ? Math.max(0, Math.min(1, (playhead - track.start) / .35)) : 1, translate: track.entranceAnimation === 'rise' ? '0 ' + ((1 - Math.max(0, Math.min(1, (playhead - track.start) / .35))) * 12) + 'px' : undefined }}
                    onPointerDown={(event) => startCaptionMove(event, track)}
                    onPointerMove={moveCaption}
                    onPointerUp={(event) => { if (captionMove.current?.pointerId === event.pointerId) captionMove.current = null; }}
                    onPointerCancel={(event) => { if (captionMove.current?.pointerId === event.pointerId) captionMove.current = null; }}
                    onKeyDown={(event) => { if (event.key.startsWith('Arrow')) { event.preventDefault(); nudgeCaption(track, event.key); } else if (event.key === 'Enter' || event.key === ' ') setSelectedTextTrackId(track.id); }}
                    role="button"
                    tabIndex={0}
                    aria-label={'Drag to position caption: ' + track.text}
                  >{track.text}</div>)}
              </>
            ) : (
              <div className="timeline-preview-empty"><MovieCreationOutlined /><span>Your canvas is ready. Add video, images or text to get started.</span></div>
            )}
          </div>
          </div>
          {totalDuration > 0 && (
            <div className="timeline-preview-scrub">
              <div className="timeline-playback-row"><span>Playhead</span><strong>{formatTime(playhead)} / {formatTime(totalDuration)}</strong><Button size="small" variant="outlined" onClick={() => { const player = mainVideoRef.current; if (!player) return; if (timelineClockRef.current) { if (previewPlaying) { timelineClockRef.current=null; setTimelineClockActive(false); setPreviewPlaying(false); syncAudio(playhead,false); syncOverlayVideo(playhead,false); syncExtraVideos(playhead,false); } else { timelineClockRef.current={from:playhead,startedAt:performance.now()}; setTimelineClockActive(true); setPreviewPlaying(true); } return; } if (player.paused) void player.play(); else { setPreviewPlaying(false); player.pause(); } }} disabled={!primary || busy}>{previewPlaying ? 'Pause preview' : primary ? 'Play preview' : 'Scrub image'}</Button><Button size="small" variant="outlined" onClick={() => { const player = mainVideoRef.current; if (!player || !player.videoWidth || !player.videoHeight) return; const canvas = document.createElement('canvas'); canvas.width = player.videoWidth; canvas.height = player.videoHeight; const context = canvas.getContext('2d'); if (!context) return; try { context.drawImage(player, 0, 0); setCoverImage(canvas.toDataURL('image/jpeg', .9)); setCoverFrameTime(playhead); setProjectStatus('Cover frame captured at ' + formatTime(playhead) + '.'); } catch { setError('Could not capture this frame. Start preview playback first, then try again.'); } }} disabled={!primary || busy}>Set cover frame</Button>{coverImage && <><img src={coverImage} alt="Selected cover frame" className="timeline-cover-thumb" title={'Cover at ' + formatTime(coverFrameTime || 0)} /><Button size="small" onClick={() => { const anchor = document.createElement('a'); anchor.href = coverImage; anchor.download = 'ihavesomework-cover.jpg'; anchor.click(); }}>Download cover</Button></>}</div>
              <Slider
                min={0}
                max={Math.max(totalDuration, 1)}
                step={0.1}
                value={Math.min(playhead, totalDuration)}
                aria-label="Timeline playhead"
                onChange={(_, value) => seekPreview(value as number)}
                disabled={!totalDuration || busy}
              />
              <Button size="small" onClick={() => seekPreview(0)}>Back to start</Button>
            </div>
          )}
          {selectedVideoTrack === 'primary' && primary ? (
            <div className="timeline-direct-manipulation">{primary.fitMode === 'fill' ? 'Drag the crop window to reframe. Resize the tile from its corner, then drag its top handle to position it.' : 'The entire source fits in this tile. Drag its corner to resize and its top handle to place it.'}</div>
          ) : overlay ? (
            <div className="timeline-direct-manipulation">{overlay.fitMode === 'fill' ? 'Drag the crop window to reframe. Resize the tile from its corner, then drag its top handle to position it.' : 'The entire source fits in this tile. Drag its corner to resize and its top handle to place it.'}</div>
          ) : null}
          <div className="timeline-preview-help">
            Drag video tiles and caption boxes on the canvas to arrange your short. Use arrow keys to nudge a selected caption.
          </div>
          {outputUrl && (
            <div className="reels-download">
              <div><strong>Your timeline is ready</strong><span>{outputName} · {sizeLabel(outputSize)}</span></div>
            </div>
          )}
        </aside>

      <section className="timeline-export-panel" aria-label="Export video"><div className="timeline-panel-heading"><strong>Export video</strong><span>Choose your format and save your creation.</span></div>
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
          {busy && (
            <Box sx={{ mt: 2 }}>
              <LinearProgress variant="determinate" value={renderProgress} />
              <div className="timeline-render-status"><Typography role="status" variant="body2">Rendering MP4 · {renderProgress}%</Typography><Button size="small" color="error" onClick={cancelExport}>Cancel render</Button></div>
            </Box>
          )}
          <div className="timeline-export-settings"><TextField select fullWidth size="small" label="Platform / aspect ratio" value={exportPresetId} onChange={(event) => setExportPresetId(event.target.value)} disabled={busy}>
            {EXPORT_PRESETS.map((preset) => <MenuItem key={preset.id} value={preset.id}>{preset.label}</MenuItem>)}
          </TextField><TextField select fullWidth size="small" label="Quality" value={exportQuality} onChange={(event) => setExportQuality(event.target.value as 'high' | 'balanced' | 'compact')} disabled={busy}><MenuItem value="high">High · larger file</MenuItem><MenuItem value="balanced">Balanced</MenuItem><MenuItem value="compact">Compact · smaller file</MenuItem></TextField></div>
          {totalDuration > 0 && <Typography className="timeline-estimated-size">Estimated MP4 size: about {sizeLabel(estimatedExportBytes)}</Typography>}
          <div className="timeline-export-actions">
            <Button
              variant="contained"
              fullWidth
              size="large"
              className="timeline-export-button"
              disabled={!hasProjectContent || busy}
              onClick={() => void handleExport()}
              startIcon={<MovieCreationOutlined />}
            >
              {busy ? 'Rendering MP4…' : outputUrl ? 'Render another version' : 'Render MP4'}
            </Button>
            {outputUrl && (
              <Button variant="outlined" size="large" component="a" href={outputUrl} download={outputName} startIcon={<DownloadOutlined />}>
                Download MP4
              </Button>
            )}
          </div>
          {!!renderedVersions.length && <div className="timeline-rendered-versions"><div className="timeline-rendered-versions-head"><div><strong>Exported versions</strong><span>Choose another preset and render to keep up to four versions of this edit.</span></div><Button size="small" onClick={() => clearOutput()}>Clear versions</Button></div>{renderedVersions.map((version, index) => <div className="timeline-rendered-version" key={version.url}><span>{EXPORT_PRESETS.find((preset) => preset.id === version.presetId)?.label || 'MP4 version ' + (index + 1)}</span><small>{sizeLabel(version.size)}</small><Button size="small" component="a" href={version.url} download={version.name} startIcon={<DownloadOutlined />}>Download</Button></div>)}</div>}
      </section>

      {editorMode === 'full' && <section className="timeline-board" aria-label="Timeline overview" style={{ '--timeline-zoom': timelineZoom } as React.CSSProperties}>
        <div className="timeline-board-head">
          <div><strong>Timeline</strong><span>Tracks are combined from top to bottom. Drag the playhead to preview a moment. Right-click any clip or canvas layer for quick actions.</span></div>
          <div className="timeline-board-actions"><Button size="small" onClick={() => setTimelineZoom((value) => Math.max(1, Number((value - .25).toFixed(2))))} disabled={timelineZoom <= 1}>−</Button><span>{Math.round(timelineZoom * 100)}%</span><Button size="small" onClick={() => setTimelineZoom((value) => Math.min(4, Number((value + .25).toFixed(2))))} disabled={timelineZoom >= 4}>+</Button><Button size="small" variant="outlined" onClick={() => deleteSelectedTimelineClips(false)} disabled={!selectedTimelineClips.length || busy}>Delete {selectedTimelineClips.length ? '(' + selectedTimelineClips.length + ')' : ''}</Button><Button size="small" variant="outlined" onClick={() => deleteSelectedTimelineClips(true)} disabled={selectedTimelineClips.length !== 1 || busy}>Ripple delete</Button><strong>{formatTime(totalDuration)} total</strong></div>
        </div>
        <div className="timeline-ruler" onClick={(event) => {
          if (!totalDuration) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          seekPreview(((event.clientX - bounds.left) / bounds.width) * totalDuration);
        }}>
          {Array.from({ length: Math.min(7, Math.floor(totalDuration / 5) + 1) }, (_, index) => {
            const time = totalDuration > 30 ? index * Math.floor(totalDuration / 6) : index * 5;
            return <span key={index} style={{ left: position(time) + '%' }}>{formatTime(time)}</span>;
          })}
        </div>
        <div className="timeline-overview-lane">
          <span className="track-badge video-badge">V1</span>
          <div className="timeline-overview-rail">
            {primary && <span className="timeline-clip main-clip timeline-draggable-clip" style={{ left: position(primary.start) + '%', width: width(primary.trimEnd - primary.trimStart, primary.start) + '%' }} {...clipDragProps({ kind: 'video', track: 'primary' })}>{trimHandle({ kind: 'video', track: 'primary' }, 'start')}{primary.file.name}{trimHandle({ kind: 'video', track: 'primary' }, 'end')}</span>}
            <i className="timeline-playhead" style={{ left: position(playhead) + '%' }} />
          </div>
        </div>
        <div className="timeline-overview-lane">
          <span className="track-badge video-badge">V2</span>
          <div className="timeline-overview-rail">
            {overlay && <span className="timeline-clip overlay-clip timeline-draggable-clip" style={{ left: position(overlay.start) + '%', width: width(overlay.trimEnd - overlay.trimStart, overlay.start) + '%' }} {...clipDragProps({ kind: 'video', track: 'overlay' })}>{trimHandle({ kind: 'video', track: 'overlay' }, 'start')}{overlay.file.name}{trimHandle({ kind: 'video', track: 'overlay' }, 'end')}</span>}
            <i className="timeline-playhead" style={{ left: position(playhead) + '%' }} />
          </div>
        </div>
        {extraVideos.map((track, index) => <div className="timeline-overview-lane" key={'overview-extra-video-' + index}>
          <span className="track-badge video-badge">V{index + 3}</span><div className="timeline-overview-rail">
            <span className="timeline-clip overlay-clip timeline-draggable-clip" style={{ left: position(track.start) + '%', width: width(track.trimEnd - track.trimStart, track.start) + '%' }} {...clipDragProps({ kind: 'video', track: 'extra', index })}>{trimHandle({ kind: 'video', track: 'extra', index }, 'start')}{track.file.name}{trimHandle({ kind: 'video', track: 'extra', index }, 'end')}</span><i className="timeline-playhead" style={{ left: position(playhead) + '%' }} />
          </div>
        </div>)}
        <div className="timeline-overview-lane">
          <span className="track-badge image-badge">I1</span>
          <div className="timeline-overview-rail">
            {imageLayer && <span className="timeline-clip image-clip timeline-draggable-clip" style={{ left: position(imageLayer.start) + '%', width: width(imageLayer.end - imageLayer.start, imageLayer.start) + '%' }} {...clipDragProps({ kind: 'image' })}>{trimHandle({ kind: 'image' }, 'start')}{imageLayer.file.name}{trimHandle({ kind: 'image' }, 'end')}</span>}
            <i className="timeline-playhead" style={{ left: position(playhead) + '%' }} />
          </div>
        </div>
        {extraImages.map((track, index) => <div className="timeline-overview-lane" key={'overview-extra-image-' + index}>
          <span className="track-badge image-badge">I{index + 2}</span><div className="timeline-overview-rail">
            <span className="timeline-clip image-clip timeline-draggable-clip" style={{ left: position(track.start) + '%', width: width(track.end - track.start, track.start) + '%' }} {...clipDragProps({ kind: 'image', index: index + 1 })}>{trimHandle({ kind: 'image', index: index + 1 }, 'start')}{track.file.name}{trimHandle({ kind: 'image', index: index + 1 }, 'end')}</span><i className="timeline-playhead" style={{ left: position(playhead) + '%' }} />
          </div>
        </div>)}
        {audioTracks.map((track, index) => (
          <div className="timeline-overview-lane" key={'overview-audio-' + index}>
            <span className="track-badge audio-badge">A{index + 1}</span>
            <div className="timeline-overview-rail">
              {track && <span className="timeline-clip audio-clip timeline-draggable-clip" style={{ left: position(track.start) + '%', width: width(track.trimEnd - track.trimStart, track.start) + '%' }} {...clipDragProps({ kind: 'audio', index })}>{trimHandle({ kind: 'audio', index }, 'start')}{track.file.name}{trimHandle({ kind: 'audio', index }, 'end')}</span>}
              <i className="timeline-playhead" style={{ left: position(playhead) + '%' }} />
            </div>
          </div>
        ))}
        {textTracks.map((track, index) => (
          <div className="timeline-overview-lane" key={'overview-text-' + track.id}>
            <span className="track-badge text-badge">T{index + 1}</span>
            <div className="timeline-overview-rail">
              <span className="timeline-clip text-clip timeline-draggable-clip" style={{ left: position(track.start) + '%', width: width(track.end - track.start, track.start) + '%' }} {...clipDragProps({ kind: 'text', id: track.id })}>{trimHandle({ kind: 'text', id: track.id }, 'start')}{track.text || 'Untitled'}{trimHandle({ kind: 'text', id: track.id }, 'end')}</span>
              <i className="timeline-playhead" style={{ left: position(playhead) + '%' }} />
            </div>
          </div>
        ))}
        </section>}
      </div>

      <Menu
        open={Boolean(layerMenu)}
        onClose={() => setLayerMenu(null)}
        anchorReference="anchorPosition"
        anchorPosition={layerMenu ? { top: layerMenu.y, left: layerMenu.x } : undefined}
        slotProps={{ paper: { sx: { minWidth: 180, borderRadius: 2 } } }}
      >
        <MenuItem onClick={() => { if (menuTarget) selectLayerTarget(menuTarget); setLayerMenu(null); }}>Select layer</MenuItem>
        <MenuItem disabled={!canDuplicateMenuTarget} onClick={() => { if (menuTarget) duplicateLayerTarget(menuTarget); setLayerMenu(null); }}>Duplicate</MenuItem>
        <MenuItem disabled={!menuTarget || !canSplitTarget(menuTarget)} onClick={() => { if (menuTarget) splitTimelineTarget(menuTarget); }}>Split at playhead</MenuItem>
        {menuTarget && (menuTarget.kind === 'video' || menuTarget.kind === 'image') && <>
          <MenuItem onClick={() => moveLayerTarget(menuTarget, 'front')}>Bring to front</MenuItem>
          <MenuItem onClick={() => moveLayerTarget(menuTarget, 'back')}>Send to back</MenuItem>
        </>}
        <MenuItem sx={{ color: 'error.main' }} onClick={() => { if (menuTarget) deleteLayerTarget(menuTarget); }}>Delete</MenuItem>
      </Menu>

      <div className="reels-privacy-note">
        <strong>Processed on this device</strong>
        <span>Supports up to four video layers, ten image layers, four audio tracks, and twenty text clips. Drag video and image layers to arrange the composition. Choose Crop to fill to reframe or Fit entire video to show the whole source. Video source audio is omitted; add audio as a separate track. Keep the project under 200 MiB and three minutes for reliable browser export.</span>
      </div>
    </div>
  );
}
