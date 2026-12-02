import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('converters', {
  path: 'subtitle-converter',
  icon: 'material-symbols:subtitles-outline',
  alternativeCategories: ['video'],
  keywords: [
    'subtitle',
    'subtitles',
    'captions',
    'srt',
    'vtt',
    'webvtt',
    'ass',
    'substation',
    'closed captions'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:subtitleConverter.title',
    description: 'converters:subtitleConverter.description',
    shortDescription: 'converters:subtitleConverter.shortDescription',
    userTypes: ['generalUsers']
  }
});
