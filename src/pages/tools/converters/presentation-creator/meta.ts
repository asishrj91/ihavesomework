import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const tool = defineTool('converters', {
  path: 'presentation-creator',
  icon: 'solar:gallery-wide-bold-duotone',
  keywords: ['powerpoint', 'presentation', 'slides', 'pptx', 'slide deck'],
  component: lazy(() => import('./index')),
  i18n: { name: 'converters:presentationCreator.title', description: 'converters:presentationCreator.description', shortDescription: 'converters:presentationCreator.shortDescription' }
});
