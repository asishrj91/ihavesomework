import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('converters', {
  path: 'model-converter',
  icon: 'mdi:cube-scan',
  alternativeCategories: ['image-generic'],
  keywords: [
    '3d',
    'model',
    'mesh',
    'obj',
    'stl',
    'gltf',
    'glb',
    'wavefront',
    'triangle',
    'geometry'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'converters:modelConverter.title',
    description: 'converters:modelConverter.description',
    shortDescription: 'converters:modelConverter.shortDescription',
    userTypes: ['generalUsers', 'developers']
  }
});
