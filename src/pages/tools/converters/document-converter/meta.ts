import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('converters', {
  path: 'document-converter',
  icon: 'material-symbols:docs-outline',
  keywords: [
    'document',
    'ebook',
    'docx',
    'epub',
    'markdown',
    'html',
    'rtf',
    'txt',
    'word'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:documentConverter.title',
    description: 'converters:documentConverter.description',
    shortDescription: 'converters:documentConverter.shortDescription',
    userTypes: ['generalUsers', 'developers']
  }
});
