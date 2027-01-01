import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { siteLink } from '../../lib/config';
import { supabase } from '../../lib/supabase';
import { deadline } from '../../lib/http';
import { Button } from '../../components/ui/button';
import { TextField } from '../../components/ui/text-field';
import { AppText } from '../../components/ui/text';
import { confirmDialog } from '../../components/ui/dialog';
import { fetchItanDocument } from './documents';
export function ItanAdminDocument({storyId,title,credit}:{storyId:string;title:string;credit:string}){
 const info=useQuery({queryKey:['itan','admin-document',storyId],queryFn:()=>fetchItanDocument(storyId)});
 const [source,setSource]=useState(credit);const [rights,setRights]=useState('');const [language,setLanguage]=useState('');
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
 async function send(remove=false){
  if(busy||info.isError||info.isLoading)return;
  setBusy(true);
  try{
   const form=new FormData();form.set('story_id',storyId);form.set('expected',info.data?.id??'');
   if(remove){
    if(!await confirmDialog({title:'Remove PDF attachment?',message:'New reader access stops. Copies already downloaded cannot be recalled.',confirmLabel:'Remove attachment',destructive:true,icon:'document-outline'}))return;
    form.set('remove','yes');form.set('confirm','yes');
   }else{
    if(source.trim().length<3||rights.trim().length<5)throw new Error('Enter the author/source and publication permission first.');
    const pick=await DocumentPicker.getDocumentAsync({type:'application/pdf',copyToCacheDirectory:true});
    if(pick.canceled)return;const asset=pick.assets[0];if(!asset)throw new Error('Choose a PDF.');
    const file=new File(asset.uri);if(file.size>2097152)throw new Error('Choose a PDF up to 2 MB.');
    if(!await confirmDialog({title:'Attach original PDF?',message:'Confirm you reviewed the original document and have permission to publish it. Interactive or encrypted PDFs are not accepted.',confirmLabel:'Upload PDF',icon:'document-text-outline'}))return;
    form.set('pdf',file,asset.name);form.set('title',title);form.set('author_source',source.trim());form.set('rights_note',rights.trim());form.set('language',language.trim());form.set('reviewed','yes');
   }
   const session=await supabase().auth.getSession();if(!session.data.session)throw new Error('Sign in again.');
   const timer=deadline(60000);
   try{
    const response=await fetch(siteLink('/api/mobile/admin/itan-pdf'),{method:'POST',headers:{Authorization:`Bearer ${session.data.session.access_token}`,'x-epelawa-app':'mobile'},body:form,signal:timer.signal,credentials:'omit'});
    const result=await response.json() as {ok:boolean;message?:string};
    if(!response.ok||!result.ok)throw new Error(result.message??'Document could not be confirmed saved. Refresh before retrying.');
   }finally{timer.clear();}
   await info.refetch();setMessage(remove?'Attachment removed.':'Original PDF attached. Reader access follows publication and deployment readiness.');
  }catch(error){setMessage(error instanceof Error?error.message:'Upload interrupted. Refresh before retrying.');}
  finally{setBusy(false);}
 }
 return <><AppText variant="subtitle">Original PDF</AppText>
 <AppText variant="caption">{info.isError?'Attachment information unavailable; refresh before editing.':info.data?`Attached: ${info.data.title}`:'No PDF attached.'} Maximum 2 MB, 500 pages. Uploads are validated and kept private.</AppText>
 <TextField label="PDF author / source" value={source} onChangeText={setSource} maxLength={300}/>
 <TextField label="PDF language (optional)" value={language} onChangeText={setLanguage} maxLength={60}/>
 <TextField label="Publication rights / permission" value={rights} onChangeText={setRights} maxLength={1000} multiline/>
 <Button label={busy?'Working…':info.data?'Replace PDF':'Upload original PDF'} disabled={busy||info.isLoading||info.isError} onPress={()=>void send()}/>
 {info.data?<Button label="Remove PDF attachment" variant="secondary" disabled={busy} onPress={()=>void send(true)}/>:null}
 {message?<AppText variant="caption" accessibilityLiveRegion="polite">{message}</AppText>:null}</>;
}
