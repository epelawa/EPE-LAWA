import {  PageFrame, PageIntro, Panel, SubmitButton, Notice } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { messageMember, deleteMember, makeStaff } from "./actions";
import ConfirmSubmit from "../../../components/confirm-submit";
export const dynamic = "force-dynamic";
export default async function MembersPage({searchParams}:{searchParams:Promise<{q?:string;page?:string;status?:string}>}) {
 const {q="",page="0",status}=await searchParams; const search=q.trim().slice(0,100); const n=Math.max(0,Math.min(2000,Number.parseInt(page,10)||0));
 const db=await createStaffClient(); const {data:allowed,error:authError}=await db.rpc("staff_full_admin");
 if(authError||allowed!==true) return <PageFrame><PageIntro title="Members" description="For the owner and Super admins." /></PageFrame>;
 // Making staff and deleting accounts stay with the owner; Super admins find and message members.
 const ownerCheck=await db.rpc("staff_roles_authorized"); const owner=!ownerCheck.error&&ownerCheck.data===true;
 const {data,error}=await db.rpc("admin_member_list",{p_search:search,p_offset:n*50});
 const members=(data??[]) as {user_id:string;email:string;handle:string;display_name:string}[];
 const {data:roleRows}=owner?await db.from("staff_roles").select("id,name,description").order("name").limit(100):{data:[]};
 const roles=((roleRows??[]) as {id:string;name:string;description:string|null}[]).sort((a,b)=>a.name==="Super admin"?-1:b.name==="Super admin"?1:a.name.localeCompare(b.name));
 return <PageFrame className="ui-stack"><PageIntro title="Members" description="Find a member, send them a private message, make them staff, or delete their account."/><Panel>
 {status==="sent"?<p role="status">Message sent to the member’s in-app notifications.</p>:status==="deleted"?<p role="status">Member account deleted.</p>
 :status==="message-failed"?<Notice tone="danger" role="alert">The message could not be sent. Confirm the member is verified and try again.</Notice>
 :status==="delete-confirm"?<Notice tone="warning" role="alert">Confirm the selected member before deleting the account.</Notice>
 :status==="delete-denied"?<Notice tone="danger" role="alert">Only the owner can do this.</Notice>
 :status==="delete-mismatch"?<Notice tone="danger" role="alert">This account is protected, was already deleted, or changed since this page loaded. Refresh the list and try again.</Notice>
 :status==="staff-made"?<p role="status">Done. They are now staff and see only the parts of admin their role covers. Change or remove it under Roles.</p>
 :status==="staff-pick"?<Notice tone="warning" role="alert">Choose a role first.</Notice>
 :status==="staff-unverified"?<Notice tone="warning" role="alert">This person has not confirmed their email yet. Ask them to confirm it, then try again.</Notice>
 :status==="staff-failed"?<Notice tone="danger" role="alert">That did not save. Try again in a moment.</Notice>
 :status==="delete-failed"?<Notice tone="danger" role="alert">The account could not be deleted. Try again in a moment.</Notice>:null}
 <form method="get" className="ui-row"><label>Search email or handle<input name="q" defaultValue={search} maxLength={100}/></label><button type="submit">Search</button></form>
 {error?<p role="alert">Member directory unavailable. The database migration may not be applied.</p>:members.length===0?<p>No members found.</p>:<ul>{members.map(m=><li key={m.user_id} className="ui-stack" style={{padding:"1rem 0"}}><strong>{m.display_name} (@{m.handle})</strong><span>{m.email}</span>
 <details><summary>Send a private in-app message</summary><form action={messageMember} className="ui-stack-sm"><input type="hidden" name="user_id" value={m.user_id}/><label>Title<input name="title" maxLength={140} required/></label><label>Message<textarea name="body" maxLength={1000} required/></label><SubmitButton pendingLabel="Sending…" className="btn-primary" useLegacyClasses>Send message</SubmitButton></form></details>
 {roles.length?<details><summary>Make staff</summary><form action={makeStaff} className="ui-stack-sm"><input type="hidden" name="user_id" value={m.user_id}/><fieldset className="ui-stack-sm"><legend>What can they do?</legend>{roles.map(r=><label key={r.id}><input type="radio" name="role_id" value={r.id} required/> <strong>{r.name}</strong>{r.description?<> – {r.description}</>:null}</label>)}</fieldset><SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Make staff</SubmitButton></form></details>:null}
 {owner?<details><summary>Delete account permanently</summary><p>This deletes the account for good. Their posts and comments stay without their name; stories and records they made for the site move to you. It cannot be undone.</p><form action={deleteMember} className="ui-stack-sm"><input type="hidden" name="user_id" value={m.user_id}/><input type="hidden" name="confirm_email" value={m.email}/><ConfirmSubmit name="confirmed" value="yes" className="btn-danger" confirmLabel="Delete account permanently" message={`Delete ${m.display_name || "this member"} (${m.email}) permanently? Posts and comments remain without their name; site records move to you. This cannot be undone.`}>Permanently delete member</ConfirmSubmit></form></details>:null}</li>)}</ul>}
 <nav aria-label="Member pages" className="ui-row">{n>0?<a href={`?q=${encodeURIComponent(search)}&page=${n-1}`}>Previous</a>:null}{members.length===50?<a href={`?q=${encodeURIComponent(search)}&page=${n+1}`}>Next</a>:null}</nav></Panel></PageFrame>;
}
