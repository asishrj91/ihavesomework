import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions
} from '@mui/material';
import { diffWords } from 'diff';
import { Resume, parseResume, DRAFT_KEY } from './model';
import {
  atsChecks,
  coverLetter,
  exportResumeDocx,
  extractResume,
  matchJob,
  resumeFromText,
  resumeText
} from './features';
import { downloadBlob } from '../../converters/office-suite';

type Version = { id: string; name: string; saved: string; data: Resume };
const versionKey = DRAFT_KEY + '.versions';
function readVersions(): { items: Version[]; error: string } {
  try {
    const raw = JSON.parse(localStorage.getItem(versionKey) || '[]');
    if (!Array.isArray(raw) || raw.length > 20) throw new Error();
    return {
      items: raw.map((v) => {
        if (
          typeof v.name !== 'string' ||
          typeof v.id !== 'string' ||
          typeof v.saved !== 'string'
        )
          throw new Error();
        return { ...v, data: parseResume(JSON.stringify(v.data)) };
      }),
      error: ''
    };
  } catch {
    return {
      items: [],
      error:
        'Saved versions could not be read. Existing storage is preserved until you explicitly save a version.'
    };
  }
}
export default function ResumeTools({
  resume,
  update,
  replace
}: {
  resume: Resume;
  update: (fn: (current: Resume) => Resume) => void;
  replace: (resume: Resume, title: string) => void;
}) {
  const [tab, setTab] = useState('');
  const [initial] = useState(readVersions);
  const [versions, setVersions] = useState(initial.items);
  const [message, setMessage] = useState(initial.error);
  const [busy, setBusy] = useState(false);
  const [imported, setImported] = useState('');
  const [versionName, setVersionName] = useState('');
  const [compare, setCompare] = useState('');
  const [draftLetter, setDraftLetter] = useState('');
  const app = resume.application;
  const changeApp = (key: keyof Resume['application'], value: string) =>
    update((r) => ({ ...r, application: { ...r.application, [key]: value } }));
  const saveVersions = (items: Version[]) => {
    try {
      localStorage.setItem(versionKey, JSON.stringify(items));
      setVersions(items);
      setMessage('Versions saved on this device.');
    } catch {
      setMessage(
        'Could not save versions. Browser storage may be full. Download a backup first.'
      );
    }
  };
  const addVersion = (data: Resume, name: string) => {
    if (versions.length >= 20) {
      setMessage(
        'You can keep 20 saved versions. Download a backup and remove an old version first.'
      );
      return;
    }
    saveVersions([
      ...versions,
      {
        id: crypto.randomUUID(),
        name: name.trim() || 'Untitled version',
        saved: new Date().toISOString(),
        data: structuredClone(data)
      }
    ]);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : 'Could not complete this action.'
      );
    } finally {
      setBusy(false);
    }
  };
  const downloadDocx = (letter = false) =>
    run(async () =>
      downloadBlob(
        await exportResumeDocx(resume, letter),
        letter ? 'cover-letter.docx' : 'resume.docx'
      )
    );
  const target = versions.find((v) => v.id === compare);
  const match = matchJob(resume);
  const issues = atsChecks(resume);
  return (
    <section className="resume-tools" aria-label="Resume tools">
      <div className="resume-tools-buttons">
        {[
          ['import', 'Import PDF / DOCX'],
          ['tailor', 'Tailor to a job'],
          ['ats', 'ATS checks'],
          ['letter', 'Cover letter'],
          ['versions', 'Saved versions'],
          ['export', 'Export DOCX / TXT']
        ].map(([id, label]) => (
          <Button
            key={id}
            size="small"
            variant="outlined"
            onClick={() => {
              setTab(id);
              setMessage(initial.error);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <Dialog
        open={!!tab}
        fullWidth
        maxWidth="md"
        onClose={() => {
          if (!busy) setTab('');
        }}
      >
        <DialogTitle>
          {
            {
              import: 'Import and review',
              tailor: 'Tailor to a job',
              ats: 'Resume readability checks',
              letter: 'Cover letter builder',
              versions: 'Saved versions',
              export: 'Export your resume'
            }[tab]
          }
        </DialogTitle>
        <DialogContent className="resume-tools-content">
          {tab === 'import' && (
            <>
              <p>
                PDF and DOCX text is extracted on your device. Review the text
                before importing. Headings such as Experience, Education and
                Skills are recognized. Individual jobs may need to be separated
                and corrected in the editor. Scanned PDFs need OCR first.
              </p>
              <Button component="label" variant="outlined" disabled={busy}>
                Choose PDF or DOCX
                <input
                  hidden
                  type="file"
                  accept=".pdf,.docx"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file)
                      void run(async () => {
                        setImported(await extractResume(file));
                      });
                  }}
                />
              </Button>
              {imported && (
                <>
                  <label>
                    Extracted text
                    <textarea
                      rows={14}
                      maxLength={60000}
                      value={imported}
                      onChange={(e) => setImported(e.target.value)}
                    />
                  </label>
                  <Button
                    disabled={busy || !imported.trim()}
                    onClick={() => {
                      try {
                        const next = resumeFromText(imported);
                        replace(next, 'Replace draft with imported resume?');
                        setTab('');
                      } catch (e) {
                        setMessage((e as Error).message);
                      }
                    }}
                  >
                    Import reviewed text
                  </Button>
                </>
              )}
            </>
          )}
          {tab === 'tailor' && (
            <>
              <div className="resume-tools-grid">
                <label>
                  Target role
                  <input
                    maxLength={500}
                    value={app.role}
                    onChange={(e) => changeApp('role', e.target.value)}
                  />
                </label>
                <label>
                  Company
                  <input
                    maxLength={500}
                    value={app.company}
                    onChange={(e) => changeApp('company', e.target.value)}
                  />
                </label>
              </div>
              <label>
                Job description
                <textarea
                  rows={8}
                  maxLength={30000}
                  value={app.description}
                  onChange={(e) => changeApp('description', e.target.value)}
                />
              </label>
              <p>
                Local keyword comparison, not an AI assessment or hiring
                prediction. Add missing terms only when supported by your actual
                experience.
              </p>
              {app.description.trim() && (
                <>
                  <h3>Terms already in your resume</h3>
                  <p>{match.matched.join(', ') || 'No exact matches found.'}</p>
                  <h3>Terms to review</h3>
                  <p>
                    {match.missing.slice(0, 40).join(', ') ||
                      'All identified terms appear in your resume.'}
                  </p>
                  <h3>Suggested opening</h3>
                  <p>
                    {[
                      resume.contact.headline,
                      match.matched.length
                        ? 'Relevant experience includes ' +
                          match.matched.slice(0, 5).join(', ') +
                          '.'
                        : resume.summary
                    ]
                      .filter(Boolean)
                      .join('. ') ||
                      'Add your title and experience to generate a grounded opening.'}
                  </p>
                  <p>
                    Prioritize existing bullets containing these matched terms.
                    Preserve the original facts and include measurable results
                    only when you can support them.
                  </p>
                </>
              )}
            </>
          )}
          {tab === 'ats' && (
            <>
              <p>
                Checks for common contact, structure and readability issues.
                These are advisory; every employer’s ATS behaves differently.
                Section headings in this builder use standard names.
              </p>
              {issues.length ? (
                <ul>
                  {issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              ) : (
                <p>No issues found by these basic checks.</p>
              )}
              <h3>Extracted reading order</h3>
              <pre>{resumeText(resume)}</pre>
            </>
          )}
          {tab === 'letter' && (
            <>
              <div className="resume-tools-grid">
                <label>
                  Target role
                  <input
                    maxLength={500}
                    value={app.role}
                    onChange={(e) => changeApp('role', e.target.value)}
                  />
                </label>
                <label>
                  Company
                  <input
                    maxLength={500}
                    value={app.company}
                    onChange={(e) => changeApp('company', e.target.value)}
                  />
                </label>
              </div>
              <Button
                disabled={!app.role.trim() || !app.company.trim()}
                onClick={() => setDraftLetter(coverLetter(resume))}
              >
                Create draft from resume
              </Button>
              {draftLetter && (
                <>
                  <h3>Suggested draft</h3>
                  <pre>{draftLetter}</pre>
                  <Button
                    onClick={() => {
                      changeApp('letter', draftLetter);
                      setDraftLetter('');
                    }}
                  >
                    Use this draft
                  </Button>
                  <Button onClick={() => setDraftLetter('')}>
                    Discard suggestion
                  </Button>
                </>
              )}
              <label>
                Your letter
                <textarea
                  rows={14}
                  maxLength={15000}
                  value={app.letter}
                  onChange={(e) => changeApp('letter', e.target.value)}
                />
              </label>
              <p>
                Review the draft and add a specific reason for choosing this
                company. Drafts reuse your supplied resume facts.
              </p>
              <Button
                disabled={!app.letter.trim() || busy}
                onClick={() => void downloadDocx(true)}
              >
                Download letter DOCX
              </Button>
              <Button
                disabled={!app.letter.trim()}
                onClick={() =>
                  downloadBlob(
                    new Blob([app.letter], {
                      type: 'text/plain;charset=utf-8'
                    }),
                    'cover-letter.txt'
                  )
                }
              >
                Download letter TXT
              </Button>
            </>
          )}
          {tab === 'versions' && (
            <>
              <p>
                Save snapshots for different applications. Your current draft
                continues to autosave separately. Versions include layout, job
                description and cover letter.
              </p>
              <label>
                New version name
                <input
                  maxLength={100}
                  value={versionName}
                  onChange={(e) => setVersionName(e.target.value)}
                  placeholder="Product designer — Company name"
                />
              </label>
              <Button
                disabled={!versionName.trim()}
                onClick={() => addVersion(resume, versionName)}
              >
                Save current version
              </Button>
              {versions.map((v) => (
                <div className="resume-version-row" key={v.id}>
                  <input
                    aria-label={'Rename ' + v.name}
                    maxLength={100}
                    value={v.name}
                    onChange={(e) =>
                      saveVersions(
                        versions.map((item) =>
                          item.id === v.id
                            ? { ...item, name: e.target.value }
                            : item
                        )
                      )
                    }
                  />
                  <small>{new Date(v.saved).toLocaleString()}</small>
                  <Button
                    onClick={() => {
                      replace(v.data, 'Load ' + v.name + '?');
                      setTab('');
                    }}
                  >
                    Load
                  </Button>
                  <Button onClick={() => addVersion(v.data, v.name + ' copy')}>
                    Duplicate
                  </Button>
                  <Button onClick={() => setCompare(v.id)}>Compare</Button>
                  <Button
                    color="error"
                    onClick={() => {
                      downloadBlob(
                        new Blob([JSON.stringify(v.data, null, 2)], {
                          type: 'application/json'
                        }),
                        v.name + '.json'
                      );
                      saveVersions(versions.filter((item) => item.id !== v.id));
                      if (compare === v.id) setCompare('');
                    }}
                  >
                    Download & remove
                  </Button>
                </div>
              ))}
              {target && (
                <>
                  <h3>{target.name} → current draft</h3>
                  <p>
                    Red struck text was removed; green underlined text was
                    added.
                  </p>
                  <pre>
                    {diffWords(resumeText(target.data), resumeText(resume)).map(
                      (part, i) =>
                        part.added ? (
                          <ins key={i}>{part.value}</ins>
                        ) : part.removed ? (
                          <del key={i}>{part.value}</del>
                        ) : (
                          <span key={i}>{part.value}</span>
                        )
                    )}
                  </pre>
                  <p>
                    Layout: {target.data.template} → {resume.template}; font{' '}
                    {target.data.layout.font} → {resume.layout.font};{' '}
                    {target.data.layout.size} → {resume.layout.size} pt. Cover
                    letter{' '}
                    {target.data.application.letter === app.letter
                      ? 'unchanged'
                      : 'changed'}
                    .
                  </p>
                </>
              )}
            </>
          )}
          {tab === 'export' && (
            <>
              <p>
                DOCX contains editable headings, paragraphs and bullets, with
                your font, paper size, spacing and margins. Decorative template
                styling and page breaks can differ in Word. Use Save as PDF for
                the preview’s design.
              </p>
              <Button disabled={busy} onClick={() => void downloadDocx()}>
                Download DOCX
              </Button>
              <Button
                onClick={() =>
                  downloadBlob(
                    new Blob([resumeText(resume)], {
                      type: 'text/plain;charset=utf-8'
                    }),
                    'resume.txt'
                  )
                }
              >
                Download plain text
              </Button>
            </>
          )}
          <p role="status">{busy ? 'Processing…' : message}</p>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setTab('')}>
            Close
          </Button>
        </DialogActions>
      </Dialog>
    </section>
  );
}
