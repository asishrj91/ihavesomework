# Tool formats and limits

## Subtitle Converter

Find the Subtitle Converter under Converters or Video tools, at `/converters/subtitle-converter`. It supports SRT → VTT, VTT → SRT, and ASS → SRT, with pasted text or local files up to 5 MB. UTF-8 and BOM-marked UTF-16 files are supported. Conversion preserves cue timing and dialogue, while removing styling, positioning, and effects. Downloads contain the full result even when the on-screen preview is shortened.

## Archive Tools

Find Archive Tools under Converters, at `/converters/archive-tools`. Convert ZIP → TAR, TAR → ZIP, and TAR → GZ (`.tar.gz`), or extract ZIP, TAR, TAR.GZ, and TGZ archives. Browse and search file names, download individual files, or bundle all contents into a ZIP with folder paths preserved. Processing runs locally in a cancellable web worker; no files are uploaded and no additional runtime services are needed.

Inputs are limited to 50 MiB, 2,000 entries, and 100 MiB of expanded file contents; the expanded TAR or generated archive is limited to 110 MiB. ZIP supports Store/Deflate compression. TAR supports regular files and directories, USTAR prefixes, PAX paths/sizes/dates, and GNU long names. UTF-8 file names and empty folders are preserved. ZIP CRCs and TAR header checksums are checked, decompression is bounded, and unsafe paths, duplicate paths, links, special files, and sparse files are rejected. ZIP64, encrypted/multipart ZIP, RAR, 7Z, and standalone non-TAR GZIP files are unsupported. GZIP uses the browser Compression Streams API and reports an error when unavailable.

ZIP ↔ TAR normalizes permissions and ownership and does not preserve archive comments or extended attributes; modification times may be rounded. TAR → GZ preserves the original TAR bytes. Individual file downloads use the basename; ZIP downloads preserve folder structure. Archive names are listed as text, and extracted file contents are never rendered or executed by the page.

## Image Format Tools

Find Image Format Tools under Converters or Image tools, at `/converters/image-format-tools`. It supports WebP → PNG, AVIF → PNG, SVG → PNG, GIF → WebP, and image → Base64 with downloadable text output. It processes files in the browser without uploading them. Browser format support controls AVIF decode and WebP encode availability. Raster images are limited to 25 MiB; output dimensions are limited to 12,000 × 12,000 pixels and 40 megapixels. GIF conversion uses only the first frame, so it produces a still WebP and does not preserve animation. SVG scripts, external references, embedded images, and active content are removed before rasterization.

## EPUB to Kindle

`/converters/kindle-converter` converts unencrypted EPUBs to AZW3/KF8 or legacy MOBI v6 entirely on the device. The standalone application lives in `public/kindle-converter/` and runs in a sandboxed iframe with downloads enabled and network connections blocked by CSP. It does not send books to Amazon. Inputs are limited to 20 MiB, 1,500 ZIP entries, 16 MiB per entry, and 80 MiB expanded/output data. Encrypted EPUBs, including obfuscated fonts, are rejected. Complex styling, embedded fonts, interactive content, and fixed-layout books may not be preserved. Device rendering has not been verified.

The converter is based on **Ken-B/epub-to-kindle**, pinned at `82361babb5ea5e96e935f88f8627a72e5c4a0ef2`, and is distributed under **GPL-3.0**, with its original Calibre/source notices retained. The converter's license, modification notice, and downloadable complete source archive are shipped beside it and linked from the tool page. The application's existing MIT license file is retained. Keep these third-party notices and source links when deploying or redistributing the converter.

Regenerate the standalone application with `node scripts/vendor-kindle.cjs` after checking out the pinned upstream revision in `node_modules/.cache/kindle-source`. Run `node scripts/check-kindle-converter.cjs` for DOM-emulated EPUB conversions, binary record checks, Unicode preservation, invalid-input limits, and source archive checks.

## 3D Model Converter

Find the 3D Model Converter under Converters or Image tools, at `/converters/model-converter`. It converts OBJ ↔ binary STL and self-contained glTF 2.0 JSON ↔ GLB files locally. Inputs are limited to 25 MiB and 500,000 triangles. OBJ/STL conversions preserve triangle geometry only; materials, colors, and textures are not carried over. glTF/GLB supports a single embedded geometry buffer; external resources, required extensions, and multi-file folders are not supported.

## Audio Converter

The Audio Converter offers selectable 96, 128, 192, 256, and 320 kb/s output for MP3, AAC, and OGG. WAV and FLAC are lossless and do not use a selected bitrate.

## Document and Ebook Converter

Find this tool under Converters at `/converters/document-converter`. It supports Markdown → DOCX, HTML → DOCX, RTF → DOCX, and TXT → EPUB. DOCX conversions keep common paragraphs, headings, lists, links as text, and basic emphasis; complex page layout, images, tables, and embedded objects may be simplified or omitted. TXT creates a simple reflowable EPUB 3 with a title, one chapter, and table of contents. Inputs are limited to 10 MiB and processed locally.

## Video to MP4

Find Video to MP4 under Converters or Video at `/converters/video-to-mp4`. It accepts MOV, MKV, and WebM files up to 150 MiB and uses FFmpeg WebAssembly to re-encode H.264 video and AAC audio. Input codec support depends on the FFmpeg core. Processing time and memory use depend on device hardware; first use may need an internet connection to load the core.

## Font Converter

Find the Font Converter under Converters or Image tools, at `/converters/font-converter`. It converts TrueType/OpenType SFNT fonts to WOFF 1.0 and restores WOFF fonts to their original SFNT flavor. Font table lengths and checksums are checked; WOFF metadata and private data are omitted. The same page includes a standalone local converter for TTF/OTF ↔ WOFF2 and real CFF ↔ TrueType outline conversion, including OTF → TTF. Font Flux JS powers that standalone converter under GPL-3.0-only, and brotli-wasm is Apache-2.0. The converter and its source/assets archive are served locally with no font uploads. Inputs and expanded WOFF2 data are limited to 20 MiB; output is limited to 40 MiB. Variable fonts, collections, and unusual tables may fail. Outline conversion can change curve precision and hinting; check the result in a font editor before production use.

The standalone font converter is generated from `scripts/font-advanced/` with `node scripts/vendor-font-advanced.cjs`. Run `node scripts/check-font-advanced.cjs` for a WOFF2 round trip, CFF-to-TrueType conversion with a real OTF fixture, page initialization, and source-distribution checks.
