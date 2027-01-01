import { checkAdminAccessForToken } from '../../../../../../admin/lib/supabase-access';
import { createStaffClient, runWithStaffToken } from '../../../../../../admin/lib/supabase';
import { attachItanDocument } from '../../../../../../admin/lib/itan-documents';
import { MAX_ITAN_PDF_BYTES } from '../../../../../lib/itan-pdf';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
export async function POST(request:Request){
 const token=/^Bearer (\S{20,4096})$/.exec(request.headers.get('authorization')??'')?.[1];
 if(!token)return Response.json({ok:false},{status:401,headers});
 const access=await checkAdminAccessForToken(token);
 if(!access.allowed||!access.userId)return Response.json({ok:false},{status:access.unavailable?503:403,headers});
 // Bound actual streamed request, not only the attacker-controlled Content-Length.
 const limit=MAX_ITAN_PDF_BYTES+16000;
 if(Number(request.headers.get('content-length')??0)>limit)return Response.json({ok:false,message:'PDF too large.'},{status:413,headers});
 const reader=request.body?.getReader();if(!reader)return Response.json({ok:false},{status:400,headers});
 const chunks:Uint8Array[]=[];let size=0;
 try {
  for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>limit){await reader.cancel();return Response.json({ok:false,message:'PDF too large.'},{status:413,headers});}chunks.push(part.value);}
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
  const form=await new Request('https://local.invalid',{method:'POST',headers:{'Content-Type':request.headers.get('content-type')??''},body:bytes}).formData();
  const result=await runWithStaffToken(token,async()=>attachItanDocument(await createStaffClient(),form),access.userId);
  return Response.json({ok:true,...result},{headers});
 }catch{return Response.json({ok:false,message:'Document could not be confirmed saved. Refresh before retrying.'},{status:400,headers});}
}
