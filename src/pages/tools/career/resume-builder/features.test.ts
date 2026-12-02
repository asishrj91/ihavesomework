// @vitest-environment jsdom

import JSZip from 'jszip';
import { blankResume, exampleResume, parseResume } from './model';
import {
  atsChecks,
  coverLetter,
  exportResumeDocx,
  extractResume,
  matchJob,
  resumeFromText,
  resumeText
} from './features';

beforeAll(() => {
  if (!Blob.prototype.arrayBuffer)
    Blob.prototype.arrayBuffer = function () {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
});

it('migrates old drafts and validates new page settings', () => {
  const old = { ...exampleResume() } as Record<string, unknown>;
  delete old.layout;
  delete old.application;
  expect(parseResume(JSON.stringify(old)).layout.margin).toBe(15);
  expect(() =>
    parseResume(
      JSON.stringify({
        ...blankResume(),
        layout: { font: 'Arial', size: 0, spacing: 1.4, margin: 15 }
      })
    )
  ).toThrow();
});

it('preserves imported entries under recognized headings without inventing details', () => {
  const r = resumeFromText(
    'Taylor Example\ntaylor@example.com\nSummary\nDesigner\nExperience\nAcme — 2020–2024\nBuilt accessible dashboards\nSkills\nReact, Figma'
  );
  expect(r.contact.email).toBe('taylor@example.com');
  expect(r.experience[0].details).toContain('Acme — 2020–2024');
  expect(r.experience[0].title).toBe('');
  expect(r.skills).toBe('React, Figma');
});

it('matches whole job tokens and only uses supplied achievements in letters', () => {
  const r = blankResume();
  r.skills = 'JavaScript';
  r.application = {
    role: 'Engineer',
    company: 'Acme',
    description: 'Java SQL JavaScript',
    letter: ''
  };
  expect(matchJob(r).matched).toContain('javascript');
  expect(matchJob(r).missing).toContain('java');
  expect(coverLetter(r)).toContain('Engineer position at Acme');
  expect(coverLetter(r)).not.toContain('SQL');
  expect(atsChecks(r)).toContain('Add your full name.');
});

it('exports contact data, ordered sections, Unicode and chosen page dimensions into DOCX', async () => {
  const r = exampleResume();
  r.contact.name = 'Zoë & 李';
  r.layout.margin = 20;
  r.order = ['skills', 'summary', 'experience', 'education', 'projects'];
  const blob = await exportResumeDocx(r);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const xml = await zip.file('word/document.xml')!.async('string');
  expect(xml).toContain('Zoë &amp; 李');
  expect(xml).toContain(r.contact.email);
  expect(xml).toContain('w:w="11906"');
  expect(xml).toContain('w:top="1134"');
  expect(xml.indexOf('Skills')).toBeLessThan(xml.indexOf('Summary'));
  const file = new File([await blob.arrayBuffer()], 'resume.docx');
  expect(await extractResume(file)).toContain('Zoë & 李');
  expect(resumeText(r)).toContain(r.contact.phone);
});
