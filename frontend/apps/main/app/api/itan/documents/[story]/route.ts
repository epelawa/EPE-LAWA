import { publicDb } from '../../../../../lib/supabase-public';
import { cronDatabase } from '../../../../../lib/cron-database';
import { getMediaObject } from '../../../../../../admin/lib/media-r2';
import { MAX_ITAN_PDF_BYTES } from '../../../../../lib/itan-pdf';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'X-Robots-Tag':'noindex', 'Content-Security-Policy':"sandbox; default-src 'none'", 'Referrer-Policy':'no-referrer' };
/** Re-evaluate publication before EVERY read; never expose the private object URL. */
export async function GET(request: Request,{params}:{params:Promise<{story:string}>}) {
  if(process.env.ITAN_PDF_DELIVERY_ENABLED!=='1')return Response.json({state:'not_ready'},{status:503,headers});
  const {story}=await params;
  if(!/^[0-9a-f-]{36}$/i.test(story))return new Response(null,{status:404,headers});
  try {
    const db=publicDb();
    const info=await db.rpc('itan_document_info',{p_story:story});
    if(info.error)return Response.json({state:'unavailable'},{status:503,headers});
    const document=info.data?.[0] as {id:string;byte_size:number}|undefined;
    if(!document)return new Response(null,{status:404,headers});
    const stored=await cronDatabase().from('itan_documents').select('object_key').eq('id',document.id).or(`story_id.eq.${story},record_id.eq.${story}`).maybeSingle();
    if(stored.error)return Response.json({state:'unavailable'},{status:503,headers});
    if(!stored.data)return new Response(null,{status:404,headers});
    const object=await getMediaObject('private',stored.data.object_key,MAX_ITAN_PDF_BYTES);
    if(!object || object.bytes.byteLength!==document.byte_size)return Response.json({state:'unavailable'},{status:503,headers});
    const current=await db.rpc('itan_document_info',{p_story:story});
    if(current.error)return Response.json({state:'unavailable'},{status:503,headers});
    if(current.data?.[0]?.id!==document.id)return new Response(null,{status:404,headers});
    const download=new URL(request.url).searchParams.get('download')==='1';
    return new Response(object.bytes,{headers:{...headers,'Content-Type':'application/pdf','Content-Length':String(object.bytes.byteLength),'Content-Disposition':`${download?'attachment':'inline'}; filename="itan-document.pdf"`}});
  } catch {return Response.json({state:'unavailable'},{status:503,headers});}
}
