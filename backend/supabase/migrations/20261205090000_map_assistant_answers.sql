-- Map assistant: the most-asked route questions and their last good answers,
-- so the map page can keep the top 20 on the device for offline use.
-- Only plain route questions are stored (the app refuses numbers, emails and
-- links), service-role only, and one-off questions are pruned after 30 days.

create table if not exists public.map_assistant_answers (
  question_key text primary key check (char_length(question_key) between 3 and 160),
  question text not null check (char_length(question) between 3 and 160),
  reply jsonb not null check (jsonb_typeof(reply) = 'object' and pg_column_size(reply) <= 16000),
  asks integer not null default 1 check (asks >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists map_assistant_answers_popular_idx
  on public.map_assistant_answers (asks desc, updated_at desc);

alter table public.map_assistant_answers enable row level security;
revoke all on public.map_assistant_answers from public, anon, authenticated;
grant select, insert, update, delete on public.map_assistant_answers to service_role;

drop trigger if exists map_assistant_answers_set_updated_at on public.map_assistant_answers;
create trigger map_assistant_answers_set_updated_at before update on public.map_assistant_answers
  for each row execute function public.set_updated_at();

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
  insert into public.map_assistant_answers (question_key, question, reply)
  values (p_key, p_question, p_reply)
  on conflict (question_key) do update
    set asks = public.map_assistant_answers.asks + 1,
        question = excluded.question,
        reply = excluded.reply;
  delete from public.map_assistant_answers
  where asks < 2 and updated_at < now() - interval '30 days';
end;
$$;

revoke all on function public.map_assistant_answer_record(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.map_assistant_answer_record(text, text, jsonb) to service_role;
