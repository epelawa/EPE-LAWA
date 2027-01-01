/** Execute the worker code emitted by BOTH production builds. A TypeScript
 * source test cannot catch webpack rewriting require.resolve to a numeric ID.
 * Run after pnpm build, before a next dev process replaces .next artifacts. */
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {Worker} from 'node:worker_threads';
import assert from 'node:assert/strict';
const mainRequire=createRequire(resolve('frontend/apps/main/package.json'));
const {PDFDocument}=mainRequire('pdf-lib');
const pdf=await PDFDocument.create();pdf.addPage();const bytes=await pdf.save();
const artifacts=[
 ['main','server/app/api/mobile/admin/itan-pdf/route.js'],
 ['admin','server/app/(protected)/itan-ilu-mi/review/page.js'],
];
for(const [app,route] of artifacts){
 const root=resolve(`frontend/apps/${app}/.next`);
 // The protected page may split its validator into a shared chunk.
 const {readdir}=await import('node:fs/promises');
 const paths=[route,...(await readdir(`${root}/server/chunks`)).filter(x=>x.endsWith('.js')).map(x=>`server/chunks/${x}`)];
 let code;
 for(const path of paths){
  const text=await readFile(`${root}/${path}`,'utf8');const mark=text.indexOf('const {parentPort,workerData}');
  if(mark<0)continue;
  const start=text.lastIndexOf('`',mark),end=text.indexOf('`',mark);
  assert.ok(start>=0&&end>start,'Expected emitted worker template');
  code=text.slice(start+1,end);break;
 }
 assert.ok(code,`Missing PDF worker in ${app} production output`);
 assert.ok(!code.includes('workerData.modulePath'),'Worker must resolve its dependency at runtime');
 const result=await new Promise((done,fail)=>{
  const worker=new Worker(code,{eval:true,workerData:{bytes,cwd:resolve(`frontend/apps/${app}`)}});
  const timer=setTimeout(()=>{void worker.terminate();fail(new Error('Bundled PDF worker timed out'));},5000);
  worker.once('message',value=>{clearTimeout(timer);void worker.terminate();done(value);});worker.once('error',fail);
 });
 assert.deepEqual(result,{pages:1});console.log(`${app}: bundled PDF worker validated one passive fixture page`);
}
