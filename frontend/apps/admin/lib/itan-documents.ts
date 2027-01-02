import 'server-only';
import type { StaffClient } from './supabase';
import { validateItanPdf, MAX_ITAN_PDF_BYTES } from '../../main/lib/itan-pdf';
import { replaceObject } from './storage-r2';
export async function attachItanDocument(db: StaffClient, form: FormData) {
  const gate=await db.rpc('has_capability',{p_capability:'history.review'});
  if(gate.error||gate.data!==true)throw new Error('History publishing permission required.');
  const story=String(form.get('story_id')??'');
  const expected=String(form.get('expected')??'')||null;
  if(!/^[0-9a-f-]{36}$/i.test(story)||expected&&!/^[0-9a-f-]{36}$/i.test(expected))throw new Error('Select an existing story.');
  let key:string|null=null;
  const meta:Record<string,unknown>={};
  if(form.get('remove')!=='yes'){
    if(form.get('reviewed')!=='yes')throw new Error('Review the original document and confirm publication rights.');
    const file=form.get('pdf');
    if(!(file instanceof File)||file.size>MAX_ITAN_PDF_BYTES||file.size<64||!file.name.toLowerCase().endsWith('.pdf')||!['application/pdf','application/octet-stream',''].includes(file.type))throw new Error('Choose a PDF up to 2 MB.');
    for(const [name,min,max]of [['title',3,180],['description',0,1000],['author_source',3,300],['language',0,60],['rights_note',5,1000]] as const){
      const value=String(form.get(name)??'').trim();
      if(value.length<min||value.length>max)throw new Error(`Check ${name.replaceAll('_',' ')}.`);meta[name]=value;
    }
    const bytes=new Uint8Array(await file.arrayBuffer());
    const valid=await validateItanPdf(bytes);
    meta.byte_size=bytes.length;meta.page_count=valid.pages;
    key=`documents/itan/${crypto.randomUUID()}.pdf`;
    if(!await replaceObject('private',key,bytes,'application/pdf'))throw new Error('Private document storage unavailable. Nothing was attached.');
  } else if(form.get('confirm')!=='yes')throw new Error('Confirm document removal.');
  const result=await db.rpc('staff_itan_document_save',{p_story:story,p_expected:expected,p_key:key,p_meta:meta});
  // Do not erase a just-uploaded private object on an uncertain database response:
  // the write may have committed. Reconciliation is safer than breaking a reference.
  if(result.error)throw new Error('Document was not confirmed saved. Refresh before trying again; a private upload may need reconciliation.');
  return {id:result.data};
}
