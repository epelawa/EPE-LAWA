-- Observed-unreferenced time, not upload age. No scheduler is enabled here.
create table public.image_expiry (
 bucket text not null check(bucket in ('public','private')),
 object_key text not null check(object_key ~ '^(media|incoming)/[A-Za-z0-9/_.-]+\.(webp|png|jpg|jpeg|avif)$' and strpos(object_key,'..')=0),
 first_unused_at timestamptz not null default now(),
 state text not null default 'observed' check(state in ('observed','claimed','deleted')),
 claim_id uuid, updated_at timestamptz not null default now(),
 primary key(bucket,object_key)
);
alter table public.image_expiry enable row level security;
revoke all on public.image_expiry from public,anon,authenticated;
grant all on public.image_expiry to service_role;
create or replace function public.storage_keys_in_use(p_keys text[])
returns text[]
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_left text[] := coalesce(p_keys, '{}'::text[]);
  v_found text[] := '{}'::text[];
  v_hit text[];
  r record;
begin
  if cardinality(v_left) = 0 then
    return v_found;
  end if;
  if cardinality(v_left) > 20000 then
    raise exception using errcode = '22023', message = 'too_many_keys';
  end if;
  for r in
    select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and c.relname not in (
         'admin_activity_log', 'admin_activity_summaries', 'ai_activity', 'ai_model_calls', 'ai_runs', 'ai_news_seen',
         'ai_tick_nonces', 'article_views', 'audit_events', 'auth_rate_limit_buckets', 'auth_signin_throttle',
         'business_contact_clicks', 'cron_job_history', 'form_rate_buckets', 'human_check_spent', 'reader_presence',
         'image_expiry', 'app_error_reports', 'app_error_deliveries', 'operation_incidents', 'stream_status_checks', 'storage_jobs', 'storage_compressed', 'web_push_devices', 'push_subscriptions',
         'article_likes', 'comment_votes', 'comment_guest_votes', 'forum_reactions', 'forum_thread_reads'
       )
  loop
    exit when cardinality(v_left) = 0;
    execute format(
      'select coalesce(array_agg(distinct k), ''{}'') from unnest($1) k where exists (select 1 from public.%I t where strpos(replace(replace(t::text, ''%%2F'', ''/''), ''%%2f'', ''/''), k) > 0)',
      r.relname
    ) into v_hit using v_left;
    if cardinality(v_hit) > 0 then
      v_found := v_found || v_hit;
      v_left := array(select k from unnest(v_left) k where not (k = any (v_hit)));
    end if;
  end loop;
  return v_found;
end $$;
revoke all on function public.storage_keys_in_use(text[]) from public, anon, authenticated;
grant execute on function public.storage_keys_in_use(text[]) to service_role;

-- Mirror the reference scanner's table exclusions, by extracting the same list.
create view public.image_reference_tables as select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and c.relname not in (
         'admin_activity_log', 'admin_activity_summaries', 'ai_activity', 'ai_model_calls', 'ai_runs', 'ai_news_seen',
         'ai_tick_nonces', 'article_views', 'audit_events', 'auth_rate_limit_buckets', 'auth_signin_throttle',
         'business_contact_clicks', 'cron_job_history', 'form_rate_buckets', 'human_check_spent', 'reader_presence',
         'image_expiry', 'app_error_reports', 'app_error_deliveries', 'operation_incidents', 'stream_status_checks', 'storage_jobs', 'storage_compressed', 'web_push_devices', 'push_subscriptions',
         'article_likes', 'comment_votes', 'comment_guest_votes', 'forum_reactions', 'forum_thread_reads'
       );
revoke all on public.image_reference_tables from public,anon,authenticated;

-- A new reference either cancels the unused interval or is refused while the
-- object is fenced for removal. Per-key advisory locks also cover the first
-- observation racing with a writer before an expiry row exists.
create function public.image_reference_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text; r record; v text:=replace(replace(to_jsonb(new)::text,'%2F','/'),'%2f','/');
begin
 for k in select distinct m[1] from regexp_matches(v,'((?:media|incoming)/[A-Za-z0-9/_.-]+\.(?:webp|png|jpg|jpeg|avif))','g') m order by m[1] loop
  perform pg_advisory_xact_lock(hashtextextended(k,0));
  for r in select * from public.image_expiry where object_key=k for update loop
   if r.state in ('claimed','deleted') then raise exception using errcode='55000',message='image_expired_choose_again'; end if;
   -- Cancel the unused interval entirely. Merely resetting its timestamp
   -- would let a long-lived reference be deleted immediately after removal.
   delete from public.image_expiry where bucket=r.bucket and object_key=k and state='observed';
  end loop;
 end loop;
 return new;
end $$;
do $$ declare r record; begin
 for r in select * from public.image_reference_tables loop
  execute format('create trigger image_reference_guard before insert or update on public.%I for each row execute function public.image_reference_guard()',r.relname);
 end loop;
end $$;
create function public.image_expiry_observe(p_bucket text,p_key text) returns boolean
language plpgsql security definer set search_path='' as $$
declare used text[];
begin
 perform pg_advisory_xact_lock(hashtextextended(p_key,0));
 used:=public.storage_keys_in_use(array[p_key]);
 if p_key=any(used) then
  delete from public.image_expiry where bucket=p_bucket and object_key=p_key and state='observed';
  return false;
 end if;
 insert into public.image_expiry(bucket,object_key) values(p_bucket,p_key) on conflict do nothing;
 return true;
end $$;
create function public.image_expiry_claim(p_bucket text,p_key text,p_claim uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare r public.image_expiry; used text[];
begin
 perform pg_advisory_xact_lock(hashtextextended(p_key,0));
 -- New tables without the reference fence make the inventory incomplete. Fail closed.
 if exists(select 1 from public.image_reference_tables t where not exists(
  select 1 from pg_catalog.pg_trigger g where g.tgrelid=('public.'||quote_ident(t.relname))::regclass and g.tgname='image_reference_guard' and g.tgenabled='O'
 )) then raise exception using errcode='55000',message='image_reference_guard_missing'; end if;
 select * into r from public.image_expiry where bucket=p_bucket and object_key=p_key for update;
 if not found or r.state='deleted' or r.first_unused_at>now()-interval '5 hours' then return false; end if;
 if r.state='claimed' and r.claim_id is distinct from p_claim then return false; end if;
 used:=public.storage_keys_in_use(array[p_key]);
 if p_key=any(used) then
  delete from public.image_expiry where bucket=p_bucket and object_key=p_key and state='observed';
  return false;
 end if;
 update public.image_expiry set state='claimed',claim_id=p_claim,updated_at=now() where bucket=p_bucket and object_key=p_key;
 return true;
end $$;
create function public.image_expiry_finish(p_bucket text,p_key text,p_claim uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update public.image_expiry set state='deleted',updated_at=now() where bucket=p_bucket and object_key=p_key and state='claimed' and claim_id=p_claim;
 if not found then return false; end if;
 delete from public.storage_compressed where bucket=p_bucket and object_key=p_key;
 -- Keep the small fenced tombstone: a stale editor cannot reattach a deleted file.
 return true;
end $$;
revoke all on function public.image_reference_guard(),public.image_expiry_observe(text,text),public.image_expiry_claim(text,text,uuid),public.image_expiry_finish(text,text,uuid) from public,anon,authenticated;
grant execute on function public.image_expiry_observe(text,text),public.image_expiry_claim(text,text,uuid),public.image_expiry_finish(text,text,uuid) to service_role;

-- Counts and outcome only; never object names or content in the audit metadata.
create function public.image_expiry_audit(p_state text,p_stats jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_state not in ('started','completed','partial','failed') or p_stats is null then raise exception 'invalid_cleanup_audit'; end if;
 perform public.audit_event('system','storage.image_expiry','storage',null,
  case when p_state in ('failed','partial') then 'error' else 'success' end,
  jsonb_build_object('phase',p_state,'dry_run',coalesce((p_stats->>'dryRun')::boolean,true),
   'scanned',coalesce((p_stats->>'scanned')::int,0),'eligible',coalesce((p_stats->>'eligible')::int,0),
   'removed',coalesce((p_stats->>'removed')::int,0),'failed',coalesce((p_stats->>'failed')::int,0)));
end $$;
revoke all on function public.image_expiry_audit(text,jsonb) from public,anon,authenticated;
grant execute on function public.image_expiry_audit(text,jsonb) to service_role;
