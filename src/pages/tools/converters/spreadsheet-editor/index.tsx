import { useEffect, useMemo, useState } from 'react';
import { Button, Paper, TextField, Typography } from '@mui/material';
import JSZip from 'jszip';
import { createXlsx, downloadBlob, SpreadsheetCell, SpreadsheetGrid } from '../office-suite';
import '../office-suite.css';

const COLUMN_COUNT = 10;
const ROW_COUNT = 24;
const columnName = (index: number) => { let value = index + 1; let name = ''; while (value) { const digit = (value - 1) % 26; name = String.fromCharCode(65 + digit) + name; value = Math.floor((value - 1) / 26); } return name; };
const emptyCell = (): SpreadsheetCell => ({ value: '' });
function calculateArithmetic(expression: string): number | null {
  const normalized = expression.replace(/\s+/g, '');
  const tokens = normalized.match(/(?:\d+\.?\d*|\.\d+)|[()+\-*/%^]/g) || [];
  if (!tokens.length || tokens.join('') !== normalized) return null;
  let position = 0;
  const primary = (): number => {
    const token = tokens[position++];
    if (token === '+') return primary();
    if (token === '-') return -primary();
    if (token === '(') { const value = sum(); if (tokens[position++] !== ')') throw new Error('parenthesis'); return value; }
    const number = Number(token); if (!Number.isFinite(number)) throw new Error('number'); return number;
  };
  const power = (): number => { const left = primary(); return tokens[position] === '^' ? (position += 1, left ** power()) : left; };
  const product = (): number => { let value = power(); while (['*', '/', '%'].includes(tokens[position])) { const op = tokens[position++]; const right = power(); value = op === '*' ? value * right : op === '/' ? value / right : value % right; } return value; };
  const sum = (): number => { let value = product(); while (tokens[position] === '+' || tokens[position] === '-') { const op = tokens[position++]; const right = product(); value = op === '+' ? value + right : value - right; } return value; };
  try { const result = sum(); return position === tokens.length && Number.isFinite(result) ? result : null; } catch { return null; }
}
const starterGrid = (): SpreadsheetGrid => {
  const data = Array.from({ length: ROW_COUNT }, () => Array.from({ length: COLUMN_COUNT }, emptyCell));
  [['Item', 'Qty', 'Price', 'Total'], ['Notebooks', '3', '4.5', '=B2*C2'], ['Pens', '5', '1.2', '=B3*C3'], ['Grand total', '', '', '=SUM(D2:D3)']].forEach((row, r) => row.forEach((value, c) => { data[r][c] = { value }; }));
  return data;
};

function parseCsv(source: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"' && quoted && source[index + 1] === '"') { cell += '"'; index += 1; }
    else if (character === '"') quoted = !quoted;
    else if (character === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((character === '\n' || character === '\r') && !quoted) { if (character === '\r' && source[index + 1] === '\n') index += 1; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += character;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export default function SpreadsheetEditor() {
  const [grid, setGrid] = useState<SpreadsheetGrid>(() => { try { if (typeof window !== 'undefined') { const saved = JSON.parse(localStorage.getItem('ihavesomework-spreadsheet-draft') || 'null'); if (Array.isArray(saved?.grid) && saved.grid.length) return saved.grid; } } catch { /* Ignore a malformed local draft. */ } return starterGrid(); });
  const [active, setActive] = useState({ row: 1, column: 3 });
  const [sheetName, setSheetName] = useState(() => { try { return localStorage.getItem('ihavesomework-spreadsheet-name') || 'Sheet1'; } catch { return 'Sheet1'; } });
  const [status, setStatus] = useState('');
  useEffect(() => { try { localStorage.setItem('ihavesomework-spreadsheet-draft', JSON.stringify({ grid })); localStorage.setItem('ihavesomework-spreadsheet-name', sheetName); } catch { setStatus('Browser storage is full; download your workbook to keep a copy.'); } }, [grid, sheetName]);
  const activeCell = grid[active.row]?.[active.column] || emptyCell();
  const updateCell = (row: number, column: number, value: string) => setGrid((current) => current.map((cells, rowIndex) => rowIndex === row ? cells.map((cell, columnIndex) => columnIndex === column ? { value } : cell) : cells));
  const evaluateCell = (row: number, column: number, visited = new Set<string>()): string => {
    const raw = grid[row]?.[column]?.value || '';
    if (!raw.startsWith('=')) return raw;
    const ref = columnName(column) + (row + 1);
    if (visited.has(ref)) return '#CYCLE!';
    const trail = new Set(visited); trail.add(ref);
    const formula = raw.slice(1).trim();
    const aggregate = formula.match(/^(SUM|AVERAGE|MIN|MAX|COUNT)\(([A-Z]+\d+):([A-Z]+\d+)\)$/i);
    if (aggregate) {
      const parseRef = (value: string) => { const match = value.match(/^([A-Z]+)(\d+)$/)!; let col = 0; for (const letter of match[1]) col = col * 26 + letter.charCodeAt(0) - 64; return { row: Number(match[2]) - 1, column: col - 1 }; };
      const start = parseRef(aggregate[2]); const end = parseRef(aggregate[3]); const values: number[] = [];
      for (let r = Math.min(start.row, end.row); r <= Math.max(start.row, end.row); r += 1) for (let c = Math.min(start.column, end.column); c <= Math.max(start.column, end.column); c += 1) { const resolved = evaluateCell(r, c, trail); if (resolved.startsWith('#')) return resolved; if (!resolved.trim()) continue; const value = Number(resolved); if (Number.isFinite(value)) values.push(value); }
      const method = aggregate[1].toUpperCase(); const result = method === 'SUM' ? values.reduce((sum, value) => sum + value, 0) : method === 'AVERAGE' ? values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0 : method === 'MIN' ? values.length ? Math.min(...values) : 0 : method === 'MAX' ? values.length ? Math.max(...values) : 0 : values.length;
      return String(result);
    }
    let formulaError = '';
    const expression = formula.replace(/\b([A-Z]{1,2}\d+)\b/g, (cellRef) => {
      const match = cellRef.match(/^([A-Z]+)(\d+)$/)!; let col = 0; for (const letter of match[1]) col = col * 26 + letter.charCodeAt(0) - 64;
      const resolved = evaluateCell(Number(match[2]) - 1, col - 1, trail); if (resolved.startsWith('#')) { formulaError = resolved; return '0'; } const value = Number(resolved); return Number.isFinite(value) ? String(value) : '0';
    });
    if (formulaError) return formulaError;
    const value = calculateArithmetic(expression); return value === null ? grid[row]?.[column]?.cachedValue || '#VALUE!' : String(value);
  };
  const displayGrid = useMemo(() => grid.map((row, rowIndex) => row.map((_, columnIndex) => evaluateCell(rowIndex, columnIndex))), [grid]);
  const exportXlsx = async () => {
    const blob = await createXlsx(grid.map((row) => row.map((cell, column) => ({ ...cell, formula: cell.value.startsWith('=') ? cell.value : undefined, result: cell.value.startsWith('=') ? evaluateCell(grid.indexOf(row), column) : undefined }))), sheetName);
    downloadBlob(blob, (sheetName || 'workbook').replace(/[\\/:*?"<>|]/g, '_') + '.xlsx'); setStatus('Excel workbook downloaded.');
  };
  const exportCsv = () => {
    const csv = grid.map((row, r) => row.map((cell, c) => { const value = displayGrid[r][c]; return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value; }).join(',')).join('\r\n');
    downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), (sheetName || 'sheet') + '.csv');
  };
  const importCsv = async (file?: File) => {
    if (!file) return;
    const rows = parseCsv(await file.text()); const height = Math.max(ROW_COUNT, rows.length); const width = Math.max(COLUMN_COUNT, ...rows.map((row) => row.length));
    setGrid(Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => ({ value: rows[r]?.[c] || '' })))); setSheetName(file.name.replace(/\.csv$/i, '') || 'Sheet1'); setStatus('CSV imported. Download as XLSX when ready.');
  };
  const importXlsx = async (file?: File) => {
    if (!file) return;
    try {
      const zip = await JSZip.loadAsync(file);
      const workbookFile = zip.file('xl/workbook.xml'); if (!workbookFile) throw new Error('This is not an XLSX workbook.');
      const workbookXml = new DOMParser().parseFromString(await workbookFile.async('text'), 'application/xml');
      const sheet = workbookXml.getElementsByTagNameNS('*', 'sheet')[0]; if (!sheet) throw new Error('No worksheet found.');
      const relationshipsFile = zip.file('xl/_rels/workbook.xml.rels');
      const relationships = relationshipsFile ? new DOMParser().parseFromString(await relationshipsFile.async('text'), 'application/xml') : null;
      const relationship = Array.from(relationships?.getElementsByTagNameNS('*', 'Relationship') || []).find((item) => item.getAttribute('Id') === sheet.getAttribute('r:id'));
      const target = (relationship?.getAttribute('Target') || 'worksheets/sheet1.xml').replace(/^\//, '');
      const worksheetPath = target.startsWith('xl/') ? target : 'xl/' + target.replace(/^\.\//, '');
      const worksheetFile = zip.file(worksheetPath); if (!worksheetFile) throw new Error('The first worksheet could not be found.');
      const worksheet = new DOMParser().parseFromString(await worksheetFile.async('text'), 'application/xml');
      const sharedFile = zip.file('xl/sharedStrings.xml');
      const sharedStrings = sharedFile ? Array.from(new DOMParser().parseFromString(await sharedFile.async('text'), 'application/xml').getElementsByTagNameNS('*', 'si')).map((item) => Array.from(item.getElementsByTagNameNS('*', 't')).map((part) => part.textContent || '').join('')) : [];
      const parseCell = (reference: string) => { const match = reference.match(/^([A-Z]+)(\d+)$/i); if (!match) return null; let column = 0; for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64; return { row: Number(match[2]) - 1, column: column - 1 }; };
      let maxRow = 0; let maxColumn = 0;
      const imported = Array.from(worksheet.getElementsByTagNameNS('*', 'c')).flatMap((cell) => { const position = parseCell(cell.getAttribute('r') || ''); if (!position) return []; maxRow = Math.max(maxRow, position.row + 1); maxColumn = Math.max(maxColumn, position.column + 1); return [{ cell, ...position }]; }).filter((item) => item.row < 250 && item.column < 26);
      const rowCount = Math.max(ROW_COUNT, Math.min(250, maxRow)); const columnCount = Math.max(COLUMN_COUNT, Math.min(26, maxColumn));
      const result: SpreadsheetGrid = Array.from({ length: rowCount }, () => Array.from({ length: columnCount }, emptyCell));
      imported.forEach(({ cell, row, column }) => {
        const formula = cell.getElementsByTagNameNS('*', 'f')[0]?.textContent;
        const value = cell.getElementsByTagNameNS('*', 'v')[0]?.textContent || '';
        const type = cell.getAttribute('t');
        const text = type === 's' ? sharedStrings[Number(value)] || '' : type === 'inlineStr' ? Array.from(cell.getElementsByTagNameNS('*', 't')).map((item) => item.textContent || '').join('') : value;
        result[row][column] = formula ? { value: '=' + formula, cachedValue: value } : { value: text };
      });
      setGrid(result); setActive({ row: 0, column: 0 }); setSheetName(sheet.getAttribute('name') || file.name.replace(/\.xlsx$/i, '') || 'Sheet1');
      setStatus(maxRow > 250 || maxColumn > 26 ? 'Opened the first sheet; this editor currently imports up to 250 rows and 26 columns.' : 'Opened the first sheet. Common formulas recalculate here; unsupported formulas retain their cached value.');
    } catch { setStatus('Could not open this workbook. Try a standard, unprotected .xlsx file.'); }
  };
  return <div className="office-tool">
    <div className="office-heading"><div><span className="office-kicker">SPREADSHEET STUDIO</span><Typography variant="h4">Build a workbook</Typography><Typography color="text.secondary">Edit cells, try common formulas, and export Excel or CSV.</Typography></div><Button variant="contained" onClick={() => void exportXlsx()}>Download XLSX</Button></div>
    <Paper className="office-card office-sheet-toolbar" variant="outlined"><TextField size="small" label="Sheet name" value={sheetName} onChange={(event) => setSheetName(event.target.value)} /><TextField size="small" label="Selected cell" value={columnName(active.column) + (active.row + 1)} InputProps={{ readOnly: true }} /><TextField size="small" fullWidth label="Formula or value" value={activeCell.value} onChange={(event) => updateCell(active.row, active.column, event.target.value)} placeholder="Example: =SUM(B2:B8)" /><Button component="label" variant="outlined">Open XLSX<input hidden type="file" accept=".xlsx" onChange={(event) => { void importXlsx(event.target.files?.[0]); event.target.value = ''; }} /></Button><Button component="label" variant="outlined">Import CSV<input hidden type="file" accept=".csv,text/csv" onChange={(event) => { void importCsv(event.target.files?.[0]); event.target.value = ''; }} /></Button><Button variant="outlined" onClick={exportCsv}>Download CSV</Button></Paper>
    <Paper className="office-sheet-wrap" variant="outlined">
      <div className="office-sheet-grid" style={{ '--sheet-columns': Math.max(COLUMN_COUNT, grid[0]?.length || 0) } as React.CSSProperties}>
        <div className="office-sheet-corner" />
        {Array.from({ length: Math.max(COLUMN_COUNT, grid[0]?.length || 0) }, (_, column) => <div className="office-sheet-col" key={'col-' + column}>{columnName(column)}</div>)}
        {grid.map((row, rowIndex) => (
          <div className="office-sheet-row" key={'row-' + rowIndex}>
            <div className="office-sheet-rownum">{rowIndex + 1}</div>
            {row.map((cell, columnIndex) => <input key={columnIndex} className={(rowIndex === 0 ? 'office-sheet-header ' : '') + (active.row === rowIndex && active.column === columnIndex ? 'office-sheet-active' : '')} aria-label={columnName(columnIndex) + (rowIndex + 1)} value={displayGrid[rowIndex]?.[columnIndex] || ''} onFocus={() => setActive({ row: rowIndex, column: columnIndex })} onChange={(event) => updateCell(rowIndex, columnIndex, event.target.value)} />)}
          </div>
        ))}
      </div>
    </Paper>
    <div className="office-footer"><span>Formulas: +, −, ×, ÷, %, powers, parentheses, SUM, AVERAGE, MIN, MAX, COUNT</span><span>{status || 'Spreadsheet drafts save automatically in this browser.'}</span><span>Imports the first worksheet from standard XLSX files; advanced Excel features may not round-trip.</span></div>
  </div>;
}
