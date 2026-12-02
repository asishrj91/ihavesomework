import DOMPurify from 'dompurify';

export type ImageMode =
  | 'webp-png'
  | 'avif-png'
  | 'svg-png'
  | 'gif-webp'
  | 'base64';
export interface ImageOutput {
  blob: Blob;
  filename: string;
  text?: string;
}
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const MAX_SIDE = 12_000;

function baseName(name: string) {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_')
      .slice(0, 100) || 'image'
  );
}

function checkInput(file: File, mode: ImageMode) {
  if (file.size > MAX_IMAGE_BYTES)
    throw new Error('Choose an image no larger than 25 MiB.');
  if (!file.size)
    throw new Error('This file is empty. Choose an image to convert.');
  const accepted: Record<ImageMode, string[]> = {
    'webp-png': ['image/webp', '.webp'],
    'avif-png': ['image/avif', '.avif'],
    'svg-png': ['image/svg+xml', '.svg'],
    'gif-webp': ['image/gif', '.gif'],
    base64: ['image/']
  };
  const types = accepted[mode];
  if (
    !types.some((type) =>
      type.endsWith('/')
        ? file.type.startsWith(type)
        : file.type === type || file.name.toLowerCase().endsWith(type)
    )
  ) {
    throw new Error(
      `Choose a ${
        mode === 'base64'
          ? 'supported image'
          : types[1].slice(1).toUpperCase() + ' image'
      } for this conversion.`
    );
  }
}

function safeSvg(source: string): string {
  if (/<!DOCTYPE|<!ENTITY/i.test(source))
    throw new Error('SVG documents with DTDs or entities are not supported.');
  const clean = DOMPurify.sanitize(source, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: [
      'script',
      'foreignObject',
      'image',
      'iframe',
      'audio',
      'video',
      'style',
      'feImage',
      'animate',
      'animateMotion',
      'animateTransform',
      'set'
    ],
    FORBID_ATTR: ['style']
  });
  const document = new DOMParser().parseFromString(clean, 'image/svg+xml');
  if (document.querySelector('parsererror'))
    throw new Error('This SVG file has invalid XML.');
  for (const element of [
    document.documentElement,
    ...Array.from(document.querySelectorAll('*'))
  ]) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name === 'xml:base') {
        element.removeAttribute(attribute.name);
      } else if (
        (name === 'href' || name === 'xlink:href') &&
        value &&
        !value.startsWith('#')
      ) {
        element.removeAttribute(attribute.name);
      } else if (
        /url\s*\(/i.test(value) &&
        /url\s*\(\s*(['"]?)(?!#)/i.test(value)
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  const svg = document.documentElement;
  if (svg.localName !== 'svg')
    throw new Error('This file is not an SVG image.');
  const viewBox = svg
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  let width = Number.parseFloat(svg.getAttribute('width') || '');
  let height = Number.parseFloat(svg.getAttribute('height') || '');
  if ((!Number.isFinite(width) || width <= 0) && viewBox?.length === 4)
    width = viewBox[2];
  if ((!Number.isFinite(height) || height <= 0) && viewBox?.length === 4)
    height = viewBox[3];
  if ((!Number.isFinite(width) || width <= 0) && Number.isFinite(height))
    width = height;
  if ((!Number.isFinite(height) || height <= 0) && Number.isFinite(width))
    height = width;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error(
      'SVG needs a positive width and height, or a valid viewBox, to create a PNG.'
    );
  }
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new Error(
      'The SVG is too large to rasterize safely. Its image must fit within 12,000 × 12,000 pixels and 40 megapixels.'
    );
  }
  svg.setAttribute('width', String(Math.ceil(width)));
  svg.setAttribute('height', String(Math.ceil(height)));
  return new XMLSerializer().serializeToString(document);
}

async function imageToCanvas(
  file: File,
  mode: ImageMode
): Promise<HTMLCanvasElement> {
  const source = mode === 'svg-png' ? safeSvg(await file.text()) : file;
  const blob =
    source instanceof File
      ? source
      : new Blob([source], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (
      !width ||
      !height ||
      width > MAX_SIDE ||
      height > MAX_SIDE ||
      width * height > MAX_PIXELS
    ) {
      throw new Error(
        'This image is too large to convert safely. Images must fit within 12,000 × 12,000 pixels and 40 megapixels.'
      );
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context)
      throw new Error('This browser could not start image conversion.');
    context.drawImage(image, 0, 0);
    return canvas;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('This image'))
      throw error;
    if (mode === 'avif-png')
      throw new Error(
        'This browser could not decode AVIF. Try a current version of Chrome, Edge, Safari, or Firefox.'
      );
    if (mode === 'webp-png')
      throw new Error('This browser could not decode this WebP image.');
    if (mode === 'gif-webp')
      throw new Error('This browser could not decode this GIF image.');
    if (mode === 'svg-png') throw error;
    throw new Error('This image could not be decoded by your browser.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, mime: string): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => {
      if (!blob)
        return reject(
          new Error('The browser could not create the converted image.')
        );
      if (blob.type !== mime)
        return reject(
          new Error(`This browser does not support ${mime} encoding.`)
        );
      resolve(blob);
    }, mime)
  );
}

function arrayBufferToBase64(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes);
  const block = 0x8000;
  let binary = '';
  for (let start = 0; start < data.length; start += block) {
    binary += String.fromCharCode(
      ...data.subarray(start, Math.min(start + block, data.length))
    );
  }
  return btoa(binary);
}

export async function convertImage(
  file: File,
  mode: ImageMode
): Promise<ImageOutput> {
  checkInput(file, mode);
  const name = baseName(file.name);
  if (mode === 'base64') {
    const text = arrayBufferToBase64(await file.arrayBuffer());
    return {
      blob: new Blob([text], { type: 'text/plain;charset=utf-8' }),
      filename: `${name}.base64.txt`,
      text
    };
  }
  const canvas = await imageToCanvas(file, mode);
  const webp = mode === 'gif-webp';
  const blob = await toBlob(canvas, webp ? 'image/webp' : 'image/png');
  return { blob, filename: `${name}.${webp ? 'webp' : 'png'}` };
}
