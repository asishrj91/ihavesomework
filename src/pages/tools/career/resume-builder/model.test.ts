import {
  blankResume,
  exampleResume,
  hasContent,
  moveItem,
  parseResume,
  SECTIONS
} from './model';

describe('resume backups', () => {
  it('round-trips content, layout and section ordering without trusting IDs', () => {
    const resume = exampleResume();
    resume.contact.name = 'Zoë García 李';
    resume.order = [...SECTIONS].reverse();
    const restored = parseResume(JSON.stringify(resume));
    expect(restored.contact).toEqual(resume.contact);
    expect(restored.order).toEqual(resume.order);
    expect(restored.template).toBe('modern');
    expect(restored.experience[0].details).toBe(resume.experience[0].details);
    expect(restored.experience[0].id).not.toBe(resume.experience[0].id);
  });
  it.each([
    null,
    [],
    {},
    { ...blankResume(), version: 2 },
    {
      ...blankResume(),
      order: ['summary', 'summary', 'skills', 'education', 'projects']
    },
    { ...blankResume(), contact: { name: 123 } },
    { ...blankResume(), experience: Array(31).fill({}) },
    { ...blankResume(), template: 'unknown' }
  ])('rejects an incompatible or malformed backup', (value) => {
    expect(() => parseResume(JSON.stringify(value))).toThrow();
  });
  it('rejects oversized text fields', () => {
    expect(() =>
      parseResume(
        JSON.stringify({ ...blankResume(), summary: 'a'.repeat(8001) })
      )
    ).toThrow();
  });
  it('ignores unknown fields rather than merging them into app state', () => {
    const restored = parseResume(
      JSON.stringify({
        ...blankResume(),
        extra: '<script>bad()</script>',
        __proto__: { polluted: true }
      })
    );
    expect(restored).not.toHaveProperty('extra');
    expect(restored).not.toHaveProperty('polluted');
  });
  it('keeps fresh resumes independent and detects meaningful content', () => {
    const first = blankResume();
    first.order.reverse();
    expect(blankResume().order).toEqual(SECTIONS);
    expect(hasContent(blankResume())).toBe(false);
    expect(hasContent(exampleResume())).toBe(true);
  });
  it('reorders without mutating input or moving beyond the ends', () => {
    const order = [...SECTIONS];
    expect(moveItem(order, 1, -1).slice(0, 2)).toEqual([
      'experience',
      'summary'
    ]);
    expect(order).toEqual(SECTIONS);
    expect(moveItem(order, 0, -1)).toEqual(order);
    expect(moveItem(order, 4, 1)).toEqual(order);
  });
});
