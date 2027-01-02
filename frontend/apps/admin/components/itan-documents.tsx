import { Panel } from '@epelawa/ui';
import type { StaffClient } from '../lib/supabase';
import ItanDocumentForm from './itan-document-form';
export async function ItanDocuments({ db }: { db: StaffClient }) {
 const [stories,records,docs]=await Promise.all([
  db.from('itan_stories').select('id,title,status').order('updated_at',{ascending:false}).limit(100),
  db.from('history_records').select('id,title').order('published_at',{ascending:false}).limit(100),
  db.from('itan_documents').select('id,story_id,record_id,title').limit(200),
 ]);
 return <Panel><h2>Original PDF documents</h2><p>Attach the approved original to an existing team-authored Itan story or an approved community history record. Maximum 2 MB / 500 pages. Encrypted, interactive and embedded-file PDFs are refused. Structural checks are not antivirus; review the document and publication rights. Files remain private and reader access follows publication.</p>
 {stories.error||records.error||docs.error?<p role="alert">Documents unavailable; check permissions and migration readiness.</p>:!stories.data?.length&&!records.data?.length?<p>Create an Itan story or approve a community history record first.</p>:<ItanDocumentForm stories={[...(stories.data??[]),...(records.data??[]).map(r=>({...r,status:'approved community record'}))]} documents={docs.data??[]}/>}
 <p>Removing an attachment or unpublishing a story prevents new access, not copies already downloaded. Reader delivery also needs its reviewed deployment configuration.</p></Panel>;
}
