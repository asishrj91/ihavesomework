// Modified for ihavesomework, 2026-11-04: standalone UI and bounded local ZIP reads. GPL-3.0.

/*
 * EPUB → AZW3 / MOBI converter (https://github.com/Ken-B/epub-to-kindle).
 * Licensed under the GNU General Public License v3; see LICENSE in the repository:
 * https://github.com/Ken-B/epub-to-kindle/blob/main/LICENSE
 *
 * Parts of this file are ported (translated from Python) from calibre,
 * © Kovid Goyal and contributors, GNU GPL v3 (https://github.com/kovidgoyal/calibre):
 *   - src/calibre/ebooks/mobi/writer8/index.py: TAGX/INDX records, skeleton, chunk and
 *     NCX indices (buildTagx, buildIndxRecords, buildSkeletonIndex, buildChunkIndex,
 *     buildNcxIndex)
 *   - src/calibre/ebooks/mobi/utils.py: encint, CNCX records, create_text_record
 *     (encint, buildCncxRecords, buildTextRecords)
 *   - src/calibre/ebooks/mobi/writer8/main.py and skeleton.py: CSS and SVG flows,
 *     resource links, kindle:pos internal links (makeCssFlows, extractContent,
 *     resolveInternalLinks)
 *   - src/calibre/ebooks/mobi/writer2/main.py and serializer.py: MOBI 6 header,
 *     filepos links, recindex images (buildRecord0, convertToAzw3)
 *   - src/calibre/ebooks/mobi/mobiml.py (MobiMLizer): CSS flattened into MOBI 6 markup
 *     (mobiComputed, mobiMarkup, mobiMeasure)
 *   - src/calibre/ebooks/oeb/transforms/flatcss.py (CSSFlattener): the idea of the KF8 Kindle
 *     profile, the cascade baked into one generated class per element (kpNormalise; written
 *     anew, not a line-by-line port)
 * The Kindle profile's element defaults (KP_DEFAULTS) are taken from calibre's
 * resources/templates/html.css, itself Mozilla's html.css (© Netscape Communications
 * Corporation and contributors; MPL 1.1 / GPL 2.0 / LGPL 2.1, used here under the GPL).
 * kf8-rs (https://github.com/codetheweb/kf8-rs, © its authors; no licence declared in
 * the repository) was used as a format reference for the KF8 serialisation.
 */
'use strict';

const APP_VERSION = 'v1.0.17';


// ─── Binary helpers ───────────────────────────────────────────────────────────

const enc = new TextEncoder();

function concat(...arrays) {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}
function u32(v) { const b=new Uint8Array(4); new DataView(b.buffer).setUint32(0,v>>>0,false); return b; }
function u16(v) { const b=new Uint8Array(2); new DataView(b.buffer).setUint16(0,v&0xffff,false); return b; }
function fill(byte, n) { return new Uint8Array(n).fill(byte); }

/** Pad byte array to 4-byte alignment */
function align4(bytes) {
  const rem = bytes.length % 4;
  return rem === 0 ? bytes : concat(bytes, fill(0, 4 - rem));
}

/**
 * MOBI variable-width integer encoding (Calibre convention).
 * High bit is set on the LAST byte only (terminator), unlike MIDI VLQ.
 * encint(0)→[0x80], encint(15)→[0x8f], encint(128)→[0x01,0x80]
 * Reference: calibre/ebooks/mobi/utils.py encint(value, forward=True)
 */
function encint(v) {
  v = v >>> 0;
  const bytes = [];
  while (v > 0) { bytes.push(v & 0x7f); v >>>= 7; }
  if (bytes.length === 0) bytes.push(0);
  bytes[0] |= 0x80; // Calibre: set high bit on bytes[0] BEFORE reversing
  bytes.reverse();  // → high bit ends up on the LAST byte
  return new Uint8Array(bytes);
}

// ─── PalmDoc LZ77 compression ─────────────────────────────────────────────────

/**
 * PalmDoc LZ77 compression.
 *
 * Output byte ranges (PalmDoc spec):
 *   0x00        literal null
 *   0x01-0x08   literal run: next N bytes are copied verbatim
 *   0x09-0x7F   literal single byte
 *   0x80-0xBF   2-byte back-reference (distance + length)
 *   0xC0-0xFF   space + (byte & 0x7F)
 *
 * Bytes ≥ 0x80 CANNOT appear as literals in the output stream — they are always
 * interpreted as back-references or space+char. UTF-8 multi-byte sequences
 * (continuation bytes 0x80-0xBF, lead bytes 0xC0-0xFF) must be wrapped in
 * a literal run (0x01-0x08 prefix) to pass through unchanged.
 * Bytes 0x01-0x08 likewise need a literal run to avoid being read as run-length
 * prefixes themselves.
 */
function palmDocCompress(data) {
  const n = data.length;
  const out = [];

  // Hash table for fast back-reference lookup (replaces O(n²) linear search).
  // Maps 3-byte sequence hash → most recent position, with chain to previous.
  // Each lookup checks up to CHAIN candidates instead of all 2047 positions.
  // Speedup: ~18× for typical book text (99ms → 5ms for a 2.5MB book).
  const HASH_BITS = 15;  // 32768 buckets
  const HASH_MASK = (1 << HASH_BITS) - 1;
  const CHAIN = 8;       // max candidates per hash bucket
  const heads = new Int32Array(1 << HASH_BITS).fill(-1);
  const nexts = new Int32Array(n).fill(-1);

  function hash3(p) {
    return (((data[p] * 2654435761) ^ (data[p+1] * 40503) ^ data[p+2]) >>> 0) & HASH_MASK;
  }

  let i = 0;
  while (i < n) {
    let bestLen = 0, bestDist = 0;
    const maxLen = Math.min(n - i, 10);

    if (maxLen >= 3) {
      const h = hash3(i);
      let pos = heads[h];
      let checks = 0;
      while (pos !== -1 && i - pos <= 2047 && checks < CHAIN) {
        const dist = i - pos;
        let l = 0;
        while (l < maxLen && data[pos + l] === data[i + l]) l++;
        if (l > bestLen) { bestLen = l; bestDist = dist; }
        if (bestLen === 10) break;  // max match length
        pos = nexts[pos];
        checks++;
      }
      nexts[i] = heads[h];
      heads[h] = i;
    }

    if (bestLen >= 3) {
      const code = ((bestDist << 3) | (bestLen - 3)) & 0x3fff;
      out.push(0x80 | (code >> 8), code & 0xff);
      // Update hash for positions we're jumping over
      for (let j = 1; j < bestLen; j++) {
        if (i + j + 2 < n) { const h2 = hash3(i+j); nexts[i+j] = heads[h2]; heads[h2] = i+j; }
      }
      i += bestLen;
    } else {
      const b = data[i];
      // Space optimisation: only safe when next byte is ASCII printable (0x40-0x7F)
      if (b === 0x20 && i+1 < n && data[i+1] >= 0x40 && data[i+1] < 0x80) {
        out.push(data[i+1] | 0x80); i += 2;
      } else if (b >= 0x80 || (b >= 0x01 && b <= 0x08)) {
        // Escape unsafe bytes in a literal run
        let end = i + 1;
        while (end < n && end - i < 8) {
          const nb = data[end];
          if (nb >= 0x80 || (nb >= 0x01 && nb <= 0x08)) end++;
          else break;
        }
        out.push(end - i);
        for (let k = i; k < end; k++) out.push(data[k]);
        i = end;
      } else {
        out.push(b); i++;
      }
    }
  }
  return new Uint8Array(out);
}

// ─── EXTH builder ─────────────────────────────────────────────────────────────

function buildExth(records) {
  const parts = records.map(({tag, value}) => {
    const data = value instanceof Uint8Array ? value : enc.encode(String(value));
    return concat(u32(tag), u32(8 + data.length), data);
  });
  const raw = concat(...parts);
  const pad = 4 - (raw.length % 4); // always 1-4 bytes
  return concat(enc.encode('EXTH'), u32(12 + raw.length), u32(records.length), raw, fill(0, pad));
}

// ─── FDST table ───────────────────────────────────────────────────────────────

function buildFdst(flows) {
  return concat(enc.encode('FDST'), u32(12), u32(flows.length),
    concat(...flows.map(f => concat(u32(f.start), u32(f.end)))));
}

// ─── Fixed records ────────────────────────────────────────────────────────────

const FLIS_RECORD = new Uint8Array([
  0x46,0x4c,0x49,0x53,0x00,0x00,0x00,0x08,0x00,0x41,0x00,0x00,0x00,0x00,0x00,0x00,
  0xff,0xff,0xff,0xff,0x00,0x01,0x00,0x03,0x00,0x00,0x00,0x03,0x00,0x00,0x00,0x01,
  0xff,0xff,0xff,0xff
]);

function buildFcis(textLen) {
  return concat(enc.encode('FCIS'),u32(0x14),u32(0x10),u32(0x02),u32(0x00),
    u32(textLen),u32(0x00),u32(0x28),u32(0x00),u32(0x28),u32(0x08),
    new Uint8Array([0x00,0x01,0x00,0x01,0x00,0x00,0x00,0x00]));
}

const EOF_RECORD = new Uint8Array([0xe9,0x8e,0x0d,0x0a]);

// ─── Text records ─────────────────────────────────────────────────────────────

const TEXT_RECORD_SIZE = 4096;

/**
 * Split text into records of EXACTLY 4096 bytes (last one shorter).
 * Reference: calibre/ebooks/mobi/utils.py create_text_record + writer8/main.py.
 * Readers (libmobi) decompress each record into a text_record_size buffer, so a
 * record must never hold more. If the boundary falls inside a UTF-8 sequence,
 * the missing bytes ("overlap") are appended AFTER the (compressed) data as the
 * multibyte trailing entry (extra_data_flags bit 0): overlap bytes + 1 byte
 * holding len(overlap). The overlap bytes also start the next record (duplicated).
 * With no overlap the trailing entry is a single 0x00 byte.
 * text: a string or its UTF-8 bytes.
 */
function buildTextRecords(text, compress) {
  const bytes = typeof text === 'string' ? enc.encode(text) : text;
  const records = [];
  for (let pos = 0; pos < bytes.length; pos += TEXT_RECORD_SIZE) {
    const end = Math.min(pos + TEXT_RECORD_SIZE, bytes.length);
    let ovEnd = end;  // continuation bytes completing the last (split) character
    while (ovEnd < bytes.length && ovEnd - end < 3 && (bytes[ovEnd] & 0xc0) === 0x80) ovEnd++;
    const chunk = bytes.subarray(pos, end);
    const overlap = bytes.subarray(end, ovEnd);
    records.push(concat(compress ? palmDocCompress(chunk) : chunk, overlap,
                        new Uint8Array([overlap.length])));
  }
  if (!records.length) records.push(new Uint8Array([0]));
  return records;
}

// ─── KF8 Index (INDX) records ─────────────────────────────────────────────────
//
// Reference: Calibre src/calibre/ebooks/mobi/writer8/index.py
//            kf8-rs src/serialization/index/
//
// Structure: 1 header INDX record + N data INDX records + optional CNCX records
//
// mask_to_bit_shifts: maps a bitmask to the bit shift for encoding entry count
const M2S = {1:0,2:1,3:0,4:2,8:3,12:2,16:4,32:5,48:4,64:6,128:7,192:6};

/**
 * Build TAGX section.
 * tagTypes: [{num, vpe, mask}]  (number, values_per_entry, bitmask)
 */
function buildTagx(tagTypes) {
  const body = [];
  for (const t of tagTypes) body.push(t.num, t.vpe, t.mask, 0);
  body.push(0, 0, 0, 1); // END tag: end_flag=1
  return concat(enc.encode('TAGX'), u32(12 + body.length), u32(1), new Uint8Array(body));
}

/**
 * Serialize one index entry.
 * key: string (the entry key, e.g. "SKEL0000000000")
 * tags: {[tagNum]: Uint32Array | number[]}
 * tagTypes: [{num, vpe, mask}]
 */
function serializeEntry(key, tags, tagTypes) {
  const keyB = enc.encode(key);
  let ctrl = 0;
  for (const t of tagTypes) {
    const vals = tags[t.num] || [];
    ctrl |= t.mask & ((vals.length / t.vpe) << M2S[t.mask]);
  }
  const valParts = [];
  for (const t of tagTypes) {
    for (const v of (tags[t.num] || [])) valParts.push(encint(v));
  }
  return concat(new Uint8Array([keyB.length]), keyB, new Uint8Array([ctrl]), ...valParts);
}

/**
 * Build all INDX records for one index.
 * entries: [{key, tags}]
 * tagTypes: [{num, vpe, mask}]
 * cncxRecord: Uint8Array | Uint8Array[] | null  (CNCX record(s), appended after the data records)
 */
function buildIndxRecords(entries, tagTypes, cncxRecord) {
  const cncx = !cncxRecord ? [] : Array.isArray(cncxRecord) ? cncxRecord : [cncxRecord];
  const HDR = 192;
  const LIMIT = 0x10000 - HDR - 1048;

  // Pack entries into data record blocks
  const blocks = [[]], idxts = [[]], counts = [0], lastKeys = [new Uint8Array(0)];
  for (const e of entries) {
    const eb = serializeEntry(e.key, e.tags, tagTypes);
    const bi = blocks.length - 1;
    const used = blocks[bi].reduce((s,b)=>s+b.length,0) + idxts[bi].length * 2;
    if (used + eb.length + 2 > LIMIT && blocks[bi].length > 0) {
      blocks.push([]); idxts.push([]); counts.push(0); lastKeys.push(new Uint8Array(0));
    }
    const ci = blocks.length - 1;
    idxts[ci].push(HDR + blocks[ci].reduce((s,b)=>s+b.length,0));
    blocks[ci].push(eb);
    counts[ci]++;
    lastKeys[ci] = enc.encode(e.key);
  }

  // Build data records
  const dataRecs = [];
  for (let i = 0; i < blocks.length; i++) {
    const body = align4(concat(...blocks[i]));
    const idxtData = new Uint8Array(idxts[i].length * 2);
    const idv = new DataView(idxtData.buffer);
    idxts[i].forEach((off, j) => idv.setUint16(j*2, off, false));
    const idxtBlock = align4(concat(enc.encode('IDXT'), idxtData));
    const idxtOff = HDR + body.length;
    const h = new Uint8Array(HDR);
    const hv = new DataView(h.buffer);
    h[0]=0x49;h[1]=0x4e;h[2]=0x44;h[3]=0x58;  // INDX
    hv.setUint32(4, HDR, false);
    hv.setUint32(12, 1, false);   // type=1 (data record)
    hv.setUint32(20, idxtOff, false);
    hv.setUint32(24, counts[i], false);
    for (let k=28;k<36;k++) h[k]=0xff;
    dataRecs.push(concat(h, body, idxtBlock));
  }

  // Build header record
  const tagx = align4(buildTagx(tagTypes));

  // Geometry: last key of each data record + count
  const geomParts = blocks.map((_, i) => concat(
    new Uint8Array([lastKeys[i].length]), lastKeys[i], u16(counts[i])
  ));
  const geom = align4(concat(...geomParts));

  // Header IDXT: offsets to geometry entries
  let gPos = HDR + tagx.length;
  let gOff = 0;
  const hIdxts = [];
  for (let i = 0; i < blocks.length; i++) {
    hIdxts.push(gPos + gOff);
    gOff += 1 + lastKeys[i].length + 2;
  }
  const hIdxtData = new Uint8Array(hIdxts.length * 2);
  const hidv = new DataView(hIdxtData.buffer);
  hIdxts.forEach((off, i) => hidv.setUint16(i*2, off, false));
  const hIdxt = align4(concat(enc.encode('IDXT'), hIdxtData));
  const idxtOffHdr = HDR + tagx.length + geom.length;

  const hh = new Uint8Array(HDR);
  const hv2 = new DataView(hh.buffer);
  hh[0]=0x49;hh[1]=0x4e;hh[2]=0x44;hh[3]=0x58; // INDX
  hv2.setUint32(4, HDR, false);
  hv2.setUint32(16, 2, false);  // type=2 (header record)
  hv2.setUint32(20, idxtOffHdr, false);
  hv2.setUint32(24, dataRecs.length, false);
  hv2.setUint32(28, 65001, false);
  hv2.setUint32(32, 0xffffffff, false);
  hv2.setUint32(36, entries.length, false);
  hv2.setUint32(52, cncx.length, false);  // number of CNCX records
  hv2.setUint32(180, HDR, false); // tagx_offset = 192

  const headerRec = concat(hh, tagx, geom, hIdxt);
  return [headerRec, ...dataRecs, ...cncx];
}

// ─── Skeleton index ───────────────────────────────────────────────────────────
// Tag defs from Calibre SkelIndex: chunk_count(1,1,3), geometry(6,2,12)

const SKEL_TAGS = [{num:1,vpe:1,mask:3}, {num:6,vpe:2,mask:12}];

/**
 * parts: [{skelHeadByteLen, skelTailByteLen, contentByteLen, flowStart}]
 * where flowStart is the byte offset of this chapter's flow in the full text
 */
function buildSkeletonIndex(parts) {
  const entries = parts.map((p, i) => {
    const skelLen = p.skelHeadByteLen + p.skelTailByteLen;
    return {
      key: `SKEL${String(i).padStart(10, '0')}`,
      tags: {
        1: [p.chunkCount, p.chunkCount],  // chunk_count repeated twice (Calibre convention)
        6: [p.flowStart, skelLen, p.flowStart, skelLen], // geometry repeated twice
      }
    };
  });
  return buildIndxRecords(entries, SKEL_TAGS, null);
}

// ─── Chunk index ──────────────────────────────────────────────────────────────
// Tag defs from Calibre ChunkIndex: cncx_offset(2,1,1), file_number(3,1,2),
//   sequence_number(4,1,4), geometry(6,2,8)

const CHUNK_TAGS = [{num:2,vpe:1,mask:1},{num:3,vpe:1,mask:2},{num:4,vpe:1,mask:4},{num:6,vpe:2,mask:8}];

/**
 * parts: [{skelHeadByteLen, skelTailByteLen, contentByteLen, flowStart, chapterIndex, firstAid,
 *          skelInsert (byte offset in the skeleton where the chunk goes; default skelHeadByteLen - 1)}]
 */
function buildChunkIndex(parts) {
  // CNCX selector strings, one per chunk, format per Calibre: "P-//*[@aid='N']".
  // Calibre reads cncx[cncx_offset] → aidtext, then idtext[12:-2] → the aid (used only in
  // its fallback insert-position calculation). Written in chunk order, not de-duplicated.
  const selectors = parts.map(p => `P-//*[@aid='${p.firstAid}']`);
  const { records: cncxRecord, offsets } = buildCncxRecords(selectors, false);

  const entries = parts.map((p, i) => {
    // insertPos must be GLOBAL (absolute byte offset in full text) so each
    // chapter gets a unique key. Calibre converts to local via: insertpos - skelpos.
    const globalInsertPos = p.flowStart + (p.skelInsert ?? p.skelHeadByteLen - 1);
    const contentStart = p.flowStart + p.skelHeadByteLen + p.skelTailByteLen;
    return {
      key: String(globalInsertPos).padStart(10, '0'),
      tags: {
        2: [offsets[i]],     // cncx_offset → points to selector string
        3: [p.chapterIndex], // file_number (0-indexed chapter)
        4: [i],              // sequence_number: global chunk number (Calibre), the
                             // FFFF in kindle:pos:fid:FFFF links (one chunk per chapter)
        6: [contentStart, p.contentByteLen],
      }
    };
  });
  return buildIndxRecords(entries, CHUNK_TAGS, cncxRecord);
}

// ─── NCX index (Table of Contents) ───────────────────────────────────────────
//
// Reference: Calibre writer8/main.py create_indices + writer8/index.py NCXIndex.
// Tag defs (name, number, values per entry, mask), in the order values are written:
//   offset(1,1,1), length(2,1,2), label(3,1,4), depth(4,1,8),
//   parent(21,1,16), first_child(22,1,32), last_child(23,1,64), pos_fid(6,2,128)
//
// Each entry:
//   key     = upper-case hex of its index, at least 2 digits ('00', '0A', '1F4')
//   offset  = byte offset of the target in the text (KF8: flow 0 as the reader rebuilds
//             it, chunk inserted = chunk insert position + offset in chunk; MOBI 6: the
//             flat document)
//   length  = up to the next entry at the same or a shallower depth (else the text end)
//   label   = CNCX offset of the title string
//   depth   = 0 for top-level entries
//   parent / first_child / last_child = entry indices, ONLY when they exist (writing
//             0xffffffff for "none" makes Calibre's reader do entries[0xffffffff])
//   pos_fid = [chunk sequence number, byte offset in chunk] (KF8 only), the fid:off
//             pair of kindle:pos links
// Entries are ordered by (depth, play order): all top-level entries first, then all
// depth-1 entries, … (the Kindle requires this; a parent's children are contiguous).
// MOBI 6 (Calibre writer2) uses the same table without pos_fid.

const NCX_TAGS = [
  {num:1,  vpe:1, mask:1},    // offset
  {num:2,  vpe:1, mask:2},    // length
  {num:3,  vpe:1, mask:4},    // label (CNCX offset)
  {num:4,  vpe:1, mask:8},    // depth
  {num:21, vpe:1, mask:16},   // parent
  {num:22, vpe:1, mask:32},   // first_child
  {num:23, vpe:1, mask:64},   // last_child
  {num:6,  vpe:2, mask:128},  // pos_fid [chunk sequence number, offset in chunk]
];
const NCX_TAGS_MOBI6 = NCX_TAGS.filter(t => t.num !== 6);

/**
 * CNCX records for index labels (Calibre mobi/utils.py CNCX): each string is
 * <encint(byte length)><UTF-8>, truncated to 500 characters, identical strings stored
 * once (unless dedup is false); a record holds at most 0x10000 - 1024 bytes and a
 * string's offset is record number * 0x10000 + offset in that record.
 * @returns {{records: Uint8Array[], offsetOf: Map<string, number>, offsets: number[]}}
 *          offsets[i]: offset of strings[i]
 */
function buildCncxRecords(strings, dedup = true) {
  const records = [], offsetOf = new Map(), offsets = [];
  const LIMIT = 0x10000 - 1024;
  let buf = [], used = 0;
  for (const s of strings) {
    if (dedup && offsetOf.has(s)) { offsets.push(offsetOf.get(s)); continue; }
    const cps = [...s];
    const b = enc.encode(cps.length > 500 ? cps.slice(0, 500).join('') : s);
    const raw = concat(encint(b.length), b);
    if (used + raw.length > LIMIT && used) {
      records.push(align4(concat(...buf))); buf = []; used = 0;
    }
    const off = records.length * 0x10000 + used;
    if (!offsetOf.has(s)) offsetOf.set(s, off);
    offsets.push(off);
    buf.push(raw); used += raw.length;
  }
  if (used) records.push(align4(concat(...buf)));
  return {records, offsetOf, offsets};
}

/**
 * Build the NCX index (Kindle Table of Contents).
 * @param {Array} toc - [{label, depth, parent, children, offset, posFid}] in TOC
 *                      (document) order; parent/children are indices in this array
 * @param {number} textEnd - end of the text the offsets point into (last length)
 * @param {boolean} mobi6 - MOBI 6 tag table (no pos_fid)
 */
function buildNcxIndex(toc, textEnd, mobi6) {
  if (!toc?.length) return null;
  // (depth, play order); stable sort keeps the play order within a depth
  const order = toc.map((_, i) => i).sort((a, b) => toc[a].depth - toc[b].depth);
  const indexOf = new Array(toc.length);
  order.forEach((ti, i) => { indexOf[ti] = i; });

  // length: up to the nearest later offset among entries at the same or a shallower depth.
  // One sweep by decreasing offset: the stack holds the candidates (entries with a larger
  // offset) not dominated by a nearer, no deeper one, so from the top down their depths
  // decrease and their offsets increase; an entry takes the topmost one no deeper than it.
  // Entries with equal offsets are looked up before any of them is pushed (strictly later).
  const nextStart = new Array(toc.length).fill(textEnd);
  const byOffset = toc.map((_, i) => i).sort((a, b) => toc[b].offset - toc[a].offset);
  const stack = [];  // [{offset, depth}], top = last
  for (let g = 0; g < byOffset.length; ) {
    let h = g;
    while (h < byOffset.length && toc[byOffset[h]].offset === toc[byOffset[g]].offset) h++;
    for (let k = g; k < h; k++) {
      const i = byOffset[k];
      for (let s = stack.length - 1; s >= 0; s--)
        if (stack[s].depth <= toc[i].depth) { nextStart[i] = stack[s].offset; break; }
    }
    for (let k = g; k < h; k++) {
      const e = toc[byOffset[k]];
      while (stack.length && stack[stack.length - 1].depth >= e.depth) stack.pop();
      stack.push({offset: e.offset, depth: e.depth});
    }
    g = h;
  }

  const {records: cncxRecords, offsetOf} = buildCncxRecords(toc.map(e => e.label));
  const hexLen = Math.max(2, (toc.length - 1).toString(16).length);
  const entries = order.map((ti, i) => {
    const e = toc[ti];
    const tags = {
      1: [e.offset],
      2: [Math.max(0, nextStart[ti] - e.offset)],
      3: [offsetOf.get(e.label)],
      4: [e.depth],
    };
    if (e.parent >= 0) tags[21] = [indexOf[e.parent]];
    if (e.children.length) {
      tags[22] = [indexOf[e.children[0]]];
      tags[23] = [indexOf[e.children[e.children.length - 1]]];
    }
    if (!mobi6) tags[6] = e.posFid;
    return {key: i.toString(16).toUpperCase().padStart(hexLen, '0'), tags};
  });
  return buildIndxRecords(entries, mobi6 ? NCX_TAGS_MOBI6 : NCX_TAGS, cncxRecords);
}

// ─── MOBI header (record 0) ───────────────────────────────────────────────────

function buildRecord0(o) {
  const titleB = enc.encode(o.fullTitle);
  const exthB = buildExth(o.exthRecords);
  const HDR = 280;
  const titleOff = HDR + exthB.length;
  const h = new Uint8Array(HDR);
  const dv = new DataView(h.buffer);
  let p = 0;
  dv.setUint16(p, o.compress?2:1, false); p+=2;
  p+=2;
  dv.setUint32(p, o.textLen>>>0, false); p+=4;
  dv.setUint16(p, o.numTextRecs, false); p+=2;
  dv.setUint16(p, TEXT_RECORD_SIZE, false); p+=2;
  p+=4; // encryption=0, unused
  h[p]=0x4d;h[p+1]=0x4f;h[p+2]=0x42;h[p+3]=0x49; p+=4; // MOBI
  dv.setUint32(p,264,false); p+=4;
  dv.setUint32(p,2,false); p+=4;   // book_type=Book
  dv.setUint32(p,65001,false); p+=4; // UTF-8
  dv.setUint32(p,o.uid>>>0,false); p+=4;
  const fileVer = o.mobi6 ? 6 : 8;
  dv.setUint32(p,fileVer,false); p+=4; // file_version: 8=KF8(AZW3), 6=MOBI
  dv.setUint32(p,0xffffffff,false); p+=4; // meta_orth
  dv.setUint32(p,0xffffffff,false); p+=4; // meta_infl
  for(let i=0;i<8;i++){dv.setUint32(p,0xffffffff,false);p+=4;} // extra_indices
  dv.setUint32(p,o.firstNonText,false); p+=4;
  dv.setUint32(p,titleOff,false); p+=4;
  dv.setUint32(p,titleB.length,false); p+=4;
  dv.setUint32(p,o.langCode,false); p+=4;
  p+=8; // in/out lang
  dv.setUint32(p,fileVer,false); p+=4; // min_version = same as file_version
  dv.setUint32(p,o.firstResource,false); p+=4;
  p+=16; // huff fields = 0
  dv.setUint32(p,0x50,false); p+=4; // exth_flags=has_exth
  p+=32; // unknown[32]=0
  dv.setUint32(p,0xffffffff,false); p+=4; // unknown_index
  dv.setUint32(p,0xffffffff,false); p+=4; // drm_offset
  p+=12; // drm fields
  p+=8;  // unknown2
  if (o.mobi6) {
    // 0xC0: MOBI v6 has no FDST; Calibre (writer2/main.py) writes two u16 fields
    // here, first and last content record (text..images), then 0x00000001.
    dv.setUint16(p,1,false); dv.setUint16(p+2,o.lastContentRec,false); p+=4;
    dv.setUint32(p,1,false); p+=4;
  } else {
    dv.setUint32(p,o.fdstRec,false); p+=4;   // 0xC0: FDST record index
    dv.setUint32(p,o.fdstCount,false); p+=4; // 0xC4: number of FDST sections (flows)
  }
  dv.setUint32(p,o.fcisRec,false); p+=4;
  dv.setUint32(p,1,false); p+=4; // fcis_count
  dv.setUint32(p,o.flisRec,false); p+=4;
  dv.setUint32(p,1,false); p+=4; // flis_count
  p+=8; // unknown3
  dv.setUint32(p,0xffffffff,false); p+=4; // srcs_record
  p+=4;  // srcs_count
  for(let i=0;i<8;i++) h[p++]=0xff; // unknown4[8]=0xff
  dv.setUint32(p,1,false); p+=4; // extra_data_flags=0b1
  dv.setUint32(p,o.ncxIdx,false); p+=4;
  dv.setUint32(p,o.chunkIdx,false); p+=4;
  dv.setUint32(p,o.skelIdx,false); p+=4;
  dv.setUint32(p,0xffffffff,false); p+=4; // datp
  dv.setUint32(p,0xffffffff,false); p+=4; // guide
  h[p]=0xff;h[p+1]=0xff;h[p+2]=0xff;h[p+3]=0xff; p+=4;
  p+=4;
  h[p]=0xff;h[p+1]=0xff;h[p+2]=0xff;h[p+3]=0xff; p+=4;
  p+=4;
  return concat(h, exthB, titleB, fill(0, 8192));
}

// ─── PalmDoc/PDB container ───────────────────────────────────────────────────

function buildPalmDoc(title, records) {
  const now = Math.floor(Date.now() / 1000);
  const nRec = records.length;
  const hdrSize = 78 + 8*nRec + 2;
  const h = new Uint8Array(hdrSize);
  const dv = new DataView(h.buffer);
  const t = title.replace(/[^\x20-\x7e]/g,'?').replace(/ /g,'_').slice(0,31);
  for(let i=0;i<t.length;i++) h[i]=t.charCodeAt(i);
  dv.setUint32(36,now,false); dv.setUint32(40,now,false);
  h[60]=0x42;h[61]=0x4f;h[62]=0x4f;h[63]=0x4b; // BOOK
  h[64]=0x4d;h[65]=0x4f;h[66]=0x42;h[67]=0x49; // MOBI
  dv.setUint32(68,2*nRec-1,false);
  dv.setUint16(76,nRec,false);
  let off = hdrSize;
  for(let i=0;i<nRec;i++){
    dv.setUint32(78+i*8,off,false);
    h[78+i*8+4]=0;
    h[78+i*8+5]=(2*i>>16)&0xff;
    h[78+i*8+6]=(2*i>>8)&0xff;
    h[78+i*8+7]=(2*i)&0xff;
    off+=records[i].length;
  }
  return concat(h,...records);
}

// ─── Language encoding ────────────────────────────────────────────────────────

/** Object without prototype: lookups by book strings ('constructor', '__proto__') miss. */
const dict = o => Object.assign(Object.create(null), o);

const LANG = dict({'af':54,'ar':1,'bg':2,'ca':3,'zh':4,'cs':5,'da':6,'nl':19,
  'en':9,'et':37,'fi':11,'fr':12,'de':7,'el':8,'he':13,'hi':57,
  'hu':14,'id':33,'it':16,'ja':17,'ko':18,'lv':38,'lt':39,'ms':62,
  'no':20,'pl':21,'pt':22,'ro':24,'ru':25,'sr':26,'sk':27,'sl':36,
  'es':10,'sv':29,'th':30,'tr':31,'uk':34,'vi':42});

function langCode(tag) { return LANG[(tag||'en').toLowerCase().split('-')[0]] || 9; }

/** Base-32 number as used in kindle: URIs (digits 0-9A-V), zero-padded to minDigits.
 *  toBase32(1, 4) = "0001", toBase32(32, 4) = "0010". */
function toBase32(n, minDigits) {
  const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUV';
  let result = '';
  let num = n;
  do { result = digits[num % 32] + result; num = Math.floor(num / 32); } while (num > 0);
  return result.padStart(minDigits, '0');
}

/** Convert 1-based image index to Kindle embed reference (base-32, min 4 digits). */
function kindleEmbed(n) { return toBase32(n, 4); }

/** kindle:flow URI of KF8 flow n (flow 0 is the HTML, stylesheets are 1, 2, …). */
function kindleFlowCss(n) { return `kindle:flow:${toBase32(n, 4)}?mime=text/css`; }
function kindleFlowSvg(n) { return `kindle:flow:${toBase32(n, 4)}?mime=image/svg+xml`; }

// ─── Paths and strings ───────────────────────────────────────────────────────

function safeDecode(s) { try { return decodeURIComponent(s); } catch(e) { return s; } }

/** Normalised zip path: %-decoded, "./" and "../" folded ("a/./b/../c" → "a/c").
 *  Used as the key for spine documents, stylesheets and images, so relative URLs
 *  from any directory resolve to the same entry: normPath(dirOf(from) + href). */
function normPath(p) {
  const out = [];
  for (const seg of safeDecode(p).split('/')) {
    if (seg === '..') out.pop();
    else if (seg && seg !== '.') out.push(seg);
  }
  return out.join('/');
}
function dirOf(p) { const i = p.lastIndexOf('/'); return i >= 0 ? p.slice(0, i + 1) : ''; }
/** Normalised zip path of a relative URL used in a file in directory dir (a
 *  path-absolute URL, "/x/y", is relative to the container root). */
function joinPath(dir, url) {
  const p = normPath(url.startsWith('/') ? url : dir + url);
  return typeof _pathCanon === 'function' ? _pathCanon(p) : p;
}
/** Set by parseEpub while it runs: maps a normalised path to the name of the zip entry it
 *  denotes (exact match, else NFC/NFD-tolerant, else case-insensitive), so every table keyed
 *  by path (chapters, stylesheets, images, TOC, links) agrees on one spelling. */
let _pathCanon = null;

function escAttr(s) {
  return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
/** Escaped as element text (& and <). */
function escText(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
/** Value of a serialised attribute (innerHTML escapes &, ", < and > or a subset, and &nbsp;). */
function unescAttr(s) {
  return s.replace(/&(?:(amp|quot|apos|lt|gt|nbsp)|#(\d+)|#x([0-9a-f]+));/gi, (m, name, dec, hex) => {
    if (name) return {amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: '\u00a0'}[name.toLowerCase()];
    const cp = dec ? +dec : parseInt(hex, 16);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });
}

/** UTF-8 byte length of s[from:to] (same result as enc.encode(...).length, no allocation;
 *  a lone surrogate counts 3 bytes, as TextEncoder writes U+FFFD for it). */
function utf8Len(s, from = 0, to = s.length) {
  let n = 0;
  for (let i = from; i < to; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < to &&
             (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

// ─── Stylesheets → KF8 flows ─────────────────────────────────────────────────
//
// Reference: Calibre writer8/main.py extract_css_into_flows + replace_resource_links.
// Author mode (parseEpub opts.css 'author', or a chapter whose Kindle profile pass failed;
// by default flow 1 is the profile's generated sheet instead, see kpNormalise).
// Every distinct stylesheet (a linked .css file or an inline <style>) becomes its
// own FDST flow after the HTML (flow 1, 2, …), referenced from the skeleton <head>
// as <link href="kindle:flow:NNNN?mime=text/css"/>. Sheets are kept verbatim: the
// Kindle's browser engine resolves the cascade. Only resource URLs are rewritten:
//   url(images/x.png)         → url(kindle:embed:XXXX?mime=image/png)  (manifest image)
//   @import url(other.css)    → @import url(kindle:flow:NNNN?mime=text/css)  (unquoted:
//                               readers rewrite everything inside url(…) and add quotes)
//   @font-face {src:url(…)}   → dropped: fonts are not embedded (yet), so the src can't
//                               resolve; the font-family then falls back to the default.
// Only sheets actually referenced (by a chapter or an @import) are written; identical
// sheets share one flow. MOBI v6 has no flows: its CSS is flattened (mobiMarkup).

// Whitespace after the value only after a non-empty value: "\s*<empty>\s*" would make
// `url(` + a long run of spaces without ")" quadratic.
const CSS_URL = String.raw`url\(\s*(?:(?:"([^"]*)"|'([^']*)'|([^'")\s]+))\s*)?\)`;
const CSS_URL_RE = new RegExp(CSS_URL, 'gi');
// CDATA / HTML-comment wrappers around the text of a <style> (no-ops in CSS)
const CSS_WRAPPER_RE = /<!\[CDATA\[|\]\]>|<!--|-->/g;
const CSS_IMPORT_RE = new RegExp(String.raw`@import\s+(?:${CSS_URL}|"([^"]*)"|'([^']*)')([^;]*);`, 'gi');

/**
 * @param {Map<string,string>} cssFiles - normalised zip path → stylesheet text
 * @param {Map<string,{idx:number,mt:string}>} imageByPath - normalised zip path → image resource
 * @returns {{flows: string[], sheet(path): number|null, inline(css, baseDir): number|null,
 *            svg(path, bytes): number|null, reserve(): number}}
 *          flows[k] is KF8 flow k+1 (stylesheets and SVG images); sheet()/inline()/svg()
 *          return the flow number to link
 */
function makeCssFlows(cssFiles, imageByPath) {
  const flows = [];
  const byText = new Map();  // final sheet text → flow number (de-duplication)
  const byPath = new Map();  // zip path → flow number; null while processing (@import cycle)
  const strip = u => u.split(/[?#]/)[0];

  const rewrite = (css, baseDir) => css
    .replace(/@font-face\s*\{[^}]*\}/gi, rule => /url\(\s*(?!['"]?data:)/i.test(rule) ? '' : rule)
    .replace(CSS_IMPORT_RE, (m, a, b, c, d, e, media) => {
      const n = sheet(joinPath(baseDir, strip(a ?? b ?? c ?? d ?? e ?? '')));
      return n ? `@import url(${kindleFlowCss(n)})${media};` : m;
    })
    .replace(CSS_URL_RE, (m, a, b, c) => {
      const img = imageByPath.get(joinPath(baseDir, strip(a ?? b ?? c ?? '')));
      return img ? `url(kindle:embed:${kindleEmbed(img.idx + 1)}?mime=${img.mt})` : m;
    });

  const add = (css, baseDir) => {
    const text = rewrite(css, baseDir);
    if (!text.trim()) return null;
    let n = byText.get(text);
    if (n === undefined) { flows.push(text); n = flows.length; byText.set(text, n); }
    return n;
  };

  function sheet(path) {
    if (byPath.has(path)) return byPath.get(path);
    if (!cssFiles.has(path)) return null;
    byPath.set(path, null);
    const n = add(cssFiles.get(path), dirOf(path));
    byPath.set(path, n);
    return n;
  }

  // SVG images (Calibre writer8/main.py extract_svg_into_flows): KF8 has no SVG
  // resource records, so an <img> of an .svg file links a flow holding the SVG
  // markup, kindle:flow:NNNN?mime=image/svg+xml. The file is kept as is (Calibre
  // re-serialises the <svg> element; an XML declaration / DOCTYPE is valid in an
  // SVG file and keeps it byte-identical), except that <image> hrefs become
  // kindle:embed. TODO: inline <svg> in XHTML stays inline (Calibre moves it into
  // a flow too).
  const svgByPath = new Map();
  function svg(path, bytes) {
    if (svgByPath.has(path)) return svgByPath.get(path);
    const text = decodeText(bytes);
    let n = null;
    if (/<(?:[\w-]+:)?svg\b/.test(text)) {
      const markup = text.replace(/(<(?:[\w-]+:)?image\b[^>]*?\s(?:[\w-]+:)?href\s*=\s*)(["'])([^"']*)\2/g,
        (m, pre, q, url) => {
          const img = imageByPath.get(joinPath(dirOf(path), strip(url.trim())));
          return img ? `${pre}${q}kindle:embed:${kindleEmbed(img.idx + 1)}?mime=${img.mt}${q}` : m;
        });
      n = byText.get(markup);
      if (n === undefined) { flows.push(markup); n = flows.length; byText.set(markup, n); }
    }
    svgByPath.set(path, n);
    return n;
  }

  // A flow whose text is set later (the Kindle profile's generated sheet, filled in once
  // every chapter is parsed)
  const reserve = () => { flows.push(''); return flows.length; };

  return { flows, sheet, inline: add, svg, reserve };
}

/** Stand-in for makeCssFlows when only MOBI v6 is written (it has no flows): no sheet is
 *  linked, and an SVG image gets a dummy flow reference, which toMobi6 replaces by the
 *  image's alt text (old readers cannot show SVG). */
const NO_CSS_FLOWS = Object.freeze({flows: [], sheet: () => null, inline: () => null, svg: () => 1});

// ─── Text decoding ───────────────────────────────────────────────────────────
//
// Text files are read as bytes and decoded by their declared charset (JSZip's
// async('string') always assumes UTF-8). Order (as browsers and Calibre's
// xml_to_unicode): BOM (UTF-8, UTF-16LE/BE), else the XML declaration's encoding,
// else @charset (CSS), else <meta charset> / http-equiv content charset in the
// first 1024 bytes, else UTF-8. A label TextDecoder does not know means UTF-8.
// Undeclared or mis-declared Latin-1: when the UTF-8 result contains U+FFFD that
// the bytes do not (no EF BF BD sequence), the bytes are valid windows-1252 (none of
// its five undefined bytes) and they are not UTF-8 with a few stray bytes (there is no
// valid multibyte UTF-8 sequence, or the invalid ones outnumber the valid ones more than
// twice), windows-1252 is used instead. Otherwise the UTF-8 result stands, U+FFFD for
// each invalid sequence. No other guessing (no statistical charset detection).

function sniffCharset(b) {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return 'utf-8';
  if (b[0] === 0xff && b[1] === 0xfe) return 'utf-16le';
  if (b[0] === 0xfe && b[1] === 0xff) return 'utf-16be';
  if (b[0] === 0x3c && b[1] === 0 && b[2] === 0x3f && b[3] === 0) return 'utf-16le';  // "<?" no BOM
  if (b[0] === 0 && b[1] === 0x3c && b[2] === 0 && b[3] === 0x3f) return 'utf-16be';
  let head = '';  // first 1024 bytes as Latin-1 (ASCII-compatible charsets only from here on)
  for (let i = 0, n = Math.min(b.length, 1024); i < n; i++) head += String.fromCharCode(b[i]);
  const m = /^\s*<\?xml\b[^>]*?\bencoding\s*=\s*["']([^"']+)["']/.exec(head) ||
            /^@charset\s+"([^"]+)"\s*;/.exec(head) ||
            /<meta\b[^>]*?\bcharset\s*=\s*["']?\s*([A-Za-z0-9._:-]+)/i.exec(head);
  const label = m ? m[1].trim().toLowerCase() : 'utf-8';
  return /^(?:utf-?16|ucs-?2|unicode)/.test(label) ? 'utf-8' : label;  // readable as ASCII: not UTF-16
}

function decodeText(bytes) {
  let td;
  try { td = new TextDecoder(sniffCharset(bytes)); } catch(e) { td = new TextDecoder('utf-8'); }
  const text = td.decode(bytes);
  if (td.encoding !== 'utf-8' || !text.includes('�')) return text;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (c === 0x81 || c === 0x8d || c === 0x8f || c === 0x90 || c === 0x9d) return text;
    if (c === 0xef && bytes[i + 1] === 0xbf && bytes[i + 2] === 0xbd) return text;  // real U+FFFD
  }
  // Every U+FFFD is now an invalid sequence; every other non-ASCII character a valid one
  let invalid = 0, valid = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0xfffd) invalid++;
    else if (c >= 0x80 && (c < 0xdc00 || c > 0xdfff)) valid++;  // a surrogate pair counts once
  }
  if (valid && invalid <= 2 * valid) return text;
  return new TextDecoder('windows-1252').decode(bytes);
}

/** Decoded text of a JSZip entry (see decodeText). */
async function readText(file) { return decodeText(await file.async('uint8array')); }

// ZIP entry names without the UTF-8 flag (bit 11) are CP437 per the ZIP spec
// (APPNOTE 4.4.4); JSZip only calls this for those. Many tools write UTF-8
// without setting the flag, so valid UTF-8 wins; otherwise CP437, as Python's
// zipfile (and so Calibre) reads them. JSZip's default would give U+FFFD and the
// manifest href ("content_é.xhtml") would not be found.
const CP437_HIGH = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' +
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
function decodeZipName(bytes) {
  try { return new TextDecoder('utf-8', {fatal: true}).decode(new Uint8Array(bytes)); }
  catch(e) { return Array.from(bytes, c => c < 0x80 ? String.fromCharCode(c) : CP437_HIGH[c - 0x80]).join(''); }
}

// ─── EPUB Parser ─────────────────────────────────────────────────────────────

const RASTER_MT = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/bmp']);

/** How a spine item is converted: 'xhtml' (a chapter; also an .xhtml/.html file
 *  with a wrong non-image media-type), 'image' (raster: an image page), 'svg' (an
 *  SVG page) or 'other' (skipped: binary, json, dtbook, …). */
function spineKind(item) {
  const mt = item.mt.toLowerCase().split(';')[0].trim();
  if (mt === 'application/xhtml+xml' || mt === 'text/html') return 'xhtml';
  if (mt === 'image/svg+xml') return 'svg';
  if (RASTER_MT.has(mt)) return 'image';
  if (!mt.startsWith('image/') && /\.x?html?$/i.test(item.href.split(/[?#]/)[0])) return 'xhtml';
  return 'other';
}

/** RFC 4122 version 4 UUID (crypto.randomUUID needs iOS 15.4+ / a secure context). */
function uuid4() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try { return crypto.randomUUID(); } catch(e) {}
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

/** opts.mobi (default true): also prepare the MOBI v6 markup (chapter.mobiContent).
 *  opts.kf8 (default true): also prepare the KF8 stylesheet/SVG flows (stylesheets);
 *  without it the result is only good for convertToAzw3(…, 'mobi').
 *  opts.css (KF8): 'profile' (default; the Kindle profile, kpNormalise: one generated
 *  stylesheet) or 'author' (the author sheets verbatim as flows). */
async function parseEpub(buf, opts = {}) {
  try { return await parseEpubBook(buf, opts); } finally { _pathCanon = null; }
}
async function parseEpubBook(buf, opts) {
  const mobi = opts.mobi !== false;
  const kf8 = opts.kf8 !== false;
  const profile = kf8 && opts.css !== 'author';
  _aid = 1;  // aids are assigned while parsing (extractContent), per book from 1
  const zip = await loadBoundedEpub(buf);

  // Zip entries by normalised name (normPath, Unicode NFC): hrefs are matched
  // %-decoded, with ./ and ../ folded and regardless of NFC/NFD composition
  // (macOS zips names decomposed, OPFs are usually composed).
  const zipByName = new Map();
  for (const [name, entry] of Object.entries(zip.files)) {
    const key = normPath(name).normalize('NFC');
    if (!entry.dir && !zipByName.has(key)) zipByName.set(key, entry);
  }
  // Case-insensitive fallback (some books link "Styles/Style.CSS" to the entry
  // "styles/style.css"; readers on case-insensitive file systems cope): the first entry per
  // lower-cased name; an exact (NFC-normalised) match always wins. One console.warn per book.
  const zipByLower = new Map();
  for (const key of zipByName.keys()) {
    const lk = key.toLowerCase();
    if (!zipByLower.has(lk)) zipByLower.set(lk, key);
  }
  let caseWarned = false;
  const canonKey = p => {
    const key = p.normalize('NFC');
    if (zipByName.has(key)) return key;
    const hit = zipByLower.get(key.toLowerCase());
    if (hit === undefined) return p;
    if (!caseWarned) { caseWarned = true; console.warn('Case-insensitive resource lookup used:', p, '->', hit); }
    return hit;
  };
  _pathCanon = canonKey;
  const zipFile = p => zip.file(p) || zipByName.get(canonKey(normPath(p))) || null;

  // Find OPF: container.xml's rootfile; when that is missing, empty or names a file
  // that is not there, the zip's only *.opf (Calibre does the same). Errors are
  // specific messages, never a TypeError on null.
  const containerFile = zip.file('META-INF/container.xml');
  let opfPath = null;
  if (containerFile) {
    const cDoc = new DOMParser().parseFromString(await readText(containerFile), 'text/xml');
    opfPath = cDoc.querySelector('rootfile')?.getAttribute('full-path')?.trim() || null;
  }
  let opfFile = opfPath && zipFile(opfPath);
  if (!opfFile) {
    const opfs = [...zipByName.keys()].filter(n => /\.opf$/i.test(n));
    if (opfs.length === 1) { opfPath = opfs[0]; opfFile = zipByName.get(opfPath); }
    else if (!containerFile) throw new Error('Not an EPUB: META-INF/container.xml is missing');
    else if (!opfPath) throw new Error('Cannot find rootfile in container.xml');
    else throw new Error(`Package document (OPF) not found: ${opfPath}`);
  }
  const opfXml = await readText(opfFile);
  const opf = new DOMParser().parseFromString(opfXml, 'application/xhtml+xml');
  opfPath = canonKey(normPath(opfPath));
  const opfDir = dirOf(opfPath);
  // Manifest href → normalised zip path (a leading '/' is relative to the zip root)
  const resolve = h => joinPath(opfDir, h.split('#')[0]);

  // Metadata
  const dc = 'http://purl.org/dc/elements/1.1/';
  const g = n => opf.getElementsByTagNameNS(dc,n)[0]?.textContent?.trim()||'';
  const metadata = {
    title:    g('title') || 'Unknown Title',
    creator:  g('creator'),
    publisher:g('publisher'),
    language: g('language') || 'en',
    description: g('description'),
    date:     g('date') || new Date().toISOString().slice(0,10),
    identifier: g('identifier') || uuid4(),
  };

  // Manifest (ids, idrefs and fallbacks are XML IDs: surrounding whitespace is not
  // part of them). No prototype: ids such as "constructor" or "__proto__" are plain keys.
  const manifest = Object.create(null);
  for (const item of opf.querySelectorAll('manifest item'))
    manifest[(item.getAttribute('id') || '').trim()] = {
      href: (item.getAttribute('href') || '').trim(),
      mt: (item.getAttribute('media-type')||'').trim(),
      properties: item.getAttribute('properties')||'',
      fallback: (item.getAttribute('fallback') || '').trim(),
    };

  // Cover image id — EPUB2: <meta name="cover" content="item-id">;
  //                  EPUB3: manifest item with properties="cover-image"
  let coverId = null;
  for (const meta of opf.querySelectorAll('meta')) {
    if (meta.getAttribute('name') === 'cover') { coverId = meta.getAttribute('content')?.trim(); break; }
  }
  if (!coverId) {
    for (const [id, item] of Object.entries(manifest)) {
      if (item.properties.includes('cover-image')) { coverId = id; break; }
    }
  }

  // Spine. A spine item that is not XHTML is replaced by the first XHTML item of
  // its manifest fallback chain; without one it stays as is and becomes an image
  // page, an SVG page or is skipped (see the chapter loop).
  const spineItems = [];
  for (const ir of opf.querySelectorAll('spine itemref')) {
    const first = manifest[(ir.getAttribute('idref') || '').trim()];
    let item = first;
    for (const seen = new Set(); item && spineKind(item) !== 'xhtml'; ) {
      seen.add(item);
      item = manifest[item.fallback];
      if (seen.has(item)) item = null;  // circular chain
    }
    // tocHref: the NCX/nav entry names the spine item itself, not its fallback
    if (item || first) spineItems.push({...(item || first), tocHref: first.href});
  }
  // Link targets: a spine document, or the original item a fallback replaced (links name it)
  const spinePaths = new Set(spineItems.flatMap(it => [it.href, it.tocHref])
    .filter(Boolean).map(h => resolve(h)));

  // CSS. KF8: every stylesheet is read in full and written as its own flow
  // (makeCssFlows, below). MOBI v6 has no flows and no real CSS support: the CSS is
  // flattened into markup per chapter (mobiMarkup, which also removes hidden elements)
  // and `css` (inlined in the MOBI <head>) holds only the hiding rules the cascade could
  // not match (see the end).
  const cssFiles = new Map();  // normalised zip path → stylesheet text
  for (const item of Object.values(manifest)) {
    if (item.mt !== 'text/css') continue;
    const f = zipFile(resolve(item.href));
    if (f) try { cssFiles.set(resolve(item.href), await readText(f)); } catch(e) {}
  }
  // A chapter may <link> a sheet the manifest omits or lists with another
  // media-type (e.g. text/html); readers load it anyway, so every other *.css in
  // the zip is read too (only linked sheets become KF8 flows or MOBI cascade rules).
  for (const [name, entry] of zipByName) {
    if (!/\.css$/i.test(name) || cssFiles.has(name)) continue;
    try { cssFiles.set(name, await readText(entry)); } catch(e) {}
  }

  // Images — extract as raw bytes for binary PDB resource records.
  // KF8 stores images as binary PDB records referenced via kindle:embed:XXXX URIs
  // (where XXXX is 1-indexed base-32). This is ~33% smaller than base64 in HTML
  // and required for correct image display on old Kindles (MOBI v6).
  const imageResources = [];   // [{bytes, mt, href}] in order
  const imageIndex = Object.create(null);  // href/filename → index in imageResources
  let coverResourceIdx = -1;

  for (const item of Object.values(manifest)) {
    if (!item.mt.startsWith('image/')) continue;
    const f = zipFile(resolve(item.href));
    if (!f) continue;
    try {
      const bytes = await f.async('uint8array');
      const res = { bytes, mt: item.mt, href: item.href, path: resolve(item.href) };
      // Cover goes first (EXTH CoverOffset = 0). The resource order is decided
      // HERE, once: convertToAzw3 writes records in exactly this order, so the
      // kindle:embed:XXXX / recindex numbers assigned below stay correct.
      if (coverResourceIdx < 0 && coverId && manifest[coverId]?.href === item.href) {
        imageResources.unshift(res); coverResourceIdx = 0;
      } else imageResources.push(res);
    } catch(e) { console.warn('Could not load image:', item.href, e); }
  }
  // normalised zip path → {idx, mt}: CSS url() and (first choice) <img src> lookup
  const imageByPath = new Map();
  imageResources.forEach((r, idx) => {
    imageIndex[r.href] = idx;
    imageIndex[r.href.split('/').pop()] = idx;
    imageByPath.set(resolve(r.href), {idx, mt: r.mt});
  });
  // A foreign resource (e.g. image/vnd.xyz, or poster.abc) is shown through its
  // manifest fallback chain: references to it resolve to the first JPEG/PNG/GIF/
  // BMP/SVG item of the chain.
  const shownAs = it => RASTER_MT.has(it.mt) || it.mt === 'image/svg+xml';
  for (const item of Object.values(manifest)) {
    if (!item.fallback || shownAs(item) || spineKind(item) === 'xhtml') continue;
    let fb = manifest[item.fallback];
    for (const seen = new Set([item]); fb && !shownAs(fb); fb = manifest[fb.fallback]) {
      if (seen.has(fb)) { fb = null; break; }
      seen.add(fb);
    }
    const hit = fb && imageByPath.get(resolve(fb.href));
    if (!hit) continue;
    imageByPath.set(resolve(item.href), hit);
    imageIndex[item.href] = imageIndex[item.href.split('/').pop()] = hit.idx;
  }
  metadata.coverResourceIdx = coverResourceIdx;  // index of the cover in imageResources (-1: none)

  // Table of contents: the full tree (order, nesting, labels, href#fragment targets)
  // from the EPUB3 nav, or the NCX when it has more entries (some navs are truncated).
  // Resolved to chapters after the spine is read (resolveToc, below).
  const tocNodes = {nav: [], ncx: []};
  {
    const ncxId = (opf.querySelector('spine')?.getAttribute('toc') || '').trim();
    const tocItems = [
      ['ncx', manifest[ncxId]?.mt === 'application/x-dtbncx+xml' ? manifest[ncxId] :
        Object.values(manifest).find(it => it.mt === 'application/x-dtbncx+xml')],
      ['nav', Object.values(manifest).find(it => it.properties.split(/\s+/).includes('nav'))],
    ];
    for (const [kind, item] of tocItems) {
      if (!item) continue;
      const tocPath = resolve(item.href);
      const f = zipFile(tocPath);
      if (!f) continue;
      try {
        const src = await readText(f);
        let doc = new DOMParser().parseFromString(src, kind === 'ncx' ? 'application/xml' : 'application/xhtml+xml');
        if (doc.querySelector('parsererror')) doc = new DOMParser().parseFromString(src, 'text/html');
        tocNodes[kind] = kind === 'ncx' ? parseNcxToc(doc, tocPath) : parseNavToc(doc, tocPath);
      } catch(e) { console.warn('Could not read TOC:', item.href, e); }
    }
  }
  // (recursion depth: the parsers cap the tree at TOC_MAX_DEPTH levels)
  const countToc = nodes => nodes.reduce((n, t) => n + 1 + countToc(t.children), 0);
  const [tocTree, tocAlt] = countToc(tocNodes.ncx) > countToc(tocNodes.nav)
    ? [tocNodes.ncx, tocNodes.nav] : [tocNodes.nav, tocNodes.ncx];

  // Context shared by all chapters: KF8 stylesheet flows (none for a MOBI-only parse),
  // and internal links (placeholder → {path, frag, href}; resolved to kindle:pos or
  // filepos in convertToAzw3).
  const cssFlows = kf8 ? makeCssFlows(cssFiles, imageByPath) : NO_CSS_FLOWS;
  const links = new Map();
  const mobiRules = new Map();  // MOBI cascade: parsed rules per stylesheet (mobiCssRules)
  // Kindle profile: the generated sheet is flow 1 (filled in below), the parsed rules per
  // stylesheet (a cache, as mobiRules), the classes made so far (book-wide), @font-face
  // rules kept, and the number of selectors querySelectorAll rejected
  const kp = profile ? {flow: cssFlows.reserve(), rules: new Map(), classes: new Map(), sheet: [],
    fontFaces: new Set(), rejected: 0, profile: {media: kf8MediaOk, pseudo: true, fontFace: true,
      decls: (body, base) => kpDecls(body, base, imageByPath)}} : null;

  const chapters = [];
  for (const item of spineItems) {
    const href = item.href;
    const path = resolve(href);
    const chapterDir = href.includes('/') ? href.split('/').slice(0,-1).join('/') + '/' : '';
    const kind = spineKind(item);
    // Never decode a binary or foreign spine item as a chapter
    if (kind === 'other') {
      console.warn('Skip chapter:', path, `(unsupported spine media-type ${item.mt || '?'})`);
      continue;
    }
    const f = zipFile(path);
    if (!f) continue;
    try {
      // An image or SVG spine item (no XHTML fallback) becomes a page holding just
      // that picture: an <img> to the resource, resolved like any other <img>
      // (raster: kindle:embed; SVG: a KF8 flow, see makeCssFlows.svg). MOBI v6
      // cannot show SVG, so an SVG page is left empty there (svgPage).
      const xhtml = kind === 'xhtml' ? await readText(f) :
        '<html xmlns="http://www.w3.org/1999/xhtml"><head><title></title></head><body>' +
        `<div><img src="${escAttr(encodeURIComponent(path.split('/').pop()))}" alt=""/></div></body></html>`;
      const doc = new DOMParser().parseFromString(xhtml, 'application/xhtml+xml');
      const parsed = doc.querySelector('parsererror')
        ? new DOMParser().parseFromString(xhtml, 'text/html')
        : doc;
      const ch = extractContent(parsed, imageIndex, chapterDir,
        {path, cssFlows, links, spinePaths, imageResources, imageByPath, cssFiles, mobi, mobiRules, kp});
      if (kind === 'svg') ch.svgPage = true;
      // TOC entries name the spine item itself; when it was replaced by its
      // fallback (or became an image/SVG page) they still map here (resolveToc)
      ch.tocPath = resolve(item.tocHref);
      chapters.push(ch);
    } catch(e) { console.warn('Skip chapter:', path, e); }
  }
  // Nothing to convert (no <spine>, idrefs not in the manifest, files missing from
  // the zip): refuse instead of writing a book without text.
  if (!chapters.length) {
    const n = opf.querySelectorAll('spine itemref').length;
    throw new Error(`No readable chapters found in the EPUB spine (${n} spine item${n === 1 ? '' : 's'}, none could be opened)`);
  }
  // Link and TOC targets → chapter index: by the chapter's path or by the ORIGINAL spine
  // item's path (tocPath: an item replaced by its fallback), matched NFC-normalised; a
  // document in the spine twice resolves to its first copy. -1: the spine item was
  // skipped (a link then keeps its href).
  const chapterOf = new Map();
  chapters.forEach((ch, i) => {
    for (const p of [ch.path, ch.tocPath]) {
      const k = p?.normalize('NFC');
      if (k != null && !chapterOf.has(k)) chapterOf.set(k, i);
    }
  });
  for (const l of links.values()) l.chapter = chapterOf.get(l.path.normalize('NFC')) ?? -1;
  const toc = resolveToc(tocTree, chapters, chapterOf) || resolveToc(tocAlt, chapters, chapterOf);
  // MOBI v6 <style>: the MOBI markup already dropped every hidden element the cascade could
  // match; what is left are hiding rules whose selector querySelectorAll rejects
  const css = mobi ? [...new Set(chapters.flatMap(ch => ch.mobiHidden || []))].map(r => r + '\n').join('') : '';
  if (kp) {
    cssFlows.flows[kp.flow - 1] = KP_DEFAULTS + [...kp.fontFaces].map(r => r + '\n').join('') +
      kp.sheet.map(r => r + '\n').join('');
    if (kp.rejected) console.debug(`Kindle profile: ${kp.rejected} selector match(es) rejected by querySelectorAll, dropped`);
  }
  return {metadata, chapters, css, stylesheets: cssFlows.flows, links, imageResources, toc};
}

// ─── Table of contents ───────────────────────────────────────────────────────
//
// parseEpub reads the TOC tree ({label, path, frag, children}); resolveToc flattens it
// to the entries the NCX index is built from (convertToAzw3 → tocEntries/buildNcxIndex).

// Whitespace collapsed, except U+FEFF (JS \s includes it; books use it as a word joiner).
// A label that is only an image (nav <a><img alt="…"/></a>) uses its alt text.
const tocLabel = el => {
  const norm = s => (s || '').replace(/[^\S﻿]+/g, ' ').replace(/^ | $/g, '');
  const img = el && [...el.getElementsByTagName('*')].find(e => e.localName.toLowerCase() === 'img');
  return norm(el?.textContent) || norm(img?.getAttribute('alt'));
};
const tocKids = (el, name) => [...el.children].filter(c => c.localName.toLowerCase() === name);
// TOC levels kept (deeper entries are dropped: no reader shows them, and the tree walkers
// recurse once per level)
const TOC_MAX_DEPTH = 64;

/** Target of a TOC href, relative to the TOC document: {path, frag} (path normalised). */
function tocTarget(href, tocPath) {
  href = (href || '').trim();
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href)) return {path: null, frag: ''};
  const hash = href.indexOf('#');
  const file = (hash < 0 ? href : href.slice(0, hash)).split('?')[0];
  return {path: file ? joinPath(dirOf(tocPath), file) : tocPath,
          frag: hash < 0 ? '' : safeDecode(href.slice(hash + 1))};
}

/** EPUB3 nav: <nav epub:type="toc"> (else the first <nav>) → its first <ol>, nested <li>s.
 *  The label is the <li>'s <a> or <span> (a <span> heading has no target). */
function parseNavToc(doc, tocPath) {
  const navs = [...doc.getElementsByTagName('*')].filter(e => e.localName.toLowerCase() === 'nav');
  const nav = navs.find(n => (n.getAttribute('epub:type') ||
      n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '').split(/\s+/).includes('toc')) || navs[0];
  const ol = nav && [...nav.getElementsByTagName('*')].find(e => e.localName.toLowerCase() === 'ol');
  const walk = (list, depth) => tocKids(list, 'li').map(li => {
    const lab = [...li.children].find(c => /^(a|span)$/i.test(c.localName));
    return {label: tocLabel(lab), ...tocTarget(lab?.getAttribute('href'), tocPath),
            children: depth + 1 < TOC_MAX_DEPTH ? tocKids(li, 'ol').flatMap(l => walk(l, depth + 1)) : []};
  });
  return ol ? walk(ol, 0) : [];
}

/** EPUB2 NCX: navMap → nested navPoint (navLabel/text, content@src). */
function parseNcxToc(doc, tocPath) {
  const navMap = [...doc.getElementsByTagName('*')].find(e => e.localName.toLowerCase() === 'navmap');
  const walk = (el, depth) => tocKids(el, 'navpoint').map(np => ({
    label: tocLabel(tocKids(np, 'navlabel')[0] && tocKids(tocKids(np, 'navlabel')[0], 'text')[0]),
    ...tocTarget(tocKids(np, 'content')[0]?.getAttribute('src'), tocPath),
    children: depth + 1 < TOC_MAX_DEPTH ? walk(np, depth + 1) : [],
  }));
  return navMap ? walk(navMap, 0) : [];
}

/**
 * Flatten the TOC tree in document (pre-)order: [{label, chapter, aid, depth, parent,
 * children}] (parent/children are indices in this list; depth 0 = top level). The
 * fragment becomes the aid extractContent gave the target element (null: chapter start).
 * An entry whose target is not a converted spine document (no href, a <span> heading,
 * a non-spine file, a skipped chapter) keeps its label and place in the tree but points
 * where the nearest FOLLOWING resolved entry points (its first child, typically), or
 * the nearest preceding one at the end of the list. Returns null when no entry
 * resolves (then convertToAzw3 falls back to one entry per chapter).
 */
function resolveToc(tree, chapters, chapterOf) {
  const out = [];
  const walk = (nodes, depth, parent) => {
    for (const n of nodes) {
      const i = out.length;
      const key = n.path != null ? n.path.normalize('NFC') : null;
      const chapter = key != null && chapterOf.has(key) ? chapterOf.get(key) : -1;
      const aid = chapter >= 0 && n.frag ? chapters[chapter].ids?.get(n.frag) || null : null;
      out.push({label: n.label, chapter, aid, depth, parent, children: []});
      if (parent >= 0) out[parent].children.push(i);
      if (depth + 1 < TOC_MAX_DEPTH) walk(n.children, depth + 1, i);
    }
  };
  walk(tree, 0, -1);
  if (!out.some(e => e.chapter >= 0)) return null;
  let next = null;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].chapter >= 0) next = out[i];
    else if (next) Object.assign(out[i], {chapter: next.chapter, aid: next.aid});
  }
  let prev = null;
  for (const e of out) {
    if (e.chapter >= 0) prev = e;
    else Object.assign(e, {chapter: prev.chapter, aid: prev.aid});
  }
  return out;
}

let _aid = 1;
const BLOCKS = new Set(['p','div','h1','h2','h3','h4','h5','h6','section',
  'article','blockquote','pre','ul','ol','li','table','tr','td','th',
  'figure','figcaption','nav','header','footer','aside','main']);

// Body/html attributes carried over to the skeleton (author CSS selects on them,
// e.g. body.calibre, and an id on <body> can be a link target).
const SKEL_ATTRS = new Set(['class', 'id', 'style', 'lang', 'xml:lang', 'dir', 'epub:type']);
const KP_SKEL_ATTRS = new Set(['id', 'lang', 'xml:lang', 'dir', 'epub:type']);  // + the generated class
function skelAttrs(el, names = SKEL_ATTRS) {
  let out = '';
  if (el) for (const a of el.attributes)
    if (names.has(a.name)) out += ` ${a.name}="${escAttr(a.value)}"`;
  return out;
}

/**
 * One chapter: KF8 skeleton and content (aids, kindle:embed / kindle:flow resources,
 * link placeholders; with ctx.kp the Kindle profile, kpNormalise) and, with ctx.mobi, the
 * MOBI v6 markup (mobiMarkup). The profile and MOBI parts are optional: when the profile
 * fails, the chapter links the author sheets as flows; when the MOBI part fails, the
 * chapter keeps only the KF8 content (convertToAzw3 then uses that for MOBI too). A
 * chapter is never dropped for either.
 * @param {Document} doc - parsed chapter DOM (changed)
 * @param {Object} imageIndex - prototype-less map of image href/filename → index in imageResources
 * @param {string} chapterDir - chapter's directory prefix for resolving relative img src
 * @param {Object} ctx - {path: normalised zip path of this chapter,
 *                        cssFlows: makeCssFlows() result (or NO_CSS_FLOWS),
 *                        links: Map placeholder → link target (filled here),
 *                        spinePaths: Set of normalised spine document paths,
 *                        imageResources: parseEpub's [{bytes, mt, href, path}],
 *                        imageByPath: Map normalised path → {idx, mt},
 *                        cssFiles: Map normalised path → stylesheet text,
 *                        mobi: prepare the MOBI markup,
 *                        mobiRules: Map sheet key → mobiCssRules() (cache, shared),
 *                        kp: the Kindle profile context (parseEpub), or null: author CSS}
 * @returns {{skelHead, skelTail, skelInsert, content, firstAid, title, path, ids: Map<id, aid>,
 *            mobiContent?: string, mobiHidden?: string[]}}
 */
function extractContent(doc, imageIndex, chapterDir, ctx) {
  const head = doc.head || doc.querySelector('head');
  const body = doc.body || doc.querySelector('body');
  const dir = dirOf(ctx.path);

  let headContent = '';
  let chapterTitle = '';
  // Prefer first heading in body (actual chapter name) over generic HTML <title>
  if (body) {
    const h = body.querySelector('h1,h2,h3');
    if (h) chapterTitle = h.textContent.trim().slice(0, 80);
  }
  if (head) {
    const t = head.querySelector('title');
    const htmlTitle = t ? t.textContent.trim() : '';
    if (!chapterTitle) chapterTitle = htmlTitle;
    headContent = `<title>${escText(chapterTitle || htmlTitle)}</title>\n`;
  }

  // Stylesheets, in document order: <link rel=stylesheet> and every XHTML <style> (head or
  // body; SVG <style>s stay in their SVG).
  // KF8 author mode: each becomes a flow (makeCssFlows) linked from the skeleton <head>; a
  // body <style>'s link follows the head ones, as in the cascade, and no CSS text stays in
  // the chunk. KF8 Kindle profile (ctx.kp): the sheets whose media apply are matched
  // against the untouched DOM and baked into generated classes (kpNormalise, on a clone
  // of the body, after the aids and links are set); only when that fails do the author
  // sheets become flows. MOBI v6: the sheets whose media apply are matched against the
  // untouched DOM (mobiCascade; the elements are removed only after that), and the markup
  // is rewritten at the end, after the KF8 content has been serialised (mobiMarkup).
  const kp = ctx.kp || null;
  let cssLinks = '';
  const sheetEls = [], mobiSheets = [], kpSheets = [], authorSheets = [];
  const authorLink = ({path, text, media}) => {
    const n = path != null ? ctx.cssFlows.sheet(path) : ctx.cssFlows.inline(text, dir);
    return n ? `<link rel="stylesheet" type="text/css" href="${kindleFlowCss(n)}"` +
      (media ? ` media="${escAttr(media)}"` : '') + '/>\n' : '';
  };
  for (const el of doc.querySelectorAll('link, style')) {
    if (el.namespaceURI && el.namespaceURI !== XHTML_NS) continue;  // SVG <style>
    const media = el.getAttribute('media');
    let path = null, text = null;
    if (el.localName.toLowerCase() === 'link') {
      const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/);
      if (!rel.includes('stylesheet') || rel.includes('alternate')) continue;
      path = joinPath(dir, (el.getAttribute('href') || '').trim().split(/[?#]/)[0]);
    } else {
      // CDATA / HTML-comment wrappers are no-ops in CSS, but readers turn a flow
      // containing "[CDATA[" into an inline <style> instead of a .css file
      text = el.textContent.replace(CSS_WRAPPER_RE, '');
    }
    sheetEls.push(el);
    if (kp) authorSheets.push({path, text, media});
    else cssLinks += authorLink({path, text, media});
    if (ctx.mobi && (media == null || mobiMediaOk(media))) {
      if (path == null) mobiSheets.push({key: dir + '\0' + text, text, base: dir});
      else if (ctx.cssFiles?.has(path)) mobiSheets.push({key: path, text: ctx.cssFiles.get(path), base: dirOf(path)});
    }
    if (kp && (media == null || kf8MediaOk(media))) {
      if (path == null) kpSheets.push({key: dir + '\0' + text, text, base: dir});
      else if (ctx.cssFiles?.has(path)) kpSheets.push({key: path, text: ctx.cssFiles.get(path), base: dirOf(path)});
    }
  }
  let mobiCss = null;
  if (ctx.mobi) {
    try {
      const cache = ctx.mobiRules;
      mobiCss = mobiCascade(doc, mobiSheets.map(({key, text, base}) => {
        if (!cache.has(key)) cache.set(key, mobiCssRules(text, base, ctx.cssFiles, new Set([key])));
        return cache.get(key);
      }));
    } catch(e) { console.warn('MOBI styles skipped:', ctx.path, e); }
  }
  let kpCss = null;
  if (kp) {
    try {
      const sheets = kpSheets.map(({key, text, base}) => {
        if (!kp.rules.has(key)) kp.rules.set(key, mobiCssRules(text, base, ctx.cssFiles, new Set([key]), 0, kp.profile));
        return kp.rules.get(key);
      });
      // dropped (url()) @font-face rules by family; a family whose faces differ is not one look
      const faces = new Map();
      for (const rules of sheets) for (const r of rules) {
        if (r.fontFace) kp.fontFaces.add(r.fontFace);
        const f = r.droppedFace;
        if (!f?.family) continue;
        const cur = faces.get(f.family);
        if (!cur) faces.set(f.family, {...f});
        else for (const k of ['style', 'weight', 'variant']) if (cur[k] !== f[k]) cur[k] = null;
      }
      kpCss = mobiCascade(doc, sheets, st => kpDecls(st, dir, ctx.imageByPath));
      kpCss.faces = faces;
      kp.rejected += kpCss.rejected;
    } catch(e) { console.warn('Kindle profile skipped:', ctx.path, e); }
  }
  for (const el of sheetEls) el.remove();

  const firstAid = _aid; // capture before adding aids to this chapter
  const ids = new Map(); // id (or <a name>) → aid: internal link targets
  if (body) {
    // Replace image src with kindle:embed:XXXX references (1-indexed base-32).
    // Images are stored as binary PDB records; Kindle resolves kindle:embed: URLs
    // to the resource record at first_resource_record + (N - 1).
    // Image URL → resource index: first the normalised path (joinPath: ./, ../ and
    // path-absolute URLs), then the legacy raw-href / file-name keys of imageIndex.
    const imageIdx = url => {
      const src = url.trim().split(/[?#]/)[0];
      if (!src || /^[a-z][a-z0-9+.-]*:/i.test(src)) return undefined;  // data:, http:, kindle:
      const hit = ctx.imageByPath?.get(joinPath(dir, src));
      if (hit) return hit.idx;
      for (const key of [chapterDir + src, src, src.split('/').pop()])
        if (imageIndex[key] !== undefined) return imageIndex[key];
    };
    // Reference to write for an image URL, or null: a raster resource is
    // kindle:embed:XXXX (?mime=… with mime), an SVG file a KF8 flow (makeCssFlows.svg).
    const imageRef = (url, mime = false) => {
      const idx = imageIdx(url);
      if (idx === undefined) return null;
      const r = ctx.imageResources[idx];
      if (r.mt === 'image/svg+xml') {
        const n = ctx.cssFlows.svg(r.path ?? '', r.bytes);
        return n ? kindleFlowSvg(n) : null;
      }
      return `kindle:embed:${kindleEmbed(idx + 1)}` + (mime ? `?mime=${r.mt}` : '');
    };
    // <picture>: the <img> inside is what Kindle shows; its <source>s go.
    for (const pic of body.querySelectorAll('picture'))
      if (pic.querySelector('img')) for (const s of [...pic.querySelectorAll('source')]) s.remove();
    for (const img of body.querySelectorAll('img')) {
      const src = img.getAttribute('src');
      if (src && !src.startsWith('kindle:')) {
        // Strip data URIs from previous parse attempts too
        const origSrc = src.startsWith('data:') ? img.dataset?.origSrc || '' : src;
        const ref = imageRef(origSrc);
        if (ref) img.setAttribute('src', ref);
        // If not found in index (e.g. inline data URI not from manifest), remove src
        else if (src.startsWith('data:')) img.removeAttribute('src');
      }
      // srcset (Standard Ebooks: "../images/logo-2x.png 2x, ../images/logo.png 1x")
      // is dropped, not rewritten: KF8 has no srcset rewriting (Calibre leaves the
      // EPUB paths, which then point nowhere), and a list of kindle:embed URLs in one
      // attribute is not resolved by readers (KindleUnpack's resolver takes the whole
      // quoted value as one reference). src is the fallback every reader uses; when
      // src is missing or unresolvable, the first resolvable candidate becomes src.
      if (img.hasAttribute('srcset')) {
        if (!img.getAttribute('src')?.startsWith('kindle:')) {
          for (const cand of img.getAttribute('srcset').split(',')) {
            const ref = imageRef(cand.trim().split(/\s+/)[0] || '');
            if (ref) { img.setAttribute('src', ref); break; }
          }
        }
        img.removeAttribute('srcset');
        img.removeAttribute('sizes');
      }
    }
    // <video poster>: like <img src>; an unresolvable poster is dropped
    for (const v of body.querySelectorAll('video[poster]')) {
      const ref = imageRef(v.getAttribute('poster'));
      if (ref) v.setAttribute('poster', ref); else v.removeAttribute('poster');
    }
    // <object data> of an image (raster or SVG) without an image fallback inside → <img
    // src>, resolved like any other <img>: readers do not resolve object data.
    for (const o of [...body.querySelectorAll('object[data]')]) {
      if (!o.isConnected || o.querySelector('img, image')) continue;
      const ref = imageRef(o.getAttribute('data'));
      if (!ref) continue;
      const img = doc.createElementNS(o.namespaceURI || XHTML_NS, 'img');
      for (const a of ['id', 'class', 'style', 'title', 'width', 'height'])
        if (o.hasAttribute(a)) img.setAttribute(a, o.getAttribute(a));
      img.setAttribute('src', ref);
      img.setAttribute('alt', o.textContent.replace(/\s+/g, ' ').trim());
      if (kpCss?.decl.has(o)) kpCss.decl.set(img, kpCss.decl.get(o));
      o.replaceWith(img);
    }
    // SVG <image xlink:href> (or SVG 2 plain href), e.g. the svg-wrapped covers of
    // Gutenberg/Calibre books: same lookup, written as Calibre does,
    // kindle:embed:XXXX?mime=… (writer8/main.py replace_resource_links). The
    // attribute node is updated in place, so its namespace/prefix is kept.
    // MOBI v6 turns a bare <svg><image/></svg> into an <img> (convertToAzw3).
    for (const im of body.querySelectorAll('svg image')) {
      for (const attr of [...im.attributes]) {
        if (attr.localName !== 'href' || attr.value.startsWith('kindle:')) continue;
        const ref = imageRef(attr.value, true);
        if (ref) attr.value = ref;
      }
    }

    // Add aid attributes to all block elements, and to every element that can be
    // a link target (any element with an id, <a name>). Stale source aids are dropped.
    const walk = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT);
    let n = walk.nextNode();
    while (n) {
      const tag = n.tagName.toLowerCase();
      const id = n.getAttribute('id');
      const name = tag === 'a' ? n.getAttribute('name') : null;
      if (BLOCKS.has(tag) || id || name) {
        const aid = String(_aid++);
        n.setAttribute('aid', aid);
        if (id && !ids.has(id)) ids.set(id, aid);
        if (name && !ids.has(name)) ids.set(name, aid);
      } else if (n.hasAttribute('aid')) n.removeAttribute('aid');
      n = walk.nextNode();
    }

    // Internal links (Calibre writer8/main.py replace_internal_links_with_placeholders):
    // an <a href> to a spine document (with or without #fragment), or a bare
    // #fragment, gets a placeholder of the same length as the final
    // kindle:pos:fid:FFFF:off:OOOOOOOOOO, so byte offsets measured in convertToAzw3
    // stay valid when it is substituted (resolveInternalLinks). External links and
    // links to non-spine resources are left alone.
    for (const a of body.querySelectorAll('a[href]')) {
      const raw = a.getAttribute('href');
      const href = raw.trim();
      if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;  // http:, mailto:, kindle:, …
      const hash = href.indexOf('#');
      const file = (hash < 0 ? href : href.slice(0, hash)).split('?')[0];
      const frag = hash < 0 ? '' : safeDecode(href.slice(hash + 1));
      if (!file && !frag) continue;
      const target = file ? joinPath(dir, file) : ctx.path;
      if (!ctx.spinePaths.has(target)) continue;
      const ph = LINK_PLACEHOLDER + String(ctx.links.size).padStart(10, '0');
      ctx.links.set(ph, {path: target, frag, href: raw});
      a.setAttribute('href', ph);
    }
  }

  // KF8 Kindle profile (on a clone: the DOM stays as it is for MOBI); on failure the
  // chapter is written as in author mode
  let kpOut = null;
  if (kpCss) {
    try { kpOut = kpNormalise(doc, body, kpCss, firstAid, kp); }
    catch(e) { console.warn('Kindle profile skipped:', ctx.path, e); }
  }
  if (kp) cssLinks = kpOut ? `<link rel="stylesheet" type="text/css" href="${kindleFlowCss(kp.flow)}"/>\n`
                           : authorSheets.map(authorLink).join('');
  const content = kpOut ? kpOut.content : body ? body.innerHTML : '';

  // html/body attributes the author CSS may select on (epub:type needs its namespace); in
  // the profile their generated class instead of class/style
  const clsAttr = c => c ? ` class="${escAttr(c)}"` : '';
  const htmlAttrs = kpOut ? skelAttrs(doc.documentElement, new Set(['lang', 'xml:lang', 'dir'])) + clsAttr(kpOut.htmlClass)
                          : skelAttrs(doc.documentElement, new Set(['class', 'lang', 'xml:lang', 'dir']));
  const bodyAttrs = kpOut ? skelAttrs(body, KP_SKEL_ATTRS) + clsAttr(kpOut.bodyClass) : skelAttrs(body);
  const epubNs = bodyAttrs.includes(' epub:type=') ? ' xmlns:epub="http://www.idpf.org/2007/ops"' : '';

  // No <?xml?> declaration: browsers render it as visible text in HTML mode,
  // and Kindle doesn't need it.
  // The chunk (content) is inserted at skelInsert bytes into the skeleton (chunk index):
  // author mode, before skelHead's final "\n" (so that newline ends up before </body>);
  // the Kindle profile ends skelHead with the <body> tag and inserts right after it, so the
  // body holds no whitespace of the skeleton's own.
  const skelHead =
    `<html xmlns="http://www.w3.org/1999/xhtml"${epubNs}${htmlAttrs}>\n` +
    `<head>\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>\n` +
    headContent + cssLinks + `</head>\n<body${bodyAttrs} aid="0">` + (kpOut ? '' : '\n');
  const skelTail = `</body>\n</html>\n`;
  const skelInsert = utf8Len(skelHead) - (kpOut ? 0 : 1);

  // MOBI v6 serialisation (changes the DOM, so strictly after the KF8 one)
  let mobiContent;
  if (mobiCss && body) {
    try { mobiContent = mobiMarkup(doc, body, mobiCss.decl); }
    catch(e) { console.warn('MOBI markup skipped:', ctx.path, e); }
  }
  return {skelHead, skelTail, skelInsert, content, firstAid, title: chapterTitle, path: ctx.path, ids,
          mobiContent, mobiHidden: mobiCss?.hidden};
}

// ─── MOBI v6 markup ("MobiML lite") ──────────────────────────────────────────
//
// Old Kindles (MOBI 6) render HTML 3.2-style markup and ignore nearly all CSS, so for
// the MOBI v6 output the author CSS is flattened into markup, as Calibre's MobiMLizer
// (ebooks/mobi/mobiml.py) does, but in place on the chapter DOM (no re-flow into <p>s):
//   font-weight ≥ 600 → <b>, italic/oblique → <i>, underline → <u>, line-through → <s>,
//   font-size → <font size="1..7"> (3 = normal), color → <font color>, vertical-align
//   super/sub → <sup>/<sub>; a <b>/<strong>/<i>/<em>/<u>/<s>… whose look the CSS cancels
//   becomes a <span>. Wrappers go around runs of inline content, never around blocks.
//   text-align → align="…" on p/div/h1-h6/li/td/th/dd/dt (margin-left and -right auto:
//   center); text-indent → width="Nem", vertical margins → height="Nem" (≤ 2em) on the
//   paragraphs that hold text: a block's margin-bottom and the next one's margin-top
//   collapse onto the next paragraph, as Calibre's vspace; margin-left + padding-left →
//   one <blockquote> per ~2em (≤ 3); page-break-before/after → <mbp:pagebreak/> (not at
//   the chapter start: chapters are already separated by one); display:none and
//   visibility:hidden, the hidden attribute (without an author display), position absolute/
//   fixed moved ≥ 500px off the page or clipped away (cssHiddenOffPage) → element removed
//   (an empty <a aid> keeps a link/TOC target).
//   Headings keep their tags. Everything else (line-height, small-caps, white-space,
//   …) has no MOBI 6 markup and is dropped.
// The cascade: a DOMParser document is never rendered (no getComputedStyle), so the
// chapter's stylesheets (<link>/<style>, @import, @media all/screen/amzn-mobi, @supports
// as CSS.supports says, @layer) are parsed into rules, every selector is matched with
// querySelectorAll ("ns|attr" → "*|attr"; one that throws is skipped, and if it hides
// something it goes into the MOBI <style> instead), and declarations win by
// !important, specificity (id > class/attr/pseudo > type), source order, then the
// style attribute. Inherited properties are resolved top-down. extractContent matches
// the selectors before it changes the DOM and rewrites it after the KF8 content has
// been serialised, so KF8 output does not depend on any of this.

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const MOBI_PROPS = new Set(['display', 'visibility', 'font-weight', 'font-style', 'font-size',
  'text-decoration-line', 'text-align', 'text-indent', 'margin-top', 'margin-bottom', 'margin-left',
  'margin-right', 'padding-left', 'page-break-before', 'page-break-after', 'color', 'vertical-align',
  // only decide whether an element hides itself off the page / clipped (cssHiddenOffPage)
  'position', 'left', 'top', 'right', 'bottom', 'clip', 'clip-path', 'width', 'height', 'overflow']);
const MOBI_BLOCK = new Set([...BLOCKS, 'dl', 'dt', 'dd', 'center', 'address', 'hgroup', 'details',
  'summary', 'fieldset', 'form', 'menu', 'caption', 'thead', 'tbody', 'tfoot', 'hr', 'noscript']);
const MOBI_PARA = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'dd', 'dt']);
const MOBI_ALIGN = new Set([...MOBI_PARA, 'td', 'th']);
const MOBI_QUOTE = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article',
  'aside', 'header', 'footer', 'figure', 'figcaption', 'nav', 'main', 'address', 'center', 'pre', 'dl']);
// containers whose children are rows/items, not text: inline wrappers go inside the children
const MOBI_NO_TEXT = new Set(['ul', 'ol', 'dl', 'menu', 'table', 'thead', 'tbody', 'tfoot', 'tr',
  'colgroup', 'select', 'picture', 'video', 'audio', 'object']);
const MOBI_VOID = new Set(['img', 'br', 'hr', 'wbr', 'col', 'input', 'area', 'source', 'track', 'embed', 'param']);
const MOBI_BOLD = new Set(['b', 'strong', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'th']);
const MOBI_ITALIC = new Set(['i', 'em', 'cite', 'var', 'dfn', 'address']);
const MOBI_SIZE = dict({h1: 2, h2: 1.5, h3: 1.17, h4: 1, h5: 0.83, h6: 0.67, small: 0.83, big: 1.2, sub: 0.83, sup: 0.83});
const MOBI_DECO = dict({u: 'u', ins: 'u', s: 's', strike: 's', del: 's'});
const FONT_PX = [0, 10, 13, 16, 18, 24, 32, 48];  // <font size=N> (HTML 3.2), 3 = 16px normal
const FONT_KW = dict({'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24,
  'xx-large': 32, 'xxx-large': 48});
const CSS_COLORS = dict({black: '000000', white: 'ffffff', gray: '808080', grey: '808080', silver: 'c0c0c0',
  red: 'ff0000', maroon: '800000', green: '008000', lime: '00ff00', blue: '0000ff', navy: '000080',
  purple: '800080', teal: '008080', olive: '808000', yellow: 'ffff00', fuchsia: 'ff00ff', aqua: '00ffff',
  orange: 'ffa500', brown: 'a52a2a', darkgray: 'a9a9a9', darkgrey: 'a9a9a9', dimgray: '696969',
  dimgrey: '696969', lightgray: 'd3d3d3', lightgrey: 'd3d3d3', darkred: '8b0000', darkblue: '00008b',
  darkgreen: '006400'});

/** Split s on sep outside (), [] and strings. */
function cssSplit(s, sep) {
  const out = [];
  let depth = 0, q = null, start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === sep && depth <= 0) { out.push(s.slice(start, i)); start = i + 1; }
  }
  out.push(s.slice(start));
  return out;
}

/** Top-level statements of a (comment-free) sheet: [{prelude, body}], body null for "@x …;". */
function cssBlocks(css) {
  const out = [], n = css.length;
  const skipStr = j => { const q = css[j]; for (j++; j < n && css[j] !== q; j++) if (css[j] === '\\') j++; return j + 1; };
  let i = 0, start = 0;
  while (i < n) {
    const c = css[i];
    if (c === '"' || c === "'") { i = skipStr(i); continue; }
    if (c === ';') { const p = css.slice(start, i).trim(); if (p) out.push({prelude: p, body: null}); start = ++i; continue; }
    if (c === '}') { start = ++i; continue; }
    if (c === '{') {
      let depth = 1, j = i + 1;
      while (j < n && depth) {
        const d = css[j];
        if (d === '"' || d === "'") { j = skipStr(j); continue; }
        if (d === '{') depth++; else if (d === '}') depth--;
        j++;
      }
      out.push({prelude: css.slice(start, i).trim(), body: css.slice(i + 1, depth ? j : j - 1)});
      i = start = j;
      continue;
    }
    i++;
  }
  return out;
}

/** Declarations the MOBI cascade uses: [[prop, value, important]]; shorthands expanded. */
function mobiDecls(body) {
  const out = [];
  for (const d of cssSplit(body || '', ';')) {
    const k = d.indexOf(':');
    if (k < 0) continue;
    const prop = d.slice(0, k).trim().toLowerCase();
    let v = d.slice(k + 1).trim();
    const imp = /!\s*important\s*$/i.test(v);
    if (imp) v = v.replace(/!\s*important\s*$/i, '').trim();
    if (!v) continue;
    const add = (p, x) => out.push([p, x, imp]);
    if (prop === 'margin') {
      const [t, r = t, b = t, l = r] = v.split(/\s+/);
      add('margin-top', t); add('margin-right', r); add('margin-bottom', b); add('margin-left', l);
    } else if (prop === 'padding') {
      const t = v.split(/\s+/);
      add('padding-left', t[3] ?? t[1] ?? t[0]);
    } else if (prop === 'text-decoration') add('text-decoration-line', v);
    else if (prop === 'break-before' || prop === 'break-after') {
      if (/^(page|always|left|right|recto|verso)$/i.test(v)) add('page-' + prop, 'always');
    } else if (prop === 'font') {
      if (/^(caption|icon|menu|message-box|small-caption|status-bar|inherit|initial|unset)$/i.test(v)) continue;
      let style = 'normal', weight = 'normal';
      for (const t of v.replace(/\s*\/\s*/g, '/').split(/\s+/)) {
        const sz = t.split('/')[0];
        if (!/^[1-9]00$/.test(sz) && /^(?:[\d.]+[a-z%]*|(?:xx?x?-)?(?:small|large)|medium|smaller|larger)$/i.test(sz)) {
          add('font-style', style); add('font-weight', weight); add('font-size', sz);
          break;
        }
        if (/^(italic|oblique)$/i.test(t)) style = 'italic';
        else if (/^(bold|bolder|lighter|[1-9]00)$/i.test(t)) weight = t;
      }
    } else if (MOBI_PROPS.has(prop)) add(prop, v);
  }
  return out;
}

/** Specificity of one selector as a number: ids × 1e6 + classes/attributes/pseudo-classes × 1e3 + types. */
function mobiSpecificity(sel) {
  let a = 0, b = 0;
  const s = sel.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
    .replace(/\[[^\]]*\]/g, () => { b++; return ' '; })
    .replace(/#(?:[\w-]|\\.)+/g, () => { a++; return ' '; })
    .replace(/\.(?:[\w-]|\\.)+/g, () => { b++; return ' '; })
    .replace(/:(?:not|is|matches|where|has)\(/gi, ' (')
    .replace(/:[\w-]+(?:\([^)]*\))?/g, () => { b++; return ' '; });
  return a * 1e6 + b * 1e3 + (s.match(/(?:^|[\s>+~(])[a-zA-Z][\w-]*/g) || []).length;
}

/** Length in px (em: em px, %: of pct px), or null when not a length. */
function cssPx(v, em, pct) {
  const m = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i.exec((v || '').trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  switch (m[2].toLowerCase()) {
    case '': return n === 0 ? 0 : null;
    case 'px': return n;
    case 'pt': return n * 4 / 3;
    case 'pc': return n * 16;
    case 'em': return n * em;
    case 'rem': return n * 16;
    case 'ex': case 'ch': return n * em / 2;
    case '%': return pct == null ? null : n * pct / 100;
    case 'in': return n * 96;
    case 'cm': return n * 96 / 2.54;
    case 'mm': return n * 96 / 25.4;
    case 'vw': return n * 6;   // a 600 × 800 px page
    case 'vh': return n * 8;
  }
  return null;
}

/** '#rrggbb', or undefined when the value is not understood. */
function cssColor(v) {
  v = v.trim().toLowerCase();
  let m;
  if ((m = /^#([0-9a-f]{3,4})$/.exec(v))) return '#' + [...m[1].slice(0, 3)].map(c => c + c).join('');
  if ((m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v))) return '#' + m[1];
  if ((m = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/.exec(v)))
    return '#' + [m[1], m[2], m[3]].map(x => Math.max(0, Math.min(255, Math.round(
      x.endsWith('%') ? parseFloat(x) * 2.55 : parseFloat(x)))).toString(16).padStart(2, '0')).join('');
  return CSS_COLORS[v] ? '#' + CSS_COLORS[v] : undefined;
}

/** Does a media query list apply to a MOBI 6 reader (a 600 × 800 screen, light)?
 *  "not …" negates a query that is understood ("not amzn-kf8", "not print"); a query
 *  with an unknown media feature never applies, negated or not. */
function mobiMediaOk(q) { return cssMediaOk(q, MOBI_MEDIA_TYPES); }
/** The same for a KF8 reader (Kindle profile): media types all, screen and amzn-kf8. */
function kf8MediaOk(q) { return cssMediaOk(q, KF8_MEDIA_TYPES); }
const MOBI_MEDIA_TYPES = /^(all|screen|amzn-mobi)$/, KF8_MEDIA_TYPES = /^(all|screen|amzn-kf8)$/;
function cssMediaOk(q, types) {
  q = (q || '').trim().toLowerCase();
  if (!q) return true;
  return cssSplit(q, ',').some(mq => {
    mq = mq.trim().replace(/^only\s+/, '');
    const not = /^not\s+/.test(mq);
    let known = true;
    const ok = mq.replace(/^not\s+/, '').split(/\s+and\s+/).every((p, k) => {
      if (k === 0 && /^[a-z][a-z0-9-]*$/.test(p)) return types.test(p);  // media type
      const f = /^\(\s*([\w-]+)\s*(?::([^)]*))?\)$/.exec(p);
      if (!f) { known = false; return false; }
      const v = (f[2] || '').trim(), px = cssPx(v, 16, null);
      switch (f[1]) {
        case 'prefers-color-scheme': return v !== 'dark';
        case 'min-width': return px != null && px <= 600;
        case 'max-width': return px != null && px >= 600;
        case 'min-height': return px != null && px <= 800;
        case 'max-height': return px != null && px >= 800;
        case 'orientation': return v === 'portrait';
      }
      known = false;
      return false;
    });
    return not ? known && !ok : ok;
  });
}
function mobiSupportsOk(cond) {
  try { return typeof CSS !== 'undefined' && CSS.supports(cond.trim()); } catch(e) { return false; }
}

// Nesting kept in the MOBI cascade (@media/@supports/@layer blocks, @import chains); deeper
// blocks are ignored, which also bounds the recursion of mobiCssRules
const CSS_MAX_DEPTH = 64;

/** What a cascade keeps of the sheets: media(q) (applies?), decls(body, baseDir) (the
 *  declarations, shorthands expanded), pseudo (keep ::before/::after/::first-letter/
 *  ::first-line/::marker rules, matched on their base selector), fontFace (keep
 *  @font-face rules without a non-data url()). MOBI 6 (mobiMarkup) and the KF8 Kindle
 *  profile (kpNormalise) each have one. */
const MOBI_CSS_PROFILE = Object.freeze({media: q => mobiMediaOk(q), decls: body => mobiDecls(body),
                                        pseudo: false, fontFace: false});
const PSEUDO_ELEMENT_RE = /(::?)(before|after|first-line|first-letter|marker)$/i;

/** Rules of one stylesheet for a cascade, in source order: [{sels: [{q, raw, spec, pseudo}],
 *  decls, hide}] (and {sels: [], decls: [], fontFace} with prof.fontFace); @import (through
 *  cssFiles), @media/@supports/@layer blocks inlined when they apply. */
function mobiCssRules(css, baseDir, cssFiles, seen = new Set(), depth = 0, prof = MOBI_CSS_PROFILE) {
  const out = [];
  const add = (text, level) => {
    if (level >= CSS_MAX_DEPTH) return;
    for (const {prelude, body} of cssBlocks(text)) {
      if (prelude.startsWith('@')) {
        const m = /^@([\w-]+)\s*([\s\S]*)$/.exec(prelude);
        if (!m) continue;
        const name = m[1].toLowerCase(), rest = m[2].trim();
        if (body != null) {
          if (name === 'font-face') {
            if (prof.fontFace && !/url\(\s*(?!['"]?data:)/i.test(body))
              out.push({sels: [], decls: [], fontFace: `@font-face{${body.trim()}}`});
            else if (prof.fontFace) out.push({sels: [], decls: [], droppedFace: kpFontFaceInfo(body)});
          } else if (name === 'media' ? prof.media(rest) : name === 'supports' ? mobiSupportsOk(rest) : name === 'layer') add(body, level + 1);
        } else if (name === 'import') {
          const im = /^(?:url\(\s*)?["']?([^"')\s]+)["']?\s*\)?\s*(.*)$/.exec(rest);
          if (!im || !prof.media(im[2])) continue;
          const path = joinPath(baseDir, im[1].split(/[?#]/)[0]);
          if (seen.has(path) || !cssFiles?.has(path)) continue;
          seen.add(path);
          for (const r of mobiCssRules(cssFiles.get(path), dirOf(path), cssFiles, seen, level + 1, prof)) out.push(r);
        }
        continue;
      }
      if (body == null) continue;
      const decls = prof.decls(body, baseDir);
      if (!decls.length) continue;
      const sels = [];
      for (let s of cssSplit(prelude, ',')) {
        s = s.trim();
        const raw = s;
        let pseudo = null, pm;
        if (prof.pseudo && (pm = PSEUDO_ELEMENT_RE.exec(s)) && !(pm[1] === ':' && /^marker$/i.test(pm[2]))) {
          pseudo = pm[2].toLowerCase();
          s = s.slice(0, pm.index).trim();
          if (!s || /[>+~]$/.test(s)) s += '*';
        }
        if (!s || /::|:(?:before|after|first-line|first-letter|marker|selection)\b/i.test(s)) continue;
        sels.push({q: s.replace(/\[\s*[\w-]*\|(?!=)/g, '[*|'), raw, spec: mobiSpecificity(s) + (pseudo ? 1 : 0), pseudo});
      }
      if (sels.length) out.push({sels, decls, hide: decls.some(([p, v]) =>
        p === 'display' && /^none$/i.test(v) || p === 'visibility' && /^(hidden|collapse)$/i.test(v))});
    }
  };
  add(css.replace(/\/\*[\s\S]*?\*\//g, ''), depth);
  return out;
}

const CSS_IDENT_RE = /^[\w\u0080-\uffff-]+/;

/** What an element needs to match a selector, from its rightmost compound: {tag, classes,
 *  ids} (lower-cased: HTML and quirks-mode matching ignore ASCII case, so a test against
 *  lower-cased names can only over-approximate), or null when not worked out (escapes, namespaces,
 *  anything unexpected). Only meaningful for a selector querySelectorAll accepts. */
function mobiSelectorNeeds(sel) {
  if (/[\\|]/.test(sel)) return null;
  // the rightmost compound starts after the last combinator outside (), [] and strings
  let start = 0, depth = 0, q = null;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && /[\s>+~]/.test(c)) start = i + 1;
  }
  const comp = sel.slice(start);
  const need = {tag: null, classes: [], ids: []};
  // skip a balanced (…) or […] starting at j; returns the index after it
  const skip = j => {
    let d = 0, qq = null;
    for (; j < comp.length; j++) {
      const c = comp[j];
      if (qq) { if (c === qq) qq = null; continue; }
      if (c === '"' || c === "'") qq = c;
      else if (c === '(' || c === '[') d++;
      else if ((c === ')' || c === ']') && --d === 0) return j + 1;
    }
    return -1;
  };
  let i = 0, m;
  if ((m = CSS_IDENT_RE.exec(comp))) { need.tag = m[0].toLowerCase(); i = m[0].length; }
  while (i < comp.length) {
    const c = comp[i];
    if (c === '*') { i++; continue; }
    if (c === '.' || c === '#') {
      if (!(m = CSS_IDENT_RE.exec(comp.slice(i + 1)))) return null;
      (c === '.' ? need.classes : need.ids).push(m[0].toLowerCase());
      i += 1 + m[0].length;
    } else if (c === '[') {
      if ((i = skip(i)) < 0) return null;
    } else if (c === ':') {
      while (comp[i] === ':') i++;
      if (!(m = CSS_IDENT_RE.exec(comp.slice(i)))) return null;
      i += m[0].length;
      if (comp[i] === '(' && (i = skip(i)) < 0) return null;
    } else return null;
  }
  return need;
}
let _selectorProbe = null;  // empty fragment: querySelector on it only checks the syntax
function mobiSelectorValid(q) {
  try { (_selectorProbe ||= document.createDocumentFragment()).querySelector(q); return true; }
  catch(e) { return false; }
}

/** Winning declarations per element: {decl: Map<Element, Map<prop, [value, important, spec, seq]>>,
 *  hidden: ["selector{display:none}"] for hiding rules whose selector querySelectorAll rejects,
 *  pseudo: Map<Element, Map<pseudo-element, Map<prop, […]>>> (rules with sel.pseudo),
 *  rejected: number of selectors querySelectorAll rejected}. styleDecls parses style="".
 *  A selector whose rightmost compound names a tag, class or id the chapter does not have
 *  (mobiSelectorNeeds) cannot match and is not run (chapters × selectors querySelectorAll
 *  calls otherwise); the facts about a selector are cached on the shared rule object. */
function mobiCascade(doc, sheets, styleDecls = mobiDecls) {
  const decl = new Map(), pseudo = new Map(), hidden = [];
  let rejected = 0;
  // tag names, class names and ids present in the chapter (lower-cased)
  const tags = new Set(), classes = new Set(), ids = new Set();
  if (sheets.length) {
    const rawTags = new Set(), rawClasses = new Set();
    for (const el of doc.getElementsByTagName('*')) rawTags.add(el.localName);
    for (const t of rawTags) tags.add(t.toLowerCase());
    for (const el of doc.querySelectorAll('[class]')) rawClasses.add(el.getAttribute('class'));
    for (const cl of rawClasses) for (const c of cl.split(/[ \t\n\f\r]+/)) if (c) classes.add(c.toLowerCase());
    for (const el of doc.querySelectorAll('[id]')) ids.add(el.getAttribute('id').toLowerCase());
  }
  const cannotMatch = s => {
    if (s.need === undefined) s.need = mobiSelectorNeeds(s.q);
    const n = s.need;
    if (!n || ((!n.tag || tags.has(n.tag)) && n.classes.every(c => classes.has(c)) &&
               n.ids.every(c => ids.has(c)))) return false;
    if (s.valid === undefined) s.valid = mobiSelectorValid(s.q);
    return s.valid;  // an invalid selector still goes to querySelectorAll (→ hidden)
  };
  let seq = 0;  // order of application (ties of importance and specificity: the later wins)
  const put = (store, key, list, spec) => {
    let m = store.get(key);
    if (!m) store.set(key, m = new Map());
    for (const [p, v, imp] of list) {
      const cur = m.get(p);
      if (!cur || imp > cur[1] || (imp === cur[1] && spec >= cur[2])) m.set(p, [v, imp, spec, seq]);
      seq++;
    }
  };
  for (const rules of sheets) for (const r of rules) for (const s of r.sels) {
    if (cannotMatch(s)) continue;
    let els;
    try { els = doc.querySelectorAll(s.q); }
    catch(e) {
      rejected++;
      if (r.hide) hidden.push(`${s.raw}{${r.decls.filter(([p]) => p === 'display' || p === 'visibility')
        .map(([p, v]) => `${p}:${v}`).join(';')}}`);
      continue;
    }
    if (s.pseudo) {
      for (const el of els) {
        let pm = pseudo.get(el);
        if (!pm) pseudo.set(el, pm = new Map());
        put(pm, s.pseudo, r.decls, s.spec);
      }
    } else for (const el of els) put(decl, el, r.decls, s.spec);
  }
  for (const el of doc.querySelectorAll('[style]')) put(decl, el, styleDecls(el.getAttribute('style')), 1e9);
  return {decl, hidden, pseudo, rejected};
}

/** Computed MOBI-relevant style of an element from its declarations d and its parent's p. */
function mobiComputed(tag, d, p) {
  const val = prop => {
    const x = d?.get(prop);
    const v = x ? x[0].trim().toLowerCase() : null;
    return v === 'unset' ? null : v;
  };
  const c = {};
  let v = val('font-size'), size = null;
  if (v === 'inherit') size = p.size;
  else if (v === 'initial') size = 16;
  else if (v) size = FONT_KW[v] ?? (v === 'smaller' ? p.size / 1.2 : v === 'larger' ? p.size * 1.2 : cssPx(v, p.size, p.size));
  c.size = size ?? p.size * (MOBI_SIZE[tag] || 1);

  v = val('font-weight');
  c.weight = v === 'inherit' ? p.weight : v === 'bold' ? 700 : (v === 'normal' || v === 'initial') ? 400 :
    v === 'bolder' ? (p.weight < 600 ? 700 : 900) : v === 'lighter' ? (p.weight < 600 ? 100 : 400) :
    /^\d+$/.test(v || '') ? +v : MOBI_BOLD.has(tag) ? 700 : p.weight;
  v = val('font-style');
  c.italic = v === 'inherit' ? p.italic : (v === 'italic' || v === 'oblique') ? true :
    (v === 'normal' || v === 'initial') ? false : MOBI_ITALIC.has(tag) || p.italic;
  v = val('text-decoration-line');
  const own = v && v !== 'inherit' ? {u: v.includes('underline'), s: v.includes('line-through')}
                                    : {u: MOBI_DECO[tag] === 'u', s: MOBI_DECO[tag] === 's'};
  c.u = p.u || own.u;
  c.s = p.s || own.s;
  v = val('text-align');
  c.align = v === 'initial' ? null : v === 'start' || v === 'left' ? 'left' : v === 'end' || v === 'right' ? 'right' :
    v === 'center' || v === '-webkit-center' || v === '-moz-center' ? 'center' : v === 'justify' ? 'justify' : p.align;
  v = val('text-indent');
  c.indent = v === 'inherit' || !v ? p.indent : v === 'initial' ? 0 : cssPx(v, c.size, 600) ?? p.indent;
  v = val('color');
  const col = v === 'initial' ? null : !v || v === 'inherit' || v === 'currentcolor' ? undefined : cssColor(v);
  c.color = col === undefined ? p.color : col === '#000000' ? null : col;
  v = val('visibility');
  c.vis = v === 'hidden' || v === 'collapse' ? true : v === 'visible' ? false : p.vis;
  // moved off the page or clipped away (Standard Ebooks' titlepage: position:absolute; left:-999em)
  c.hidden = val('display') === 'none' || c.vis ||
    (!!d?.has('position') && cssHiddenOffPage({get: k => d.get(k)?.[0]}, c.size));
  // not inherited
  const len = prop => { const x = val(prop); return x && x !== 'auto' && x !== 'inherit' ? cssPx(x, c.size, 600) : null; };
  c.mt = len('margin-top');
  c.mb = len('margin-bottom');
  const ml = len('margin-left'), pl = len('padding-left');
  c.ml = ml == null && pl == null ? null : (ml || 0) + (pl || 0);
  c.center = val('margin-left') === 'auto' && val('margin-right') === 'auto';
  c.pbBefore = /^(always|left|right|page)$/.test(val('page-break-before') || '');
  c.pbAfter = /^(always|left|right|page)$/.test(val('page-break-after') || '');
  v = val('vertical-align');
  const vl = v ? cssPx(v, c.size, c.size) : null;
  c.valign = /^(super|top|text-top)$/.test(v || '') || vl > 0 ? 'sup' :
    /^(sub|bottom|text-bottom)$/.test(v || '') || vl < 0 ? 'sub' : null;
  return c;
}

/** <font size> class (1..7) nearest to a px size. */
function mobiFontN(px) {
  let best = 3;
  for (let n = 1; n <= 7; n++)
    if (Math.abs(Math.log(px / FONT_PX[n])) < Math.abs(Math.log(px / FONT_PX[best]))) best = n;
  return best;
}
/** width/height attribute value for a px length (Calibre mobimlize_measure: pt below 1em). */
function mobiMeasure(px) {
  return px < 0.5 ? '0pt' : px < 16 ? `${Math.round(px * 0.75)}pt` : `${Math.round(px / 16)}em`;
}

const MOBI_PAGEBREAK = 'epub2mobi:pagebreak';  // comment placeholder, becomes <mbp:pagebreak/>
// Element nesting mobiMarkup rewrites (it recurses per level; HTML parsing caps trees at 512)
const MOBI_MAX_DEPTH = 512;

/**
 * Rewrite the chapter body into MOBI 6 markup using cascade.decl (see the section comment)
 * and return its serialisation. Changes the DOM: call it after the KF8 content is taken.
 */
function mobiMarkup(doc, body, decl) {
  const mk = tag => doc.createElementNS(XHTML_NS, tag);
  const isXhtml = n => n.namespaceURI === XHTML_NS || n.namespaceURI == null;
  const isBlock = n => n.nodeType === 1 && isXhtml(n) && MOBI_BLOCK.has(n.localName.toLowerCase());
  const hasInline = el => [...el.childNodes].some(n =>
    n.nodeType === 3 ? /\S/.test(n.data) : n.nodeType === 1 && !isBlock(n));
  const rename = (el, tag) => {
    const n = mk(tag);
    // an attribute without namespace keeps its qualified name (text/html chapters: epub:type,
    // xml:lang, xmlns:x are plain names there; setAttributeNS(null, "epub:type") throws)
    for (const a of [...el.attributes])
      a.namespaceURI ? n.setAttributeNS(a.namespaceURI, a.name, a.value) : n.setAttribute(a.name, a.value);
    while (el.firstChild) n.appendChild(el.firstChild);
    el.replaceWith(n);
    return n;
  };
  // A hidden element goes; its link/TOC targets (aid + id/name) stay as empty anchors (an
  // empty text node keeps the XML serialiser from writing <a/>, which HTML reads as open)
  const hide = el => {
    for (const e of [el, ...el.getElementsByTagName('*')]) {
      if (!e.hasAttribute('aid') || !(e.hasAttribute('id') || e.hasAttribute('name'))) continue;
      const a = mk('a');
      a.setAttribute('aid', e.getAttribute('aid'));
      a.appendChild(doc.createTextNode(''));
      el.parentNode.insertBefore(a, el);
    }
    el.remove();
  };
  const wrapRuns = (el, wr, wrapped) => {
    let run = [];
    const flush = () => {
      if (run.some(n => n.nodeType === 1 || (n.nodeType === 3 && /\S/.test(n.data)))) {
        let outer = null, inner = null;
        for (const [t, attrs] of wr) {
          const w = mk(t);
          made.push(w);
          for (const k in attrs || {}) w.setAttribute(k, attrs[k]);
          if (inner) inner.appendChild(w); else outer = w;
          inner = w;
        }
        el.insertBefore(outer, run[0]);
        for (const n of run) { inner.appendChild(n); wrapped.add(n); }
      }
      run = [];
    };
    for (const n of [...el.childNodes]) { if (isBlock(n)) flush(); else run.push(n); }
    flush();
  };

  const made = [];  // inline wrappers created (see the end)
  let pendV = 0, pendVA = false, pendBreak = false, seen = false;
  // c: computed style of el; ms: what the markup around el already shows
  const content = (el, tag, c, ms) => {
    const block = MOBI_BLOCK.has(tag);
    let outer = el;
    if (block && el !== body) {
      if (c.center) c.align = 'center';
      // MOBI has no hanging indent: a negative text-indent is taken off the left margin
      // (Calibre: indent < 0 and |indent| < left → left += indent, indent = 0)
      let ml = c.ml, indent = c.indent;
      if (indent != null && indent < 0) { if (ml) ml = Math.max(0, ml + indent); indent = 0; }
      if (c.pbBefore && seen) pendBreak = true;
      if (c.mt != null) { pendV = Math.max(pendV, c.mt); pendVA = true; }
      if (MOBI_ALIGN.has(tag) && c.align) el.setAttribute('align', c.align);
      if (hasInline(el)) {   // a paragraph: it takes the pending vertical space
        if (MOBI_PARA.has(tag)) {
          if (pendVA) el.setAttribute('height', mobiMeasure(Math.min(pendV, 32)));
          if (indent != null) el.setAttribute('width', mobiMeasure(Math.min(indent, 160)));
        }
        pendV = 0; pendVA = false;
      }
      if (MOBI_QUOTE.has(tag) && ml != null && ml >= 8) {
        for (let k = Math.min(3, Math.max(1, Math.round(ml / 32))); k > 0; k--) {
          const bq = mk('blockquote');
          outer.parentNode.insertBefore(bq, outer);
          bq.appendChild(outer);
          outer = bq;
        }
      }
      if (pendBreak) { outer.parentNode.insertBefore(doc.createComment(MOBI_PAGEBREAK), outer); pendBreak = false; }
    }
    // inline formatting the markup does not show yet, outer → inner
    const wr = [], inner = {...ms};
    if (!block && c.valign && tag !== 'sup' && tag !== 'sub') { wr.push([c.valign]); inner.size *= 0.83; }
    const n = mobiFontN(c.size), font = {};
    if (n !== mobiFontN(inner.size)) { font.size = String(n); inner.size = FONT_PX[n]; }
    if (c.color && c.color !== inner.color) { font.color = c.color; inner.color = c.color; }
    if (font.size || font.color) wr.push(['font', font]);
    if (c.weight >= 600 && !inner.bold) { wr.push(['b']); inner.bold = true; }
    if (c.italic && !inner.italic) { wr.push(['i']); inner.italic = true; }
    if (c.u && !inner.u) { wr.push(['u']); inner.u = true; }
    if (c.s && !inner.s) { wr.push(['s']); inner.s = true; }
    const kids = [...el.childNodes], wrapped = new Set();
    if (wr.length && !MOBI_NO_TEXT.has(tag) && !MOBI_VOID.has(tag)) wrapRuns(el, wr, wrapped);
    for (const k of kids) {
      if (k.nodeType === 3) { if (/\S/.test(k.data)) seen = true; }
      else if (k.nodeType === 1) visit(k, c, wrapped.has(k) ? inner : ms);
    }
    if (block) {
      if (c.mb != null) { pendV = Math.max(pendV, c.mb); pendVA = true; }
      if (c.pbAfter && seen) pendBreak = true;
    }
  };
  let level = 0;  // element nesting: beyond MOBI_MAX_DEPTH a subtree is left as is
  const visit = (el, pc, ms) => {
    if (!isXhtml(el) || level >= MOBI_MAX_DEPTH) { seen = true; return; }   // svg, math: as is
    let tag = el.localName.toLowerCase();
    const c = mobiComputed(tag, decl.get(el), pc);
    // the HTML hidden attribute (UA display:none) unless the cascade sets a display
    if (c.hidden || (el.hasAttribute('hidden') && !decl.get(el)?.has('display'))) { hide(el); return; }
    // the style attribute is flattened like the sheets: a reader that still applies it (Calibre's
    // MOBI reader does) would add its margins/padding to the markup's (e.g. a second indent)
    el.removeAttribute('style');
    if (tag === 'img') seen = true;
    // a tag whose look the CSS cancels becomes a <span>
    if (((tag === 'b' || tag === 'strong') && c.weight < 600 && !ms.bold) ||
        (MOBI_ITALIC.has(tag) && tag !== 'address' && !c.italic && !ms.italic) ||
        (MOBI_DECO[tag] === 'u' && !c.u) || (MOBI_DECO[tag] === 's' && !c.s)) {
      el = rename(el, 'span');
      tag = 'span';
    }
    const mt = {...ms, size: ms.size * (MOBI_SIZE[tag] || 1)};
    if (MOBI_BOLD.has(tag)) mt.bold = true;
    if (MOBI_ITALIC.has(tag)) mt.italic = true;
    if (MOBI_DECO[tag]) mt[MOBI_DECO[tag]] = true;
    if (tag === 'font') {
      const s = el.getAttribute('size'), col = el.getAttribute('color');
      if (/^[1-7]$/.test(s || '')) mt.size = FONT_PX[+s];
      if (col && cssColor(col)) mt.color = cssColor(col);
    }
    level++;
    try { content(el, tag, c, mt); } finally { level--; }
  };

  const root = {size: 16, weight: 400, italic: false, u: false, s: false, align: null, indent: null,
                color: null, vis: false};
  const html = doc.documentElement;
  const bodyC = mobiComputed('body', decl.get(body), mobiComputed('html', decl.get(html), root));
  content(body, 'body', bodyC, {bold: false, italic: false, u: false, s: false, size: 16, color: null});
  // a wrapper whose run lost all its content (hidden elements removed after wrapping) goes
  for (const w of made.reverse()) {
    if (w.isConnected && !w.firstElementChild && !/\S/.test(w.textContent)) w.replaceWith(...w.childNodes);
  }
  return body.innerHTML.replaceAll(`<!--${MOBI_PAGEBREAK}-->`, '<mbp:pagebreak/>');
}

// ─── Kindle profile (KF8 CSS normalisation) ──────────────────────────────────
//
// Kindles render KF8 with a browser engine, but one that ignores much of the cascade
// (sibling, attribute and :not() selectors, @media/@supports/@namespace), has its own UA
// defaults, adds the author's body side margins to its own and keeps pretty-print
// whitespace, &nbsp; runs and trailing <br>s / empty paragraphs as visible gaps. So for
// KF8 (parseEpub opts.css 'profile', the default) the author sheets are not written as
// flows; as Calibre's flatcss (CSSFlattener) does, the cascade is baked per element into
// one generated class, and the markup is tidied, on a clone of the chapter body (the MOBI
// v6 markup is made from the original DOM, so it does not change):
//   1. cascade: the chapter's sheets as for MOBI (mobiCssRules/mobiCascade) with the KF8
//      profile (media all/screen/amzn-kf8, the same 600 × 800 light screen; @supports by
//      CSS.supports; @layer inlined; @import followed; @page/@namespace ignored; @font-face
//      without a non-data url() kept) and every property (kpDecls: shorthands expanded to
//      longhands; values with calc()/var()/env()/min()/max()/clamp() or viewport units, and
//      values CSS.supports rejects for a property it knows, are ignored before the cascade,
//      so an earlier fallback wins). !important decides the cascade and is not written.
//      Each element's winning declarations become a class kpN (identical sets share one,
//      book-wide) that replaces its class attribute; style="" goes. ::before/::after (with
//      content), ::first-letter, ::first-line and ::marker rules give the element a second
//      class, .kpN:first-letter{…}. Inherited properties are not copied to descendants.
//      Elements outside XHTML (SVG, MathML) get the class added and keep class/style
//      (their own <style> may select on them), and none of the rules below; inside an <svg>
//      that has its own <style> nothing is baked. `revert` wins the cascade but writes nothing
//      (the pinned/UA value or inheritance applies), `unset` becomes inherit/initial. Elements nested deeper than
//      KP_MAX_DEPTH keep their markup but lose their (now undefined) author classes.
//   2. the sheet starts with explicit element defaults (KP_DEFAULTS: the browser UA values;
//      no list-style-type, so <ol type>/<ul type> work; p text-indent:0): classes override them
//      by specificity. Presentational attributes the defaults would cancel (<hr size color
//      noshade align>, <table cellpadding> on its cells) go into the element's class when
//      the cascade sets nothing for that property (kpPresentational).
//      UA display rules the pinned defaults would beat are baked: [hidden] → display:none when
//      the cascade sets no display; the children of a closed <details> but its summary →
//      display:none (summary's own display is not pinned: list-item in browsers).
//      A font family whose @font-face is dropped (url(): fonts are not embedded) keeps its
//      look: the face's italic/bold/small caps (descriptors, else the src file name) go into
//      the class (kpFaceLook), and a generic family is appended.
//   3. html/body: margin-left/right and padding-left/right 0 (the device owns the page
//      side margins); the classes go on the skeleton <html>/<body>.
//      A winning `all` resets the longhands it beats and is itself never written (older Kindle
//      engines ignore it): the explicit values stand in for it (kpAllExplicit: display, the
//      longhands the pinned defaults give the tag and, for initial, the inherited properties a
//      parent's class sets; initial → concrete initial values, inherit → inherit, unset → inherit
//      for inherited properties else initial; revert → nothing).
//   4. whitespace outside pre (white-space pre/pre-wrap/pre-line/break-spaces, inherited;
//      pre/listing/textarea…): ASCII whitespace runs collapse to one space (never U+00A0)
//      and are dropped at the start/end of a block's lines (block edges, around <br>, next
//      to a nested block) and after another collapsible space, as CSS renders it (at a <br>
//      one space stays before it when the source separated the words there). A run of
//      ≥ 2 U+00A0 (and spaces) opening a p/div/li/dd/dt/h1-h6 with text after it and no
//      block inside becomes text-indent: 0.25em per U+00A0 (about a word space), unless the
//      block has its own non-zero text-indent. nbsp after a <br> or mid-text stays.
//   5. empty p/div (no element child, only ASCII whitespace) that is not a link/TOC target
//      (no id/name, not the chapter's first aid) and whose class has no border, background,
//      height/min-height, width, clear, page break or vertical padding, and whose vertical
//      margins do not exceed its neighbours' (they would collapse into them; else a spacer)
//      is dropped (also one displayed inline) (<p>&nbsp;</p>, <p><br/></p> and a whitespace-only p in a
//      white-space:pre* context, a stanza gap, stay); a <br> ending a p/div/li/h1-h6/
//      blockquote/dd/dt right after text/inline content is dropped unless it has clear or a
//      page break; a <br> whose class hides it (display:none) is dropped; whitespace-only text
//      between SVG elements (not in text/tspan/title/desc/style) is emptied.
//   6. line-height below 1.2 (unitless, em/rem, %) → 1.2 / 1.2em / 120%; px/pt/… dropped; on
//      block-level elements only (kpIsBlock). An inline element (sup, sub, span, a…) keeps its
//      value (sup{line-height:0} stops note refs from stretching a line); there an absolute
//      line-height up to 1.2× its own font size becomes em of that size, a larger one is dropped.
//   7. position/top/left/right/bottom/z-index dropped on elements with text (absolute/fixed
//      and visually hidden, ≥ 500px off the page or clipped to ≤ 1px: kpVisuallyHidden,
//      becomes display:none). float (with its clear/width) is kept as authored on every
//      element: KF8 renders floats (figleft/figright captions, sidenotes, drop caps). An
//      absolute/fixed element, or one with class pagenum/pageno/page-number/pb, that holds no
//      image and only a page number of ≤ 12 chars ("12", "[Pg 12]", "p. xiv", kpPageMarker)
//      becomes display:none instead of flowing inline (its id stays reachable).
//   8. font-size in px/pt/pc/in/cm/mm/rem → em of the parent's computed size (16px root),
//      3 decimals; keywords, % and em stay.
// Any exception in a chapter's pass makes that chapter fall back to the author sheets as
// flows ('author' mode), never a failed conversion.

// Element defaults: the browsers' UA values (Chromium/WebKit html.css, the reference look),
// which match calibre's resources/templates/html.css (Mozilla's) except blockquote (1em
// 40px, not 1em), hr (no extra height: 2px) and th (centred); pre is pre-wrap rather than the
// UA's pre (long lines wrap on a small screen). p text-indent:0 is pinned too (kpNormalise
// writes text-indent:inherit on a p inside an indented ancestor).
const KP_DEFAULTS =
  'p{display:block;margin:1em 0;text-indent:0}\n' +
  'blockquote{display:block;margin:1em 40px}\n' +
  'h1{display:block;font-size:2em;font-weight:bold;margin:.67em 0}\n' +
  'h2{display:block;font-size:1.5em;font-weight:bold;margin:.83em 0}\n' +
  'h3{display:block;font-size:1.17em;font-weight:bold;margin:1em 0}\n' +
  'h4{display:block;font-weight:bold;margin:1.33em 0}\n' +
  'h5{display:block;font-size:.83em;font-weight:bold;margin:1.67em 0}\n' +
  'h6{display:block;font-size:.67em;font-weight:bold;margin:2.33em 0}\n' +
  'ul,ol{display:block;margin:1em 0;padding-left:40px}\n' +
  'ul ul,ul ol,ol ul,ol ol{margin-top:0;margin-bottom:0}\n' +
  'dd{display:block;margin-left:40px}\n' +
  'hr{display:block;border:1px inset;margin:.5em auto;color:gray;overflow:hidden}\n' +
  'td{display:table-cell;padding:1px}\nth{display:table-cell;font-weight:bold;text-align:center;padding:1px}\n' +
  'pre{display:block;font-family:monospace;white-space:pre-wrap;margin:1em 0}\n' +
  'address{display:block;font-style:italic}\n' +
  'section,article,aside,nav,header,footer,main,figure,figcaption,hgroup,details{display:block}\n';

const KP_SIDES = ['top', 'right', 'bottom', 'left'];
// values Kindle cannot compute: calc() & co (also -webkit-calc()), viewport units
const KP_BAD_VALUE_RE = /(?:^|[^\w-])(?:-[a-z]+-)?(?:calc|var|env|min|max|clamp)\s*\(|\d(?:vh|vw|vmin|vmax|[sld]v[hw])\b/i;
const KP_GLOBAL_RE = /^(inherit|initial|unset|revert|revert-layer)$/i;
const KP_INHERITED = new Set(['color', 'font-family', 'font-size', 'font-style', 'font-variant', 'font-weight',
  'font-stretch', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-indent', 'text-transform',
  'white-space', 'visibility', 'list-style-type', 'list-style-position', 'list-style-image', 'hyphens',
  'orphans', 'widows', 'direction', 'quotes', 'border-collapse', 'border-spacing', 'caption-side', 'cursor',
  'empty-cells', 'text-shadow', 'word-wrap', 'overflow-wrap', 'word-break', 'text-align-last',
  'font-kerning', 'font-feature-settings', 'tab-size', 'writing-mode']);
const KP_BORDER_STYLE_RE = /^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/i;
const KP_POSITION = ['position', 'top', 'left', 'right', 'bottom', 'z-index'];
const KP_PARA = new Set(['p', 'div', 'li', 'dd', 'dt', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const KP_TRAILING_BR = new Set([...KP_PARA, 'blockquote']);
const KP_PRE_TAGS = new Set(['pre', 'listing', 'textarea', 'plaintext', 'xmp']);
const KP_PRE_WS_RE = /^(pre|pre-wrap|pre-line|break-spaces)$/;
// inline content a block's line cannot see into (whitespace next to it is kept)
const KP_ATOMIC = new Set(['img', 'video', 'audio', 'object', 'embed', 'iframe', 'input', 'textarea', 'select',
  'canvas', 'button', 'picture', 'svg', 'math']);
const KP_BLOCK_DISPLAY_RE = /^(block|list-item|table|table-[\w-]+|flex|grid|flow-root|run-in)$/;
const KP_INLINE_BLOCK_RE = /^inline-(block|table|flex|grid)$/;
// an empty p/div with one of these is a deliberate box or break: kept
const KP_KEEP_EMPTY_RE = /^(border|background|height$|min-height$|width$|clear$|page-break-|break-)/;
const KP_ZERO_RE = /^(?:[+-]?0*\.?0+[a-z%]*|initial)$/i;  // a zero length (text-indent:0)
/** an empty p/div with these declarations is a box or break (padding: a spacer) */
const kpKeepEmpty = out => [...out.keys()].some(k => KP_KEEP_EMPTY_RE.test(k)) ||
  ['padding-top', 'padding-bottom'].some(k => { const v = (out.get(k) || '').trim(); return v && !/^(?:[+-]?0*\.?0+[a-z%]*|auto|initial|inherit|unset)$/i.test(v); });
// vertical margins (em) the pinned defaults / UA give a block without its own
const KP_UA_VMARGIN = dict({p: 1, blockquote: 1, h1: .67, h2: .83, h3: 1, h4: 1.33, h5: 1.67, h6: 2.33,
  ul: 1, ol: 1, dl: 1, pre: 1, hr: .5, figure: 1, menu: 1});
const KP_PSEUDO_SEL = dict({'before': ':before', 'after': ':after', 'first-letter': ':first-letter',
  'first-line': ':first-line', 'marker': '::marker'});
const ASCII_WS_RE = /[ \t\n\r\f]+/g;
const SVG_NS = 'http://www.w3.org/2000/svg';
const KP_SVG_TEXT = new Set(['text', 'tspan', 'textPath', 'title', 'desc', 'style', 'script', 'foreignObject']);
const HAS_TEXT_RE = /[^ \t\n\r\f]/;

/** Words of a CSS value (split on whitespace outside (), [] and strings). */
function cssWords(v) { return cssSplit(v.replace(/\s+/g, ' ').trim(), ' ').filter(Boolean); }

const _kpSupports = new Map();  // "prop:value" → CSS.supports verdict (cache)
/** Can the engine use value v for prop? true for a property CSS.supports does not know at
 *  all (vendor/Kindle properties such as -webkit-hyphens, adobe-hyphenate: kept). */
function kpSupported(prop, v) {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return true;
  const k = prop + ':' + v;
  let r = _kpSupports.get(k);
  if (r === undefined) {
    try { r = !CSS.supports(prop, 'inherit') || CSS.supports(prop, v); } catch(e) { r = true; }
    _kpSupports.set(k, r);
  }
  return r;
}

/** Declarations of a rule body for the Kindle profile: [[prop, value | null, important]],
 *  shorthands expanded to longhands (null: reset to the initial value, nothing written),
 *  url()s of manifest images rewritten to kindle:embed (relative to baseDir). */
function kpDecls(body, baseDir, imageByPath) {
  const out = [];
  for (const d of cssSplit(body || '', ';')) {
    const k = d.indexOf(':');
    if (k < 0) continue;
    const prop = d.slice(0, k).trim().toLowerCase();
    let v = d.slice(k + 1).trim();
    const imp = /!\s*important\s*$/i.test(v);
    if (imp) v = v.replace(/!\s*important\s*$/i, '').trim();
    v = v.replace(/\s+/g, ' ');
    if (!v || !/^-?[a-z][a-z0-9-]*$/.test(prop) || KP_BAD_VALUE_RE.test(v) || !kpSupported(prop, v)) continue;
    if (/url\(/i.test(v)) v = v.replace(CSS_URL_RE, (m, a, b, c) => {
      const u = (a ?? b ?? c ?? '').trim();
      if (!u || /^(?:[a-z][a-z0-9+.-]*:|#)/i.test(u)) return m;  // data:, http:, #svg-paint
      const img = imageByPath?.get(joinPath(baseDir, u.split(/[?#]/)[0]));
      return img ? `url(kindle:embed:${kindleEmbed(img.idx + 1)}?mime=${img.mt})` : m;
    });
    // unset → inherit/initial (`all: unset` stays: kpWinners resolves it per longhand); revert (the UA
    // value) → null: it wins the cascade but nothing is written, so the pinned/UA value (or
    // inheritance) applies
    kpExpand(prop, v, (p, x) => out.push([p, x != null && /^(revert|revert-layer)$/i.test(x) ? null
      : x != null && /^unset$/i.test(x) && p !== 'all' ? (KP_INHERITED.has(p) ? 'inherit' : 'initial') : x, imp]));
  }
  return out;
}

/** Longhands of one declaration: add(prop, value | null) for each. */
function kpExpand(prop, v, add) {
  const kw = KP_GLOBAL_RE.test(v) ? v.toLowerCase() : null;
  const box = () => {
    if (kw) return [kw, kw, kw, kw];
    const t = cssWords(v);
    if (!t.length || t.length > 4) return null;
    const [a, b = a, c = a, d = b] = t;
    return [a, b, c, d];
  };
  const border = () => {  // {w, s, c}, null for what the shorthand resets
    if (kw) return {w: kw, s: kw, c: kw};
    const r = {w: null, s: null, c: null};
    for (const t of cssWords(v)) {
      const key = KP_BORDER_STYLE_RE.test(t) ? 's' : /^(thin|medium|thick)$/i.test(t) || /^[+-]?[\d.]/.test(t) ? 'w' : 'c';
      if (r[key] != null) return null;
      r[key] = t;
    }
    return r;
  };
  let m;
  switch (prop) {
    case 'margin': case 'padding': {
      const b = box();
      if (b) KP_SIDES.forEach((s, i) => add(`${prop}-${s}`, b[i]));
      return;
    }
    case 'border-width': case 'border-style': case 'border-color': {
      const b = box();
      if (b) KP_SIDES.forEach((s, i) => add(`border-${s}-${prop.slice(7)}`, b[i]));
      return;
    }
    case 'border': case 'border-top': case 'border-right': case 'border-bottom': case 'border-left': {
      const b = border();
      if (b) for (const s of prop === 'border' ? KP_SIDES : [prop.slice(7)]) {
        add(`border-${s}-width`, b.w); add(`border-${s}-style`, b.s); add(`border-${s}-color`, b.c);
      }
      return;
    }
    case 'font': {
      const names = ['font-style', 'font-variant', 'font-weight', 'font-size', 'line-height', 'font-family'];
      if (kw) { for (const n of names) add(n, kw); return; }
      m = /^((?:(?:normal|italic|oblique|small-caps|bold|bolder|lighter|[1-9]00|(?:ultra-|extra-|semi-)?(?:condensed|expanded))\s+)*)((?:\d*\.?\d+[a-z%]*)|(?:xx?x?-)?(?:small|large)|medium|smaller|larger)(?:\s*\/\s*(\S+))?\s+(\S[\s\S]*)$/i.exec(v);
      if (!m) return;  // system font (caption, menu, …) or not understood
      let style = 'normal', variant = 'normal', weight = 'normal';
      for (const t of m[1].split(/\s+/).filter(Boolean)) {
        if (/^(italic|oblique)$/i.test(t)) style = t;
        else if (/^small-caps$/i.test(t)) variant = t;
        else if (/^(bold|bolder|lighter|[1-9]00)$/i.test(t)) weight = t;
      }
      [style, variant, weight, m[2], m[3] || 'normal', m[4].trim()].forEach((x, i) => add(names[i], x));
      return;
    }
    case 'list-style': {
      if (kw) { for (const n of ['type', 'position', 'image']) add('list-style-' + n, kw); return; }
      let type = null, pos = null, img = null, nones = 0;
      for (const t of cssWords(v)) {
        if (/^(inside|outside)$/i.test(t)) pos = t;
        else if (/^url\(/i.test(t)) img = t;
        else if (/^none$/i.test(t)) nones++;
        else type = t;
      }
      if (nones && !type) { type = 'none'; nones--; }
      if (nones && !img) img = 'none';
      add('list-style-type', type ?? 'disc'); add('list-style-position', pos ?? 'outside');
      add('list-style-image', img ?? 'none');
      return;
    }
    case 'background': {
      if (kw) { add('background-color', kw); add('background-image', kw); return; }
      if (cssSplit(v, ',').length > 1) { add('background', v); return; }  // layers: as is
      let color = null, image = null;
      const repeat = [], attach = [], pos = [];
      for (const t of cssWords(v)) {
        if (/^(none|url\(|[\w-]*gradient\()/i.test(t)) image = t;
        else if (/^(repeat|repeat-x|repeat-y|no-repeat|space|round)$/i.test(t)) repeat.push(t);
        else if (/^(scroll|fixed|local)$/i.test(t)) attach.push(t);
        else if (/^(left|right|top|bottom|center)$/i.test(t) || /^[+-]?[\d.]/.test(t) || t === '/' ||
                 /^(auto|cover|contain)$/i.test(t)) pos.push(t);
        else if (/^(border-box|padding-box|content-box|text)$/i.test(t)) continue;
        else color = t;
      }
      add('background-color', color); add('background-image', image);
      if (repeat.length) add('background-repeat', repeat.join(' '));
      if (attach.length) add('background-attachment', attach.join(' '));
      if (pos.length) {
        const [p, sz] = pos.join(' ').split(/\s*\/\s*/);
        if (p) add('background-position', p);
        if (sz) add('background-size', sz);
      }
      return;
    }
    case 'text-decoration': case 'text-decoration-line': {
      if (kw) { add('text-decoration', kw); return; }
      const lines = [];
      let style = null, color = null;
      for (const t of cssWords(v)) {
        if (/^(none|underline|overline|line-through|blink)$/i.test(t)) lines.push(t);
        else if (/^(solid|double|dotted|dashed|wavy)$/i.test(t)) style = t;
        else if (/^(auto|from-font)$/i.test(t) || /^[+-]?[\d.]/.test(t)) continue;  // thickness
        else color = t;
      }
      add('text-decoration', lines.join(' ') || 'none');
      if (prop === 'text-decoration') { add('text-decoration-style', style); add('text-decoration-color', color); }
      return;
    }
    case 'break-before': case 'break-after': case 'break-inside': {
      // the CSS 3 names of page-break-*, which older Kindles know
      const x = v.toLowerCase();
      const pb = prop === 'break-inside' ? (/^avoid(-page)?$/.test(x) ? 'avoid' : x === 'auto' ? 'auto' : null)
        : /^(left|right)$/.test(x) ? x : /^(page|always|recto|verso)$/.test(x) ? 'always'
        : /^avoid(-page)?$/.test(x) ? 'avoid' : x === 'auto' ? 'auto' : kw;
      if (pb) add('page-' + prop, pb);
      return;
    }
  }
  add(prop, v);
}

/** What a dropped @font-face (a url() font: not embedded) looks like, from its descriptors or,
 *  when those say normal, its src file name ("ACaslonPro-SemiboldItalic.otf"): {family
 *  (lower-cased), style, weight ('bold' for any weight ≥ 600, else null), variant (null:
 *  normal), generic}. */
function kpFontFaceInfo(body) {
  const d = new Map();
  for (const x of cssSplit(body || '', ';')) {
    const k = x.indexOf(':');
    if (k > 0) d.set(x.slice(0, k).trim().toLowerCase(), x.slice(k + 1).trim());
  }
  const family = (d.get('font-family') || '').replace(/^["']|["']$/g, '').trim();
  let style = /^(italic|oblique)\b/i.test(d.get('font-style') || '') ? 'italic' : null;
  const w = (d.get('font-weight') || '').trim().toLowerCase().split(/\s+/)[0];
  // semibold/demi (600) is written bold too: the face is dropped, and older Kindle engines
  // switch to bold only at 700/bold
  let weight = w === 'bold' || w === 'bolder' || (/^\d+$/.test(w) && +w >= 600) ? 'bold' : null;
  let variant = /small-caps/i.test(d.get('font-variant') || d.get('font-variant-caps') || '') ? 'small-caps' : null;
  const names = [...(d.get('src') || '').matchAll(/url\(\s*["']?([^"')]*)/gi)].map(m => m[1].split(/[?#]/)[0].split('/').pop());
  const words = (names[0] || '').replace(/\.[a-z0-9]+$/i, '').split(/[-_.\s]+/)
    .flatMap(t => t.match(/[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+/g) || []).map(t => t.toLowerCase());
  const has = (...t) => t.some(x => words.includes(x));
  if (!style && has('italic', 'it', 'oblique', 'ital')) style = 'italic';
  // the file name only when the descriptor says nothing (absent / normal), and never for a light name
  // (DemiLight, SemiLight, ExtraLight: "demi"/"semi" there do not mean bold)
  if (!weight && (!w || w === 'normal') && !has('light', 'thin', 'hairline') &&
      has('bold', 'semibold', 'demibold', 'demi', 'black', 'heavy', 'extrabold', 'ultrabold')) weight = 'bold';
  if (!variant && (has('sc', 'smallcaps') || words.join(' ').includes('small caps'))) variant = 'small-caps';
  const all = (family + ' ' + names.join(' ')).toLowerCase();
  const generic = /sans/.test(all) ? 'sans-serif' : /mono|courier|code/.test(all) ? 'monospace' : 'serif';
  return {family: family.toLowerCase(), style, weight, variant, generic};
}

/** a b c d → the shortest box shorthand value */
function kpBoxText([t, r, b, l]) {
  return l !== r ? `${t} ${r} ${b} ${l}` : b !== t ? `${t} ${r} ${b}` : r !== t ? `${t} ${r}` : t;
}

/** Declaration block text of a prop → value | null map: sorted (equal sets give equal text),
 *  four margin/padding sides written as margin/padding, complete border sides as border-*
 *  (or border when all four are equal); null values (resets) are not written. */
function kpSerialize(decls) {
  const out = new Map(decls);
  for (const boxName of ['margin', 'padding']) {
    const v = KP_SIDES.map(s => out.get(`${boxName}-${s}`));
    if (v.every(x => x != null) && (new Set(v).size === 1 || !v.some(x => KP_GLOBAL_RE.test(x)))) {
      for (const s of KP_SIDES) out.delete(`${boxName}-${s}`);
      out.set(boxName, kpBoxText(v));
    }
  }
  const parts = ['width', 'style', 'color'];
  const side = s => {   // shorthand text of a side whose three longhands are all set, else undefined
    const keys = parts.map(x => `border-${s}-${x}`);
    if (!keys.every(k => out.has(k))) return undefined;
    const vals = keys.map(k => out.get(k)).filter(x => x != null);
    if (vals.some(x => KP_GLOBAL_RE.test(x))) return vals.length === 3 && new Set(vals).size === 1 ? vals[0] : undefined;
    return vals.length ? vals.join(' ') : 'none';
  };
  const sides = KP_SIDES.map(side);
  const drop = s => { for (const x of parts) out.delete(`border-${s}-${x}`); };
  if (sides.every(x => x !== undefined) && new Set(sides).size === 1) {
    KP_SIDES.forEach(drop);
    out.set('border', sides[0]);
  } else sides.forEach((t, i) => { if (t !== undefined) { drop(KP_SIDES[i]); out.set(`border-${KP_SIDES[i]}`, t); } });
  return [...out].filter(([, v]) => v != null).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([p, v]) => `${p}:${v}`).join(';');
}

const kpNum = x => String(+x.toFixed(3));

/** Rule 8: font-size in absolute units / rem → em of the parent's size ps (root: rs);
 *  returns the element's computed size in px. */
function kpFontSize(out, tag, ps, rs) {
  const v = (out.get('font-size') || '').trim().toLowerCase();
  if (!v) return ps * (MOBI_SIZE[tag] || 1);
  if (v === 'inherit') return ps;
  if (v === 'initial') return 16;
  if (FONT_KW[v] != null) return FONT_KW[v];
  if (v === 'smaller') return ps / 1.2;
  if (v === 'larger') return ps * 1.2;
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|pt|pc|in|cm|mm|rem)$/.exec(v);
  const px = m && m[2] === 'rem' ? parseFloat(m[1]) * rs : cssPx(v, ps, ps);
  if (m && px != null && ps > 0) out.set('font-size', kpNum(px / ps) + 'em');
  return px ?? ps;
}

/** Is an element block-level: its display, else (inherit, none, unset) its tag? */
function kpIsBlock(disp, tag) {
  return KP_BLOCK_DISPLAY_RE.test(disp) ? true : KP_INLINE_BLOCK_RE.test(disp) || disp === 'inline' ? false : MOBI_BLOCK.has(tag);
}

/** Rule 6: line-height below 1.2 raised to 1.2, absolute line-heights dropped (block-level
 *  elements; an inline element keeps its value except an absolute one: em of its own size
 *  `size` px when ≤ 1.2×, else dropped). */
function kpLineHeight(out, block = true, size = 16) {
  const v = out.get('line-height');
  const m = v && /^([+-]?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i.exec(v.trim());
  if (!m) return;  // normal, inherit, …
  const n = parseFloat(m[1]), u = m[2].toLowerCase();
  if (!block) {
    if (/^(px|pt|pc|in|cm|mm)$/.test(u)) {
      const px = cssPx(v.trim(), size, size);
      if (px != null && size > 0 && px <= 1.2 * size + 1e-9) out.set('line-height', kpNum(px / size) + 'em');
      else out.delete('line-height');
    } else if (u === 'q') out.delete('line-height');
    return;
  }
  if (u === '' ? n < 1.2 : u === 'em' || u === 'rem' ? n < 1.2 : u === '%' ? n < 120 : false)
    out.set('line-height', u === '%' ? '120%' : '1.2' + u);
  else if (/^(px|pt|pc|in|cm|mm|q)$/.test(u)) out.delete('line-height');
}

const KP_MAX_DEPTH = MOBI_MAX_DEPTH;

/** Longhands the pinned element defaults (KP_DEFAULTS) give a tag, from the plain type
 *  selectors: Map<longhand, value>. */
const _kpTagDefaults = new Map();
function kpTagDefaults(tag) {
  if (!_kpTagDefaults.size) {
    for (const [, sel, body] of KP_DEFAULTS.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const props = new Map();
      for (const d of cssSplit(body, ';')) {
        const k = d.indexOf(':');
        if (k > 0) kpExpand(d.slice(0, k).trim(), d.slice(k + 1).trim(), (p, v) => { if (v != null) props.set(p, v); });
      }
      for (const t of sel.split(',')) if (/^[a-z][a-z0-9]*$/.test(t.trim())) {
        const cur = _kpTagDefaults.get(t.trim()) || new Map();
        for (const [p, v] of props) cur.set(p, v);
        _kpTagDefaults.set(t.trim(), cur);
      }
    }
  }
  return _kpTagDefaults.get(tag) || KP_NO_PROPS;
}
const KP_NO_PROPS = new Map();
// inherited properties whose value a parent's class (or a pinned default) can set: what
// `all: initial` on a descendant has to reset explicitly
const KP_INH_PROPS = ['font-size', 'font-weight', 'font-style', 'font-variant', 'font-family', 'line-height',
  'text-align', 'text-indent', 'color', 'letter-spacing', 'text-transform', 'white-space'];
const KP_INH_SET = new Set(KP_INH_PROPS);
const KP_NO_INH = new Set();
// the browser UA defaults of tags KP_DEFAULTS does not pin, which `all` has to reset too
const KP_UA_PROPS = dict({a: ['color', 'text-decoration'], b: ['font-weight'], strong: ['font-weight'],
  i: ['font-style'], em: ['font-style'], cite: ['font-style'], var: ['font-style'], dfn: ['font-style'],
  u: ['text-decoration'], ins: ['text-decoration'], s: ['text-decoration'], del: ['text-decoration'],
  strike: ['text-decoration'], sup: ['vertical-align', 'font-size'], sub: ['vertical-align', 'font-size'],
  small: ['font-size'], big: ['font-size'], code: ['font-family'], kbd: ['font-family'], samp: ['font-family'],
  tt: ['font-family'], center: ['text-align'], mark: ['background-color']});
// initial values written for `all: initial|unset` (concrete values: an engine that ignores `all`
// is likely to ignore the `initial` keyword too); margin-*/padding-* 0, border-*-style none.
// text-align: left (right in an rtl context) rather than start. color and font-family are never
// given a value (black can vanish in a dark theme, a family overrides the reader's font): `initial`
// writes inherit for them (kpAllExplicit)
const KP_INITIAL = dict({display: 'inline', 'font-size': 'medium', 'font-weight': 'normal', 'font-style': 'normal',
  'font-variant': 'normal', 'line-height': 'normal', 'text-align': 'left', 'text-indent': '0', 'letter-spacing': 'normal',
  'text-transform': 'none', 'white-space': 'normal', overflow: 'visible', 'text-decoration': 'none',
  'vertical-align': 'baseline', 'background-color': 'transparent'});
const kpInitial = p => KP_INITIAL[p] ?? (/^(margin|padding)-/.test(p) ? '0' : /^border-\w+-style$/.test(p) ? 'none' : undefined);

/** What `all: initial|inherit|unset` writes for an element of tag (older Kindle engines ignore
 *  `all`): Map<longhand, value> for display, the longhands the pinned defaults give the tag, the
 *  UA defaults of unpinned tags (KP_UA_PROPS) and, for initial, the inherited properties (inh: a
 *  Set) a parent's class sets. initial: their initial values (none for border widths/colors: the
 *  style is none; text-align right when rtl); inherit: inherit; unset: inherit for inherited
 *  properties, else initial. color and font-family, when the tag sets them, are `inherit` for
 *  initial too (never black/serif: dark themes, the reader's font). */
function kpAllExplicit(kw, tag, inh, rtl) {
  const props = new Set(['display', ...kpTagDefaults(tag).keys(), ...(KP_UA_PROPS[tag] || [])]);
  if (kw === 'initial') for (const p of inh || KP_NO_INH) if (p !== 'color' && p !== 'font-family') props.add(p);
  const out = new Map();
  for (const p of props) {
    const v = kw === 'inherit' || (kw === 'unset' && KP_INHERITED.has(p)) || p === 'color' || p === 'font-family' ? 'inherit'
      : p === 'text-align' && rtl ? 'right' : kpInitial(p);
    if (v != null) out.set(p, v);
  }
  return out;
}

/** prop → value of the winning declarations d (mobiCascade). A winning `all` resets every
 *  longhand that lost to it (importance, specificity, order): those are not written, and
 *  `all` itself is never written (older Kindle engines ignore it): ctx {tag, inh} gives the
 *  explicit values of kpAllExplicit (rtl: its text-align) for the longhands no winner sets. Without ctx (SVG
 *  elements) the longhands are just reset. */
function kpWinners(d, ctx) {
  const out = new Map();
  const all = d?.get('all');
  const beats = (x, y) => x[1] !== y[1] ? x[1] > y[1] : x[2] !== y[2] ? x[2] > y[2] : x[3] > y[3];
  for (const [k, e] of d || []) {
    if (k === 'all') continue;
    if (all && k !== 'direction' && k !== 'unicode-bidi' && !beats(e, all)) continue;
    out.set(k, e[0]);
  }
  const kw = ctx && all && /^(initial|inherit|unset)$/i.exec((all[0] || '').trim())?.[1].toLowerCase();
  if (kw) for (const [p, v] of kpAllExplicit(kw, ctx.tag, ctx.inh, ctx.rtl)) if (!out.has(p)) out.set(p, v);
  return out;
}

/** HTML presentational attributes the pinned defaults (KP_DEFAULTS) would override, as
 *  declarations of the element's class when the cascade sets nothing for that property
 *  (Kindle ignores attribute selectors): <hr size color noshade align>, the cellpadding of
 *  the nearest <table> on its td/th. (ol/ul type: no list-style-type is pinned.) */
function kpPresentational(el, tag, out, cellpadding) {
  const set = (k, v) => { if (!out.has(k)) out.set(k, v); };
  if (tag === 'hr') {
    const size = /^\s*(\d+)/.exec(el.getAttribute('size') || '')?.[1];
    if (size) set('height', `${size}px`);
    const color = (el.getAttribute('color') || '').trim();
    if (color && !/[;{}"']/.test(color)) {
      set('color', color);
      for (const s of KP_SIDES) set(`border-${s}-color`, color);
      set('background-color', color);
    }
    if (el.hasAttribute('noshade')) for (const s of KP_SIDES) set(`border-${s}-style`, 'solid');
    const align = (el.getAttribute('align') || '').trim().toLowerCase();
    if (align === 'left') { set('margin-left', '0'); set('margin-right', 'auto'); }
    else if (align === 'right') { set('margin-left', 'auto'); set('margin-right', '0'); }
  } else if ((tag === 'td' || tag === 'th') && cellpadding != null) {
    for (const s of KP_SIDES) set(`padding-${s}`, `${cellpadding}px`);
  }
}

/** Italic/bold/small caps a book expresses only by a font family whose @font-face is dropped
 *  (a url() font: "schreefI" = ACaslonPro-Italic.otf): the face's look (kpFontFaceInfo) goes
 *  into font-style/-weight/-variant where the element sets none (its own family) or says
 *  normal (one face per family: the glyphs do not change with it), and a generic family is
 *  appended to a list without one. Returns the element's computed first family (lower-cased). */
function kpFaceLook(out, inherited, faces) {
  const v = out.get('font-family');
  const own = v != null && !/^(inherit|initial|unset)$/i.test(v.trim());
  const family = own ? cssSplit(v, ',')[0].trim().replace(/^["']|["']$/g, '').trim().toLowerCase() : inherited;
  const face = family && faces?.get(family);
  if (!face) return family;
  for (const [prop, x] of [['font-style', face.style], ['font-weight', face.weight], ['font-variant', face.variant]]) {
    if (!x) continue;
    const cur = out.get(prop);
    if (cur == null ? own : /^(normal|initial)$/i.test(cur.trim())) out.set(prop, x);
  }
  if (own && !cssSplit(v, ',').some(f => /^(serif|sans-serif|monospace|cursive|fantasy|system-ui)$/i.test(f.trim())))
    out.set('font-family', `${v.trim()}, ${face.generic}`);
  return family;
}

/** Is an absolute/fixed element hidden (kpVisuallyHidden)? out.get(prop) → value; shared by
 *  the Kindle profile (display:none) and MOBI v6 (element removed). */
function cssHiddenOffPage(out, size) {
  return /^(absolute|fixed)$/i.test((out.get('position') || '').trim()) && kpVisuallyHidden(out, size);
}

/** Does a positioned element hide itself (moved ≥ 500px off the page, clip: rect() of at most
 *  1px, clip-path inset(≥ 50%) / circle(0), or width/height ≤ 1px with overflow hidden)? */
function kpVisuallyHidden(out, size) {
  const px = k => cssPx((out.get(k) || '').trim(), size, 600);
  if (['left', 'top', 'right', 'bottom'].some(k => (px(k) ?? 0) <= -500)) return true;
  const clip = /^rect\(([^)]*)\)$/i.exec((out.get('clip') || '').trim());
  if (clip && clip[1].split(/[\s,]+/).filter(Boolean).every(v => /^auto$/i.test(v) ? false : (cssPx(v, size, 600) ?? 2) <= 1)) return true;
  const cp = (out.get('clip-path') || '').trim().toLowerCase();
  if (/^inset\(\s*(?:5\d|[6-9]\d|100)(?:\.\d+)?%/.test(cp) || /^circle\(\s*0(?:px|%)?\s*(?:at\b|\))/.test(cp)) return true;
  const tiny = k => { const v = px(k); return v != null && v <= 1; };
  return (tiny('width') || tiny('height')) && /^(hidden|clip)$/i.test((out.get('overflow') || '').trim());
}

const KP_PAGENUM_CLASS_RE = /(?:^|\s)(?:pagenum|pageno|page-number|pb)(?:\s|$)/i;
const KP_PAGENUM_TEXT_RE = new RegExp('^[\\[{(]?\\s*(?:(?:p|pg|page|pp)\\.?\\s*)?(?:\\d{1,6}|' +
  '(?=[ivxlcdm])m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3}))\\s*[\\]})]?$', 'i');

/** Is an element a page-number marker: text of at most 12 characters like "12", "[Pg 12]", "p. xiv",
 *  without an image, that is absolutely/fixed positioned or has a page-number class (pagenum,
 *  pageno, page-number, pb; not inside a cell, list item or link)? out: its winning declarations. */
function kpPageMarker(el, out) {
  const t = el.textContent.trim();
  if (!t || t.length > 12 || !KP_PAGENUM_TEXT_RE.test(t)) return false;
  if (el.querySelector('img, image, svg, object, video, canvas')) return false;
  if (/^(absolute|fixed)$/i.test((out.get('position') || '').trim())) return true;
  // by class only: not a table/list cell or a link's text, where a page number is a real
  // reference (Gutenberg's list of illustrations: <td class="pageno">8</td>)
  return KP_PAGENUM_CLASS_RE.test(el.getAttribute('class') || '') &&
         !el.closest('a[href], td, th, li, dd, dt');
}

/**
 * The Kindle profile pass of one chapter (see the section comment) on a clone of body:
 * returns {content, htmlClass, bodyClass}. cascade: mobiCascade() with the KF8 profile
 * (matched on the untouched chapter DOM); reg: the book's class registry
 * {classes: Map<key, name>, sheet: string[] (the rules)}, added to only when the pass succeeds.
 */
function kpNormalise(doc, body, cascade, firstAid, reg) {
  const html = doc.documentElement;
  const clone = body ? body.cloneNode(true) : null;
  const pending = new Map();  // key → class name, new in this chapter
  const nameOf = (pseudo, text) => {
    const key = pseudo + '\0' + text;
    let n = reg.classes.get(key) ?? pending.get(key);
    if (!n) pending.set(key, n = 'kp' + (reg.classes.size + pending.size + 1));
    return n;
  };
  const isHtml = n => n.namespaceURI === XHTML_NS || n.namespaceURI == null;
  const firstAidStr = String(firstAid);

  // Pass A (top-down, on the clone in step with the original): winning declarations with
  // rules 3, 6, 7, 8 applied, and what the later passes need to know.
  const info = new Map();  // clone element → {out, ps, tag, html, block, container, pre, size}
  const containers = [];   // XHTML block containers, children before parents
  const declsOf = (el, tag, p, rs, isRoot) => {
    // reading direction (an `all: initial` text-align is right in rtl): direction, else the dir attribute
    const dir = (cascade.decl.get(el)?.get('direction')?.[0] || el.getAttribute('dir') || '').trim().toLowerCase();
    const rtl = dir === 'rtl' ? true : dir === 'ltr' ? false : !!p.rtl;
    const out = kpWinners(cascade.decl.get(el), {tag, inh: p.inh, rtl});
    const size = kpFontSize(out, tag, p.size, rs);
    const disp = (out.get('display') || '').trim().toLowerCase();
    // inline-block/-table boxes lay out their own lines: the floor applies inside them too
    kpLineHeight(out, isRoot || kpIsBlock(disp, tag) || KP_INLINE_BLOCK_RE.test(disp), size);
    if (isRoot) for (const k of ['margin-left', 'margin-right', 'padding-left', 'padding-right']) out.set(k, '0');
    return {out, size, rtl};
  };
  // inherited properties set on an element or an ancestor (by its class or a pinned default)
  const inhOf = (out, tag, pinh) => {
    let inh = pinh;
    const add = k => { if (!inh.has(k)) { if (inh === pinh) inh = new Set(pinh); inh.add(k); } };
    for (const k of KP_INH_PROPS) if (out.get(k) != null) add(k);
    for (const k of kpTagDefaults(tag).keys()) if (KP_INH_SET.has(k)) add(k);
    for (const k of KP_UA_PROPS[tag] || []) if (KP_INH_SET.has(k)) add(k);
    return inh;
  };
  const pseudoOf = (el, size, rs, inh, rtl) => {
    const pm = cascade.pseudo.get(el);
    if (!pm) return null;
    const res = new Map();
    for (const [ps, d] of pm) {
      const out = kpWinners(d, {tag: '', inh, rtl});
      // ::before/::after exist only with content
      if ((ps === 'before' || ps === 'after') && !/^(?!none$|normal$)\S/i.test((out.get('content') || '').trim())) continue;
      const psize = kpFontSize(out, '', size, rs);
      const pd = (out.get('display') || '').trim().toLowerCase();
      kpLineHeight(out, KP_BLOCK_DISPLAY_RE.test(pd) || KP_INLINE_BLOCK_RE.test(pd), psize);
      res.set(ps, out);
    }
    return res.size ? res : null;
  };
  const htmlD = declsOf(html, 'html', {size: 16, inh: KP_NO_INH}, 16, true);
  const htmlInh = inhOf(htmlD.out, 'html', KP_NO_INH);
  const rs = htmlD.size;
  const visit = (o, c, p, depth) => {
    const tag = c.localName.toLowerCase();
    const xhtml = isHtml(c);
    let i;
    if (xhtml) {
      const {out, size, rtl} = declsOf(o, tag, p, rs, c === clone);
      // UA rules the pinned element defaults would override: [hidden] (an author display still
      // wins), the content of a closed <details> (always hidden in browsers)
      if (c.hasAttribute('hidden') && !out.has('display')) out.set('display', 'none');
      const par = c.parentNode;
      if (par?.nodeType === 1 && par.localName.toLowerCase() === 'details' && isHtml(par) && !par.hasAttribute('open') &&
          !(tag === 'summary' && [...par.children].find(e => e.localName.toLowerCase() === 'summary') === c))
        out.set('display', 'none');
      const family = kpFaceLook(out, p.family, cascade.faces);
      const ws = (out.get('white-space') || '').trim().toLowerCase();
      const pre = KP_PRE_WS_RE.test(ws) ? true : /^(normal|nowrap|initial)$/.test(ws) ? false
        : ws === 'inherit' ? p.pre : p.pre || KP_PRE_TAGS.has(tag);
      const disp = (out.get('display') || '').trim().toLowerCase();
      const block = c === clone || kpIsBlock(disp, tag);
      let text;
      const hasText = () => text ??= HAS_TEXT_RE.test(c.textContent);
      // page-number markers (Gutenberg span.pagenum { position:absolute; right:… } "[Pg 12]"): flowed
      // inline they would litter the text, so they are hidden (the element stays for id/anchor targets)
      if (kpPageMarker(c, out)) out.set('display', 'none');
      if (KP_POSITION.some(k => out.has(k)) && hasText()) {
        // "visually hidden" (absolute/fixed and moved far off the page, Standard Ebooks'
        // titlepage, or clipped away, the screen-reader-text / sr-only idiom) stays hidden;
        // any other positioning goes
        if (cssHiddenOffPage(out, size)) out.set('display', 'none');
        for (const k of KP_POSITION) out.delete(k);
      }
      kpPresentational(c, tag, out, p.cellpadding);
      // p has a pinned text-indent:0, which would stop an ancestor's indent from inheriting
      if (tag === 'p' && !out.has('text-indent') && p.ti && !KP_ZERO_RE.test(p.ti)) out.set('text-indent', 'inherit');
      // th has a pinned text-align:center (the UA's -internal-center): an ancestor's own alignment still wins
      if (tag === 'th' && !out.has('text-align') && p.ta) out.set('text-align', 'inherit');
      const cp = tag === 'table' ? (/^\s*(\d+)\s*$/.exec(c.getAttribute('cellpadding') || '')?.[1] ?? null) : p.cellpadding;
      const inh = inhOf(out, tag, p.inh);
      const ta = taOf(out);
      i = {out, ps: pseudoOf(o, size, rs, inh, rtl), inh, rtl, tag, html: true, block,
           container: block || KP_INLINE_BLOCK_RE.test(disp), pre, size, cellpadding: cp, svgStyled: false,
           ti: out.has('text-indent') && out.get('text-indent') !== 'inherit' ? out.get('text-indent').trim() : p.ti,
           ta: ta === undefined ? p.ta : ta,
           family};
    } else {
      // an SVG with its own <style>: its rules are not in the cascade, so nothing is baked
      // inside it (a generated class would beat them)
      const svgStyled = p.svgStyled || (tag === 'svg' && c.getElementsByTagNameNS('*', 'style').length > 0);
      const out = svgStyled ? new Map() : kpWinners(cascade.decl.get(o));
      i = {out, ps: null, inh: p.inh, rtl: p.rtl, tag, html: false, block: false, container: false, pre: true, size: p.size,
           cellpadding: null, svgStyled, ti: p.ti, ta: p.ta, family: p.family};
    }
    info.set(c, i);
    if (depth < KP_MAX_DEPTH) {
      const oc = o.childNodes, cc = c.childNodes;
      for (let k = 0; k < cc.length; k++) if (cc[k].nodeType === 1) visit(oc[k], cc[k], i, depth + 1);
    } else {
      // deeper elements are left as they are, but their author classes name no rule any more
      for (const e of c.getElementsByTagName('*')) if (isHtml(e)) e.removeAttribute('class');
    }
    if (i.container) containers.push(c);
  };
  // an element's own text-align for what a th below can inherit: undefined (none/inherit: the
  // ancestors' count), a real alignment, or null (start/initial/unset/revert: browsers centre a th then)
  const taOf = o => {
    if (!o.has('text-align')) return undefined;
    const v = (o.get('text-align') || '').trim();
    return /^inherit$/i.test(v) ? undefined : /^(left|right|center|justify|end|-webkit-(?:left|right|center)|-moz-(?:left|right|center)|justify-all|match-parent)$/i.test(v) ? v : null;
  };
  const tiOf = o => { const v = o.get('text-indent'); return v != null && v !== 'inherit' ? v.trim() : null; };
  const htmlFamily = kpFaceLook(htmlD.out, null, cascade.faces);
  if (clone) visit(body, clone, {size: htmlD.size, pre: false, cellpadding: null, svgStyled: false, ti: tiOf(htmlD.out), ta: taOf(htmlD.out) ?? null,
                                 family: htmlFamily, inh: htmlInh, rtl: htmlD.rtl}, 0);

  // Pass B (bottom-up): whitespace, nbsp indents, trailing <br>, empty paragraphs
  const removed = new Set();  // elements Pass B took out (no element children: no descendants to track)
  const removeNode = n => {
    const parent = n.parentNode;
    removed.add(n);
    n.remove();
    // an element must not become empty-tagged: an empty text node keeps <x></x>
    if (parent && !parent.firstChild) parent.appendChild(doc.createTextNode(''));
  };
  // An empty block's margins show only where they exceed what its neighbours already give
  // (vertical margins collapse: its top, its bottom and the neighbours' adjoining margins are
  // one): it is a spacer when max(its margin-top, -bottom) is more than max(previous sibling's
  // margin-bottom, next sibling's margin-top); a missing sibling (first/last child) counts 0,
  // the other still collapses with it. Unknown (%, auto, a negative value, a non-block or text
  // neighbour, no sibling at all): kept.
  const vmargin = (el, i, side) => {
    const v = i.out.get('margin-' + side);
    if (v == null) return (KP_UA_VMARGIN[i.tag] ?? 0) * i.size;
    const t = v.trim().toLowerCase();
    if (t === 'initial' || t === 'unset') return 0;
    const px = cssPx(t, i.size, null);
    return px != null && px >= 0 ? px : null;
  };
  // [element, info] of the nearest sibling block, 'none' at the start/end, null when unknown
  const neighbour = (c, dir) => {
    for (let n = c[dir]; n; n = n[dir]) {
      if (n.nodeType === 8 || (n.nodeType === 3 && !HAS_TEXT_RE.test(n.data))) continue;
      const i = n.nodeType === 1 && info.get(n);
      return i && i.html && i.block ? [n, i] : null;
    }
    return 'none';
  };
  const spacer = (c, ci) => {
    const own = Math.max(vmargin(c, ci, 'top') ?? NaN, vmargin(c, ci, 'bottom') ?? NaN);
    if (!(own > 0)) return Number.isNaN(own);  // no margin: nothing to keep; unknown: keep
    const prev = neighbour(c, 'previousSibling'), next = neighbour(c, 'nextSibling');
    if (!prev || !next || (prev === 'none' && next === 'none')) return true;
    const room = Math.max(prev === 'none' ? 0 : vmargin(...prev, 'bottom') ?? NaN,
                          next === 'none' ? 0 : vmargin(...next, 'top') ?? NaN);
    return !(own <= room + 0.01);
  };
  const droppable = (c, ci) => (ci.tag === 'p' || ci.tag === 'div') && c !== clone && !c.firstElementChild &&
    !HAS_TEXT_RE.test(c.textContent) && !c.hasAttribute('id') && !c.hasAttribute('name') &&
    c.getAttribute('aid') !== firstAidStr && !ci.ps?.has('before') && !ci.ps?.has('after') &&
    !(ci.pre && c.textContent) && !kpKeepEmpty(ci.out);
  for (const c of containers) {
    const ci = info.get(c);
    if (!ci.pre) {
      // the inline content of c in order: text, atom (replaced/opaque inline), br, break (a block)
      const items = [];
      const collect = el => {
        for (const n of [...el.childNodes]) {
          if (n.nodeType === 3) items.push({t: 'text', n});
          else if (n.nodeType === 4) items.push({t: 'atom'});
          else if (n.nodeType === 1) {
            const i = info.get(n);
            if (!i || !i.html) items.push({t: 'atom'});
            else if (i.tag === 'br' && /^none$/i.test((i.out.get('display') || '').trim()) && !n.hasAttribute('id'))
              removeNode(n);  // a hidden <br> (Gutenberg verse: br.hidebr) is no line break
            else if (i.tag === 'br') items.push({t: 'br', n});
            else if (i.block) items.push({t: 'break'});
            else if (i.container || i.pre || KP_ATOMIC.has(i.tag)) items.push({t: 'atom'});
            else if (i.tag !== 'wbr') collect(n);
          }
        }
      };
      collect(c);
      for (const it of items) if (it.t === 'text') it.n.data = it.n.data.replace(ASCII_WS_RE, ' ');
      // a trailing <br> right after text/inline content
      if (KP_TRAILING_BR.has(ci.tag)) {
        let k = items.length - 1;
        while (k >= 0 && items[k].t === 'text' && !HAS_TEXT_RE.test(items[k].n.data)) k--;
        let j = k - 1;
        while (j >= 0 && items[j].t === 'text' && !HAS_TEXT_RE.test(items[j].n.data)) j--;
        if (k > 0 && items[k].t === 'br' && j >= 0 && (items[j].t === 'text' || items[j].t === 'atom') &&
            !items[k].n.hasAttribute('id') &&
            ![...(info.get(items[k].n)?.out.keys() || [])].some(p => /^(clear$|page-break-|break-)/.test(p))) {
          removeNode(items[k].n);
          items.splice(k, 1);
        }
      }
      // collapsible spaces at line starts/ends and after another space go
      // At a <br> the words on both sides stay separated in the text (search, read-aloud, the
      // <a> text of a TOC link "I.<br/> EARLY LETTERS"): the line before it keeps one trailing
      // space, invisible at a line end, which the next line's leading space moves into.
      let lineStart = true, prevSpace = false, last = null, brLast = null, brSpace = false;
      const endLine = br => {
        if (br) { brLast = last; brSpace = !!last && last.data.endsWith(' '); }
        else { if (last && last.data.endsWith(' ')) last.data = last.data.slice(0, -1); brLast = null; }
        lineStart = true; prevSpace = false; last = null;
      };
      for (const it of items) {
        if (it.t === 'text') {
          let s = it.n.data;
          const lead = s.startsWith(' ');
          if ((lineStart || prevSpace) && lead) s = s.slice(1);
          if (s) {
            if (brLast && lineStart && lead && !brSpace) brLast.data += ' ';
            lineStart = false; prevSpace = s.endsWith(' '); last = it.n; brLast = null;
          }
          it.n.data = s;
        } else if (it.t === 'atom') { lineStart = false; prevSpace = false; last = null; brLast = null; }
        else endLine(it.t === 'br');
      }
      endLine(false);
      // &nbsp; indent → text-indent
      const ti = (ci.out.get('text-indent') || '').trim();
      if (KP_PARA.has(ci.tag) && (!ti || /^[+-]?0*\.?0+[a-z%]*$/i.test(ti)) && !items.some(it => it.t === 'break')) {
        let count = 0, found = false;
        const cut = [];
        for (const it of items) {
          if (it.t !== 'text') break;
          const s = it.n.data;
          let k = 0;
          while (k < s.length && (s[k] === ' ' || s[k] === ' ')) { if (s[k] === ' ') count++; k++; }
          cut.push([it.n, k]);
          if (k < s.length) { found = true; break; }
        }
        if (found && count >= 2) {
          for (const [n, k] of cut) n.data = n.data.slice(k);
          ci.out.set('text-indent', kpNum(count * 0.25) + 'em');
        }
      }
    }
    // an empty paragraph that is no target and no deliberate box
    if (droppable(c, ci) && !spacer(c, ci)) removeNode(c);
  }
  // the same for an empty p/div displayed inline (all:initial, display:inline): no margins to show
  for (const [c, ci] of info)
    if (ci.html && !ci.container && !removed.has(c) && droppable(c, ci)) removeNode(c);

  // Whitespace-only text between SVG elements is insignificant (not inside text content)
  for (const [c, i] of info) {
    if (i.html || c.namespaceURI !== SVG_NS || KP_SVG_TEXT.has(c.localName)) continue;
    for (const n of c.childNodes) if (n.nodeType === 3 && !HAS_TEXT_RE.test(n.data)) n.data = '';
  }

  // Pass C: the classes
  const classesOf = i => {
    const names = [];
    const t = kpSerialize(i.out);
    if (t) names.push(nameOf('', t));
    for (const [ps, d] of i.ps || []) { const pt = kpSerialize(d); if (pt) names.push(nameOf(ps, pt)); }
    return names.join(' ');
  };
  let bodyClass = '';
  for (const [c, i] of info) {
    if (removed.has(c)) continue;
    const cls = classesOf(i);
    if (c === clone) bodyClass = cls;
    else if (i.html) {
      if (cls) c.setAttribute('class', cls); else c.removeAttribute('class');
      c.removeAttribute('style');
    } else if (cls) c.setAttribute('class', ((c.getAttribute('class') || '') + ' ' + cls).trim());
  }
  const htmlClass = classesOf({out: htmlD.out, ps: pseudoOf(html, htmlD.size, rs, htmlInh, htmlD.rtl)});
  const content = clone ? clone.innerHTML : '';
  // success: the new classes join the book's sheet
  for (const [key, n] of pending) {
    reg.classes.set(key, n);
    const k = key.indexOf('\0');
    reg.sheet.push(`.${n}${k ? KP_PSEUDO_SEL[key.slice(0, k)] : ''}{${key.slice(k + 1)}}`);
  }
  return {content, htmlClass, bodyClass};
}

// ─── Internal links → kindle:pos:fid ─────────────────────────────────────────

const LINK_PLACEHOLDER = 'kindle:pos:fid:0000:off:';  // + 10 decimal digits
const LINK_PLACEHOLDER_ESC = LINK_PLACEHOLDER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');  // as regex source
const LINK_PLACEHOLDER_RE = new RegExp(LINK_PLACEHOLDER_ESC + String.raw`\d{10}`, 'g');

// A start tag in serialised markup (innerHTML always double-quotes attribute values, so a
// '>' inside "…" is skipped): START_TAG_BODY is what follows the name, up to the '>'
const START_TAG_BODY = String.raw`(?:[^>"]|"[^"]*")*`;
const START_TAG = String.raw`<[a-zA-Z]${START_TAG_BODY}>`;
const START_TAG_RE = new RegExp(START_TAG, 'g');  // for replace() only (exec loops: own copy)

/** Put the original hrefs back (links whose target chapter was skipped; any placeholder
 *  the MOBI v6 filepos rewrite did not reach). */
function restoreLinks(content, links, onlyUnresolved = false) {
  if (!content.includes(LINK_PLACEHOLDER)) return content;
  return content.replace(LINK_PLACEHOLDER_RE, ph => {
    const l = links?.get(ph);
    return l && (!onlyUnresolved || l.chapter < 0) ? escAttr(l.href) : ph;
  });
}

/** Byte offset (in html's UTF-8 encoding) of the '<' of the start tag carrying each wanted aid. */
function aidOffsets(html, wanted) {
  const res = new Map();
  const tagRe = new RegExp(START_TAG, 'g');
  let m, last = 0, bytes = 0;
  while (res.size < wanted.size && (m = tagRe.exec(html))) {
    const a = /\said="([^"]*)"/.exec(m[0]);
    if (a && wanted.has(a[1]) && !res.has(a[1])) {
      bytes += utf8Len(html, last, m.index);
      last = m.index;
      res.set(a[1], bytes);
    }
  }
  return res;
}

/** MOBI 6 drops the aids (toMobi6) but its NCX needs the TOC targets' offsets in the
 *  final text: mark the start tags carrying the wanted aids with "\0aid\0" (NUL never
 *  survives parsing into markup), rewrite, then takeAidMarks removes the marks and
 *  returns where they were: {html, offsets: Map<aid, UTF-8 byte offset>}. */
function markAids(html, wanted) {
  if (!wanted?.size) return html;
  return html.replace(START_TAG_RE, tag => {
    const a = /\said="([^"]*)"/.exec(tag);
    return a && wanted.has(a[1]) ? `\0${a[1]}\0${tag}` : tag;
  });
}
// A run of aid marks (markAids) in front of a start tag
const AID_MARKS = String.raw`(?:\0[^\0<]*\0)*`;
function takeAidMarks(html) {
  const offsets = new Map();
  if (!html.includes('\0')) return {html, offsets};
  const re = /\0([^\0<]*)\0/g;
  let out = '', last = 0, bytes = 0, m;
  while ((m = re.exec(html))) {
    const piece = html.slice(last, m.index);
    out += piece; bytes += utf8Len(piece);
    if (!offsets.has(m[1])) offsets.set(m[1], bytes);
    last = m.index + m[0].length;
  }
  return {html: out + html.slice(last), offsets};
}

/** Labels of the TOC entries; drops internal file ids used as titles
 *  (e.g. "x9789023479314.html1": no spaces, many digits, ends with .html/.xhtml). */
const looksLikeFileId = s => /^[^\s]*\d{5,}[^\s]*\.x?html\d*$/i.test(s.trim());

/**
 * TOC entries for the NCX index: parseEpub's resolved TOC (resolveToc) or, for a book
 * without a usable TOC, one entry per chapter labelled with its first heading, its
 * <title> or "Chapter N". A missing or file-id label becomes the chapter's label.
 */
function tocEntries(epub) {
  const chapterLabel = i => {
    const t = epub.chapters[i]?.title || '';
    return t && !looksLikeFileId(t) ? t : `Chapter ${i + 1}`;
  };
  if (!epub.toc?.length)
    return epub.chapters.map((_, i) =>
      ({label: chapterLabel(i), chapter: i, aid: null, depth: 0, parent: -1, children: []}));
  return epub.toc.map(e => ({...e,
    label: e.label && !looksLikeFileId(e.label) ? e.label : chapterLabel(e.chapter)}));
}

/**
 * KF8 internal links. Reference: Calibre writer8/skeleton.py Chunker.set_internal_links.
 * Each placeholder becomes kindle:pos:fid:FFFF:off:OOOOOOOOOO (base 32), where FFFF is
 * the chunk table row of the target (one chunk per chapter: the chapter index) and
 * OOOOOOOOOO the byte offset of the target element's start tag within that chunk's
 * text, i.e. within chapter.content (the chunk is inserted into the skeleton at the
 * chunk table's insert position; readers add the offset to it and then take the
 * nearest id at or before that position). Targets without a (known) fragment point
 * at the chapter start, offset 0. Returns new content strings; chapters is untouched.
 */
function resolveInternalLinks(chapters, links) {
  if (!links?.size) return chapters.map(ch => ch.content);
  // 1. links to skipped chapters get their href back first (that changes lengths)
  const contents = chapters.map(ch => restoreLinks(ch.content, links, true));
  // 2. byte offsets of the target aids, per target chapter
  const aidOf = l => (l.frag && chapters[l.chapter].ids?.get(l.frag)) || null;
  const wanted = chapters.map(() => new Set());
  for (const l of links.values()) if (l.chapter >= 0 && aidOf(l)) wanted[l.chapter].add(aidOf(l));
  const offsets = contents.map((c, i) => wanted[i].size ? aidOffsets(c, wanted[i]) : null);
  // 3. substitute (same length: nothing moves)
  return contents.map(c => !c.includes(LINK_PLACEHOLDER) ? c : c.replace(LINK_PLACEHOLDER_RE, ph => {
    const l = links.get(ph);
    if (!l || l.chapter < 0) return ph;
    const aid = aidOf(l);
    const off = (aid && offsets[l.chapter].get(aid)) || 0;
    return `kindle:pos:fid:${toBase32(l.chapter, 4)}:off:${toBase32(off, 10)}`;
  }));
}

// ─── EPUB → AZW3 converter ───────────────────────────────────────────────────

// <svg …> + one <image …/> + </svg>, whitespace only in between (serialised
// markup: attribute values are double-quoted), the <image> possibly preceded by aid
// marks (markAids: a link/TOC target); group 1 = the marks, group 2 = the image's attributes
const SVG_IMAGE_ONLY_RE = new RegExp(
  String.raw`<svg\b${START_TAG_BODY}>\s*(${AID_MARKS})<image\b(${START_TAG_BODY})>\s*(?:<\/image>\s*)?<\/svg>`, 'g');
const VIDEO_RE = new RegExp(String.raw`<video\b(${START_TAG_BODY})>([\s\S]*?)<\/video>`, 'g');
const SOURCE_TAG_RE = new RegExp(String.raw`<source\b${START_TAG_BODY}>(?:<\/source>)?`, 'g');
const A_TAG_RE = new RegExp(String.raw`<a(?=[\s>/])${START_TAG_BODY}>`, 'g');
const HREF_PLACEHOLDER_RE = new RegExp(String.raw`\shref="(${LINK_PLACEHOLDER_ESC}(\d{10}))"`);

function convertToAzw3(epub, format='azw3') {
  // format: 'azw3' = KF8 (file_version=8), 'mobi' = MOBI v6 (file_version=6)
  // MOBI v6 is needed for old Kindles (Kindle Keyboard etc) — no FDST/skeleton/chunk
  const {metadata, chapters, css} = epub;
  const mobi6 = format === 'mobi';

  // ── MOBI v6: single flat HTML document ──────────────────────────────────
  // KF8 uses per-chapter skelHead/skelTail/content with FDST+INDX to split.
  // MOBI v6 has NO skeleton model — Kindle reads the text stream as ONE HTML
  // document. If we write multiple <html><head>...</head><body> per chapter,
  // the subsequent <head><style> blocks appear after </html> and render as
  // visible text. Fix: one <html> wrapper for the whole book, CSS once in
  // <head>, all chapter content concatenated in <body>.
  let fullText, idxParts, fdstEntries;
  // Table of contents; per chapter, the aids of the TOC targets in it, and (set below)
  // their byte offsets in the chapter's final text and where the TOC's text ends
  const toc = tocEntries(epub);
  const tocAids = chapters.map(() => new Set());
  for (const e of toc) if (e.aid) tocAids[e.chapter].add(e.aid);
  let tocOffsets, tocTextEnd;

  if (mobi6) {
    const styleBlock = css ? `<style type="text/css">\n${css}</style>\n` : '';
    const docHead =
      `<html xmlns="http://www.w3.org/1999/xhtml">\n` +
      `<head>\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>\n` +
      `<title>${escText(metadata.title)}</title>\n` +
      styleBlock + `</head>\n<body>\n`;
    const docTail = `</body>\n</html>\n`;
    const docHeadB = utf8Len(docHead);

    // MOBI v6 markup (Calibre writer2/serializer.py, mobiml.py): chapters are
    // separated by <mbp:pagebreak/>, images are <img recindex="NNNNN"/> (1-based
    // index among the image records, 5 digits, resolved from first_image), and
    // the KF8-only aid attributes are dropped. Only start tags are rewritten
    // (innerHTML always double-quotes values, so a '>' inside "..." is skipped).
    // Old readers have no SVG: an <svg> whose only content is one <image> (the usual
    // svg-wrapped cover) becomes <img recindex> with the image's width/height;
    // any other SVG is left as is. An <img> of an SVG file (a KF8 flow, kindle:flow:…)
    // becomes its alt text (nothing without one). Aid marks (markAids) inside a replaced
    // construct are kept, in front of the replacement.
    const recindex = n => String(parseInt(n, 32)).padStart(5, '0');
    const marksIn = html => (html.match(/\0[^\0<]*\0/g) || []).join('');
    const svgImageToImg = html => html.replace(SVG_IMAGE_ONLY_RE, (m, marks, attrs) => {
      const ref = /\s(?:[\w-]+:)?href="kindle:embed:([0-9A-Va-v]+)[^"]*"/.exec(attrs);
      if (!ref) return m;
      const w = /\swidth="([^"]*)"/.exec(attrs), h = /\sheight="([^"]*)"/.exec(attrs);
      return `${marks}<img recindex="${recindex(ref[1])}"` +
        (w ? ` width="${w[1]}"` : '') + (h ? ` height="${h[1]}"` : '') + '/>';
    });
    // Every attribute that may hold a kindle:embed URL (img src, video poster, svg image
    // xlink:href, object data) becomes recindex; a <video> becomes an <img> of its
    // poster (v6 readers cannot play video), or its fallback content without one.
    const embedAttrRe = /\s(?:src|poster|data|(?:[\w-]+:)?href)="kindle:embed:([0-9A-Va-v]+)(?:\?[^"]*)?"/g;
    const videoToImg = html => !html.includes('<video') ? html :
      html.replace(VIDEO_RE, (m, attrs, inner) => {
        const ref = /\sposter="kindle:embed:([0-9A-Va-v]+)[^"]*"/.exec(attrs);
        return ref ? `${marksIn(inner)}<img recindex="${recindex(ref[1])}" alt=""/>`
                   : inner.replace(SOURCE_TAG_RE, '');
      });
    const toMobi6 = html => videoToImg(svgImageToImg(html)).replace(START_TAG_RE, tag => {
      if (/^<img\b/i.test(tag) && /\ssrc="kindle:flow:/.test(tag)) {
        const alt = /\salt="([^"]*)"/.exec(tag);
        const text = alt ? unescAttr(alt[1]) : '';
        return /\S/.test(text) ? escText(text) : '';
      }
      let first = true;
      return tag.replace(embedAttrRe, (_, n) => first ? (first = false, ` recindex="${recindex(n)}"`) : '')
        .replace(/\said="\d+"/, '');
    });
    const pagebreak = '<mbp:pagebreak/>';
    const pagebreakB = utf8Len(pagebreak);
    // Internal links (Calibre writer2/serializer.py): <a filepos="NNNNNNNNNN">, the
    // 10-digit decimal byte offset in the flat text of the target element's start tag
    // (KindleUnpack inserts <a id="fileposN"/> exactly there; a link without fragment
    // points at the chapter start, after its page break). The href placeholder first
    // becomes filepos="<link number, 10 digits>", so every body already has its final
    // length; markAids/takeAidMarks then measure the targets on the final strings and
    // the numbers are replaced by the offsets below (same length: nothing moves). Links
    // to a skipped chapter get their original href back. The bodies are the MOBI markup
    // (chapter.mobiContent, see mobiMarkup) when parseEpub prepared it. An SVG spine
    // page (parseEpub svgPage) is left empty: old readers have no SVG; the chapter
    // itself stays so chapter indices (NCX) match the KF8 ones.
    const links = epub.links || new Map();
    const linkAid = l => (l.chapter >= 0 && l.frag && chapters[l.chapter].ids?.get(l.frag)) || null;
    const wanted = tocAids.map(s => new Set(s));
    for (const l of links.values()) { const a = linkAid(l); if (a) wanted[l.chapter].add(a); }
    const toFilepos = html => !html.includes(LINK_PLACEHOLDER) ? html : html.replace(A_TAG_RE, tag =>
      tag.replace(HREF_PLACEHOLDER_RE, (m, ph, n) => {
        const l = links.get(ph);
        return !l ? m : l.chapter < 0 ? ` href="${escAttr(l.href)}"` : ` filepos="${n}"`;
      }));
    const marked = chapters.map((ch, i) => ch.svgPage ? {html: '', offsets: new Map()} :
      takeAidMarks(toMobi6(markAids(restoreLinks(toFilepos(ch.mobiContent ?? ch.content), links), wanted[i]))));
    const bodies = marked.map(m => m.html);
    tocOffsets = marked.map(m => m.offsets);

    // NCX offsets: position of each chapter's content within the flat stream,
    // computed from the FINAL (rewritten) strings, page breaks included
    let bodyOffset = docHeadB;
    idxParts = bodies.map((body, i) => {
      if (i > 0) bodyOffset += pagebreakB;  // NCX entry points just after the break
      const contB = utf8Len(body);
      const part = {
        chapterIndex: i, chunkCount: 1,
        skelHeadByteLen: 0, skelTailByteLen: 0,  // no skeleton for mobi6
        contentByteLen: contB,
        flowStart: bodyOffset,  // absolute offset in flat text stream
        firstAid: chapters[i].firstAid,
      };
      bodyOffset += contB;
      return part;
    });
    tocTextEnd = bodyOffset;  // end of the last chapter's content (Calibre: body_end_offset)

    // filepos: link number → target offset in the flat text
    const filepos = l => idxParts[l.chapter].flowStart + ((linkAid(l) && tocOffsets[l.chapter].get(linkAid(l))) || 0);
    const finalBodies = bodies.map(b => !b.includes(' filepos="') ? b : b.replace(A_TAG_RE, tag =>
      tag.replace(/\sfilepos="(\d{10})"/, (m, n) => {
        const l = links.get(LINK_PLACEHOLDER + n);
        return l && l.chapter >= 0 ? ` filepos="${String(filepos(l)).padStart(10, '0')}"` : m;
      })));
    fullText = docHead + finalBodies.join(pagebreak) + docTail;

  } else {
    // ── KF8: per-chapter skelHead + skelTail + content ─────────────────────
    // Internal links first: equal-length substitution, so all lengths below hold.
    const contents = resolveInternalLinks(chapters, epub.links);
    let htmlByteOffset = 0;
    idxParts = chapters.map((ch, i) => {
      const headB = utf8Len(ch.skelHead);
      const tailB = utf8Len(ch.skelTail);
      const contB = utf8Len(contents[i]);
      const part = {
        chapterIndex: i, chunkCount: 1,
        skelHeadByteLen: headB, skelTailByteLen: tailB, contentByteLen: contB,
        skelInsert: ch.skelInsert ?? headB - 1,
        flowStart: htmlByteOffset, firstAid: ch.firstAid,
      };
      htmlByteOffset += headB + tailB + contB;
      return part;
    });
    const htmlByteLen = htmlByteOffset;
    tocOffsets = contents.map((c, i) => tocAids[i].size ? aidOffsets(c, tocAids[i]) : new Map());
    tocTextEnd = htmlByteLen;  // len(flows[0])
    // Flow 0 = all HTML (skeleton/chunk/NCX offsets index into it); then one flow
    // per stylesheet (kindle:flow:0001, 0002, …), contiguous after it.
    const sheets = epub.stylesheets || [];
    fdstEntries = [{start: 0, end: htmlByteLen}];
    for (const sheet of sheets) {
      const start = fdstEntries[fdstEntries.length - 1].end;
      fdstEntries.push({start, end: start + utf8Len(sheet)});
    }
    fullText = chapters.map((ch, i) => ch.skelHead + ch.skelTail + contents[i]).join('') +
               sheets.join('');
  }

  // the text is encoded once (all lengths above: utf8Len)
  const textBytes = enc.encode(fullText);
  const textLen = textBytes.length;
  if (mobi6) fdstEntries = [{start: 0, end: textLen}];  // unused for mobi6 but kept for symmetry
  const compress = textLen > 2048;
  const textRecs = buildTextRecords(textBytes, compress);
  const numTextRecs = textRecs.length;

  // Build record list (record 0 = placeholder)
  const recs = [new Uint8Array(0)];
  for (const tr of textRecs) recs.push(tr);

  // 4-byte align data section
  const dataLen = recs.slice(1).reduce((s,r)=>s+r.length,0);
  if (dataLen % 4) recs.push(fill(0, 4 - (dataLen%4)));

  const firstNonText = recs.length;

  // Skeleton + chunk indices: KF8 only (MOBI v6 uses flat HTML, no skeleton model)
  let skelIdx = 0xffffffff, chunkIdx = 0xffffffff;
  if (!mobi6) {
    const skelRecs = buildSkeletonIndex(idxParts);
    skelIdx = recs.length;
    for (const r of skelRecs) recs.push(r);

    const chunkRecs = buildChunkIndex(idxParts);
    chunkIdx = recs.length;
    for (const r of chunkRecs) recs.push(r);
  }

  // NCX index (Table of Contents): each entry points at its target element (the
  // chapter start without a fragment). KF8: offset in flow 0 as the reader rebuilds it
  // (chunk insert position + offset in chunk) and pos_fid = [chunk = chapter, offset in
  // chunk], as kindle:pos links; MOBI 6: offset in the flat document.
  for (const e of toc) {
    const p = idxParts[e.chapter];
    const off = (e.aid && tocOffsets[e.chapter].get(e.aid)) || 0;
    e.offset = mobi6 ? p.flowStart + off : p.flowStart + p.skelInsert + off;
    e.posFid = [e.chapter, off];
  }
  const ncxRecs = buildNcxIndex(toc, tocTextEnd, mobi6);
  const ncxIdx = ncxRecs ? recs.length : 0xffffffff;
  if (ncxRecs) for (const r of ncxRecs) recs.push(r);

  // All images as binary resource records, in imageResources order (parseEpub
  // already put the cover first and numbered kindle:embed / recindex refs to match).
  // Kindle resolves kindle:embed:XXXX → resource at (first_resource + XXXX - 1).
  const imageResources = epub.imageResources || [];
  let firstResource = 0xffffffff;
  let coverOffset = -1;
  if (imageResources.length > 0) {
    firstResource = recs.length;
    for (const img of imageResources) recs.push(img.bytes);
    // coverOffset = position of cover in resources (0-based, relative to firstResource)
    coverOffset = metadata.coverResourceIdx ?? -1;
  }
  const lastContentRec = recs.length - 1;  // MOBI v6 header: last text/index/image record

  // FDST: KF8 only (describes flow boundaries; MOBI v6 uses flat text)
  const fdstRec = mobi6 ? 0xffffffff : recs.length;
  if (!mobi6) recs.push(buildFdst(fdstEntries));
  const flisRec = recs.length; recs.push(FLIS_RECORD);
  const fcisRec = recs.length; recs.push(buildFcis(textLen));
  recs.push(EOF_RECORD);

  // EXTH
  const uid = (Math.random() * 0xffffffff) >>> 0;
  const uuid = metadata.identifier.replace(/^urn:uuid:/i,'').slice(0,36);
  const exthRecs = [
    {tag:503, value:metadata.title},
    {tag:112, value:'epub2azw3:'+uuid},
    {tag:113, value:uuid},
    {tag:501, value:'EBOK'},
    {tag:524, value:metadata.language.split('-')[0]},
    {tag:528, value:'true'},
    {tag:108, value:'epub2azw3 (https://github.com/Ken-B/epub-to-kindle)'},
  ];
  if (metadata.creator)     exthRecs.push({tag:100, value:metadata.creator});
  if (metadata.publisher)   exthRecs.push({tag:101, value:metadata.publisher});
  if (metadata.date)        exthRecs.push({tag:106, value:metadata.date});
  if (metadata.description) exthRecs.push({tag:103, value:metadata.description});
  // Cover offset: 0-based index of cover within resource records
  if (firstResource !== 0xffffffff && coverOffset >= 0) {
    exthRecs.push({tag:201, value: u32(coverOffset)});  // CoverOffset
    exthRecs.push({tag:202, value: u32(coverOffset)});  // ThumbOffset
    exthRecs.push({tag:203, value: u32(0)});             // HasFakeCover = 0
  }

  // Record 0
  recs[0] = buildRecord0({
    compress, textLen, numTextRecs,
    firstNonText, fdstRec, fdstCount: fdstEntries.length, lastContentRec,
    flisRec, fcisRec,
    chunkIdx, skelIdx,
    ncxIdx,
    firstResource,
    uid, langCode: langCode(metadata.language),
    exthRecords: exthRecs, fullTitle: metadata.title,
    mobi6,
  });

  return buildPalmDoc(metadata.title, recs);
}

