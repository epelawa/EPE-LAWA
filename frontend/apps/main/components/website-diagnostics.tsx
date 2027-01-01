"use client";
import {useState} from 'react';
/** Read-only inspection. Deliberately no storage wipe, SW unregister, automatic
 * reload, query invalidation or write replay: those can destroy member work. */
export default function WebsiteDiagnostics(){
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState('Run diagnostics first. No data is cleared by this page.');
 async function inspect(){
  if(busy)return;setBusy(true);
  try{
   const online=navigator.onLine?'Browser reports online':'Browser reports offline';
   let storage='Storage estimate unavailable';
   try{const estimate=await navigator.storage?.estimate();if(estimate?.usage!==undefined)storage=`Estimated website storage: ${(estimate.usage/1048576).toFixed(1)} MB`;}catch{/* unknown */}
   let server='Website liveness unknown';
   try{const response=await fetch('/api/health',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(5000)});server=response.ok?'Website responded to the liveness check':'Website liveness check failed';}catch{server='Website could not be reached';}
   setStatus(`${online}. ${storage}. ${server}. This does not check database permissions, sign-in, pending writes or every provider. No private keys, messages or drafts were read.`);
  }catch{setStatus('Diagnostics could not be completed. No data was cleared.');}finally{setBusy(false);}
 }
 return <section className="ui-card ui-stack">
  <h2>Check before recovering</h2><p role="status" aria-live="polite">{status}</p>
  <div className="ui-actions"><button type="button" className="btn-primary" onClick={()=>void inspect()} disabled={busy}>{busy?'Checking…':'Run diagnostics'}</button></div>
  <h3>Targeted next steps</h3><ol>
   <li>If offline, restore your connection. Wait for uncertain sends to settle; do not repeatedly submit a message or form.</li>
   <li>If one read failed, return to that page and use its Try again control. Retrying a read does not authorize replaying an uncertain write.</li>
   <li>If an old website asset failed, save any unsaved work before reloading that page. A reload requests the current document; it does not clear saved data or sign you out.</li>
   <li>If the problem continues, report the approximate time, affected feature and action to support. Do not include passwords, access tokens or private messages.</li>
  </ol>
  <p>No blanket cache clear, sign-out, offline-story deletion, service-worker removal or database reset is offered here. Those are not safe generic repairs. Drafts, downloads, encryption keys and error evidence are left alone.</p>
 </section>;
}
