const MAX_INPUT = 25 * 1024 * 1024;
const MAX_TRIANGLES = 500_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function nameOf(name: string) {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .slice(0, 100) || 'model'
  );
}
function checkSize(file: File) {
  if (!file.size || file.size > MAX_INPUT)
    throw new Error('Choose a model between 1 byte and 25 MiB.');
}

function parseObj(source: string): { vertices: number[][]; faces: number[][] } {
  const vertices: number[][] = [],
    faces: number[][] = [];
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (/^v\s/.test(line)) {
      const nums = line.slice(1).trim().split(/\s+/).slice(0, 3).map(Number);
      if (nums.length !== 3 || nums.some((n) => !Number.isFinite(n)))
        throw new Error(`Invalid vertex on OBJ line ${index + 1}.`);
      vertices.push(nums);
    } else if (/^f\s/.test(line)) {
      const refs = line
        .slice(1)
        .trim()
        .split(/\s+/)
        .map((part) => {
          const rawIndex = Number(part.split('/')[0]);
          if (!Number.isInteger(rawIndex) || rawIndex === 0)
            throw new Error(`Invalid face index on OBJ line ${index + 1}.`);
          return rawIndex > 0 ? rawIndex - 1 : vertices.length + rawIndex;
        });
      if (refs.length < 3 || refs.some((i) => i < 0 || i >= vertices.length))
        throw new Error(`Invalid face on OBJ line ${index + 1}.`);
      for (let i = 1; i < refs.length - 1; i++) {
        faces.push([refs[0], refs[i], refs[i + 1]]);
        if (faces.length > MAX_TRIANGLES)
          throw new Error('Models are limited to 500,000 triangles.');
      }
    }
  }
  if (!vertices.length || !faces.length)
    throw new Error('OBJ must contain vertices and polygon faces.');
  return { vertices, faces };
}

function writeStl(source: string): Blob {
  const { vertices, faces } = parseObj(source);
  const bytes = new Uint8Array(84 + faces.length * 50),
    view = new DataView(bytes.buffer);
  encoder.encodeInto('ihavesomework mesh conversion', bytes.subarray(0, 80));
  view.setUint32(80, faces.length, true);
  faces.forEach((face, index) => {
    const [a, b, c] = face.map((i) => vertices[i]);
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const magnitude = Math.hypot(...normal) || 1;
    const offset = 84 + index * 50;
    [...normal.map((n) => n / magnitude), ...a, ...b, ...c].forEach((n, i) =>
      view.setFloat32(offset + i * 4, n, true)
    );
    view.setUint16(offset + 48, 0, true);
  });
  return new Blob([bytes], { type: 'model/stl' });
}

function stlToObj(bytes: Uint8Array): string {
  let vertices: number[][] = [];
  let faces: number[][] = [];
  if (
    bytes.length >= 84 &&
    84 +
      new DataView(bytes.buffer, bytes.byteOffset).getUint32(80, true) * 50 ===
      bytes.length
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      count = view.getUint32(80, true);
    if (count > MAX_TRIANGLES)
      throw new Error('Models are limited to 500,000 triangles.');
    for (let face = 0; face < count; face++) {
      const indexes: number[] = [];
      for (let v = 0; v < 3; v++) {
        const offset = 84 + face * 50 + 12 + v * 12;
        const point = [
          view.getFloat32(offset, true),
          view.getFloat32(offset + 4, true),
          view.getFloat32(offset + 8, true)
        ];
        if (point.some((n) => !Number.isFinite(n)))
          throw new Error('STL contains invalid vertex coordinates.');
        indexes.push(vertices.length + 1);
        vertices.push(point);
      }
      faces.push(indexes);
    }
  } else {
    let text: string;
    try {
      text = decoder.decode(bytes);
    } catch {
      throw new Error('This is not a supported binary or ASCII STL file.');
    }
    const points = [
      ...text.matchAll(/vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/gi)
    ];
    if (!points.length || points.length % 3)
      throw new Error('ASCII STL must contain complete triangular facets.');
    if (points.length / 3 > MAX_TRIANGLES)
      throw new Error('Models are limited to 500,000 triangles.');
    for (let i = 0; i < points.length; i += 3) {
      const face: number[] = [];
      for (let j = 0; j < 3; j++) {
        const point = points[i + j].slice(1).map(Number);
        if (point.some((n) => !Number.isFinite(n)))
          throw new Error('STL contains invalid vertex coordinates.');
        face.push(vertices.length + 1);
        vertices.push(point);
      }
      faces.push(face);
    }
  }
  return `${vertices.map((v) => `v ${v.join(' ')}`).join('\n')}\n${faces
    .map((f) => `f ${f.join(' ')}`)
    .join('\n')}\n`;
}

function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(
      ...bytes.subarray(i, Math.min(i + 0x8000, bytes.length))
    );
  return btoa(binary);
}
function fromBase64(value: string) {
  const binary = atob(value),
    bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function parseGlb(bytes: Uint8Array) {
  if (bytes.length < 20) throw new Error('GLB file is truncated.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    view.getUint32(0, true) !== 0x46546c67 ||
    view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== bytes.length
  )
    throw new Error('Expected a valid glTF 2.0 GLB file.');
  let offset = 12,
    json: any = null,
    bin: Uint8Array | null = null;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset, true),
      kind = view.getUint32(offset + 4, true),
      start = offset + 8,
      end = start + length;
    if (end > bytes.length || length % 4)
      throw new Error('GLB contains an invalid chunk.');
    if (kind === 0x4e4f534a && !json) {
      try {
        json = JSON.parse(
          decoder.decode(bytes.subarray(start, end)).replace(/[\x00\x20]+$/, '')
        );
      } catch {
        throw new Error('GLB contains invalid JSON.');
      }
    } else if (kind === 0x004e4942 && !bin) bin = bytes.subarray(start, end);
    else throw new Error('This GLB contains duplicate or unsupported chunks.');
    offset = end;
  }
  if (offset !== bytes.length || !json || json.asset?.version !== '2.0')
    throw new Error('Expected a valid glTF 2.0 file.');
  if (json.buffers?.length > 1)
    throw new Error('GLB conversion supports one geometry buffer.');
  if (json.buffers?.[0] && bin) {
    const buffer = json.buffers[0];
    if (buffer.byteLength > bin.length)
      throw new Error('GLB geometry buffer is truncated.');
    buffer.uri = `data:application/octet-stream;base64,${toBase64(
      bin.subarray(0, buffer.byteLength)
    )}`;
  }
  for (const image of json.images || []) {
    if (image.uri) continue;
    if (image.bufferView === undefined)
      throw new Error('GLB image is missing its embedded data.');
    const bufferView = json.bufferViews?.[image.bufferView];
    if (
      !bin ||
      !bufferView ||
      bufferView.byteOffset + bufferView.byteLength > bin.length
    )
      throw new Error('GLB embedded image data is truncated.');
    image.uri = `data:${
      image.mimeType || 'application/octet-stream'
    };base64,${toBase64(
      bin.subarray(
        bufferView.byteOffset || 0,
        (bufferView.byteOffset || 0) + bufferView.byteLength
      )
    )}`;
    delete image.bufferView;
    delete image.mimeType;
  }
  delete json.buffers?.[0]?.byteLength;
  return json;
}

function gltfToGlb(json: any): Uint8Array {
  if (json.asset?.version !== '2.0')
    throw new Error('Expected a glTF 2.0 JSON document.');
  if (json.extensionsRequired?.length)
    throw new Error(
      'This glTF requires extensions; converting it to GLB could lose content.'
    );
  if ((json.buffers?.length || 0) > 1)
    throw new Error('GLB conversion supports one geometry buffer.');
  let bin = new Uint8Array();
  const buffer = json.buffers?.[0];
  if (buffer && buffer.uri) {
    const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(buffer.uri);
    if (!match)
      throw new Error(
        'This glTF references external files. Embed its buffers as data URIs or supply a self-contained glTF.'
      );
    bin = match[2]
      ? fromBase64(match[3])
      : encoder.encode(decodeURIComponent(match[3]));
    if (buffer.byteLength > bin.length)
      throw new Error('glTF geometry buffer is truncated.');
  } else if (buffer && !buffer.uri)
    throw new Error('This glTF references an external geometry buffer.');
  for (const image of json.images || []) {
    if (image.uri && !image.uri.startsWith('data:'))
      throw new Error(
        'This glTF references an external image. Embed its images as data URIs first.'
      );
    if (image.bufferView !== undefined)
      throw new Error(
        'This glTF image uses a binary buffer view; embed it as a data URI first.'
      );
  }
  if (buffer) delete buffer.uri;
  const jsonBytes = encoder.encode(JSON.stringify(json));
  const jsonLength = Math.ceil(jsonBytes.length / 4) * 4,
    binLength = Math.ceil(bin.length / 4) * 4;
  const total = 12 + 8 + jsonLength + (bin.length ? 8 + binLength : 0);
  const output = new Uint8Array(total),
    view = new DataView(output.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  output.fill(0x20, 20, 20 + jsonLength);
  output.set(jsonBytes, 20);
  if (bin.length) {
    const start = 20 + jsonLength;
    view.setUint32(start, binLength, true);
    view.setUint32(start + 4, 0x004e4942, true);
    output.set(bin, start + 8);
  }
  return output;
}

export async function convertModel(
  file: File,
  mode: 'obj-stl' | 'stl-obj' | 'gltf-glb' | 'glb-gltf'
) {
  checkSize(file);
  const name = nameOf(file.name);
  if (mode === 'obj-stl') {
    if (!file.name.toLowerCase().endsWith('.obj'))
      throw new Error('Choose an OBJ file.');
    return { blob: writeStl(await file.text()), filename: `${name}.stl` };
  }
  if (mode === 'stl-obj') {
    if (!file.name.toLowerCase().endsWith('.stl'))
      throw new Error('Choose an STL file.');
    return {
      blob: new Blob([stlToObj(new Uint8Array(await file.arrayBuffer()))], {
        type: 'text/plain'
      }),
      filename: `${name}.obj`
    };
  }
  if (mode === 'gltf-glb') {
    if (!file.name.toLowerCase().endsWith('.gltf'))
      throw new Error('Choose a glTF .gltf JSON file.');
    let json: any;
    try {
      json = JSON.parse(await file.text());
    } catch {
      throw new Error('This glTF file contains invalid JSON.');
    }
    return {
      blob: new Blob([new Uint8Array(gltfToGlb(json))], {
        type: 'model/gltf-binary'
      }),
      filename: `${name}.glb`
    };
  }
  if (!file.name.toLowerCase().endsWith('.glb'))
    throw new Error('Choose a .glb file.');
  const json = parseGlb(new Uint8Array(await file.arrayBuffer()));
  return {
    blob: new Blob([JSON.stringify(json, null, 2)], {
      type: 'model/gltf+json'
    }),
    filename: `${name}.gltf`
  };
}
