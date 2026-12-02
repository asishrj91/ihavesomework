import { lazy } from 'react';
import { DefinedTool } from '../../../tools/defineTool';

const ResumeBuilder = lazy(() => import('./resume-builder'));
const BusinessCardMaker = lazy(() => import('./business-card-maker'));
export const careerTools: DefinedTool[] = [
  {
    type: 'career',
    path: 'career/resume-builder',
    name: 'translation:resumeBuilder.name',
    description: 'translation:resumeBuilder.description',
    shortDescription: 'translation:resumeBuilder.shortDescription',
    icon: 'solar:document-text-bold-duotone',
    keywords: [
      'resume',
      'résumé',
      'cv',
      'curriculum vitae',
      'career',
      'job',
      'application',
      'pdf'
    ],
    userTypes: ['generalUsers'],
    // A dedicated workspace keeps the resume editor and its personal data ad-free.
    component: () => <ResumeBuilder />
  },
  {
    type: 'career',
    path: 'career/business-card-maker',
    name: 'translation:businessCardMaker.name',
    description: 'translation:businessCardMaker.description',
    shortDescription: 'translation:businessCardMaker.shortDescription',
    icon: 'solar:card-2-bold-duotone',
    keywords: ['business card', 'digital card', 'contact card', 'vcard', 'qr code', 'networking'],
    userTypes: ['generalUsers'],
    component: () => <BusinessCardMaker />
  }
];
