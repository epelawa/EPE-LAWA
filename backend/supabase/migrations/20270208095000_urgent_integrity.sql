-- Preserve diagnostics evidence independently of the clearable report list.
-- IDs are assigned only by the permission-checked workflow, not a client insert.
alter table public.operation_incidents drop constraint operation_incidents_report_id_fkey;
create index operation_incidents_owner_idx on public.operation_incidents(owner_id);
create index notification_media_creator_idx on public.notification_media(created_by);
create index itan_documents_reviewer_idx on public.itan_documents(reviewed_by);
create trigger operation_incidents_updated before update on public.operation_incidents for each row execute function public.set_updated_at();
create trigger image_expiry_updated before update on public.image_expiry for each row execute function public.set_updated_at();

-- Patch the latest function definition, preserving later storefront and other
-- amendments as well as its existing owner gate, phrase and retained audit.
-- No wipe is performed, and no CASCADE is introduced.
do $$
declare previous text := pg_get_functiondef('public.admin_danger_wipe_content(text)'::regprocedure); revised text;
begin
 revised := replace(previous, 'public.itan_stories,', 'public.itan_stories, public.itan_documents, public.notification_media,');
 if revised = previous then raise exception 'wipe_document_inventory_patch_missing'; end if;
 execute revised;
end $$;
