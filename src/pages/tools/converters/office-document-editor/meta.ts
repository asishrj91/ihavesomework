import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const tool = defineTool('converters', {
  path: 'office-document-editor',
  icon: 'solar:document-text-bold-duotone',
  keywords: ['word', 'document', 'docx', 'writer', 'rich text', 'editor'],
  component: lazy(() => import('./index')),
  i18n: { name: 'converters:officeDocument.title', description: 'converters:officeDocument.description', shortDescription: 'converters:officeDocument.shortDescription' }
});
