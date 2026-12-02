import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const tool = defineTool('video', {
  path: 'reels-creator',
  icon: 'solar:clapperboard-edit-bold-duotone',
  keywords: ['video', 'shorts', 'reels', 'tiktok', 'whatsapp status', 'vertical', 'creator', 'caption', 'music', 'edit', 'social video'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'video:reelsCreator.title',
    description: 'video:reelsCreator.description',
    shortDescription: 'video:reelsCreator.shortDescription',
    userTypes: ['generalUsers']
  }
});
