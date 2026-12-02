import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';
export const tool = defineTool('number', {
  path: 'calculation-center',
  icon: 'solar:calculator-bold-duotone',
  keywords: [
    'financial',
    'finance',
    'emi',
    'loan',
    'sip',
    'gst',
    'tax',
    'percentage',
    'average',
    'ratio',
    'fraction',
    'standard deviation',
    'probability',
    'quadratic',
    'matrix',
    'date',
    'age',
    'working days',
    'construction',
    'concrete',
    'paint',
    'bmi',
    'bmr',
    'calories',
    'water',
    'macros',
    'subnet',
    'bandwidth',
    'latency',
    'calculator'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'number:calculationCenter.title',
    description: 'number:calculationCenter.description',
    shortDescription: 'number:calculationCenter.shortDescription',
    userTypes: ['generalUsers']
  }
});
