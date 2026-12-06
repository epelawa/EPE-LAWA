-- Map AI shared answer cache (owner brief, turn 95).
-- An answer is shared with everyone who asks the same type of question from the
-- first ask (keys are built in lib/map-answer-cache.ts; area-specific answers
-- carry " @ <area>"), and every cached answer is deleted 30 days after it was
-- written, whatever its popularity. `answered_at` is when the AI wrote the
-- answer; replaying it from the cache only bumps `asks`.

alter table public.map_assistant_answers
  add column if not exists answered_at timestamptz not null default now();

update public.map_assistant_answers set answered_at = updated_at where answered_at > updated_at;

create index if not exists map_assistant_answers_answered_idx
  on public.map_assistant_answers (answered_at);

-- Store (or refresh) an answer. Refreshing restarts its 30 days.
create or replace function public.map_assistant_answer_record(p_key text, p_question text, p_reply jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_key is null or char_length(p_key) not between 3 and 160
     or p_question is null or char_length(p_question) not between 3 and 160
     or p_reply is null or jsonb_typeof(p_reply) <> 'object' then
    return;
  end if;
  insert into public.map_assistant_answers (question_key, question, reply, answered_at)
  values (p_key, p_question, p_reply, now())
  on conflict (question_key) do update
    set asks = public.map_assistant_answers.asks + 1,
        question = excluded.question,
        reply = excluded.reply,
        answered_at = now();
end;
$$;

revoke all on function public.map_assistant_answer_record(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.map_assistant_answer_record(text, text, jsonb) to service_role;

-- Count a replay from the cache (for the offline "most asked" list) without
-- making the answer look newer than it is.
create or replace function public.map_assistant_answer_hit(p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.map_assistant_answers
  set asks = asks + 1
  where question_key = p_key and answered_at >= now() - interval '30 days';
$$;

revoke all on function public.map_assistant_answer_hit(text) from public, anon, authenticated;
grant execute on function public.map_assistant_answer_hit(text) to service_role;

-- Delete every cached answer older than 30 days. Runs daily.
create or replace function public.map_assistant_answer_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.map_assistant_answers where answered_at < now() - interval '30 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.map_assistant_answer_purge() from public, anon, authenticated;
grant execute on function public.map_assistant_answer_purge() to service_role;

select public.map_assistant_answer_purge();

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'epe-map-answer-purge') then
      perform cron.unschedule('epe-map-answer-purge');
    end if;
    perform cron.schedule('epe-map-answer-purge', '41 3 * * *', 'select public.map_assistant_answer_purge()');
  end if;
end $$;
