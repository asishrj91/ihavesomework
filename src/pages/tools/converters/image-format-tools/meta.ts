import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('converters', {
  path: 'image-format-tools',
  icon: 'material-symbols:image-outline',
  alternativeCategories: ['image-generic'],
  keywords: [
    'image',
    'convert',
    'webp',
    'avif',
    'svg',
    'png',
    'gif',
    'base64',
    'rasterize',
    'image encoding'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:imageFormatTools.title',
    description: 'converters:imageFormatTools.description',
    shortDescription: 'converters:imageFormatTools.shortDescription',
    userTypes: ['generalUsers', 'developers']
  }
});
