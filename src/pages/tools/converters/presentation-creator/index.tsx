import { useEffect, useState } from 'react';
import { Button, ButtonGroup, Paper, TextField, Typography } from '@mui/material';
import { createPptx, downloadBlob, PresentationSlide } from '../office-suite';
import '../office-suite.css';

const newSlide = (index: number): PresentationSlide => ({ title: index === 0 ? 'A clear idea starts here' : 'Slide title', body: index === 0 ? 'Add supporting points, a story, or a call to action.\nKeep each slide focused on one idea.' : 'Add your points here.', background: '#ffffff' });

export default function PresentationCreator() {
  const [slides, setSlides] = useState<PresentationSlide[]>(() => { try { if (typeof window !== 'undefined') { const saved = JSON.parse(localStorage.getItem('ihavesomework-presentation-draft') || 'null'); if (Array.isArray(saved) && saved.length) return saved; } } catch { /* Ignore a malformed local draft. */ } return [newSlide(0)]; });
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState('');
  useEffect(() => { try { localStorage.setItem('ihavesomework-presentation-draft', JSON.stringify(slides)); } catch { setStatus('Browser storage is full; download your deck to keep a copy.'); } }, [slides]);
  const update = (patch: Partial<PresentationSlide>) => setSlides((current) => current.map((slide, index) => index === selected ? { ...slide, ...patch } : slide));
  const addSlide = () => { setSlides((current) => [...current, newSlide(current.length)]); setSelected(slides.length); };
  const moveSlide = (delta: number) => {
    const destination = selected + delta; if (destination < 0 || destination >= slides.length) return;
    setSlides((current) => { const next = [...current]; [next[selected], next[destination]] = [next[destination], next[selected]]; return next; }); setSelected(destination);
  };
  const removeSlide = () => {
    if (slides.length <= 1) return;
    setSlides((current) => current.filter((_, index) => index !== selected)); setSelected((index) => Math.max(0, index - 1));
  };
  const exportPresentation = async () => {
    try { downloadBlob(await createPptx(slides), 'ihavesomework-presentation.pptx'); setStatus('PPTX downloaded.'); }
    catch { setStatus('Could not create the presentation.'); }
  };
  const slide = slides[selected] || slides[0];
  return <div className="office-tool">
    <div className="office-heading"><div><span className="office-kicker">PRESENTATION STUDIO</span><Typography variant="h4">Create a slide deck</Typography><Typography color="text.secondary">Build simple widescreen presentations and export editable PPTX slides.</Typography></div><Button variant="contained" onClick={() => void exportPresentation()}>Download PPTX</Button></div>
    <div className="office-presentation-layout"><Paper className="office-card office-slide-rail" variant="outlined"><div className="office-slide-rail-head"><strong>Slides · {slides.length}</strong><Button size="small" variant="contained" onClick={addSlide}>Add slide</Button></div>{slides.map((item, index) => <button key={index} className={'office-slide-thumb ' + (index === selected ? 'is-selected' : '')} onClick={() => setSelected(index)}><span>{index + 1}</span><strong>{item.title || 'Untitled slide'}</strong><small>{item.body.split('\n')[0] || 'No body text'}</small></button>)}</Paper>
      <div className="office-slide-workspace"><Paper className="office-card office-slide-actions" variant="outlined"><span>Slide {selected + 1}</span><ButtonGroup size="small"><Button onClick={() => moveSlide(-1)} disabled={selected === 0}>Move up</Button><Button onClick={() => moveSlide(1)} disabled={selected === slides.length - 1}>Move down</Button></ButtonGroup><Button size="small" color="error" onClick={removeSlide} disabled={slides.length <= 1}>Delete slide</Button></Paper>
        <div className="office-slide-preview" style={{ backgroundColor: slide.background }}><strong>{slide.title || 'Slide title'}</strong><span>{slide.body}</span></div>
        <Paper className="office-card office-slide-fields" variant="outlined"><TextField fullWidth label="Slide title" value={slide.title} onChange={(event) => update({ title: event.target.value })} /><TextField fullWidth multiline minRows={4} label="Body text · one point per line" value={slide.body} onChange={(event) => update({ body: event.target.value })} /><TextField type="color" label="Background color" value={slide.background} onChange={(event) => update({ background: event.target.value })} /><small>Each slide exports as editable title and body text boxes.</small></Paper>
      </div>
    </div>
    <div className="office-footer"><span>{slides.length} slide{slides.length === 1 ? '' : 's'}</span><span>{status || 'Create new decks in the browser and download as PowerPoint.'}</span><span>Importing existing PPTX files, images, charts, and animations are future additions.</span></div>
  </div>;
}
