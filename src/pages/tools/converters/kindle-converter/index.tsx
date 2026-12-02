import { useState } from 'react';
import { Button } from '@mui/material';

export default function KindleConverter() {
  const [generation, setGeneration] = useState(0);
  const base = `${import.meta.env.BASE_URL}kindle-converter/`;
  return (
    <section style={{ maxWidth: 1000, margin: 'auto', padding: 16 }}>
      <iframe
        key={generation}
        title="EPUB to MOBI and AZW3 converter"
        src={`${base}index.html`}
        sandbox="allow-scripts allow-downloads"
        referrerPolicy="no-referrer"
        style={{
          display: 'block',
          width: '100%',
          height: 890,
          border: '1px solid var(--line)',
          borderRadius: 14
        }}
      />
      <Button size="small" onClick={() => setGeneration((value) => value + 1)}>
        Reset converter
      </Button>
      <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.7 }}>
        This standalone converter is distributed under GPL-3.0.{' '}
        <a href={`${base}converter-source.zip`} download>
          Download its source
        </a>
        {' · '}
        <a href={`${base}LICENSE.txt`} target="_blank" rel="noreferrer">
          License
        </a>
        {' · '}
        <a href={`${base}NOTICE.txt`} target="_blank" rel="noreferrer">
          Attribution and changes
        </a>
      </p>
    </section>
  );
}
