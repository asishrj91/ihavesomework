import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';
export const pdfPageTools=defineTool('pdf',{path:'page-tools',icon:'material-symbols:edit-document-outline-rounded',component:lazy(()=>import('./index')),keywords:['pdf','remove pages','extract pages','page numbers','watermark','crop'],i18n:{name:'pdf:pageTools.title',description:'pdf:pageTools.description',shortDescription:'pdf:pageTools.shortDescription',userTypes:['generalUsers']}});
