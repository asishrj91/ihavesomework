import { useEffect, useRef, useState } from 'react';
import { Button, ButtonGroup, Paper, TextField, Typography } from '@mui/material';
import JSZip from 'jszip';
import { createDocx, downloadBlob } from '../office-suite';
import '../office-suite.css';

export default function OfficeDocumentEditor() {
  const editor = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState('Untitled document');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState({ words: 0, characters: 0 });
  const updateCounts = () => {
    const text = editor.current?.innerText || '';
    setCounts({ words: text.trim() ? text.trim().split(/\s+/).length : 0, characters: text.length });
  };
  useEffect(() => {
    const saved = localStorage.getItem('ihavesomework-document-draft');
    if (saved && editor.current) {
      try { const draft = JSON.parse(saved); setTitle(draft.title || 'Untitled document'); editor.current.innerHTML = draft.html || ''; updateCounts(); } catch { /* Ignore an invalid local draft. */ }
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (editor.current) localStorage.setItem('ihavesomework-document-draft', JSON.stringify({ title, html: editor.current.innerHTML }));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [title, counts]);
  const format = (command: string, value?: string) => { editor.current?.focus(); document.execCommand(command, false, value); updateCounts(); };
  const insertTable = () => format('insertHTML', '<table border="1"><tbody><tr><td>Cell</td><td>Cell</td><td>Cell</td></tr><tr><td>Cell</td><td>Cell</td><td>Cell</td></tr><tr><td>Cell</td><td>Cell</td><td>Cell</td></tr></tbody></table><p></p>');
  const insertImage = (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 8 * 1024 * 1024) { setStatus('Choose a PNG or JPG image under 8 MiB.'); return; }
    const reader = new FileReader(); reader.onload = () => { if (typeof reader.result === 'string') format('insertImage', reader.result); }; reader.readAsDataURL(file);
  };
  const exportDocx = async () => {
    if (!editor.current) return;
    setBusy(true); setStatus('Preparing Word document…');
    try { downloadBlob(await createDocx(editor.current.innerHTML, title), (title.trim() || 'document').replace(/[\\/:*?"<>|]/g, '_') + '.docx'); setStatus('DOCX downloaded. Your draft is saved in this browser.'); }
    catch { setStatus('Could not create the DOCX file.'); }
    finally { setBusy(false); }
  };
  const importDocx = async (file?: File) => {
    if (!file) return;
    try {
      const zip = await JSZip.loadAsync(file); const documentXml = zip.file('word/document.xml');
      if (!documentXml) throw new Error('Missing Word document content.');
      const xml = new DOMParser().parseFromString(await documentXml.async('text'), 'application/xml');
      const paragraphs = Array.from(xml.getElementsByTagNameNS('*', 'p')).map((paragraph) => {
        const text = Array.from(paragraph.getElementsByTagNameNS('*', 't')).map((node) => node.textContent || '').join('');
        return '<p>' + text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>';
      }).join('');
      if (editor.current) editor.current.innerHTML = paragraphs || '<p></p>';
      setTitle(file.name.replace(/\.docx?$/i, '') || 'Imported document'); updateCounts(); setStatus('Imported document text. Review formatting and pagination before sharing.');
    } catch { setStatus('Could not read this DOCX file. Try a standard .docx document.'); }
  };
  return <div className="office-tool">
    <div className="office-heading"><div><span className="office-kicker">DOCUMENT STUDIO</span><Typography variant="h4">Write a document</Typography><Typography color="text.secondary">Format text, make lists, and export a Word file.</Typography></div><Button variant="contained" onClick={() => void exportDocx()} disabled={busy}>Download DOCX</Button></div>
    <Paper className="office-card office-doc-toolbar" variant="outlined"><TextField label="Document name" size="small" value={title} onChange={(event) => setTitle(event.target.value)} /><Button component="label" variant="outlined" size="small">Open DOCX<input hidden type="file" accept=".docx" onChange={(event) => { void importDocx(event.target.files?.[0]); event.target.value = ''; }} /></Button><span className="office-spacer"/><ButtonGroup size="small" variant="outlined"><Button onClick={() => format('bold')}><b>B</b></Button><Button onClick={() => format('italic')}><i>I</i></Button><Button onClick={() => format('underline')}><u>U</u></Button></ButtonGroup><TextField select size="small" label="Style" defaultValue="p" onChange={(event) => format('formatBlock', event.target.value)} SelectProps={{ native: true }}><option value="p">Paragraph</option><option value="h1">Title</option><option value="h2">Heading</option><option value="h3">Subheading</option></TextField><ButtonGroup size="small" variant="outlined"><Button onClick={() => format('insertUnorderedList')}>• List</Button><Button onClick={() => format('insertOrderedList')}>1. List</Button></ButtonGroup><Button size="small" variant="outlined" onClick={insertTable}>Insert table</Button><Button component="label" size="small" variant="outlined">Add image<input hidden type="file" accept="image/png,image/jpeg" onChange={(event) => { insertImage(event.target.files?.[0]); event.target.value = ''; }} /></Button></Paper>
    <Paper className="office-doc-page" variant="outlined"><div ref={editor} className="office-rich-editor" contentEditable suppressContentEditableWarning role="textbox" aria-label="Document content" aria-multiline="true" onInput={updateCounts} onKeyUp={updateCounts} onMouseUp={updateCounts}><h1>Start writing</h1><p>Type your document here. Use the toolbar to apply headings, emphasis, and lists.</p></div></Paper>
    <div className="office-footer"><span>{counts.words} words · {counts.characters} characters</span><span>{status || 'Draft saves automatically in this browser.'}</span><span>DOCX import currently brings in paragraph text; check advanced formatting after import.</span></div>
  </div>;
}
