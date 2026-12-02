import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('converters', {
  path: 'font-converter',
  icon: 'material-symbols:font-download-outline',
  alternativeCategories: ['image-generic'],
  keywords: ['font', 'ttf', 'otf', 'woff', 'woff2', 'typeface', 'web font'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:fontConverter.title',
    description: 'converters:fontConverter.description',
    shortDescription: 'converters:fontConverter.shortDescription',
    userTypes: ['developers']
  }
});
