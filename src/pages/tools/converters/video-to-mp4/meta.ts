import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('converters', {
  path: 'video-to-mp4',
  icon: 'mdi:video-box',
  alternativeCategories: ['video'],
  keywords: [
    'video',
    'MOV',
    'MKV',
    'WebM',
    'MP4',
    'H.264',
    'transcode',
    'container',
    'convert'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:videoToMp4.title',
    description: 'converters:videoToMp4.description',
    shortDescription: 'converters:videoToMp4.shortDescription',
    userTypes: ['generalUsers']
  }
});
