export const DRAFT_KEY = 'ihavesomework.resume.v1';
export const SECTIONS = [
  'summary',
  'experience',
  'education',
  'skills',
  'projects'
] as const;
export type Section = (typeof SECTIONS)[number];
export type Template =
  | 'classic'
  | 'modern'
  | 'compact'
  | 'creative'
  | 'executive'
  | 'minimal';
export const SECTION_LABELS: Record<Section, string> = {
  summary: 'Summary',
  experience: 'Experience',
  education: 'Education',
  skills: 'Skills',
  projects: 'Projects'
};
export interface Entry {
  id: string;
  title: string;
  organization: string;
  location: string;
  dates: string;
  details: string;
}
export interface Resume {
  version: 1;
  template: Template;
  paper: 'a4' | 'letter';
  layout: { font: string; size: number; spacing: number; margin: number };
  application: {
    role: string;
    company: string;
    description: string;
    letter: string;
  };
  contact: {
    name: string;
    headline: string;
    email: string;
    phone: string;
    location: string;
    website: string;
  };
  summary: string;
  skills: string;
  experience: Entry[];
  education: Entry[];
  projects: Entry[];
  order: Section[];
}
export const blankEntry = (): Entry => ({
  id: crypto.randomUUID(),
  title: '',
  organization: '',
  location: '',
  dates: '',
  details: ''
});
export const blankResume = (): Resume => ({
  version: 1,
  template: 'classic',
  paper: 'a4',
  layout: { font: 'Auto', size: 11, spacing: 1.45, margin: 15 },
  application: { role: '', company: '', description: '', letter: '' },
  contact: {
    name: '',
    headline: '',
    email: '',
    phone: '',
    location: '',
    website: ''
  },
  summary: '',
  skills: '',
  experience: [],
  education: [],
  projects: [],
  order: [...SECTIONS]
});
export function hasContent(resume: Resume): boolean {
  return (
    Object.values(resume.contact).some(Boolean) ||
    !!resume.summary ||
    !!resume.skills ||
    ['experience', 'education', 'projects'].some((key) =>
      resume[key as 'experience'].some((entry) =>
        Object.entries(entry).some(
          ([field, value]) => field !== 'id' && value.trim()
        )
      )
    )
  );
}

// Validate imported files and stored drafts before allowing them into the editor.
// Copy only supported fields; never merge untrusted JSON into application objects.
export function parseResume(text: string): Resume {
  if (text.length > 5_000_000)
    throw new Error('This backup is too large. Choose a file under 5 MB.');
  const input: unknown = JSON.parse(text);
  const object = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Invalid resume backup.');
    return value as Record<string, unknown>;
  };
  const string = (value: unknown, limit = 500): string => {
    if (typeof value !== 'string' || value.length > limit)
      throw new Error('Invalid or oversized resume field.');
    return value;
  };
  const data = object(input);
  if (data.version !== 1)
    throw new Error('This backup version is not supported.');
  if (
    ![
      'classic',
      'modern',
      'compact',
      'creative',
      'executive',
      'minimal'
    ].includes(String(data.template)) ||
    !['a4', 'letter'].includes(String(data.paper))
  )
    throw new Error('Invalid resume layout.');
  if (
    !Array.isArray(data.order) ||
    data.order.length !== SECTIONS.length ||
    new Set(data.order).size !== SECTIONS.length ||
    data.order.some((key) => !SECTIONS.includes(key))
  )
    throw new Error('Invalid section order.');
  const result = blankResume();
  result.template = data.template as Template;
  result.paper = data.paper as Resume['paper'];
  result.order = [...data.order] as Section[];
  if (data.layout !== undefined) {
    const layout = object(data.layout);
    if (
      !['Auto', 'Arial', 'Georgia', 'Verdana', 'Times New Roman'].includes(
        String(layout.font)
      )
    )
      throw new Error('Invalid resume font.');
    const numeric = (key: string, min: number, max: number) => {
      const value = layout[key];
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value < min ||
        value > max
      )
        throw new Error('Invalid page settings.');
      return value;
    };
    result.layout = {
      font: String(layout.font),
      size: numeric('size', 9, 16),
      spacing: numeric('spacing', 1, 2),
      margin: numeric('margin', 8, 30)
    };
  }
  if (data.application !== undefined) {
    const app = object(data.application);
    result.application = {
      role: string(app.role),
      company: string(app.company),
      description: string(app.description, 30000),
      letter: string(app.letter, 15000)
    };
  }
  const contact = object(data.contact);
  for (const key of Object.keys(result.contact) as (keyof Resume['contact'])[])
    result.contact[key] = string(contact[key]);
  result.summary = string(data.summary, 8000);
  result.skills = string(data.skills, 8000);
  for (const key of ['experience', 'education', 'projects'] as const) {
    const entries = data[key];
    if (!Array.isArray(entries) || entries.length > 30)
      throw new Error('A section can contain up to 30 entries.');
    result[key] = entries.map((value) => {
      const entry = object(value);
      return {
        id: crypto.randomUUID(),
        title: string(entry.title),
        organization: string(entry.organization),
        location: string(entry.location),
        dates: string(entry.dates),
        details: string(entry.details, 8000)
      };
    });
  }
  return result;
}

export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const next = [...items];
  const target = index + direction;
  if (
    index < 0 ||
    index >= items.length ||
    target < 0 ||
    target >= items.length
  )
    return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function exampleResume(): Resume {
  return {
    ...blankResume(),
    template: 'modern',
    contact: {
      name: 'Alex Morgan',
      headline: 'Product Designer',
      email: 'alex@example.com',
      phone: '+1 555 010 2048',
      location: 'Austin, TX',
      website: 'alexmorgan.example'
    },
    summary:
      'Product designer who turns complex workflows into thoughtful, accessible experiences. Experienced in research, prototyping, and collaborating with engineering teams to ship useful products.',
    experience: [
      {
        id: crypto.randomUUID(),
        title: 'Product Designer',
        organization: 'Studio North',
        location: 'Austin, TX',
        dates: '2022 – Present',
        details:
          'Led the redesign of an onboarding flow, reducing setup time by 28%.\nBuilt a shared component library used across three product teams.\nPartnered with researchers to turn customer interviews into actionable design improvements.'
      },
      {
        id: crypto.randomUUID(),
        title: 'Junior Designer',
        organization: 'Fieldwork',
        location: 'Remote',
        dates: '2020 – 2022',
        details:
          'Designed responsive web experiences for small businesses.\nCreated prototypes and supported usability testing for six client projects.'
      }
    ],
    education: [
      {
        id: crypto.randomUUID(),
        title: 'BFA in Communication Design',
        organization: 'Example University',
        location: '',
        dates: '2016 – 2020',
        details: ''
      }
    ],
    skills:
      'User research, Interaction design, Figma, Prototyping, Accessibility, HTML & CSS',
    projects: [
      {
        id: crypto.randomUUID(),
        title: 'Community Garden Directory',
        organization: 'Volunteer project',
        location: '',
        dates: '2024',
        details:
          'Created an accessible directory helping residents find and join local community gardens.'
      }
    ]
  };
}
