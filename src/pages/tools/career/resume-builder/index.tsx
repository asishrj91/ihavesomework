import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle
} from '@mui/material';
import {
  blankEntry,
  blankResume,
  DRAFT_KEY,
  Entry,
  exampleResume,
  hasContent,
  moveItem,
  parseResume,
  Resume,
  Section,
  SECTION_LABELS,
  Template
} from './model';
import './resume.css';
import ResumeTools from './ResumeTools';

function readDraft() {
  try {
    const stored = localStorage.getItem(DRAFT_KEY);
    return {
      resume: stored ? parseResume(stored) : blankResume(),
      status: stored
        ? 'Draft restored from this browser'
        : 'Your draft stays on this device'
    };
  } catch {
    return {
      resume: blankResume(),
      status:
        'Could not restore the saved draft. It has not been overwritten. Import a backup or start editing to save a new draft.'
    };
  }
}
function downloadBackup(resume: Resume) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(resume, null, 2)], { type: 'application/json' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download =
    (resume.contact.name
      .trim()
      .replace(/[^\p{L}\p{N} -]/gu, '')
      .slice(0, 60) || 'my') + '-resume.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Field({
  label,
  value,
  onChange,
  multiline = false,
  placeholder,
  maxLength = 500
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <label className={'resume-field' + (multiline ? ' wide' : '')}>
      <span>{label}</span>
      {multiline ? (
        <textarea
          rows={5}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          type="text"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}

function ResumePreview({ resume }: { resume: Resume }) {
  const populated = hasContent(resume);
  const visibleEntries = (entries: Entry[]) =>
    entries.filter((entry) =>
      Object.entries(entry).some(([key, value]) => key !== 'id' && value.trim())
    );
  return (
    <article
      className={
        'resume-paper template-' + resume.template + ' paper-' + resume.paper
      }
      style={
        {
          '--resume-font':
            resume.layout.font === 'Auto'
              ? ['classic', 'executive'].includes(resume.template)
                ? 'Georgia'
                : 'Arial'
              : resume.layout.font,
          '--resume-size': resume.layout.size + 'pt',
          '--resume-spacing': resume.layout.spacing,
          '--resume-margin': resume.layout.margin + 'mm'
        } as React.CSSProperties
      }
      aria-label="Resume preview"
    >
      <header className="resume-document-header">
        {resume.contact.name && <h1>{resume.contact.name}</h1>}
        {resume.contact.headline && (
          <p className="resume-headline">{resume.contact.headline}</p>
        )}
        <div className="resume-contact-line">
          {[
            resume.contact.email,
            resume.contact.phone,
            resume.contact.location,
            resume.contact.website
          ]
            .filter(Boolean)
            .map((value, index) => (
              <span key={index}>{value}</span>
            ))}
        </div>
      </header>
      {!populated && (
        <div className="resume-paper-empty">
          <span>YOUR NEXT CHAPTER</span>
          <h2>
            A little space for
            <br />
            your biggest achievements.
          </h2>
          <p>
            Start with your name, or load the example to see how your resume
            will look.
          </p>
        </div>
      )}
      {resume.order.map((section) => {
        if (section === 'summary' || section === 'skills')
          return resume[section].trim() ? (
            <section className="resume-document-section" key={section}>
              <h2>{SECTION_LABELS[section]}</h2>
              <p className="resume-prose">{resume[section]}</p>
            </section>
          ) : null;
        const entries = visibleEntries(resume[section]);
        return entries.length ? (
          <section className="resume-document-section" key={section}>
            <h2>{SECTION_LABELS[section]}</h2>
            {entries.map((entry) => (
              <div className="resume-document-entry" key={entry.id}>
                <div className="resume-entry-heading">
                  <h3>{entry.title || entry.organization}</h3>
                  {entry.dates && <span>{entry.dates}</span>}
                </div>
                {((entry.title && entry.organization) || entry.location) && (
                  <p className="resume-entry-subtitle">
                    {[entry.title ? entry.organization : '', entry.location]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {entry.details.trim() && (
                  <ul>
                    {entry.details
                      .split('\n')
                      .filter((line) => line.trim())
                      .map((line, index) => (
                        <li key={index}>{line.replace(/^\s*[-•]\s*/, '')}</li>
                      ))}
                  </ul>
                )}
              </div>
            ))}
          </section>
        ) : null;
      })}
    </article>
  );
}

export default function ResumeBuilder() {
  const [initial] = useState(readDraft);
  const [resume, setResume] = useState(initial.resume);
  const [status, setStatus] = useState(initial.status);
  const [edited, setEdited] = useState(false);
  const [active, setActive] = useState<Section | 'contact'>('contact');
  const [mobileView, setMobileView] = useState<'edit' | 'preview'>('edit');
  const [pending, setPending] = useState<{
    title: string;
    description: string;
    action: () => void;
  } | null>(null);
  const [printHelp, setPrintHelp] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const update = (fn: (current: Resume) => Resume) => {
    setResume(fn);
    setEdited(true);
  };

  useEffect(() => {
    if (!edited) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(resume));
      setStatus('Saved on this device');
    } catch {
      setStatus(
        'Could not save locally. Download a backup to keep your changes.'
      );
    }
  }, [resume, edited]);

  const replaceResume = (next: Resume) => {
    setResume(next);
    setEdited(true);
    setActive('contact');
  };
  const requestReplace = (next: Resume, title: string) => {
    if (!hasContent(resume)) return replaceResume(next);
    setPending({
      title,
      description:
        'This will replace your current draft. Download a backup first if you want to keep it.',
      action: () => replaceResume(next)
    });
  };
  const importBackup = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 5_000_000)
        throw new Error('Choose a resume backup under 5 MB.');
      requestReplace(
        parseResume(await file.text()),
        'Replace draft with this backup?'
      );
    } catch (error) {
      setStatus(
        error instanceof SyntaxError
          ? 'This file is not valid JSON. Choose a resume backup exported by this builder.'
          : error instanceof Error
            ? error.message
            : 'Could not import this backup.'
      );
    }
  };
  const deleteDraft = () =>
    setPending({
      title: 'Delete your draft?',
      description:
        'This clears the editor and removes the saved resume from this browser. Downloaded backups are not deleted.',
      action: () => {
        try {
          localStorage.removeItem(DRAFT_KEY);
          setResume(blankResume());
          setEdited(false);
          setActive('contact');
          setStatus('Draft deleted. Nothing is saved until you edit again.');
        } catch {
          setStatus(
            'Could not delete the saved draft. Check your browser storage settings.'
          );
        }
      }
    });
  const entriesKey =
    active === 'experience' || active === 'education' || active === 'projects'
      ? active
      : null;
  const editEntry = (
    key: 'experience' | 'education' | 'projects',
    id: string,
    field: keyof Entry,
    value: string
  ) =>
    update((current) => ({
      ...current,
      [key]: current[key].map((entry) =>
        entry.id === id ? { ...entry, [field]: value } : entry
      )
    }));
  const name = resume.contact.name.trim() || 'My';

  return (
    <main id="main-content" className="resume-builder" tabIndex={-1}>
      <Helmet>
        <title>{name} Resume · ihavesomework</title>
        <meta
          name="description"
          content="Build a polished resume for free. Six templates, local versions, document import, cover letters, and PDF or DOCX export. No account required."
        />
        <style>{`@media print { @page { size: ${
          resume.paper === 'a4' ? 'A4' : 'letter'
        }; margin: ${resume.layout.margin}mm; } }`}</style>
      </Helmet>
      <div className="resume-intro">
        <div>
          <Link to="/categories/career" className="resume-back">
            ← Career tools
          </Link>
          <span className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</span>
          <h1>
            Good work deserves
            <br className="resume-mobile-break" /> a great resume.
          </h1>
          <p>A clear story. A confident first impression. Made by you.</p>
        </div>
        <span className="resume-privacy-badge">◈ Private & ad-free</span>
      </div>
      <div className="resume-toolbar">
        <div className="resume-save-status" role="status">
          {status}
        </div>
        <div className="resume-toolbar-actions">
          <Button
            size="small"
            onClick={() =>
              requestReplace(exampleResume(), 'Load the example resume?')
            }
          >
            Load example
          </Button>
          <Button size="small" onClick={() => inputRef.current?.click()}>
            Import backup
          </Button>
          <Button size="small" onClick={() => downloadBackup(resume)}>
            Download backup
          </Button>
          <Button
            variant="contained"
            disabled={!hasContent(resume)}
            onClick={() => setPrintHelp(true)}
          >
            Save as PDF
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Import resume backup"
            onChange={(e) => {
              void importBackup(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>
      <ResumeTools resume={resume} update={update} replace={requestReplace} />
      <div className="resume-mobile-tabs">
        <button
          type="button"
          aria-pressed={mobileView === 'edit'}
          onClick={() => setMobileView('edit')}
        >
          Edit resume
        </button>
        <button
          type="button"
          aria-pressed={mobileView === 'preview'}
          onClick={() => setMobileView('preview')}
        >
          Preview
        </button>
      </div>
      <div className={'resume-workspace mobile-' + mobileView}>
        <aside className="resume-editor" aria-label="Resume editor">
          <section className="resume-design">
            <span className="resume-step">01 / MAKE IT YOURS</span>
            <h2>Choose your look</h2>
            <div className="resume-templates">
              {(
                [
                  'classic',
                  'modern',
                  'compact',
                  'creative',
                  'executive',
                  'minimal'
                ] as Template[]
              ).map((template) => (
                <button
                  key={template}
                  type="button"
                  className={resume.template === template ? 'selected' : ''}
                  aria-pressed={resume.template === template}
                  onClick={() =>
                    update((current) => ({ ...current, template }))
                  }
                >
                  <span
                    className={'template-thumbnail thumb-' + template}
                    aria-hidden="true"
                  >
                    <b />
                    <i />
                    <i />
                    <em />
                    <i />
                    <i />
                  </span>
                  <strong>
                    {template[0].toUpperCase() + template.slice(1)}
                  </strong>
                </button>
              ))}
            </div>
            <label className="resume-paper-select">
              Paper size
              <select
                value={resume.paper}
                onChange={(e) =>
                  update((current) => ({
                    ...current,
                    paper: e.target.value as Resume['paper']
                  }))
                }
              >
                <option value="a4">A4</option>
                <option value="letter">US Letter</option>
              </select>
            </label>
          </section>
          <section className="resume-design">
            <h2>Page controls</h2>
            <label className="resume-paper-select">
              Font
              <select
                value={resume.layout.font}
                onChange={(e) =>
                  update((r) => ({
                    ...r,
                    layout: { ...r.layout, font: e.target.value }
                  }))
                }
              >
                {['Auto', 'Arial', 'Georgia', 'Verdana', 'Times New Roman'].map(
                  (font) => (
                    <option key={font}>{font}</option>
                  )
                )}
              </select>
            </label>
            {(
              [
                ['size', 'Body font (pt)', 9, 16, 0.5],
                ['spacing', 'Line spacing', 1, 2, 0.05],
                ['margin', 'Margins (mm)', 8, 30, 1]
              ] as const
            ).map(([key, label, min, max, step]) => (
              <label className="resume-page-control" key={key}>
                <span>
                  {label} · {resume.layout[key]}
                </span>
                <input
                  aria-label={label}
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={resume.layout[key]}
                  onChange={(e) =>
                    update((r) => ({
                      ...r,
                      layout: { ...r.layout, [key]: Number(e.target.value) }
                    }))
                  }
                />
              </label>
            ))}
          </section>
          <section className="resume-content-editor">
            <span className="resume-step">02 / TELL YOUR STORY</span>
            <h2>Your details</h2>
            <div className="resume-section-nav" aria-label="Resume sections">
              {(['contact', ...resume.order] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active === key}
                  onClick={() => setActive(key)}
                >
                  {key === 'contact' ? 'Personal' : SECTION_LABELS[key]}
                </button>
              ))}
            </div>
            <div className="resume-form-heading">
              <h3>
                {active === 'contact'
                  ? 'Personal details'
                  : SECTION_LABELS[active]}
              </h3>
              {active !== 'contact' && (
                <div className="resume-order-actions">
                  <button
                    type="button"
                    aria-label={'Move ' + SECTION_LABELS[active] + ' up'}
                    disabled={resume.order.indexOf(active) === 0}
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        order: moveItem(
                          current.order,
                          current.order.indexOf(active),
                          -1
                        )
                      }))
                    }
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={'Move ' + SECTION_LABELS[active] + ' down'}
                    disabled={
                      resume.order.indexOf(active) === resume.order.length - 1
                    }
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        order: moveItem(
                          current.order,
                          current.order.indexOf(active),
                          1
                        )
                      }))
                    }
                  >
                    ↓
                  </button>
                </div>
              )}
            </div>
            {active === 'contact' && (
              <>
                <p className="resume-hint">
                  Include the ways you want employers to reach you. Every field
                  is optional.
                </p>
                <div className="resume-fields">
                  {(
                    [
                      ['name', 'Full name', 'e.g. Alex Morgan'],
                      [
                        'headline',
                        'Professional title',
                        'e.g. Product Designer'
                      ],
                      ['email', 'Email', 'you@example.com'],
                      ['phone', 'Phone', '+1 555 010 2048'],
                      ['location', 'Location', 'City, Country'],
                      [
                        'website',
                        'Website or LinkedIn',
                        'Your portfolio or profile URL'
                      ]
                    ] as const
                  ).map(([key, label, placeholder]) => (
                    <Field
                      key={key}
                      label={label}
                      placeholder={placeholder}
                      value={resume.contact[key]}
                      onChange={(value) =>
                        update((current) => ({
                          ...current,
                          contact: { ...current.contact, [key]: value }
                        }))
                      }
                    />
                  ))}
                </div>
              </>
            )}
            {active === 'summary' && (
              <>
                <p className="resume-hint">
                  Introduce your strengths in 2–4 sentences. Focus on the role
                  you want next.
                </p>
                <Field
                  label="Professional summary"
                  multiline
                  maxLength={8000}
                  value={resume.summary}
                  placeholder="What do you do well, and what have you achieved?"
                  onChange={(summary) =>
                    update((current) => ({ ...current, summary }))
                  }
                />
              </>
            )}
            {active === 'skills' && (
              <>
                <p className="resume-hint">
                  Keep it relevant. Use commas or new lines to separate your
                  skills.
                </p>
                <Field
                  label="Skills"
                  multiline
                  maxLength={8000}
                  value={resume.skills}
                  placeholder="e.g. Project management, Excel, Data analysis"
                  onChange={(skills) =>
                    update((current) => ({ ...current, skills }))
                  }
                />
              </>
            )}
            {entriesKey && (
              <>
                <p className="resume-hint">
                  List your most recent work first. Add one achievement per
                  line; each becomes a bullet.
                </p>
                {resume[entriesKey].map((entry, index) => (
                  <fieldset className="resume-entry-form" key={entry.id}>
                    <legend>
                      {SECTION_LABELS[entriesKey]} {index + 1}
                    </legend>
                    <div className="resume-entry-actions">
                      <button
                        type="button"
                        aria-label={'Move entry ' + (index + 1) + ' up'}
                        disabled={index === 0}
                        onClick={() =>
                          update((current) => ({
                            ...current,
                            [entriesKey]: moveItem(
                              current[entriesKey],
                              index,
                              -1
                            )
                          }))
                        }
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={'Move entry ' + (index + 1) + ' down'}
                        disabled={index === resume[entriesKey].length - 1}
                        onClick={() =>
                          update((current) => ({
                            ...current,
                            [entriesKey]: moveItem(
                              current[entriesKey],
                              index,
                              1
                            )
                          }))
                        }
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        aria-label={'Remove entry ' + (index + 1)}
                        onClick={() =>
                          setPending({
                            title: 'Remove this entry?',
                            description:
                              'This entry will be removed from your draft and preview.',
                            action: () =>
                              update((current) => ({
                                ...current,
                                [entriesKey]: current[entriesKey].filter(
                                  (item) => item.id !== entry.id
                                )
                              }))
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                    <div className="resume-fields">
                      <Field
                        label={
                          entriesKey === 'education'
                            ? 'Degree or qualification'
                            : entriesKey === 'projects'
                              ? 'Project name'
                              : 'Job title'
                        }
                        value={entry.title}
                        onChange={(value) =>
                          editEntry(entriesKey, entry.id, 'title', value)
                        }
                      />
                      <Field
                        label={
                          entriesKey === 'education'
                            ? 'School or university'
                            : entriesKey === 'projects'
                              ? 'Context or link'
                              : 'Company'
                        }
                        value={entry.organization}
                        onChange={(value) =>
                          editEntry(entriesKey, entry.id, 'organization', value)
                        }
                      />
                      <Field
                        label="Location"
                        value={entry.location}
                        onChange={(value) =>
                          editEntry(entriesKey, entry.id, 'location', value)
                        }
                      />
                      <Field
                        label="Dates"
                        placeholder="e.g. Jan 2022 – Present"
                        value={entry.dates}
                        onChange={(value) =>
                          editEntry(entriesKey, entry.id, 'dates', value)
                        }
                      />
                      <Field
                        label="Highlights (one per line)"
                        multiline
                        maxLength={8000}
                        value={entry.details}
                        onChange={(value) =>
                          editEntry(entriesKey, entry.id, 'details', value)
                        }
                      />
                    </div>
                  </fieldset>
                ))}
                <Button
                  variant="outlined"
                  fullWidth
                  disabled={resume[entriesKey].length >= 30}
                  onClick={() =>
                    update((current) => ({
                      ...current,
                      [entriesKey]: [...current[entriesKey], blankEntry()]
                    }))
                  }
                >
                  + Add{' '}
                  {entriesKey === 'experience'
                    ? 'experience'
                    : entriesKey === 'education'
                      ? 'education'
                      : 'project'}
                </Button>
              </>
            )}
          </section>
          <div className="resume-storage-note">
            <strong>Your resume belongs to you.</strong>
            <p>
              Drafts are saved in this browser, including on shared devices.
              Download a backup before clearing browser data or switching
              devices.
            </p>
            <button type="button" onClick={deleteDraft}>
              Delete my draft
            </button>
          </div>
        </aside>
        <section className="resume-preview-panel" aria-label="Live preview">
          <div className="resume-preview-label">
            <span>LIVE PREVIEW</span>
            <span>
              {resume.paper === 'a4' ? 'A4' : 'US Letter'} · {resume.template}
            </span>
          </div>
          <ResumePreview resume={resume} />
          <p className="resume-preview-note">
            Empty sections stay hidden. Your browser’s print preview shows the
            final page breaks.
          </p>
        </section>
      </div>
      <Dialog open={!!pending} onClose={() => setPending(null)}>
        <DialogTitle>{pending?.title}</DialogTitle>
        <DialogContent>{pending?.description}</DialogContent>
        <DialogActions>
          <Button onClick={() => setPending(null)}>Cancel</Button>
          <Button
            onClick={() => {
              pending?.action();
              setPending(null);
            }}
            variant="contained"
          >
            Confirm
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={printHelp} onClose={() => setPrintHelp(false)}>
        <DialogTitle>Save a clean, ready-to-send PDF</DialogTitle>
        <DialogContent>
          <ol className="resume-print-steps">
            <li>
              Choose <strong>Save as PDF</strong> in your browser’s print
              destination.
            </li>
            <li>
              Use <strong>{resume.paper === 'a4' ? 'A4' : 'US Letter'}</strong>{' '}
              paper and 100% scale.
            </li>
            <li>
              Turn off <strong>headers and footers</strong> to exclude the
              website address and date.
            </li>
            <li>Review the page breaks, then save your file.</li>
          </ol>
          <p>
            Only your resume is printed. Text remains selectable; the editor and
            empty sections are excluded.
          </p>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPrintHelp(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              setPrintHelp(false);
              window.print();
            }}
          >
            Open print dialog
          </Button>
        </DialogActions>
      </Dialog>
    </main>
  );
}
