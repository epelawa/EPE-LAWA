'use client';
import { useState } from 'react';
import { SubmitButton } from '@epelawa/ui';
import { saveItanDocument } from '../lib/history-actions';
type Story={id:string;title:string;status:string};
type Doc={id:string;story_id:string|null;record_id:string|null;title:string};
export default function ItanDocumentForm({stories,documents}:{stories:Story[];documents:Doc[]}){
 const [story,setStory]=useState(stories[0]?.id??'');
 const current=documents.find(d=>(d.story_id??d.record_id)===story);
 return <div className="ui-stack"><label>Story / approved record<select value={story} onChange={e=>setStory(e.target.value)}>{stories.map(s=><option key={s.id} value={s.id}>{s.title} ({s.status})</option>)}</select></label>
 {current?<p>Current attachment: {current.title}. A replacement keeps the original private and replaces future reader access.</p>:null}
 <form key={story} action={saveItanDocument} className="ui-stack">
 <input type="hidden" name="story_id" value={story}/><input type="hidden" name="expected" value={current?.id??''}/>
 <label>Original PDF<input name="pdf" type="file" accept="application/pdf,.pdf" required/></label>
 <label>Document title<input name="title" minLength={3} maxLength={180} required/></label>
 <SubmitButton pendingLabel="Validating and uploading…" disabled={!story}>{current?'Replace original PDF':'Attach original PDF'}</SubmitButton>
 </form>
 {current?<form action={saveItanDocument} className="ui-stack-sm"><input type="hidden" name="story_id" value={story}/><input type="hidden" name="expected" value={current.id}/><input type="hidden" name="remove" value="yes"/><label><input type="checkbox" name="confirm" value="yes" required/> Remove this attachment from the story</label><SubmitButton pendingLabel="Removing…">Remove attachment</SubmitButton></form>:null}
 </div>;
}
