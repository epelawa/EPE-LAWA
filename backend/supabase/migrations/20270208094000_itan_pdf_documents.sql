create table public.itan_documents (
 id uuid primary key default gen_random_uuid(),
 story_id uuid unique references public.itan_stories(id) on delete cascade,
 record_id uuid unique references public.history_records(id) on delete cascade,
 constraint itan_document_one_parent check((story_id is not null)::int+(record_id is not null)::int=1),
 object_key text not null unique check(object_key ~ '^documents/itan/[0-9a-f-]{36}\.pdf$'),
 title text not null check(length(trim(title)) between 3 and 180),
 description text not null default '' check(length(description)<=1000),
 author_source text not null check(length(trim(author_source)) between 3 and 300),
 language text check(length(language)<=60), rights_note text not null check(length(trim(rights_note)) between 5 and 1000),
 byte_size integer not null check(byte_size between 64 and 2097152),
 page_count integer not null check(page_count between 1 and 500),
 reviewed_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
alter table public.itan_documents enable row level security;
revoke all on public.itan_documents from public,anon,authenticated;
grant all on public.itan_documents to service_role;
create function public.itan_document_info(p_story uuid) returns table(id uuid,title text,description text,author_source text,language text,byte_size integer,page_count integer)
language sql stable security definer set search_path='' as $$
 select d.id,d.title,d.description,d.author_source,d.language,d.byte_size,d.page_count from public.itan_documents d
 left join public.itan_stories s on s.id=d.story_id left join public.history_records r on r.id=d.record_id where (d.story_id=p_story or d.record_id=p_story) and (
 (s.status='published' and s.published_at<=now()) or (s.status='scheduled' and s.publish_at<=now()) or (r.id is not null and r.published_at<=now()) or public.has_capability('history.review'));
$$;
create function public.staff_itan_document_save(p_story uuid,p_expected uuid,p_key text,p_meta jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_current uuid; v_id uuid; v_record boolean:=false;
begin
 if not coalesce(public.has_capability('history.review'),false) then raise exception using errcode='42501',message='forbidden'; end if;
 perform 1 from public.itan_stories where id=p_story for update;
 if not found then
  perform 1 from public.history_records where id=p_story for update;
  if not found then raise exception using errcode='22023',message='story_not_found'; end if;
  v_record:=true;
 end if;
 select id into v_current from public.itan_documents where story_id=p_story or record_id=p_story;
 if v_current is distinct from p_expected then raise exception using errcode='40001',message='document_changed_refresh'; end if;
 if p_key is null then delete from public.itan_documents where story_id=p_story or record_id=p_story;
 else
  delete from public.itan_documents where story_id=p_story or record_id=p_story;
  insert into public.itan_documents(story_id,record_id,object_key,title,description,author_source,language,rights_note,byte_size,page_count,reviewed_by)
   values(case when not v_record then p_story end,case when v_record then p_story end,p_key,p_meta->>'title',coalesce(p_meta->>'description',''),p_meta->>'author_source',nullif(p_meta->>'language',''),p_meta->>'rights_note',(p_meta->>'byte_size')::integer,(p_meta->>'page_count')::integer,auth.uid()) returning id into v_id;
 end if;
 perform public.audit_event('staff','itan.document',case when v_record then 'history_record' else 'itan_story' end,p_story,'success',jsonb_build_object('attached',p_key is not null));
 return v_id;
end $$;
revoke all on function public.itan_document_info(uuid), public.staff_itan_document_save(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.itan_document_info(uuid) to anon,authenticated;
grant execute on function public.staff_itan_document_save(uuid,uuid,text,jsonb) to authenticated;
-- The new document table must participate in media-reference fencing as well.
create trigger image_reference_guard before insert or update on public.itan_documents for each row execute function public.image_reference_guard();
create policy itan_document_staff_read on public.itan_documents for select to authenticated using(public.has_capability('history.review'));
grant select(id,story_id,record_id,title,description,author_source,language,byte_size,page_count) on public.itan_documents to authenticated;
create function public.itan_document_catalog() returns table(story_id uuid,slug text,title text,description text,author_source text,language text,byte_size integer,page_count integer)
language sql stable security definer set search_path='' as $$
 select coalesce(s.id,r.id),s.slug,d.title,d.description,d.author_source,d.language,d.byte_size,d.page_count from public.itan_documents d left join public.itan_stories s on s.id=d.story_id left join public.history_records r on r.id=d.record_id
 where (s.status='published' and s.published_at<=now()) or (s.status='scheduled' and s.publish_at<=now()) or (r.id is not null and r.published_at<=now()) order by coalesce(s.published_at,r.published_at) desc limit 100;
$$;
revoke all on function public.itan_document_catalog() from public;
grant execute on function public.itan_document_catalog() to anon,authenticated;
