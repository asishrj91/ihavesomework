import { useState } from 'react';
import { Box, MenuItem, TextField, Typography } from '@mui/material';
import ToolContent from '@components/ToolContent';
import ToolPdfInput from '@components/input/ToolPdfInput';
import ToolFileResult from '@components/result/ToolFileResult';
import { ToolComponentProps } from '@tools/defineTool';
import { PageAction, processPdfPages } from './service';

const actions: {value:PageAction;label:string;description:string}[]=[
 {value:'remove',label:'Remove pages',description:'Delete selected pages while keeping the rest.'},
 {value:'extract',label:'Extract pages',description:'Create a new PDF containing only selected pages.'},
 {value:'number',label:'Add page numbers',description:'Add a page label. Use {page} to insert the current page number.'},
 {value:'watermark',label:'Add text watermark',description:'Stamp translucent text across selected pages.'},
 {value:'crop',label:'Crop page margins',description:'Trim equal margins from selected pages.'}
];

export default function PdfPageTools({title}:ToolComponentProps){
 const [input,setInput]=useState<File|null>(null);const [result,setResult]=useState<File|null>(null);const [action,setAction]=useState<PageAction>('remove');const [ranges,setRanges]=useState('1');const [text,setText]=useState('');const [margin,setMargin]=useState(36);const [busy,setBusy]=useState(false);const selected=actions.find(item=>item.value===action)!;
 const compute=async()=>{if(!input)return;setBusy(true);try{setResult(await processPdfPages(input,action,ranges,text,margin));}finally{setBusy(false);}};
 return <ToolContent title={title} input={input} setInput={file=>{setInput(file);setResult(null);}} initialValues={{}} compute={compute} inputComponent={<ToolPdfInput value={input} onChange={file=>{setInput(file);setResult(null);}} accept={['application/pdf']} title="Choose a PDF"/>} resultComponent={<ToolFileResult title="Updated PDF" value={result} extension="pdf" loading={busy} loadingText="Processing pages"/>} getGroups={()=>[{title:'Page operation',component:<Box sx={{display:'grid',gap:2}}><TextField select label="Action" value={action} onChange={e=>setAction(e.target.value as PageAction)}>{actions.map(item=><MenuItem key={item.value} value={item.value}>{item.label}</MenuItem>)}</TextField><Typography variant="body2" color="text.secondary">{selected.description}</Typography><TextField label="Pages" value={ranges} onChange={e=>setRanges(e.target.value)} placeholder="1, 3-5" helperText="Page numbers start at 1. Examples: 1,3-5"/>{(action==='number'||action==='watermark')&&<TextField label={action==='number'?'Number format':'Watermark text'} value={text} onChange={e=>setText(e.target.value)} placeholder={action==='number'?'Page {page}':'CONFIDENTIAL'}/ >}{action==='crop'&&<TextField type="number" label="Margin to trim (PDF points)" value={margin} onChange={e=>setMargin(Math.max(0,Number(e.target.value)))} inputProps={{min:0,max:144}} helperText="72 points = 1 inch"/>}</Box>}]} />;
}
