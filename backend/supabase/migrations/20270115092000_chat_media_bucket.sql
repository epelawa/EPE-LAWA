-- Chat attachments live in a private Supabase Storage bucket, uploaded straight
-- from the app (no 4.5 MB serverless body limit). Object names are
-- "<conversation id>/<random file name>"; only members of that chat can upload
-- or read. In end-to-end encrypted chats the object is ciphertext (AES-256-GCM,
-- key inside the Signal envelope), so storage never holds readable media.

create or replace function public.chat_media_allowed(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]{8,120}$'
    and public.chat_is_member(split_part(p_name, '/', 1)::uuid);
$$;
revoke all on function public.chat_media_allowed(text) from public, anon;
grant execute on function public.chat_media_allowed(text) to authenticated;

do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit)
    values ('chat-media', 'chat-media', false, 67108864)
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
  drop policy if exists chat_media_member_read on storage.objects;
  create policy chat_media_member_read on storage.objects for select to authenticated
    using (bucket_id = 'chat-media' and public.chat_media_allowed(name));
  drop policy if exists chat_media_member_upload on storage.objects;
  create policy chat_media_member_upload on storage.objects for insert to authenticated
    with check (bucket_id = 'chat-media' and public.chat_media_allowed(name));
exception when others then
  raise notice 'chat media bucket not configured: %', sqlerrm;
end $$;
