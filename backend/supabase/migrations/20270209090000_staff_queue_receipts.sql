-- Durable idempotency for the finite mobile offline-decision set. No activation
-- or replay job: the client still reviews uncertain sends rather than retrying.
-- Store a standard SHA-256 digest of canonical JSONB, not private decision text.
-- Support receipt replays return a saved marker, never copied contact details.
-- Keep receipts until an explicitly reviewed retention/migration policy can also
-- reject expired operation IDs; deleting them alone would permit old replays.
create table public.staff_queue_receipts (
  actor_id uuid not null references auth.users(id) on delete cascade,
  operation_id text not null check (operation_id ~ '^[a-zA-Z0-9-]{1,100}$'),
  action_name text not null,
  arguments_digest bytea not null check (octet_length(arguments_digest) = 32),
  result jsonb,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (actor_id, operation_id)
);
alter table public.staff_queue_receipts enable row level security;
revoke all on public.staff_queue_receipts from public, anon, authenticated, service_role;
create index staff_queue_receipts_created_idx on public.staff_queue_receipts(actor_id, created_at);

-- Rechecked for reads/replays too: revoked, unverified or disabled staff cannot
-- inspect an old support result. Each original function also keeps its own guard.
create function public.staff_queue_allowed(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.staff_profiles s join auth.users u on u.id=s.user_id
    where s.user_id=auth.uid() and s.is_active and not s.must_change_password and u.email_confirmed_at is not null
  ) then return false; end if;
  case p_name
    when 'staff_chat_report_resolve' then return coalesce(public.chat_is_staff(), false);
    when 'comment_staff_delete', 'staff_decide_appeal' then return coalesce(public.has_capability('moderation.review'), false);
    when 'staff_decide_business_claim', 'business_review_moderate', 'business_review_decide' then return coalesce(public.has_capability('business.review'), false);
    when 'staff_resolve_correction' then return coalesce(public.has_capability('article.review'), false);
    when 'map_correction_decide' then return coalesce(public.has_capability('map.review'), false);
    when 'staff_support_update', 'support.reply' then return coalesce(public.staff_enquiry_authorized(), false);
    when 'admin_member_message' then return coalesce(public.staff_roles_authorized(), false);
    else return false;
  end case;
end $$;
revoke all on function public.staff_queue_allowed(text) from public, anon, authenticated, service_role;

create function public.staff_queue_execute(p_operation_id text, p_name text, p_arguments jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  receipt public.staff_queue_receipts%rowtype;
  allowed_keys text[];
  answer jsonb := 'null'::jsonb;
begin
  if not public.staff_queue_allowed(p_name) then raise exception using errcode='42501', message='queue_action_forbidden'; end if;
  if p_operation_id is null or p_operation_id !~ '^[a-zA-Z0-9-]{1,100}$' or p_arguments is null
    or jsonb_typeof(p_arguments) <> 'object' or octet_length(p_arguments::text) > 32768
    then raise exception using errcode='22023', message='queue_payload_invalid'; end if;
  case p_name
    when 'staff_chat_report_resolve' then allowed_keys := array['p_report','p_action','p_reason','p_hours'];
    when 'comment_staff_delete' then allowed_keys := array['p_comment_id','p_reason'];
    when 'staff_decide_appeal' then allowed_keys := array['p_appeal_id','p_status','p_note'];
    when 'staff_decide_business_claim' then allowed_keys := array['p_claim_id','p_status','p_note'];
    when 'business_review_moderate' then allowed_keys := array['p_review_id','p_decision','p_reason'];
    when 'business_review_decide' then allowed_keys := array['p_business_id','p_status','p_note','p_evidence','p_verify'];
    when 'staff_resolve_correction' then allowed_keys := array['p_report_id','p_status','p_note'];
    when 'map_correction_decide' then allowed_keys := array['p_submission_id','p_decision','p_place_name','p_details','p_directions_query','p_latitude','p_longitude','p_source_note','p_source_url'];
    when 'staff_support_update' then allowed_keys := array['p_id','p_status','p_priority','p_category','p_assign_me'];
    when 'admin_member_message' then allowed_keys := array['p_user_id','p_title','p_body'];
    when 'support.reply' then allowed_keys := array['p_id','p_body','p_internal','p_status'];
  end case;
  if exists(select 1 from jsonb_object_keys(p_arguments) k where not (k=any(allowed_keys)))
    or exists(select 1 from jsonb_each(p_arguments) e where jsonb_typeof(e.value) in ('array','object'))
    then raise exception using errcode='22023', message='queue_arguments_invalid'; end if;

  -- Per-actor admission and same-ID execution are serialized transactionally.
  -- The action and its receipt commit/roll back together, even on response loss.
  perform pg_advisory_xact_lock(hashtextextended('staff-queue:' || actor::text, 0));
  select * into receipt from public.staff_queue_receipts where actor_id=actor and operation_id=p_operation_id;
  if found then
    if receipt.action_name <> p_name or receipt.arguments_digest <> sha256(convert_to(p_arguments::text, 'UTF8')) then
      raise exception using errcode='22023', message='queue_operation_conflict';
    end if;
    return jsonb_build_object('ok', true, 'replayed', true, 'result', receipt.result);
  end if;
  if (select count(*) from public.staff_queue_receipts where actor_id=actor and created_at >= now()-interval '24 hours') >= 500 then
    raise exception using errcode='54000', message='queue_daily_capacity';
  end if;
  insert into public.staff_queue_receipts(actor_id,operation_id,action_name,arguments_digest) values(actor,p_operation_id,p_name,sha256(convert_to(p_arguments::text, 'UTF8')));
  -- No dynamic SQL, caller-chosen functions, service-role token or permission bypass.
  case p_name
    when 'staff_chat_report_resolve' then perform public.staff_chat_report_resolve((p_arguments->>'p_report')::uuid,p_arguments->>'p_action',p_arguments->>'p_reason',(p_arguments->>'p_hours')::integer);
    when 'comment_staff_delete' then perform public.comment_staff_delete((p_arguments->>'p_comment_id')::uuid,p_arguments->>'p_reason');
    when 'staff_decide_appeal' then perform public.staff_decide_appeal((p_arguments->>'p_appeal_id')::uuid,p_arguments->>'p_status',p_arguments->>'p_note');
    when 'staff_decide_business_claim' then perform public.staff_decide_business_claim((p_arguments->>'p_claim_id')::uuid,p_arguments->>'p_status',p_arguments->>'p_note');
    when 'business_review_moderate' then perform public.business_review_moderate((p_arguments->>'p_review_id')::uuid,p_arguments->>'p_decision',p_arguments->>'p_reason');
    when 'business_review_decide' then perform public.business_review_decide((p_arguments->>'p_business_id')::uuid,p_arguments->>'p_status',p_arguments->>'p_note',p_arguments->>'p_evidence',coalesce((p_arguments->>'p_verify')::boolean,true));
    when 'staff_resolve_correction' then perform public.staff_resolve_correction((p_arguments->>'p_report_id')::uuid,p_arguments->>'p_status',p_arguments->>'p_note');
    when 'map_correction_decide' then answer := to_jsonb(public.map_correction_decide((p_arguments->>'p_submission_id')::uuid,p_arguments->>'p_decision',p_arguments->>'p_place_name',p_arguments->>'p_details',p_arguments->>'p_directions_query',(p_arguments->>'p_latitude')::numeric,(p_arguments->>'p_longitude')::numeric,p_arguments->>'p_source_note',p_arguments->>'p_source_url'));
    when 'staff_support_update' then perform public.staff_support_update((p_arguments->>'p_id')::uuid,p_arguments->>'p_status',p_arguments->>'p_priority',p_arguments->>'p_category',(p_arguments->>'p_assign_me')::boolean);
    when 'admin_member_message' then
      -- Broadcasts are online-only and cannot be smuggled through a saved decision.
      if (p_arguments->>'p_user_id') is null then raise exception using errcode='22023', message='queue_member_required'; end if;
      answer := to_jsonb(public.admin_member_message((p_arguments->>'p_user_id')::uuid,p_arguments->>'p_title',p_arguments->>'p_body'));
    when 'support.reply' then answer := public.staff_support_reply((p_arguments->>'p_id')::uuid,p_arguments->>'p_body',(p_arguments->>'p_internal')::boolean,p_arguments->>'p_status');
  end case;
  update public.staff_queue_receipts set result=case when p_name='support.reply' then jsonb_build_object('saved',true) else answer end,completed_at=clock_timestamp() where actor_id=actor and operation_id=p_operation_id;
  return jsonb_build_object('ok', true, 'replayed', false, 'result', answer);
end $$;
revoke all on function public.staff_queue_execute(text,text,jsonb) from public, anon, service_role;
grant execute on function public.staff_queue_execute(text,text,jsonb) to authenticated;

-- Read-only reconciliation, deliberately excludes arguments and result PII. A
-- missing receipt is NOT proof that legacy/in-flight work failed or can be retried.
create function public.staff_queue_receipt(p_operation_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare receipt public.staff_queue_receipts%rowtype;
begin
  if auth.uid() is null then raise exception using errcode='42501', message='queue_receipt_forbidden'; end if;
  select * into receipt from public.staff_queue_receipts where actor_id=auth.uid() and operation_id=p_operation_id;
  if not found then return jsonb_build_object('found', false); end if;
  if not public.staff_queue_allowed(receipt.action_name) then raise exception using errcode='42501', message='queue_receipt_forbidden'; end if;
  return jsonb_build_object('found', true, 'name', receipt.action_name, 'completedAt', receipt.completed_at);
end $$;
revoke all on function public.staff_queue_receipt(text) from public, anon, service_role;
grant execute on function public.staff_queue_receipt(text) to authenticated;
