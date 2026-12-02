import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('converters', {
  path: 'kindle-converter',
  icon: 'material-symbols:book-2-outline',
  keywords: ['epub', 'kindle', 'mobi', 'azw3', 'kf8', 'ebook', 'book'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:kindleConverter.title',
    description: 'converters:kindleConverter.description',
    shortDescription: 'converters:kindleConverter.shortDescription',
    userTypes: ['generalUsers']
  }
});
