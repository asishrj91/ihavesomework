import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('converters', {
  path: 'archive-tools',
  icon: 'material-symbols:folder-zip-outline',
  keywords: [
    'archive',
    'zip',
    'tar',
    'gzip',
    'gz',
    'tgz',
    'extract',
    'unzip',
    'unpack',
    'compress',
    'zip to tar',
    'tar to zip'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:archiveTools.title',
    description: 'converters:archiveTools.description',
    shortDescription: 'converters:archiveTools.shortDescription',
    userTypes: ['generalUsers', 'developers']
  }
});
