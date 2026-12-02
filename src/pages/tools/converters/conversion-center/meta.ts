import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';
export const tool = defineTool('converters', {
  path: 'conversion-center',
  icon: 'solar:transfer-horizontal-bold-duotone',
  keywords: [
    'units',
    'currency',
    'color',
    'hex',
    'rgb',
    'hsl',
    'cmyk',
    'latitude',
    'longitude',
    'DMS',
    'timezone',
    'timestamp',
    'base64',
    'markdown',
    'text',
    'unicode',
    'binary',
    'hexadecimal',
    'storage'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:conversionCenter.title',
    description: 'converters:conversionCenter.description',
    shortDescription: 'converters:conversionCenter.shortDescription',
    userTypes: ['generalUsers']
  }
});
