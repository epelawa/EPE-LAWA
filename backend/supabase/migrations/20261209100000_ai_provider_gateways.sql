-- Per-provider on/off switch for the AI model gateways (owner: stop OpenRouter
-- and use the other gateways instead). A disabled provider is never loaded,
-- never offered and never called, even if its key is saved or set as an env var.
alter table public.ai_settings
  add column if not exists disabled_providers jsonb not null default '[]'::jsonb
    check (jsonb_typeof(disabled_providers) = 'array');

create or replace function public.ai_providers_save(p_disabled jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_known text[] := array['openrouter', 'kilo', 'gemini', 'groq', 'cerebras', 'mistral', 'nvidia'];
  v_email text;
begin
  if not coalesce(public.staff_roles_authorized(), false) then
    raise exception using errcode = '42501', message = 'ai_providers_forbidden';
  end if;
  if p_disabled is null or jsonb_typeof(p_disabled) <> 'array' or jsonb_array_length(p_disabled) > 7
     or exists (
       select 1 from jsonb_array_elements(p_disabled) p
       where jsonb_typeof(p) <> 'string' or p #>> '{}' = '' or p #>> '{}' <> all (v_known)
     )
     or (select count(*) from jsonb_array_elements_text(p_disabled)) <> (select count(distinct x) from jsonb_array_elements_text(p_disabled) x) then
    raise exception using errcode = '22023', message = 'invalid_disabled_providers';
  end if;
  select email into v_email from auth.users where id = auth.uid();
  update public.ai_settings set disabled_providers = p_disabled, updated_at = now(), updated_by = auth.uid() where id = 1;
  insert into public.ai_activity (job, action, outcome, title, details, actor_id)
  values ('schedule', 'settings.providers', 'done', 'AI gateways set by ' || coalesce(v_email, 'an administrator'),
    jsonb_build_object('disabled_providers', p_disabled), auth.uid());
  perform public.audit_event('staff', 'ai.providers', 'ai_settings', null, 'success',
    jsonb_build_object('disabled_providers', p_disabled));
end $$;

revoke all on function public.ai_providers_save(jsonb) from public, anon;
grant execute on function public.ai_providers_save(jsonb) to authenticated;
