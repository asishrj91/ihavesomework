import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';
export const tool = defineTool('converters', {
  path: 'data-conversion-center',
  icon: 'solar:database-bold-duotone',
  keywords: [
    'csv',
    'excel',
    'xlsx',
    'json',
    'xml',
    'yaml',
    'sql',
    'tsv',
    'spreadsheet',
    'table',
    'structured data',
    'convert'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:dataConversionCenter.title',
    description: 'converters:dataConversionCenter.description',
    shortDescription: 'converters:dataConversionCenter.shortDescription',
    userTypes: ['developers']
  }
});
