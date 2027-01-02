import 'server-only';
import { Worker } from 'node:worker_threads';
// Static dependency keeps pdf-lib in Next's deployment trace. Module resolution
// happens INSIDE the unbundled worker, never through webpack's require.resolve.
import { PDFDocument } from 'pdf-lib';
export const MAX_ITAN_PDF_BYTES = 2 * 1024 * 1024;
/** Structural validation in a bounded worker, never execute embedded PDF code.
 * This is not antivirus; staff document/rights review is a separate release gate. */
export async function validateItanPdf(bytes: Uint8Array): Promise<{ pages: number }> {
  if (bytes.length < 64 || bytes.length > MAX_ITAN_PDF_BYTES || !/^%PDF-[12]\.[0-9]/.test(Buffer.from(bytes.subarray(0,8)).toString('ascii')) || !Buffer.from(bytes.subarray(-1024)).includes(Buffer.from('%%EOF'))) throw new Error('Invalid or oversized PDF (maximum 2 MB).');
  if(typeof PDFDocument.load!=='function')throw new Error('PDF validator unavailable.');
  const code = `
    const {parentPort,workerData}=require('node:worker_threads');
    const {createRequire}=require('node:module');
    const {join}=require('node:path');
    let library;
    try{library=createRequire(join(workerData.cwd,'package.json'))('pdf-lib');}
    catch{library=createRequire(join(workerData.cwd,'frontend/apps/main/package.json'))('pdf-lib');}
    const {PDFDocument,PDFName}=library;
    (async()=>{
      const pdf=await PDFDocument.load(workerData.bytes,{ignoreEncryption:false,throwOnInvalidObject:true,updateMetadata:false});
      if(pdf.isEncrypted)throw Error('encrypted');
      const objects=pdf.context.enumerateIndirectObjects();
      if(objects.length>20000)throw Error('objects');
      const deny=new Set(['JavaScript','JS','OpenAction','AA','Launch','EmbeddedFiles','EmbeddedFile','FileAttachment','RichMedia','XFA','AcroForm','Encrypt','SubmitForm','ImportData','GoToR','GoToE','URI','Sound','Movie','Screen','Rendition','3D','Collection']);
      const seen=new Set();
      function inspect(obj,depth=0){
        if(depth>50)throw Error('depth');
        if(!obj||seen.has(obj))return;seen.add(obj);
        if(obj instanceof PDFName && deny.has(obj.decodeText()))throw Error('active');
        if(typeof obj.entries==='function')for(const [k,v]of obj.entries()){inspect(k,depth+1);inspect(v,depth+1);}
        else if(typeof obj.asArray==='function')for(const v of obj.asArray())inspect(v,depth+1);
        if(obj.dict)inspect(obj.dict,depth+1);
      }
      for(const [,obj]of objects)inspect(obj);
      const pages=pdf.getPageCount();if(pages<1||pages>500)throw Error('pages');
      parentPort.postMessage({pages});
    })().catch(()=>parentPort.postMessage({error:true}));
  `;
  return new Promise((resolve,reject) => {
    const worker = new Worker(code,{eval:true,workerData:{ bytes, cwd: process.cwd() },resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16}});
    let settled = false;
    const end = (result?: {pages:number}) => {
      if (settled) return; settled=true; clearTimeout(timer); void worker.terminate();
      if (result) resolve(result); else reject(new Error('PDF could not be safely validated. Encrypted, interactive or malformed files are not accepted.'));
    };
    const timer=setTimeout(()=>end(),4000);
    worker.once('message',(message)=>end(Number.isInteger(message?.pages) ? {pages:message.pages} : undefined));
    worker.once('error',()=>end()); worker.once('exit',()=>end());
  });
}
