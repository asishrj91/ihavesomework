import { fetchFile } from '@ffmpeg/util';
import { runFFmpegTask } from 'lib/ffmpeg';

export const MAX_ASSET_BYTES = 150 * 1024 * 1024;
export const MAX_PROJECT_BYTES = 200 * 1024 * 1024;
export const MAX_TIMELINE_SECONDS = 180;
export const MAX_VIDEO_LAYERS = 4;
export const MAX_IMAGE_LAYERS = 10;
export const MAX_AUDIO_LAYERS = 4;
export const MAX_TEXT_LAYERS = 20;

export type VideoEffect = 'none' | 'grayscale' | 'warm' | 'vivid' | 'sepia' | 'cinematic' | 'bright' | 'blur' | 'invert' | 'soft';
export type ImageShape = 'rectangle' | 'rounded' | 'circle' | 'oval' | 'diamond' | 'hexagon';
export type ImageStyle = 'clean' | 'shadow' | 'polaroid' | 'glow';
export type TransitionEffect = 'fade' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'dissolve';
export type MotionKeyframe = { time: number; positionX: number; positionY: number; scale?: number; rotation?: number; opacity?: number; easing?: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' };
export type ExportSettings = { width: number; height: number; fps: number; quality?: 'high' | 'balanced' | 'compact' };

export type VideoLayer = {
  file: File;
  stackOrder?: number;
  duration: number;
  trimStart: number;
  trimEnd: number;
  start: number;
  zoom: number;
  cropX: number;
  cropY: number;
  positionX: number;
  positionY: number;
  frameWidth: number;
  frameHeight: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  fitMode: 'fill' | 'fit';
  sourceWidth?: number;
  sourceHeight?: number;
  cropWidth?: number;
  cropHeight?: number;
  stretchCrop?: boolean;
  cropPreview?: boolean;
  effect?: VideoEffect;
  transitionIn?: number;
  transitionOut?: number;
  transitionInEffect?: TransitionEffect;
  transitionOutEffect?: TransitionEffect;
  keyframes?: MotionKeyframe[];
};

export type ImageLayer = {
  file: File;
  stackOrder?: number;
  start: number;
  end: number;
  positionX: number;
  positionY: number;
  frameWidth: number;
  frameHeight: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  zoom: number;
  cropX: number;
  cropY: number;
  fitMode: 'fill' | 'fit';
  sourceWidth?: number;
  sourceHeight?: number;
  cropWidth?: number;
  cropHeight?: number;
  stretchCrop?: boolean;
  cropPreview?: boolean;
  effect?: VideoEffect;
  transitionIn?: number;
  transitionOut?: number;
  transitionInEffect?: TransitionEffect;
  transitionOutEffect?: TransitionEffect;
  keyframes?: MotionKeyframe[];
  imageShape?: ImageShape;
  imageStyle?: ImageStyle;
  imageBorderColor?: string;
  imageBorderWidth?: number;
};

export type AudioLayer = {
  file: File;
  duration: number;
  trimStart: number;
  trimEnd: number;
  start: number;
  volume: number;
  gainDb?: number;
  fadeIn?: number;
  fadeOut?: number;
  waveform?: number[];
  beatMarkers?: number[];
  volumePoints?: { time: number; volume: number }[];
  noiseReduction?: boolean;
  duckUnderOtherTracks?: boolean;
};

export type TextLayer = {
  id: string;
  text: string;
  fontFamily: string;
  positionX: number;
  positionY: number;
  start: number;
  end: number;
  fontSize?: number;
  color?: string;
  outlineColor?: string;
  outlineWidth?: number;
  backgroundColor?: string;
  textAlign?: 'left' | 'center' | 'right';
  backgroundShape?: 'none' | 'pill' | 'banner' | 'box' | 'speech';
  textEffect?: 'none' | 'shadow' | 'glow' | 'neon';
  entranceAnimation?: 'none' | 'fade' | 'rise';
  keyframes?: MotionKeyframe[];
};

export type TimelineProject = {
  primaryVideo: VideoLayer | null;
  overlayVideo: VideoLayer | null;
  imageLayer: ImageLayer | null;
  additionalVideos?: VideoLayer[];
  additionalImages?: ImageLayer[];
  audioTracks: AudioLayer[];
  textTracks: TextLayer[];
  exportSettings?: ExportSettings;
  backgroundMode?: 'color' | 'image' | 'blur';
  backgroundColor?: string;
  backgroundImage?: File | null;
};

function createCaptionOverlay(layer: TextLayer, width = 1080, height = 1920): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare a text overlay.');

  const caption = layer.text.trim();
  if (caption) {
    const fontSize = Math.max(18, Math.min(160, layer.fontSize || 64));
    const lineHeight = fontSize * 1.22;
    const maxWidth = width * 0.88;
    context.font = '700 ' + fontSize + 'px ' + layer.fontFamily + ', sans-serif';
    context.textAlign = layer.textAlign || 'center';
    context.textBaseline = 'middle';

    const words = caption.split(/\s+/);
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      const next = line ? line + ' ' + word : word;
      if (context.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);

    const visibleLines = lines.slice(0, 6);
    const centerX = width * Math.max(5, Math.min(95, layer.positionX)) / 100;
    const centerY = height * Math.max(5, Math.min(95, layer.positionY)) / 100;
    const panelWidth = Math.min(width * 0.94, Math.max(240, Math.min(maxWidth, Math.max(...visibleLines.map((lineText) => context.measureText(lineText).width)) + 48)));
    const panelHeight = visibleLines.length * lineHeight + 32;
    const textLeft = layer.textAlign === 'left' ? centerX - panelWidth / 2 + 20 : layer.textAlign === 'right' ? centerX + panelWidth / 2 - 20 : centerX;
    if (layer.backgroundShape !== 'none' && layer.backgroundColor !== 'transparent') {
      const left = centerX - panelWidth / 2; const top = centerY - panelHeight / 2;
      context.fillStyle = layer.backgroundColor || 'rgba(10, 12, 20, 0.68)';
      if (layer.backgroundShape === 'pill') context.roundRect(left, top, panelWidth, panelHeight, panelHeight / 2);
      else if (layer.backgroundShape === 'speech') {
        context.roundRect(left, top, panelWidth, panelHeight - 8, 12);
        context.moveTo(centerX - 10, top + panelHeight - 8); context.lineTo(centerX + 8, top + panelHeight - 8); context.lineTo(centerX - 2, top + panelHeight + 4); context.closePath();
      } else if (layer.backgroundShape === 'banner') {
        context.moveTo(left + 12, top); context.lineTo(left + panelWidth - 12, top); context.lineTo(left + panelWidth, centerY); context.lineTo(left + panelWidth - 12, top + panelHeight); context.lineTo(left + 12, top + panelHeight); context.lineTo(left, centerY); context.closePath();
      } else context.roundRect(left, top, panelWidth, panelHeight, 10);
      context.fill();
    }
    context.fillStyle = layer.color || '#ffffff';
    context.shadowColor = layer.textEffect === 'glow' || layer.textEffect === 'neon' ? (layer.color || '#ffffff') : 'rgba(0,0,0,.85)';
    context.shadowBlur = layer.textEffect === 'glow' ? 18 : layer.textEffect === 'neon' ? 28 : layer.textEffect === 'shadow' ? 7 : 0;
    context.strokeStyle = layer.outlineColor || 'rgba(0,0,0,0.85)';
    context.lineWidth = Math.max(0, Math.min(16, layer.outlineWidth || 0));
    context.lineJoin = 'round';
    visibleLines.forEach((lineText, index) => {
      const y = centerY + (index - (visibleLines.length - 1) / 2) * lineHeight;
      if (context.lineWidth > 0) context.strokeText(lineText, textLeft, y, maxWidth);
      context.fillText(lineText, textLeft, y, maxWidth);
    });
    context.shadowBlur = 0;
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not render the text overlay.'));
    }, 'image/png');
  });
}

function effectFilter(effect: VideoEffect | undefined): string {
  if (effect === 'grayscale') return 'hue=s=0';
  if (effect === 'warm') return 'colorchannelmixer=rr=1.06:gg=1.01:bb=0.92';
  if (effect === 'vivid') return 'eq=contrast=1.12:saturation=1.25';
  if (effect === 'sepia') return 'colorchannelmixer=rr=.393:rg=.769:rb=.189:gr=.349:gg=.686:gb=.168:br=.272:bg=.534:bb=.131';
  if (effect === 'cinematic') return 'eq=contrast=1.08:saturation=.9:brightness=-.02';
  if (effect === 'bright') return 'eq=brightness=.04:saturation=1.1';
  if (effect === 'blur') return 'gblur=sigma=3';
  if (effect === 'invert') return 'negate';
  if (effect === 'soft') return 'gblur=sigma=1.2,eq=contrast=1.04:saturation=1.06';
  return '';
}

function transitionFilters(start: number, duration: number, transitionIn = 0, transitionOut = 0): string {
  const availableIn = Math.min(Math.max(0, transitionIn), duration);
  const availableOut = Math.min(Math.max(0, transitionOut), duration);
  const filters: string[] = [];
  if (availableIn > 0) filters.push('fade=t=in:st=' + seconds(start) + ':d=' + seconds(availableIn) + ':alpha=1');
  if (availableOut > 0) filters.push('fade=t=out:st=' + seconds(start + duration - availableOut) + ':d=' + seconds(availableOut) + ':alpha=1');
  return filters.join(',');
}

function seconds(value: number): string {
  return Math.max(0, value).toFixed(3);
}

function traceImageShape(context: CanvasRenderingContext2D, width: number, height: number, shape: ImageShape | undefined): void {
  context.beginPath();
  if (shape === 'circle') {
    const size = Math.min(width, height);
    context.ellipse(width / 2, height / 2, size / 2, size / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'oval') {
    context.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'rounded') {
    const radius = Math.min(width, height) * 0.14;
    context.roundRect(0, 0, width, height, radius);
  } else if (shape === 'diamond') {
    context.moveTo(width / 2, 0); context.lineTo(width, height / 2); context.lineTo(width / 2, height); context.lineTo(0, height / 2); context.closePath();
  } else if (shape === 'hexagon') {
    context.moveTo(width * .25, 0); context.lineTo(width * .75, 0); context.lineTo(width, height / 2); context.lineTo(width * .75, height); context.lineTo(width * .25, height); context.lineTo(0, height / 2); context.closePath();
  } else {
    context.rect(0, 0, width, height);
  }
}

async function renderImageLayerGraphic(layer: ImageLayer, width: number, height: number): Promise<Blob> {
  const bitmap = await createImageBitmap(layer.file);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare image styling for export.');
  context.clearRect(0, 0, width, height);

  context.save();
  traceImageShape(context, width, height, layer.imageShape);
  context.clip();
  let sx = 0; let sy = 0; let sw = bitmap.width; let sh = bitmap.height;
  if (layer.fitMode === 'fill') {
    const aspect = bitmap.width / bitmap.height;
    const target = width / height;
    const contentWidth = Math.min(100, aspect / target * 100);
    const contentHeight = Math.min(100, target / aspect * 100);
    const size = Math.min(contentWidth, contentHeight) / Math.max(1, layer.zoom);
    const cropWidth = Math.min(contentWidth, layer.cropWidth || size);
    const cropHeight = Math.min(contentHeight, layer.cropHeight || size);
    const left = (100 - contentWidth) / 2 + (contentWidth - cropWidth) * layer.cropX / 100;
    const top = (100 - contentHeight) / 2 + (contentHeight - cropHeight) * layer.cropY / 100;
    sx = Math.max(0, Math.min(bitmap.width, (left - (100 - contentWidth) / 2) / contentWidth * bitmap.width));
    sy = Math.max(0, Math.min(bitmap.height, (top - (100 - contentHeight) / 2) / contentHeight * bitmap.height));
    sw = Math.max(1, Math.min(bitmap.width - sx, cropWidth / contentWidth * bitmap.width));
    sh = Math.max(1, Math.min(bitmap.height - sy, cropHeight / contentHeight * bitmap.height));
  }

  const preserveAspect = layer.fitMode === 'fit' || (layer.fitMode === 'fill' && !layer.stretchCrop);
  let dx = 0; let dy = 0; let dw = width; let dh = height;
  if (preserveAspect) {
    const scale = Math.min(width / sw, height / sh);
    dw = sw * scale; dh = sh * scale;
    dx = (width - dw) / 2; dy = (height - dh) / 2;
  }
  context.drawImage(bitmap, sx, sy, sw, sh, dx, dy, dw, dh);
  context.restore();

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outputContext = outputCanvas.getContext('2d');
  if (!outputContext) throw new Error('Could not prepare the image border for export.');
  if (layer.imageStyle === 'shadow') outputContext.filter = 'drop-shadow(0 4px 8px rgba(12, 12, 25, .42))';
  if (layer.imageStyle === 'glow') outputContext.filter = 'drop-shadow(0 0 7px ' + (layer.imageBorderColor || '#ffffff') + ')';
  if (layer.imageStyle === 'polaroid') outputContext.filter = 'contrast(1.04) saturate(.86) sepia(.08)';
  outputContext.drawImage(canvas, 0, 0);
  outputContext.filter = 'none';
  const borderWidth = Math.min(width, height) * Math.max(layer.imageBorderWidth || 0, layer.imageStyle === 'polaroid' ? 3 : 0) / 100;
  if (borderWidth > 0) {
    outputContext.save();
    outputContext.lineWidth = borderWidth;
    outputContext.strokeStyle = layer.imageStyle === 'polaroid' ? '#ffffff' : (layer.imageBorderColor || '#ffffff');
    outputContext.lineJoin = 'round';
    traceImageShape(outputContext, width, height, layer.imageShape);
    outputContext.stroke();
    outputContext.restore();
  }
  bitmap.close();
  return new Promise((resolve, reject) => outputCanvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not create the styled image.')), 'image/png'));
}

export async function exportTimeline(project: TimelineProject, onProgress?: (progress: number) => void): Promise<File> {
  const videoLayers = [project.primaryVideo, project.overlayVideo, ...(project.additionalVideos || [])].filter(
    (layer): layer is VideoLayer => Boolean(layer)
  );
  const regularImageLayers = [project.imageLayer, ...(project.additionalImages || [])].filter(
    (layer): layer is ImageLayer => Boolean(layer)
  );
  const imageLayers: ImageLayer[] = [
    ...(project.backgroundMode === 'image' && project.backgroundImage ? [{
      file: project.backgroundImage, start: 0, end: MAX_TIMELINE_SECONDS, positionX: 0, positionY: 0,
      frameWidth: 100, frameHeight: 100, zoom: 1, cropX: 50, cropY: 50, fitMode: 'fill' as const,
      imageShape: 'rectangle' as const, imageStyle: 'clean' as const, imageBorderWidth: 0, stackOrder: -1000
    }] : []),
    ...regularImageLayers
  ];
  const outputWidth = Math.max(320, Math.min(1920, Math.round(project.exportSettings?.width || 1080)));
  const outputHeight = Math.max(320, Math.min(1920, Math.round(project.exportSettings?.height || 1920)));
  const outputFps = [24, 30, 60].includes(project.exportSettings?.fps || 30) ? project.exportSettings?.fps || 30 : 30;
  if (videoLayers.length > MAX_VIDEO_LAYERS || regularImageLayers.length > MAX_IMAGE_LAYERS || project.audioTracks.length > MAX_AUDIO_LAYERS || project.textTracks.length > MAX_TEXT_LAYERS) {
    throw new Error('This project supports up to four videos, ten images, four audio tracks, and twenty text clips.');
  }
  const projectBytes = [
    ...videoLayers.map((layer) => layer.file.size),
    ...regularImageLayers.map((layer) => layer.file.size),
    ...project.audioTracks.map((layer) => layer.file.size),
    ...(project.backgroundMode === 'image' && project.backgroundImage ? [project.backgroundImage.size] : [])
  ].reduce((sum, value) => sum + value, 0);
  if (projectBytes > MAX_PROJECT_BYTES) {
    throw new Error('Keep the combined project files below 200 MiB for browser export.');
  }

  const timelineDuration = Math.max(
    ...videoLayers.map((layer) => layer.start + (layer.trimEnd - layer.trimStart)),
    ...regularImageLayers.map((layer) => layer.end),
    ...project.audioTracks.map((layer) => layer.start + layer.trimEnd - layer.trimStart),
    ...project.textTracks.map((layer) => layer.end),
    0
  );
  if (project.backgroundMode === 'image' && imageLayers.length > regularImageLayers.length) imageLayers[0].end = timelineDuration;
  if (!timelineDuration || timelineDuration > MAX_TIMELINE_SECONDS) {
    throw new Error('Keep the timeline between 1 second and 3 minutes.');
  }

  for (const layer of videoLayers) {
    if (layer.file.size > MAX_ASSET_BYTES || layer.trimEnd <= layer.trimStart) {
      throw new Error('Each video must be under 150 MiB and have a valid trim range.');
    }
  }

  const overlays = await Promise.all(
    project.textTracks.map((layer) => createCaptionOverlay(layer, outputWidth, outputHeight))
  );

  return runFFmpegTask(async ({ ffmpeg, tempFile }) => {
    const inputNames: string[] = [];
    const args: string[] = [];

    for (const layer of videoLayers) {
      const inputName = tempFile('.' + (layer.file.name.match(/\.([^.]+)$/)?.[1] || 'mp4'));
      inputNames.push(inputName);
      await ffmpeg.writeFile(inputName, await fetchFile(layer.file));
      args.push('-i', inputName);
    }

    const imageInputIndexes: number[] = [];
    for (const image of imageLayers) {
      if (!image.file.type.match(/^image\/(png|jpeg|webp)$/) || image.file.size > 20 * 1024 * 1024 || image.end <= image.start) {
        throw new Error('Use PNG, JPG, or WebP images under 20 MiB with valid time ranges.');
      }
      const imageWidth = Math.max(2, Math.round(outputWidth * image.frameWidth / 100 / 2) * 2);
      const imageHeight = Math.max(2, Math.round(outputHeight * image.frameHeight / 100 / 2) * 2);
      const styledImage = await renderImageLayerGraphic(image, imageWidth, imageHeight);
      const inputName = tempFile('.png');
      imageInputIndexes.push(videoLayers.length + imageInputIndexes.length);
      await ffmpeg.writeFile(inputName, new Uint8Array(await styledImage.arrayBuffer()));
      args.push('-loop', '1', '-framerate', String(outputFps), '-i', inputName);
    }

    const audioInputIndexes: number[] = [];
    for (const layer of project.audioTracks) {
      if (layer.file.size > MAX_ASSET_BYTES) {
        throw new Error('Each audio file must be under 150 MiB.');
      }
      const inputName = tempFile('.' + (layer.file.name.match(/\.([^.]+)$/)?.[1] || 'audio'));
      audioInputIndexes.push(videoLayers.length + imageInputIndexes.length + audioInputIndexes.length);
      await ffmpeg.writeFile(inputName, await fetchFile(layer.file));
      args.push('-i', inputName);
    }

    const textInputIndexes: number[] = [];
    for (const overlay of overlays) {
      const inputName = tempFile('.png');
      textInputIndexes.push(videoLayers.length + imageInputIndexes.length + audioInputIndexes.length + textInputIndexes.length);
      await ffmpeg.writeFile(inputName, new Uint8Array(await overlay.arrayBuffer()));
      args.push('-loop', '1', '-framerate', String(outputFps), '-i', inputName);
    }

    const filters: string[] = [
      'color=c=' + (project.backgroundColor || '#111018').replace('#', '0x') + ':s=' + outputWidth + 'x' + outputHeight + ':r=' + outputFps + ':d=' + seconds(timelineDuration) + '[background0]'
    ];
    const primary = project.primaryVideo;
    const visualCompositeLayers: { label: string; order: number; start: number; end: number; x: number; y: number; keyframes?: MotionKeyframe[]; scale?:number; rotation?:number; opacity?:number; fadeIn: number; fadeOut: number; inEffect?: TransitionEffect; outEffect?: TransitionEffect }[] = [];
    const motionExpr = (base: number, frames?: MotionKeyframe[], prop: 'positionX' | 'positionY' | 'scale' | 'rotation' | 'opacity' = 'positionX') => {
      const value = (frame?: MotionKeyframe) => { const raw = frame?.[prop] ?? base; return (prop === 'positionX' || prop === 'positionY') ? raw / 100 : raw; };
      const sorted = [...(frames || [])].sort((a, b) => a.time - b.time);
      if (!sorted.length) return String(base);
      let expr = String(value(sorted[sorted.length - 1]));
      for (let i = sorted.length - 2; i >= 0; i--) {
        const a = sorted[i], b = sorted[i + 1];
        const rawRatio = 'min(1,max(0,(t-' + seconds(a.time) + ')/' + seconds(Math.max(0.001, b.time - a.time)) + '))';
        const ratio = a.easing === 'ease-in' ? 'pow(' + rawRatio + ',2)' : a.easing === 'ease-out' ? '(1-pow(1-' + rawRatio + ',2))' : a.easing === 'ease-in-out' ? 'if(lt(' + rawRatio + ',0.5),2*pow(' + rawRatio + ',2),1-pow(-2*' + rawRatio + '+2,2)/2)' : rawRatio;
        const from = value(a), to = value(b);
        expr = 'if(lt(t,' + seconds(b.time) + '),(' + from + '+(' + (to - from) + ')*' + ratio + '),' + expr + ')';
      }
      return 'if(lt(t,' + seconds(sorted[0].time) + '),' + value(sorted[0]) + ',' + expr + ')';
    };
    const transformFilters = (layer: { keyframes?: MotionKeyframe[]; scale?:number; rotation?:number; opacity?:number }) => {
      const scale = motionExpr(layer.scale ?? 1, layer.keyframes, 'scale');
      const rotate = motionExpr(layer.rotation ?? 0, layer.keyframes, 'rotation');
      const alpha = '(' + motionExpr(layer.opacity ?? 100, layer.keyframes, 'opacity') + '/100)';
      return "scale=w='trunc(iw*(" + scale + ")/2)*2':h='trunc(ih*(" + scale + ")/2)*2':eval=frame,format=rgba,lut=a='val*" + alpha + "':eval=frame,rotate='" + rotate + "*PI/180':c=none:ow=iw:oh=ih";
    };
    if (primary) {
      const primaryEnd = primary.start + (primary.trimEnd - primary.trimStart);
      const primaryInput = videoLayers.indexOf(primary);
      const primarySource = project.backgroundMode === 'blur' ? 'mainforeground' : String(primaryInput) + ':v';
      if (project.backgroundMode === 'blur') {
        filters.push('[' + primaryInput + ':v]split=2[mainforeground][blurbackgroundsource]');
        filters.push('[blurbackgroundsource]trim=start=' + seconds(primary.trimStart) + ':duration=' + seconds(primary.trimEnd - primary.trimStart) + ',setpts=PTS-STARTPTS+' + seconds(primary.start) + '/TB,scale=' + outputWidth + ':' + outputHeight + ':force_original_aspect_ratio=increase,crop=' + outputWidth + ':' + outputHeight + ',boxblur=18:2,format=rgba[blurredbackground]');
        visualCompositeLayers.push({ label: 'blurredbackground', order: -1000, start: primary.start, end: primaryEnd, x: 0, y: 0, fadeIn: 0, fadeOut: 0 });
      }
      const mainWidth = Math.max(216, Math.round(outputWidth * primary.frameWidth / 100 / 2) * 2);
      const mainHeight = Math.max(384, Math.round(outputHeight * primary.frameHeight / 100 / 2) * 2);
      const mainCrop = primary.sourceWidth && primary.sourceHeight
        ? (() => { const aspect = primary.sourceWidth! / primary.sourceHeight!; const target = (outputWidth / outputHeight) * primary.frameWidth / primary.frameHeight; const contentWidth = Math.min(100, aspect / target * 100); const contentHeight = Math.min(100, target / aspect * 100); const size = Math.min(contentWidth, contentHeight) / primary.zoom; const cropW = primary.cropWidth || size; const cropH = primary.cropHeight || size; const left = (100 - contentWidth) / 2 + (contentWidth - cropW) * primary.cropX / 100; const top = (100 - contentHeight) / 2 + (contentHeight - cropH) * primary.cropY / 100; const cw = Math.max(2, Math.min(Math.floor(primary.sourceWidth! / 2) * 2, Math.round(primary.sourceWidth! * cropW / contentWidth / 2) * 2)); const ch = Math.max(2, Math.min(Math.floor(primary.sourceHeight! / 2) * 2, Math.round(primary.sourceHeight! * cropH / contentHeight / 2) * 2)); const x = Math.max(0, Math.min(primary.sourceWidth! - cw, Math.floor(primary.sourceWidth! * (left - (100 - contentWidth) / 2) / contentWidth))); const bottomEdge = top + cropH >= (100 - contentHeight) / 2 + contentHeight - 0.01; const y = bottomEdge ? primary.sourceHeight! - ch : Math.max(0, Math.min(primary.sourceHeight! - ch, Math.floor(primary.sourceHeight! * (top - (100 - contentHeight) / 2) / contentHeight))); return primary.stretchCrop ? 'crop=' + cw + ':' + ch + ':' + x + ':' + y + ',scale=' + mainWidth + ':' + mainHeight : 'crop=' + cw + ':' + ch + ':' + x + ':' + y + ',scale=' + mainWidth + ':' + mainHeight + ':force_original_aspect_ratio=decrease,pad=' + mainWidth + ':' + mainHeight + ':(ow-iw)/2:(oh-ih)/2:color=black'; })()
        : null;
      const mainTransform = primary.fitMode === 'fit'
        ? 'scale=' + mainWidth + ':' + mainHeight + ':force_original_aspect_ratio=decrease,pad=' + mainWidth + ':' + mainHeight + ':(ow-iw)/2:(oh-ih)/2:color=black'
        : mainCrop || ('scale=' + mainWidth + ':' + mainHeight + ':force_original_aspect_ratio=increase,' +
          'scale=w=trunc(iw*' + primary.zoom.toFixed(2) + '/2)*2:h=trunc(ih*' + primary.zoom.toFixed(2) + '/2)*2,' +
          'crop=' + mainWidth + ':' + mainHeight + ':x=(iw-ow)*' + (primary.cropX / 100).toFixed(2) +
          ':y=(ih-oh)*' + (primary.cropY / 100).toFixed(2));
      filters.push(
        '[' + primarySource + ']trim=start=' + seconds(primary.trimStart) +
        ':duration=' + seconds(primary.trimEnd - primary.trimStart) +
        ',setpts=PTS-STARTPTS+' + seconds(primary.start) + '/TB,' + (effectFilter(primary.effect) ? effectFilter(primary.effect) + ',' : '') + mainTransform +
        (transitionFilters(primary.start, primary.trimEnd - primary.trimStart, primary.transitionIn, primary.transitionOut) ? transitionFilters(primary.start, primary.trimEnd - primary.trimStart, primary.transitionIn, primary.transitionOut) + ',' : '') + transformFilters(primary) + ',setsar=1[mainvideo]'
      );
      visualCompositeLayers.push({ label: 'mainvideo', order: primary.stackOrder ?? videoLayers.indexOf(primary), start: primary.start, end: primaryEnd, x: primary.positionX, y: primary.positionY, keyframes: primary.keyframes, scale: primary.scale, rotation: primary.rotation, opacity: primary.opacity, fadeIn: primary.transitionIn || 0, fadeOut: primary.transitionOut || 0, inEffect: primary.transitionInEffect, outEffect: primary.transitionOutEffect });
    }

    if (project.overlayVideo) {
      const overlay = project.overlayVideo;
      const overlayEnd = overlay.start + (overlay.trimEnd - overlay.trimStart);
      const pipWidth = Math.max(216, Math.round(outputWidth * overlay.frameWidth / 100 / 2) * 2);
      const pipHeight = Math.max(384, Math.round(outputHeight * overlay.frameHeight / 100 / 2) * 2);
      const overlayCrop = overlay.sourceWidth && overlay.sourceHeight
        ? (() => { const aspect = overlay.sourceWidth! / overlay.sourceHeight!; const target = (outputWidth / outputHeight) * overlay.frameWidth / overlay.frameHeight; const contentWidth = Math.min(100, aspect / target * 100); const contentHeight = Math.min(100, target / aspect * 100); const size = Math.min(contentWidth, contentHeight) / overlay.zoom; const cropW = overlay.cropWidth || size; const cropH = overlay.cropHeight || size; const left = (100 - contentWidth) / 2 + (contentWidth - cropW) * overlay.cropX / 100; const top = (100 - contentHeight) / 2 + (contentHeight - cropH) * overlay.cropY / 100; const cw = Math.max(2, Math.min(Math.floor(overlay.sourceWidth! / 2) * 2, Math.round(overlay.sourceWidth! * cropW / contentWidth / 2) * 2)); const ch = Math.max(2, Math.min(Math.floor(overlay.sourceHeight! / 2) * 2, Math.round(overlay.sourceHeight! * cropH / contentHeight / 2) * 2)); const x = Math.max(0, Math.min(overlay.sourceWidth! - cw, Math.floor(overlay.sourceWidth! * (left - (100 - contentWidth) / 2) / contentWidth))); const bottomEdge = top + cropH >= (100 - contentHeight) / 2 + contentHeight - 0.01; const y = bottomEdge ? overlay.sourceHeight! - ch : Math.max(0, Math.min(overlay.sourceHeight! - ch, Math.floor(overlay.sourceHeight! * (top - (100 - contentHeight) / 2) / contentHeight))); return overlay.stretchCrop ? 'crop=' + cw + ':' + ch + ':' + x + ':' + y + ',scale=' + pipWidth + ':' + pipHeight : 'crop=' + cw + ':' + ch + ':' + x + ':' + y + ',scale=' + pipWidth + ':' + pipHeight + ':force_original_aspect_ratio=decrease,pad=' + pipWidth + ':' + pipHeight + ':(ow-iw)/2:(oh-ih)/2:color=black@0,format=rgba'; })()
        : null;
      const overlayTransform = overlay.fitMode === 'fit'
        ? 'scale=' + pipWidth + ':' + pipHeight + ':force_original_aspect_ratio=decrease,' +
          'pad=' + pipWidth + ':' + pipHeight + ':(ow-iw)/2:(oh-ih)/2:color=black@0,format=rgba'
        : overlayCrop || ('scale=' + pipWidth + ':' + pipHeight + ':force_original_aspect_ratio=increase,' +
          'scale=w=trunc(iw*' + overlay.zoom.toFixed(2) + '/2)*2:h=trunc(ih*' + overlay.zoom.toFixed(2) + '/2)*2,' +
          'crop=' + pipWidth + ':' + pipHeight + ':x=(iw-ow)*' + (overlay.cropX / 100).toFixed(2) +
          ':y=(ih-oh)*' + (overlay.cropY / 100).toFixed(2));
      filters.push(
        '[' + videoLayers.indexOf(overlay) + ':v]trim=start=' + seconds(overlay.trimStart) +
        ':duration=' + seconds(overlay.trimEnd - overlay.trimStart) +
        ',setpts=PTS-STARTPTS+' + seconds(overlay.start) +
        '/TB,' + (effectFilter(overlay.effect) ? effectFilter(overlay.effect) + ',' : '') + overlayTransform +
        (transitionFilters(overlay.start, overlay.trimEnd - overlay.trimStart, overlay.transitionIn, overlay.transitionOut) ? transitionFilters(overlay.start, overlay.trimEnd - overlay.trimStart, overlay.transitionIn, overlay.transitionOut) + ',' : '') + transformFilters(overlay) + ',setsar=1[overlayvideo]'
      );
      visualCompositeLayers.push({ label: 'overlayvideo', order: overlay.stackOrder ?? videoLayers.indexOf(overlay), start: overlay.start, end: overlayEnd, x: overlay.positionX, y: overlay.positionY, keyframes: overlay.keyframes, scale: overlay.scale, rotation: overlay.rotation, opacity: overlay.opacity, fadeIn: overlay.transitionIn || 0, fadeOut: overlay.transitionOut || 0, inEffect: overlay.transitionInEffect, outEffect: overlay.transitionOutEffect });
    }

    (project.additionalVideos || []).forEach((layer, index) => {
      const layerEnd = layer.start + (layer.trimEnd - layer.trimStart);
      const width = Math.max(2, Math.round(outputWidth * layer.frameWidth / 100 / 2) * 2);
      const height = Math.max(2, Math.round(outputHeight * layer.frameHeight / 100 / 2) * 2);
      const transform = layer.fitMode === 'fit'
        ? 'scale=' + width + ':' + height + ':force_original_aspect_ratio=decrease,pad=' + width + ':' + height + ':(ow-iw)/2:(oh-ih)/2:color=black@0'
        : 'scale=' + width + ':' + height + ':force_original_aspect_ratio=increase,crop=' + width + ':' + height + ':x=(iw-ow)*' + (layer.cropX / 100).toFixed(2) + ':y=(ih-oh)*' + (layer.cropY / 100).toFixed(2);
      const label = 'extravid' + index;
      const transitions = transitionFilters(layer.start, layer.trimEnd - layer.trimStart, layer.transitionIn, layer.transitionOut);
      filters.push('[' + videoLayers.indexOf(layer) + ':v]trim=start=' + seconds(layer.trimStart) + ':duration=' + seconds(layer.trimEnd - layer.trimStart) + ',setpts=PTS-STARTPTS+' + seconds(layer.start) + '/TB,' + (effectFilter(layer.effect) ? effectFilter(layer.effect) + ',' : '') + transform + ',format=rgba,' + (transitions ? transitions + ',' : '') + transformFilters(layer) + ',setsar=1[' + label + ']');
      visualCompositeLayers.push({ label, order: layer.stackOrder ?? videoLayers.indexOf(layer), start: layer.start, end: layerEnd, x: layer.positionX, y: layer.positionY, keyframes: layer.keyframes, scale: layer.scale, rotation: layer.rotation, opacity: layer.opacity, fadeIn: layer.transitionIn || 0, fadeOut: layer.transitionOut || 0, inEffect: layer.transitionInEffect, outEffect: layer.transitionOutEffect });
    });

    imageLayers.forEach((image, index) => {
      const imageWidth = Math.max(2, Math.round(outputWidth * image.frameWidth / 100 / 2) * 2);
      const imageHeight = Math.max(2, Math.round(outputHeight * image.frameHeight / 100 / 2) * 2);
      const imageDuration = image.end - image.start;
      const imageTransitions = transitionFilters(image.start, imageDuration, image.transitionIn, image.transitionOut);
      const imageLabel = 'imagevideo' + index;
      filters.push('[' + imageInputIndexes[index] + ':v]trim=duration=' + seconds(imageDuration) + ',setpts=PTS-STARTPTS+' + seconds(image.start) + '/TB,scale=' + imageWidth + ':' + imageHeight + ':flags=lanczos,format=rgba,' + (effectFilter(image.effect) ? effectFilter(image.effect) + ',' : '') +
        (imageTransitions ? imageTransitions + ',' : '') + transformFilters(image) + ',setsar=1[' + imageLabel + ']');
      visualCompositeLayers.push({ label: imageLabel, order: image.stackOrder ?? MAX_VIDEO_LAYERS + index, start: image.start, end: image.end, x: image.positionX, y: image.positionY, keyframes: image.keyframes, scale: image.scale, rotation: image.rotation, opacity: image.opacity, fadeIn: image.transitionIn || 0, fadeOut: image.transitionOut || 0, inEffect: image.transitionInEffect, outEffect: image.transitionOutEffect });
    });

    const slideExpr = (layer: typeof visualCompositeLayers[number], axis: 'x' | 'y') => {
      const parts: string[] = [];
      const add = (effect: TransitionEffect | undefined, duration: number, pivot: number, entering: boolean) => {
        if (!effect || effect === 'fade' || duration <= 0) return;
        const horizontal = effect === 'slide-left' || effect === 'slide-right';
        if ((axis === 'x') !== horizontal) return;
        const sign = effect === 'slide-left' || effect === 'slide-up' ? -1 : 1;
        const dimension = axis === 'x' ? (sign < 0 ? 'w' : 'W') : (sign < 0 ? 'h' : 'H');
        const progress = entering
          ? '(1-min(1,max(0,(t-' + seconds(pivot) + ')/' + seconds(duration) + ')))'
          : 'min(1,max(0,(t-' + seconds(pivot) + ')/' + seconds(duration) + '))';
        parts.push('(' + sign + '*' + dimension + '*' + progress + ')');
      };
      add(layer.inEffect, layer.fadeIn, layer.start, true);
      add(layer.outEffect, layer.fadeOut, layer.end - layer.fadeOut, false);
      return parts.length ? '(' + parts.join('+') + ')' : '0';
    };
    let currentVideoLabel = 'background0';
    visualCompositeLayers.sort((a, b) => a.order - b.order).forEach((layer, index) => {
      const nextLabel = 'visualstage' + index;
      const x = '((W-w)*(' + motionExpr(layer.x, layer.keyframes, 'positionX') + ')+' + slideExpr(layer, 'x') + ')';
      const y = '((H-h)*(' + motionExpr(layer.y, layer.keyframes, 'positionY') + ')+' + slideExpr(layer, 'y') + ')';
      filters.push('[' + currentVideoLabel + '][' + layer.label + ']overlay=x=\'' + x + '\':y=\'' + y + '\':eof_action=pass:shortest=0:enable=\'between(t,' + seconds(layer.start) + ',' + seconds(layer.end) + ')\'[' + nextLabel + ']');
      currentVideoLabel = nextLabel;
    });

    project.textTracks.forEach((layer, index) => {
      const nextLabel = 'textvideo' + index;
      const textInput = textInputIndexes[index] + ':v';
      let textSource = textInput;
      if (layer.entranceAnimation === 'fade' || layer.entranceAnimation === 'rise') {
        const animatedLabel = 'captionmotion' + index;
        const fade = layer.entranceAnimation === 'fade' ? ',fade=t=in:st=' + seconds(layer.start) + ':d=0.35:alpha=1' : '';
        filters.push('[' + textInput + ']format=rgba,setpts=PTS-STARTPTS+' + seconds(layer.start) + '/TB' + fade + '[' + animatedLabel + ']');
        textSource = animatedLabel;
      }
      const riseY = layer.entranceAnimation === 'rise' ? ":y='if(lt(t," + seconds(layer.start + .35) + '),-H*.04*(1-(t-' + seconds(layer.start) + ')/.35),0)' : ':y=0';
      filters.push(
        '[' + currentVideoLabel + '][' + textSource +
        ']overlay=0' + riseY + ':eof_action=pass:shortest=0:enable=\'between(t,' +
        seconds(layer.start) + ',' + seconds(layer.end) + ')\'[' + nextLabel + ']'
      );
      currentVideoLabel = nextLabel;
    });
    filters.push('[' + currentVideoLabel + ']format=yuv420p[vout]');

    const audioLabels: string[] = [];
    project.audioTracks.forEach((layer, index) => {
      const availableDuration = Math.min(layer.trimEnd - layer.trimStart, timelineDuration - layer.start);
      if (availableDuration <= 0) return;
      const label = 'audio' + index;
      const fadeIn = Math.min(Math.max(0, layer.fadeIn || 0), availableDuration);
      const fadeOut = Math.min(Math.max(0, layer.fadeOut || 0), availableDuration);
      const fades = (fadeIn > 0 ? ',afade=t=in:st=' + seconds(layer.start) + ':d=' + seconds(fadeIn) : '') +
        (fadeOut > 0 ? ',afade=t=out:st=' + seconds(layer.start + availableDuration - fadeOut) + ':d=' + seconds(fadeOut) : '');
      const baseVolume = Math.max(0, Math.min(1, layer.volume / 100 * Math.pow(10, (layer.gainDb || 0) / 20)));
      const points = (layer.volumePoints || []).filter((point) => Number.isFinite(point.time) && Number.isFinite(point.volume)).slice().sort((a, b) => a.time - b.time);
      const automation = points.reduce((expression, point, pointIndex) => {
        const absoluteTime = layer.start + Math.max(0, point.time);
        const level = Math.max(0, Math.min(1, point.volume / 100 * Math.pow(10, (layer.gainDb || 0) / 20)));
        const previous = pointIndex === 0 ? baseVolume : Math.max(0, Math.min(1, points[pointIndex - 1].volume / 100 * Math.pow(10, (layer.gainDb || 0) / 20)));
        const previousTime = pointIndex === 0 ? layer.start : layer.start + Math.max(0, points[pointIndex - 1].time);
        const ramp = 'if(lt(t,' + seconds(previousTime) + '),' + previous.toFixed(3) + ',if(lt(t,' + seconds(absoluteTime) + '),' + previous.toFixed(3) + '+(' + (level - previous).toFixed(3) + ')*(t-' + seconds(previousTime) + ')/' + Math.max(.01, absoluteTime - previousTime).toFixed(3) + ',';
        return ramp + expression + ')';
      }, baseVolume.toFixed(3));
      const duckRanges = layer.duckUnderOtherTracks ? project.audioTracks.filter((other, otherIndex) => otherIndex !== index && other && other.start < layer.start + availableDuration && other.start + other.trimEnd - other.trimStart > layer.start).map((other) => ({ start: Math.max(layer.start, other.start), end: Math.min(layer.start + availableDuration, other.start + other.trimEnd - other.trimStart) })) : [];
      const duckExpression = duckRanges.reduce((expression, range) => 'if(between(t,' + seconds(range.start) + ',' + seconds(range.end) + '),0.28,' + expression + ')', '1');
      const volumeExpression = duckRanges.length ? '(' + automation + ')*(' + duckExpression + ')' : automation;
      const noise = layer.noiseReduction ? ',afftdn=nf=-25' : '';
      filters.push(
        '[' + audioInputIndexes[index] + ':a]atrim=start=' + seconds(layer.trimStart) + ':duration=' + seconds(availableDuration) +
        ',asetpts=PTS-STARTPTS+' + seconds(layer.start) + '/TB' + noise + ',volume=\'' + volumeExpression + '\'' + fades + '[' + label + ']'
      );
      audioLabels.push(label);
    });

    if (audioLabels.length === 1) {
      filters.push('[' + audioLabels[0] + ']apad=whole_dur=' + seconds(timelineDuration) + '[aout]');
    } else if (audioLabels.length > 1) {
      filters.push(
        audioLabels.map((label) => '[' + label + ']').join('') +
        'amix=inputs=' + audioLabels.length +
        ':duration=longest:dropout_transition=0:normalize=0,' +
        'apad=whole_dur=' + seconds(timelineDuration) + '[aout]'
      );
    }

    const outputName = tempFile('.mp4');
    args.push(
      '-filter_complex', filters.join(';'),
      '-map', '[vout]'
    );
    if (audioLabels.length) args.push('-map', '[aout]');
    args.push(
      '-t', seconds(timelineDuration),
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', project.exportSettings?.quality === 'high' ? '19' : project.exportSettings?.quality === 'compact' ? '28' : '23',
      '-r', String(outputFps),
      '-pix_fmt', 'yuv420p'
    );
    if (audioLabels.length) args.push('-c:a', 'aac', '-b:a', '192k');
    args.push('-movflags', '+faststart', outputName);

    const reportProgress = ({ progress }: { progress: number }) => onProgress?.(Math.max(0, Math.min(99, Math.round(progress * 100))));
    ffmpeg.on('progress', reportProgress);
    let resultCode: number;
    try {
      resultCode = await ffmpeg.exec(args);
    } finally {
      ffmpeg.off('progress', reportProgress);
    }
    if (resultCode !== 0) throw new Error('Rendering failed. Try another video format or smaller files.');
    onProgress?.(100);
    const data = await ffmpeg.readFile(outputName);
    const blob = new Blob([new Uint8Array(data as Uint8Array)], { type: 'video/mp4' });
    if (!blob.size) throw new Error('No MP4 was created. Check the media formats and try again.');
    return new File([blob], 'ihavesomework-timeline.mp4', { type: 'video/mp4' });
  });
}

export async function createPreviewProxy(file: File, maxWidth = 480, onProgress?: (progress: number) => void): Promise<File> {
  return runFFmpegTask(async ({ ffmpeg, tempFile }) => {
    const inputName = tempFile('.' + (file.name.split('.').pop() || 'mp4'));
    const outputName = tempFile('.mp4');
    await ffmpeg.writeFile(inputName, await fetchFile(file));
    const reportProgress = ({ progress }: { progress: number }) => onProgress?.(Math.max(0, Math.min(99, Math.round(progress * 100))));
    ffmpeg.on('progress', reportProgress);
    let resultCode: number;
    try {
      resultCode = await ffmpeg.exec(['-i', inputName, '-vf', 'scale=min(' + Math.max(160, Math.round(maxWidth)) + ',iw):-2:flags=fast_bilinear', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-movflags', '+faststart', outputName]);
    } finally {
      ffmpeg.off('progress', reportProgress);
    }
    if (resultCode !== 0) throw new Error('Could not create a low-resolution preview for this video.');
    const data = await ffmpeg.readFile(outputName);
    const blob = new Blob([new Uint8Array(data as Uint8Array)], { type: 'video/mp4' });
    if (!blob.size) throw new Error('The preview proxy was empty.');
    onProgress?.(100);
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '-preview.mp4', { type: 'video/mp4' });
  });
}
