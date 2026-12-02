import JSZip from 'jszip';
import {
  blankEntry,
  blankResume,
  Resume,
  Section,
  SECTION_LABELS
} from './model';
import { createDocx, escapeXml } from '../../converters/office-suite';

export const resumeText = (resume: Resume) =>
  [
    ...Object.values(resume.contact).filter(Boolean),
    ...resume.order.flatMap((key) => {
      const content =
        key === 'skills' || key === 'summary'
          ? resume[key]
          : resume[key]
              .map((e) =>
                [e.title, e.organization, e.location, e.dates, e.details]
                  .filter(Boolean)
                  .join('\n')
              )
              .join('\n\n');
      return content.trim() ? ['\n' + SECTION_LABELS[key], content] : [];
    })
  ].join('\n');

export async function extractResume(file: File): Promise<string> {
  if (file.size > 10_000_000)
    throw new Error('Choose a PDF or DOCX under 10 MB.');
  let text = '';
  if (/\.docx$/i.test(file.name)) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const part = zip.file('word/document.xml');
    if (!part) throw new Error('This is not a supported DOCX document.');
    const xml = await part.async('string');
    if (xml.length > 2_000_000)
      throw new Error('The document contains too much text.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror'))
      throw new Error('Could not read this DOCX document.');
    const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    text = Array.from(doc.getElementsByTagNameNS(ns, 'p'))
      .map((p) =>
        Array.from(p.getElementsByTagNameNS(ns, 't'))
          .map((t) => t.textContent)
          .join('')
      )
      .join('\n');
  } else if (/\.pdf$/i.test(file.name)) {
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 30)
        throw new Error('Import up to 30 resume pages at a time.');
      const pages: string[] = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        pages.push(
          content.items
            .map((item) =>
              'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : ''
            )
            .join('')
        );
        page.cleanup();
      }
      text = pages.join('\n\n');
    } finally {
      await task.destroy();
    }
  } else throw new Error('Choose a PDF or DOCX file.');
  if (!text.trim())
    throw new Error(
      'No selectable text found. Scanned PDFs need OCR before importing.'
    );
  if (text.length > 60000)
    throw new Error('This document is too long for the resume importer.');
  return text;
}

// Conservative section mapping: keep uncertain entry structure together for review.
export function resumeFromText(text: string): Resume {
  const result = blankResume();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const headings: Record<string, Section> = {
    summary: 'summary',
    'professional summary': 'summary',
    profile: 'summary',
    objective: 'summary',
    experience: 'experience',
    'work experience': 'experience',
    'professional experience': 'experience',
    employment: 'experience',
    education: 'education',
    skills: 'skills',
    'technical skills': 'skills',
    projects: 'projects',
    'selected projects': 'projects'
  };
  let section: Section = 'summary';
  result.contact.email =
    text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || '';
  result.contact.name = (lines[0] || '').slice(0, 500);
  const sections: Record<Section, string[]> = {
    summary: [],
    skills: [],
    experience: [],
    education: [],
    projects: []
  };
  for (const line of lines.slice(1)) {
    const heading = headings[line.toLowerCase().replace(/:$/, '')];
    if (heading) {
      section = heading;
      continue;
    }
    sections[section].push(line);
  }
  for (const key of result.order) {
    const content = sections[key].join('\n');
    if (content.length > 8000)
      throw new Error(
        'A section exceeds 8,000 characters. Shorten it in the import review before applying.'
      );
    if (key === 'summary' || key === 'skills') result[key] = content;
    else if (content) result[key] = [{ ...blankEntry(), details: content }];
  }
  return result;
}

const tokens = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) || [];
const ignored = new Set(
  'the and for with that this from have your will you are our their work team role years experience skills required responsibilities about into must able company candidates candidate opportunity looking seeking position working including ability strong excellent preferred such more other all can who has job'.split(
    ' '
  )
);
export function matchJob(resume: Resume) {
  const terms = [...new Set(tokens(resume.application.description))].filter(
    (t) => t.length > 2 && !ignored.has(t) && !/^\d+$/.test(t)
  );
  const actual = new Set(tokens(resumeText(resume)));
  return {
    matched: terms.filter((t) => actual.has(t)),
    missing: terms.filter((t) => !actual.has(t))
  };
}
export function atsChecks(resume: Resume): string[] {
  const issues: string[] = [];
  if (!resume.contact.name.trim()) issues.push('Add your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resume.contact.email))
    issues.push('Add a valid email address.');
  if (!resume.contact.phone.trim())
    issues.push('Add a phone number if you want employers to call you.');
  if (!resume.contact.headline.trim())
    issues.push('Add a clear professional title.');
  if (!resume.skills.trim())
    issues.push('Include skills relevant to your target role.');
  if (!resume.experience.length && !resume.projects.length)
    issues.push('Add experience or projects demonstrating your work.');
  for (const key of ['experience', 'education', 'projects'] as const)
    resume[key].forEach((entry, i) => {
      if (!entry.title.trim())
        issues.push(`${SECTION_LABELS[key]} ${i + 1}: add a clear title.`);
      if (key !== 'projects' && !entry.dates.trim())
        issues.push(`${SECTION_LABELS[key]} ${i + 1}: add dates.`);
      if (entry.details.split('\n').some((line) => line.length > 300))
        issues.push(
          `${SECTION_LABELS[key]} ${
            i + 1
          }: shorten long bullets for readability.`
        );
    });
  if (resume.layout.size < 10)
    issues.push('Consider a body font of at least 10 pt.');
  if (resume.layout.margin < 12)
    issues.push('Increase margins for a less crowded page.');
  if (resumeText(resume).split(/\s+/).length > 1000)
    issues.push(
      'Review the length and prioritize your most relevant achievements.'
    );
  return issues;
}
export function coverLetter(resume: Resume): string {
  const a = resume.application;
  const achievements = resume.experience
    .flatMap((e) => e.details.split('\n'))
    .filter(Boolean)
    .slice(0, 2);
  return [
    resume.contact.name,
    [resume.contact.email, resume.contact.phone].filter(Boolean).join(' · '),
    '',
    'Dear Hiring Manager,',
    '',
    `I am applying for the ${a.role || '[role]'} position at ${
      a.company || '[company]'
    }.`,
    '',
    resume.summary,
    achievements.length
      ? 'Relevant achievements from my experience:\n' +
        achievements.map((x) => '• ' + x.replace(/^[-•]\s*/, '')).join('\n')
      : '',
    '',
    'I would welcome the opportunity to discuss how my experience could contribute to your team.',
    '',
    'Sincerely,',
    resume.contact.name
  ]
    .filter((line, i, all) => line || all[i - 1])
    .join('\n');
}
export async function exportResumeDocx(
  resume: Resume,
  letter = false
): Promise<Blob> {
  const paragraph = (s: string) =>
    '<p>' + escapeXml(s).replace(/\n/g, '<br/>') + '</p>';
  const html = letter
    ? resume.application.letter.split('\n').map(paragraph).join('')
    : '<h1>' +
      escapeXml(resume.contact.name) +
      '</h1>' +
      paragraph(resume.contact.headline) +
      paragraph(
        [
          resume.contact.email,
          resume.contact.phone,
          resume.contact.location,
          resume.contact.website
        ]
          .filter(Boolean)
          .join(' · ')
      ) +
      resume.order
        .map((key) => {
          const content =
            key === 'summary' || key === 'skills'
              ? resume[key].trim()
                ? paragraph(resume[key])
                : ''
              : resume[key]
                  .filter((e) =>
                    [
                      e.title,
                      e.organization,
                      e.details,
                      e.dates,
                      e.location
                    ].some(Boolean)
                  )
                  .map(
                    (e) =>
                      '<h3>' +
                      escapeXml(
                        [e.title, e.organization].filter(Boolean).join(' · ')
                      ) +
                      '</h3>' +
                      paragraph(
                        [e.location, e.dates].filter(Boolean).join(' · ')
                      ) +
                      '<ul>' +
                      e.details
                        .split('\n')
                        .filter(Boolean)
                        .map(
                          (l) =>
                            '<li>' +
                            escapeXml(l.replace(/^[-•]\s*/, '')) +
                            '</li>'
                        )
                        .join('') +
                      '</ul>'
                  )
                  .join('');
          return content
            ? '<h2>' + SECTION_LABELS[key] + '</h2>' + content
            : '';
        })
        .join('');
  const blob = await createDocx(
    html,
    resume.contact.name + (letter ? ' cover letter' : ' resume')
  );
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  let doc = await zip.file('word/document.xml')!.async('string');
  const margin = Math.round((resume.layout.margin / 25.4) * 1440);
  doc = doc
    .replace(
      /<w:pgSz[^>]*\/>/,
      resume.paper === 'a4'
        ? '<w:pgSz w:w="11906" w:h="16838"/>'
        : '<w:pgSz w:w="12240" w:h="15840"/>'
    )
    .replace(
      /<w:pgMar[^>]*\/>/,
      `<w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}"/>`
    );
  zip.file('word/document.xml', doc);
  let styles = await zip.file('word/styles.xml')!.async('string');
  const font =
    resume.layout.font === 'Auto'
      ? resume.template === 'classic' || resume.template === 'executive'
        ? 'Georgia'
        : 'Arial'
      : resume.layout.font;
  styles = styles
    .replaceAll('Calibri', font)
    .replace('<w:sz w:val="22"/>', `<w:sz w:val="${resume.layout.size * 2}"/>`)
    .replace(
      '<w:name w:val="Normal"/>',
      `<w:name w:val="Normal"/><w:pPr><w:spacing w:line="${Math.round(
        resume.layout.spacing * 240
      )}" w:lineRule="auto"/></w:pPr>`
    );
  zip.file('word/styles.xml', styles);
  return zip.generateAsync({
    type: 'blob',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
}
