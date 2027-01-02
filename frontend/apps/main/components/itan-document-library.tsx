import { publicDb } from '../lib/supabase-public';
export default async function ItanDocumentLibrary() {
  if(process.env.ITAN_PDF_DELIVERY_ENABLED!=='1')return null;
  const result=await publicDb().rpc('itan_document_catalog');
  const rows=(result.data??[]) as {story_id:string;title:string;description:string;author_source:string;language:string|null;byte_size:number;page_count:number}[];
  return <section className="ui-stack" aria-labelledby="itan-pdfs"><h2 id="itan-pdfs">Original documents</h2>
    {result.error?<p role="alert">Documents could not be loaded. Please try again later.</p>:!rows.length?<p>No original documents have been published yet.</p>:rows.map((doc)=><article className="ui-card ui-stack-sm" key={doc.story_id}>
      <h3>{doc.title}</h3><p>{doc.description}</p><p>{doc.author_source ? `Source: ${doc.author_source} · ` : ''}{doc.page_count} pages · {(doc.byte_size/1024/1024).toFixed(1)} MB{doc.language ? ` · ${doc.language}` : ''}</p>
      <div className="ui-actions"><a href={`/api/itan/documents/${doc.story_id}`} target="_blank" rel="noopener noreferrer" className="btn-primary">Read PDF</a><a href={`/api/itan/documents/${doc.story_id}?download=1`} className="btn-secondary">Download PDF</a></div>
      <p className="ui-meta">Your browser or system PDF viewer opens the original. Download only starts when selected.</p>
    </article>)}
  </section>;
}
