import { useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import { supabase, rows } from '../../lib/supabase';
import { siteLink } from '../../lib/config';
import { Button } from '../../components/ui/button';
import { AppText } from '../../components/ui/text';
import { showToast } from '../../components/ui/dialog';
export type ItanDocument={id:string;title:string;description:string;author_source:string;language:string|null;byte_size:number;page_count:number};
export async function fetchItanDocument(storyId:string){
 return (await rows<ItanDocument>('itan_document',supabase().rpc('itan_document_info',{p_story:storyId})))?.[0]??null;
}
export function ItanDocumentActions({storyId}:{storyId:string}){
 const result=useQuery({queryKey:['itan','document',storyId],queryFn:()=>fetchItanDocument(storyId)});
 const [busy,setBusy]=useState(false);
 const doc=result.data;
 if(result.isError)return <AppText variant="caption">Document details are unavailable. Please refresh when connected.</AppText>;
 if(!doc)return null;
 const url=siteLink(`/api/itan/documents/${storyId}`);
 return <View style={{gap:10}}><AppText variant="subtitle">{doc.title}</AppText><AppText variant="caption">{doc.page_count} pages · {(doc.byte_size/1024/1024).toFixed(1)} MB{doc.author_source?` · ${doc.author_source}`:''}</AppText>
 {doc.description?<AppText variant="small">{doc.description}</AppText>:null}
 <Button label="Read PDF" variant="secondary" onPress={()=>void WebBrowser.openBrowserAsync(url).catch(()=>showToast('PDF could not be opened. Try Download PDF instead.'))}/>
 <Button label={busy?'Downloading…':'Download PDF'} disabled={busy} loading={busy} onPress={()=>void(async()=>{
 setBusy(true);try{
 const folder=new Directory(Paths.document,'itan-pdfs');if(!folder.exists)folder.create({intermediates:true});
 const file=new File(folder,`${doc.id}.pdf`);
 if(!file.exists)await File.downloadFileAsync(`${url}?download=1`,file);
 if(file.size!==doc.byte_size){if(file.exists)file.delete();throw new Error('incomplete');}
 const content=await file.bytes();
 const start=String.fromCharCode(...content.subarray(0,8));
 const end=String.fromCharCode(...content.subarray(-1024));
 if(!/^%PDF-[12]\.[0-9]/.test(start)||!end.includes('%%EOF')){file.delete();throw new Error('invalid_document');}
 showToast('PDF saved in the app. Choose where to save or share a copy.');
 if(await Sharing.isAvailableAsync())await Sharing.shareAsync(file.uri,{mimeType:'application/pdf',UTI:'com.adobe.pdf',dialogTitle:'Save or share PDF'});
 }catch{showToast('Download could not be completed. Check your connection and try again.');}finally{setBusy(false);}
 })()}/><AppText variant="caption">Only selected downloads are saved. Your system viewer opens the original PDF.</AppText></View>;
}
