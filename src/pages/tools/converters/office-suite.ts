import JSZip from 'jszip';

export const escapeXml = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export async function createDocx(html: string, title: string): Promise<Blob> {
  const parsed = new DOMParser().parseFromString(html || '<p></p>', 'text/html');
  const imageReferences = new Map<string, { id: string; path: string; base64: string; extension: string; width: number; height: number; name: string }>();
  for (const [index, image] of Array.from(parsed.images).entries()) {
    const match = (image.getAttribute('src') || '').match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) continue;
    const picture = new Image(); picture.src = image.src;
    try { await picture.decode(); } catch { continue; }
    const extension = match[1].toLowerCase() === 'jpeg' ? 'jpg' : 'png';
    imageReferences.set(image.getAttribute('src') || '', { id: 'rIdImage' + (index + 1), path: 'media/image' + (index + 1) + '.' + extension, base64: match[2], extension, width: picture.naturalWidth, height: picture.naturalHeight, name: 'Picture ' + (index + 1) });
  }
  const inlineRuns = (node: Node, inherited: { bold?: boolean; italic?: boolean; underline?: boolean } = {}): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      const content = node.textContent || '';
      if (!content) return '';
      const rPr = (inherited.bold ? '<w:b/>' : '') + (inherited.italic ? '<w:i/>' : '') + (inherited.underline ? '<w:u w:val="single"/>' : '');
      return '<w:r>' + (rPr ? '<w:rPr>' + rPr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + escapeXml(content) + '</w:t></w:r>';
    }
    if (!(node instanceof Element)) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'br') return '<w:r><w:br/></w:r>';
    if (tag === 'img') {
      const image = imageReferences.get(node.getAttribute('src') || ''); if (!image) return '';
      const imageScale = Math.min(1, 6.2 * 914400 / Math.max(1, image.width * 9525), 8 * 914400 / Math.max(1, image.height * 9525));
      const width = Math.max(1, Math.round(image.width * 9525 * imageScale)); const height = Math.max(1, Math.round(image.height * 9525 * imageScale));
      return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + width + '" cy="' + height + '"/><wp:docPr id="' + image.id.replace(/\D/g, '') + '" name="' + image.name + '"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + image.id.replace(/\D/g, '') + '" name="' + image.name + '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + image.id + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + width + '" cy="' + height + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    }
    const next = { bold: inherited.bold || tag === 'b' || tag === 'strong', italic: inherited.italic || tag === 'i' || tag === 'em', underline: inherited.underline || tag === 'u' };
    return Array.from(node.childNodes).map((child) => inlineRuns(child, next)).join('');
  };
  const paragraph = (node: Element, style = '', prefix = '') => {
    const textRuns = (prefix ? '<w:r><w:t>' + escapeXml(prefix) + '</w:t></w:r>' : '') + Array.from(node.childNodes).map((child) => inlineRuns(child)).join('');
    const pPr = style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '';
    return '<w:p>' + pPr + (textRuns || '<w:r><w:t></w:t></w:r>') + '</w:p>';
  };
  const blocks = (node: Element): string[] => Array.from(node.children).flatMap((child) => {
    const tag = child.tagName.toLowerCase();
    if (tag === 'table') {
      const rows = Array.from(child.querySelectorAll('tr')).map((row) => '<w:tr>' + Array.from(row.children).map((cell) => '<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>' + paragraph(cell) + '</w:tc>').join('') + '</w:tr>').join('');
      return ['<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>' + rows + '</w:tbl>'];
    }
    if (tag === 'ul' || tag === 'ol') return Array.from(child.children).map((item, index) => paragraph(item, 'ListParagraph', tag === 'ol' ? String(index + 1) + '. ' : '• '));
    if (['p', 'div', 'h1', 'h2', 'h3', 'li', 'blockquote'].includes(tag)) {
      const style = tag === 'h1' ? 'Title' : tag === 'h2' ? 'Heading1' : tag === 'h3' ? 'Heading2' : tag === 'li' ? 'ListParagraph' : '';
      return [paragraph(child, style)];
    }
    if (child.textContent?.trim()) return [paragraph(child)];
    return [];
  });
  const body = blocks(parsed.body).join('') || '<w:p><w:r><w:t></w:t></w:r></w:p>';
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' + Array.from(imageReferences.values()).map((image) => '<Relationship Id="' + image.id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="' + image.path + '"/>').join('') + '</Relationships>');
  zip.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360"/></w:pPr></w:style></w:styles>');
  zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>' + body + '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>');
  imageReferences.forEach((image) => zip.file('word/' + image.path, image.base64, { base64: true }));
  zip.file('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + escapeXml(title) + '</dc:title></cp:coreProperties>');
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

export type SpreadsheetCell = { value: string; formula?: string; result?: string; cachedValue?: string };
export type SpreadsheetGrid = SpreadsheetCell[][];

export async function createXlsx(grid: SpreadsheetGrid, sheetName = 'Sheet1'): Promise<Blob> {
  const cellRef = (column: number, row: number) => {
    let n = column + 1; let label = '';
    while (n) { const rest = (n - 1) % 26; label = String.fromCharCode(65 + rest) + label; n = Math.floor((n - 1) / 26); }
    return label + row;
  };
  const rows = grid.map((row, rowIndex) => '<row r="' + (rowIndex + 1) + '">' + row.map((cell, column) => {
    if (!cell.value && !cell.formula) return '';
    const reference = cellRef(column, rowIndex + 1);
    if (cell.formula) { const result = cell.result || ''; const resultType = result && !Number.isFinite(Number(result)) ? ' t="str"' : ''; return '<c r="' + reference + '"' + resultType + '><f>' + escapeXml(cell.formula.replace(/^=/, '')) + '</f><v>' + escapeXml(result) + '</v></c>'; }
    if (cell.value.trim() !== '' && Number.isFinite(Number(cell.value))) return '<c r="' + reference + '"><v>' + Number(cell.value) + '</v></c>';
    return '<c r="' + reference + '" t="inlineStr"><is><t xml:space="preserve">' + escapeXml(cell.value) + '</t></is></c>';
  }).join('') + '</row>').join('');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + escapeXml(sheetName.slice(0, 31) || 'Sheet1') + '" sheetId="1" r:id="rId1"/></sheets><calcPr calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + rows + '</sheetData></worksheet>');
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const emu = (inch: number) => Math.round(inch * 914400);

export type PresentationSlide = { title: string; body: string; background: string };

export async function createPptx(slides: PresentationSlide[]): Promise<Blob> {
  const zip = new JSZip();
  const base = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  zip.file('[Content_Types].xml', base + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' + slides.map((_, index) => '<Override PartName="/ppt/slides/slide' + (index + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('') + '</Types>');
  zip.file('_rels/.rels', base + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>');
  const slideIds = slides.map((_, index) => '<p:sldId id="' + (256 + index) + '" r:id="rId' + (index + 2) + '"/>').join('');
  zip.file('ppt/presentation.xml', base + '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + slideIds + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="wide"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>');
  zip.file('ppt/_rels/presentation.xml.rels', base + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' + slides.map((_, index) => '<Relationship Id="rId' + (index + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + (index + 1) + '.xml"/>').join('') + '</Relationships>');
  const tree = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  zip.file('ppt/slideMasters/slideMaster1.xml', base + '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' + tree + '</p:spTree><p:clrMap accent1="4F46E5" accent2="06B6D4" accent3="F59E0B" accent4="10B981" accent5="EC4899" accent6="8B5CF6" bg1="lt1" bg2="lt2" tx1="dk1" tx2="dk2" hlink="4F46E5" folHlink="8B5CF6"/><p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>');
  zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', base + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>');
  zip.file('ppt/slideLayouts/slideLayout1.xml', base + '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">' + tree + '</p:spTree><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>');
  zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', base + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>');
  zip.file('ppt/theme/theme1.xml', base + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="ihavesomework"><a:themeElements><a:clrScheme name="Simple"><a:dk1><a:srgbClr val="202033"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="33334D"/></a:dk2><a:lt2><a:srgbClr val="F6F4FC"/></a:lt2><a:accent1><a:srgbClr val="6254E8"/></a:accent1><a:accent2><a:srgbClr val="13B8A6"/></a:accent2><a:accent3><a:srgbClr val="F5A524"/></a:accent3><a:accent4><a:srgbClr val="42A5F5"/></a:accent4><a:accent5><a:srgbClr val="EC4899"/></a:accent5><a:accent6><a:srgbClr val="8B5CF6"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Arial"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="Simple"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>');
  slides.forEach((slide, index) => {
    const shapes = [
      { id: 2, name: 'Title', text: slide.title, x: .8, y: .7, w: 11.7, h: 1.2, size: 3000, color: '202033', bold: true },
      { id: 3, name: 'Body', text: slide.body, x: .9, y: 2.1, w: 11.3, h: 4.6, size: 1800, color: '343448', bold: false }
    ].map((shape) => '<p:sp><p:nvSpPr><p:cNvPr id="' + shape.id + '" name="' + shape.name + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="' + emu(shape.x) + '" y="' + emu(shape.y) + '"/><a:ext cx="' + emu(shape.w) + '" cy="' + emu(shape.h) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>' + shape.text.split('\n').map((line) => '<a:p><a:pPr algn="l"/><a:r><a:rPr lang="en-US" sz="' + shape.size + '" b="' + (shape.bold ? 1 : 0) + '"><a:solidFill><a:srgbClr val="' + shape.color + '"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>' + escapeXml(line) + '</a:t></a:r><a:endParaRPr lang="en-US"/></a:p>').join('') + '</p:txBody></p:sp>').join('');
    zip.file('ppt/slides/slide' + (index + 1) + '.xml', base + '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + escapeXml(slide.background.replace('#', '').toUpperCase()) + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' + tree + shapes + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>');
    zip.file('ppt/slides/_rels/slide' + (index + 1) + '.xml.rels', base + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>');
  });
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}
