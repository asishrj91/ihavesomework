import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const tool = defineTool('converters', {
  path: 'spreadsheet-editor',
  icon: 'solar:calculator-bold-duotone',
  keywords: ['excel', 'spreadsheet', 'xlsx', 'formula', 'workbook', 'csv'],
  component: lazy(() => import('./index')),
  i18n: { name: 'converters:spreadsheetEditor.title', description: 'converters:spreadsheetEditor.description', shortDescription: 'converters:spreadsheetEditor.shortDescription' }
});
