-- Village Square becomes a chat hub (section 14) with end-to-end encryption (section 15).
--
-- One conversation model for everything:
--   dm       two members, end-to-end encrypted
--   group    member groups (name, photo, description), end-to-end encrypted
--   general  the single General Group: admin-owned, everyone auto-joined, not E2EE
--   channel  broadcast channels: staff post, members follow, not E2EE
--   saved    each member's Saved Messages, end-to-end encrypted to their own devices
--
-- E2EE conversations never carry readable content on the server: messages hold
-- only per-device Signal Protocol envelopes (chat_envelopes) plus minimal metadata
-- (sender, time, an opaque key and size for the encrypted attachment blob). Edits
-- are new envelopes; poll questions and options are encrypted (the server only
-- sees how many options a poll has and which option numbers were picked);
-- reaction emoji and read/delivery times are metadata the server can see. The
-- General Group and channels are protected in transit (TLS) and at rest, and
-- are moderated.
--
-- The old forum is removed from the product: its tables move to the private
-- `archive` schema (no API access; kept for retention and takedown requests) and
-- every forum function is dropped. The old direct-message tables had no messages
-- and are replaced by this model.

-- ---------------------------------------------------------------------------
-- 0. Forum and old direct messages out
-- ---------------------------------------------------------------------------

create schema if not exists archive;
revoke all on schema archive from public, anon, authenticated;

do $$
declare
  r record;
begin
  -- Every forum function (RPCs, triggers, helpers).
  for r in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'forum\_%' or p.proname = 'sync_thread_activity')
  loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
  -- Forum tables and the poll view keep their data, out of reach.
  for r in
    select c.relname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname like 'forum\_%' and c.relkind in ('r', 'v', 'p')
  loop
    if r.relkind = 'v' then
      execute format('alter view public.%I set schema archive', r.relname);
    else
      execute format('alter table public.%I set schema archive', r.relname);
    end if;
  end loop;
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'archive' and c.relkind in ('r', 'v', 'p') loop
    execute format('revoke all on archive.%I from public, anon, authenticated', r.relname);
  end loop;
  -- Old direct messages (no messages were ever sent) give way to chats. The
  -- message-policy check dm_block_reason stays: chats use the same rules.
  for r in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'dm\_%' and p.proname <> 'dm_block_reason'
  loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
end $$;

drop table if exists public.dm_messages;
drop table if exists public.dm_participants;
drop table if exists public.dm_conversations;

-- Functions that still read forum history (profile counts, analytics, topic
-- follows) now read the archive.
do $$
declare
  r record;
  v_def text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.prosrc like '%public.forum\_%'
      and p.proname <> 'admin_danger_wipe_content'
  loop
    v_def := pg_get_functiondef(r.oid);
    execute replace(v_def, 'public.forum_', 'archive.forum_');
  end loop;
end $$;

-- The storage-key scan reads every public table row by row; ciphertext and
-- high-volume chat tables never hold media keys in readable form (attachment
-- keys live on chat_messages.media), so they are skipped.
do $$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.storage_keys_in_use(text[])'::regprocedure);
  v_def := replace(v_def, $q$'forum_reactions', 'forum_thread_reads'$q$,
    $q$'chat_envelopes', 'chat_reactions', 'chat_stars', 'chat_poll_votes', 'chat_hidden_messages', 'chat_lookup_log',
         'member_presence', 'e2ee_prekeys', 'e2ee_backups', 'e2ee_devices', 'member_phone_discovery'$q$);
  execute v_def;
end $$;

-- Chat notifications share the "Messages" switches.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any (array[
  'comment_reply', 'forum_reply', 'forum_mention', 'member_follow', 'direct_message', 'news_published', 'radio_live',
  'order_status', 'moderation', 'admin_message', 'business_status', 'event_status', 'listing_status', 'support_reply',
  'admin_alert', 'admin_urgent', 'chat_message', 'chat_mention', 'chat_moderation'
]));
alter table public.member_push_queue drop constraint if exists member_push_queue_kind_check;
alter table public.member_push_queue add constraint member_push_queue_kind_check check (kind = any (array[
  'comment_reply', 'forum_reply', 'forum_mention', 'member_follow', 'direct_message', 'business_status', 'event_status',
  'listing_status', 'support_reply', 'admin_alert', 'admin_urgent', 'chat_message', 'chat_mention', 'chat_moderation'
]));
-- Per-chat push: the sender picks the chat's tone channel and the reply action.
alter table public.member_push_queue add column if not exists channel text check (channel is null or channel ~ '^[a-z_]{1,24}$');
alter table public.member_push_queue add column if not exists category text check (category is null or category ~ '^[a-z_]{1,24}$');
alter table public.member_push_queue add column if not exists thread text check (thread is null or char_length(thread) <= 64);

do $$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.member_notify(uuid, text, text, text, text, text, uuid, boolean)'::regprocedure);
  v_def := replace(v_def, $q$when p_kind = 'direct_message' then 'messages'$q$, $q$when p_kind in ('direct_message', 'chat_message', 'chat_mention', 'chat_moderation') then 'messages'$q$);
  execute v_def;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Conversations, members, requests, bans
-- ---------------------------------------------------------------------------

create table if not exists public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('dm', 'group', 'general', 'channel', 'saved')),
  title text check (title is null or char_length(btrim(title)) between 1 and 80),
  about text check (about is null or char_length(about) <= 500),
  photo_key text check (photo_key is null or (photo_key ~ '^media/[a-z0-9/_.-]{1,240}$' and photo_key !~ '\.\.')),
  visibility text not null default 'private' check (visibility in ('public', 'private')),
  join_approval boolean not null default false,
  e2ee boolean not null,
  post_policy text not null default 'all' check (post_policy in ('all', 'admins')),
  slow_mode_seconds integer not null default 0 check (slow_mode_seconds between 0 and 3600),
  locked boolean not null default false,
  rules text check (rules is null or char_length(rules) <= 2000),
  disappearing_seconds integer check (disappearing_seconds is null or disappearing_seconds in (86400, 604800, 2592000)),
  invite_code text unique check (invite_code is null or invite_code ~ '^[A-Za-z0-9_-]{10,32}$'),
  dm_low uuid references public.profiles (user_id) on delete set null,
  dm_high uuid references public.profiles (user_id) on delete set null,
  created_by uuid references public.profiles (user_id) on delete set null,
  disabled_at timestamptz,
  disabled_reason text check (disabled_reason is null or char_length(disabled_reason) <= 500),
  removed_at timestamptz,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- E2EE exactly where promised: DMs, groups and Saved Messages; never General or channels.
  constraint chat_conversations_e2ee check (e2ee = (kind in ('dm', 'group', 'saved'))),
  -- A pair is stored once (low < high); a side becomes null if that account is deleted.
  constraint chat_conversations_dm check (kind <> 'dm' or dm_low is null or dm_high is null or dm_low < dm_high)
);
create unique index if not exists chat_conversations_dm_pair on public.chat_conversations (dm_low, dm_high) where kind = 'dm';
create unique index if not exists chat_conversations_one_general on public.chat_conversations ((true)) where kind = 'general';
create unique index if not exists chat_conversations_saved_owner on public.chat_conversations (created_by) where kind = 'saved';
create index if not exists chat_conversations_dm_high_idx on public.chat_conversations (dm_high);
create index if not exists chat_conversations_created_by_idx on public.chat_conversations (created_by);
create index if not exists chat_conversations_public_idx on public.chat_conversations (visibility, last_message_at desc) where kind = 'group' and removed_at is null;
drop trigger if exists chat_conversations_updated_at on public.chat_conversations;
create trigger chat_conversations_updated_at before update on public.chat_conversations for each row execute function public.set_updated_at();

create table if not exists public.chat_members (
  conversation_id uuid not null references public.chat_conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  muted_until timestamptz,
  archived boolean not null default false,
  pinned_at timestamptz,
  locked boolean not null default false,
  notify_preview boolean not null default true,
  tone text not null default 'default' check (tone in ('default', 'soft', 'bright', 'silent')),
  last_read_at timestamptz,
  last_delivered_at timestamptz,
  post_muted_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists chat_members_user_idx on public.chat_members (user_id);
drop trigger if exists chat_members_updated_at on public.chat_members;
create trigger chat_members_updated_at before update on public.chat_members for each row execute function public.set_updated_at();

create table if not exists public.chat_bans (
  conversation_id uuid not null references public.chat_conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  banned_by uuid references public.profiles (user_id) on delete set null,
  reason text check (reason is null or char_length(reason) <= 500),
  until timestamptz,
  created_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists chat_bans_user_idx on public.chat_bans (user_id);
create index if not exists chat_bans_banned_by_idx on public.chat_bans (banned_by);

create table if not exists public.chat_join_requests (
  conversation_id uuid not null references public.chat_conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles (user_id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists chat_join_requests_user_idx on public.chat_join_requests (user_id);
create index if not exists chat_join_requests_decided_by_idx on public.chat_join_requests (decided_by);

-- ---------------------------------------------------------------------------
-- 2. Messages and everything attached to them
-- ---------------------------------------------------------------------------

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chat_conversations (id) on delete cascade,
  sender_id uuid references public.profiles (user_id) on delete set null,
  sender_device integer check (sender_device is null or sender_device between 1 and 2147483647),
  as_org boolean not null default false,
  kind text not null check (kind in ('text', 'image', 'video', 'voice', 'document', 'location', 'poll', 'share', 'system', 'e2ee')),
  body text check (body is null or char_length(body) <= 4000),
  media jsonb check (media is null or (jsonb_typeof(media) = 'object' and pg_column_size(media) <= 4096)),
  payload jsonb check (payload is null or (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 8192)),
  reply_to uuid references public.chat_messages (id) on delete set null,
  forwarded boolean not null default false,
  mentions uuid[] not null default '{}' check (cardinality(mentions) <= 50),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  search tsvector generated always as (to_tsvector('simple', coalesce(body, ''))) stored
);
create index if not exists chat_messages_conversation_idx on public.chat_messages (conversation_id, created_at desc);
create index if not exists chat_messages_sender_idx on public.chat_messages (sender_id, created_at desc);
create index if not exists chat_messages_reply_idx on public.chat_messages (reply_to);
create index if not exists chat_messages_deleted_by_idx on public.chat_messages (deleted_by);
create index if not exists chat_messages_expires_idx on public.chat_messages (expires_at) where expires_at is not null;
create index if not exists chat_messages_search_idx on public.chat_messages using gin (search);

-- One Signal envelope per recipient device (E2EE chats only).
create table if not exists public.chat_envelopes (
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  recipient_id uuid not null references public.profiles (user_id) on delete cascade,
  recipient_device integer not null check (recipient_device between 1 and 2147483647),
  type smallint not null check (type in (1, 3)),
  body text not null check (char_length(body) between 1 and 200000),
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (message_id, recipient_id, recipient_device)
);
create index if not exists chat_envelopes_recipient_idx on public.chat_envelopes (recipient_id, recipient_device, created_at);

create table if not exists public.chat_hidden_messages (
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
create index if not exists chat_hidden_messages_message_idx on public.chat_hidden_messages (message_id);

create table if not exists public.chat_reactions (
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists chat_reactions_user_idx on public.chat_reactions (user_id);

create table if not exists public.chat_stars (
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
create index if not exists chat_stars_message_idx on public.chat_stars (message_id);

create table if not exists public.chat_poll_votes (
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  option_index smallint not null check (option_index between 0 and 11),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, option_index)
);
create index if not exists chat_poll_votes_user_idx on public.chat_poll_votes (user_id);

create table if not exists public.chat_pins (
  conversation_id uuid not null references public.chat_conversations (id) on delete cascade,
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  pinned_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (conversation_id, message_id)
);
create index if not exists chat_pins_message_idx on public.chat_pins (message_id);
create index if not exists chat_pins_pinned_by_idx on public.chat_pins (pinned_by);

-- ---------------------------------------------------------------------------
-- 3. Safety: reports, moderation history, word filters, limits
-- ---------------------------------------------------------------------------

create table if not exists public.chat_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles (user_id) on delete set null,
  target_kind text not null check (target_kind in ('message', 'user', 'group')),
  conversation_id uuid references public.chat_conversations (id) on delete set null,
  message_id uuid references public.chat_messages (id) on delete set null,
  target_user uuid references public.profiles (user_id) on delete set null,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'violence', 'sexual', 'child_safety', 'scam', 'impersonation', 'other')),
  details text check (details is null or char_length(details) <= 1000),
  -- For E2EE chats: only the messages the reporter chose to forward, decrypted on their phone.
  evidence jsonb check (evidence is null or (jsonb_typeof(evidence) = 'array' and jsonb_array_length(evidence) <= 20 and pg_column_size(evidence) <= 65536)),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  action text check (action is null or char_length(action) <= 40),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists chat_reports_status_idx on public.chat_reports (status, created_at desc);
create index if not exists chat_reports_reporter_idx on public.chat_reports (reporter_id);
create index if not exists chat_reports_conversation_idx on public.chat_reports (conversation_id);
create index if not exists chat_reports_message_idx on public.chat_reports (message_id);
create index if not exists chat_reports_target_idx on public.chat_reports (target_user);
create index if not exists chat_reports_resolved_by_idx on public.chat_reports (resolved_by);

create table if not exists public.chat_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (user_id) on delete cascade,
  conversation_id uuid references public.chat_conversations (id) on delete set null,
  report_id uuid references public.chat_reports (id) on delete set null,
  action text not null check (action in ('warn', 'mute', 'suspend', 'ban', 'unban', 'delete_message', 'disable_group', 'enable_group', 'remove_group')),
  reason text not null check (char_length(btrim(reason)) between 3 and 1000),
  until timestamptz,
  staff_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists chat_moderation_actions_user_idx on public.chat_moderation_actions (user_id, created_at desc);
create index if not exists chat_moderation_actions_conversation_idx on public.chat_moderation_actions (conversation_id);
create index if not exists chat_moderation_actions_report_idx on public.chat_moderation_actions (report_id);
create index if not exists chat_moderation_actions_staff_idx on public.chat_moderation_actions (staff_id);

-- Account-wide chat restrictions set by staff (mute: read only; suspend/ban: no chats).
create table if not exists public.chat_restrictions (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  level text not null check (level in ('mute', 'suspend', 'ban')),
  until timestamptz,
  reason text not null check (char_length(reason) <= 1000),
  set_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists chat_restrictions_set_by_idx on public.chat_restrictions (set_by);
drop trigger if exists chat_restrictions_updated_at on public.chat_restrictions;
create trigger chat_restrictions_updated_at before update on public.chat_restrictions for each row execute function public.set_updated_at();

create table if not exists public.chat_word_filters (
  id uuid primary key default gen_random_uuid(),
  phrase text not null unique check (char_length(btrim(phrase)) between 2 and 60),
  action text not null default 'block' check (action in ('block', 'flag')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists chat_word_filters_created_by_idx on public.chat_word_filters (created_by);

create table if not exists public.chat_limits (
  id boolean primary key default true check (id),
  max_group_members integer not null default 256 check (max_group_members between 3 and 1024),
  max_file_mb integer not null default 64 check (max_file_mb between 1 and 200),
  general_retention_days integer not null default 365 check (general_retention_days between 0 and 3650),
  new_account_hours integer not null default 24 check (new_account_hours between 0 and 720),
  new_account_daily_messages integer not null default 40 check (new_account_daily_messages between 1 and 1000),
  edit_minutes integer not null default 15 check (edit_minutes between 1 and 120),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists chat_limits_updated_by_idx on public.chat_limits (updated_by);
insert into public.chat_limits (id) values (true) on conflict (id) do nothing;
drop trigger if exists chat_limits_updated_at on public.chat_limits;
create trigger chat_limits_updated_at before update on public.chat_limits for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Privacy, presence and phone discovery
-- ---------------------------------------------------------------------------

create table if not exists public.member_privacy (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  last_seen text not null default 'everyone' check (last_seen in ('everyone', 'contacts', 'nobody')),
  photo text not null default 'everyone' check (photo in ('everyone', 'contacts', 'nobody')),
  about text not null default 'everyone' check (about in ('everyone', 'contacts', 'nobody')),
  online text not null default 'everyone' check (online in ('everyone', 'contacts', 'nobody')),
  read_receipts boolean not null default true,
  typing boolean not null default true,
  who_can_add text not null default 'contacts' check (who_can_add in ('everyone', 'contacts', 'nobody')),
  disappearing_default integer check (disappearing_default is null or disappearing_default in (86400, 604800, 2592000)),
  updated_at timestamptz not null default now()
);
drop trigger if exists member_privacy_updated_at on public.member_privacy;
create trigger member_privacy_updated_at before update on public.member_privacy for each row execute function public.set_updated_at();

create table if not exists public.member_presence (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

-- Opt-in: "people who have my number can find me". Only a SHA-256 of the
-- number in international format is stored; lookups are capped and rate-limited.
create table if not exists public.member_phone_discovery (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  phone_hash text not null unique check (phone_hash ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);
drop trigger if exists member_phone_discovery_updated_at on public.member_phone_discovery;
create trigger member_phone_discovery_updated_at before update on public.member_phone_discovery for each row execute function public.set_updated_at();

create table if not exists public.chat_lookup_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  kind text not null check (kind in ('phone', 'search')),
  hashes integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists chat_lookup_log_user_idx on public.chat_lookup_log (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. End-to-end encryption keys (Signal Protocol, one identity per device)
-- ---------------------------------------------------------------------------

create table if not exists public.e2ee_devices (
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  device_id integer not null check (device_id between 1 and 2147483647),
  registration_id integer not null check (registration_id between 1 and 16380),
  identity_key text not null check (char_length(identity_key) between 40 and 64),
  signed_prekey_id integer not null check (signed_prekey_id between 0 and 16777215),
  signed_prekey text not null check (char_length(signed_prekey) between 40 and 64),
  signed_prekey_signature text not null check (char_length(signed_prekey_signature) between 80 and 100),
  name text check (name is null or char_length(name) <= 80),
  approved_at timestamptz,
  approved_by_device integer,
  revoked_at timestamptz,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, device_id)
);
drop trigger if exists e2ee_devices_updated_at on public.e2ee_devices;
create trigger e2ee_devices_updated_at before update on public.e2ee_devices for each row execute function public.set_updated_at();

create table if not exists public.e2ee_prekeys (
  user_id uuid not null,
  device_id integer not null,
  key_id integer not null check (key_id between 0 and 16777215),
  public_key text not null check (char_length(public_key) between 40 and 64),
  created_at timestamptz not null default now(),
  primary key (user_id, device_id, key_id),
  foreign key (user_id, device_id) references public.e2ee_devices (user_id, device_id) on delete cascade
);
create index if not exists e2ee_prekeys_device_idx on public.e2ee_prekeys (device_id);

-- Optional encrypted backup: encrypted on the phone with the member's password or
-- 64-digit key; the server cannot read or recover it.
create table if not exists public.e2ee_backups (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  ciphertext text not null check (char_length(ciphertext) between 16 and 2800000),
  kdf jsonb not null check (jsonb_typeof(kdf) = 'object' and pg_column_size(kdf) <= 1024),
  updated_at timestamptz not null default now()
);
drop trigger if exists e2ee_backups_updated_at on public.e2ee_backups;
create trigger e2ee_backups_updated_at before update on public.e2ee_backups for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Row-level security: members read only their own chats; every write goes
--    through the functions in the next migration.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'chat_conversations', 'chat_members', 'chat_bans', 'chat_join_requests', 'chat_messages', 'chat_envelopes',
    'chat_hidden_messages', 'chat_reactions', 'chat_stars', 'chat_poll_votes', 'chat_pins', 'chat_reports',
    'chat_moderation_actions', 'chat_restrictions', 'chat_word_filters', 'chat_limits', 'member_privacy',
    'member_presence', 'member_phone_discovery', 'chat_lookup_log', 'e2ee_devices', 'e2ee_prekeys', 'e2ee_backups'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

create or replace function public.chat_is_member(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.chat_members m
    join public.chat_conversations c on c.id = m.conversation_id
    where m.conversation_id = p_conversation_id and m.user_id = auth.uid() and c.removed_at is null
  );
$$;
revoke all on function public.chat_is_member(uuid) from public, anon;
grant execute on function public.chat_is_member(uuid) to authenticated;

grant select on public.chat_conversations, public.chat_members, public.chat_reactions, public.chat_pins, public.chat_limits to authenticated;
drop policy if exists chat_conversations_member_select on public.chat_conversations;
create policy chat_conversations_member_select on public.chat_conversations for select to authenticated
  using (public.chat_is_member(id) or (kind = 'group' and visibility = 'public' and removed_at is null and disabled_at is null));
drop policy if exists chat_members_member_select on public.chat_members;
create policy chat_members_member_select on public.chat_members for select to authenticated
  using (public.chat_is_member(conversation_id));
drop policy if exists chat_reactions_member_select on public.chat_reactions;
create policy chat_reactions_member_select on public.chat_reactions for select to authenticated
  using (exists (select 1 from public.chat_messages m where m.id = message_id and public.chat_is_member(m.conversation_id)));
drop policy if exists chat_pins_member_select on public.chat_pins;
create policy chat_pins_member_select on public.chat_pins for select to authenticated
  using (public.chat_is_member(conversation_id));
drop policy if exists chat_limits_read on public.chat_limits;
create policy chat_limits_read on public.chat_limits for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 7. Danger zone: chats are member content and go with "delete everything";
--    the archived forum goes too.
-- ---------------------------------------------------------------------------

create or replace function public.admin_danger_wipe_content(p_confirm text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if coalesce(p_confirm, '') <> 'DELETE ALL DATA' then raise exception 'confirmation_mismatch'; end if;

  -- Kept on purpose: accounts and profiles, staff, roles and capabilities,
  -- every settings table (site pages, AI, push schedule, maintenance, stream,
  -- chat limits and word filters), categories, tags, authors, radio programmes
  -- and schedule, newsletter subscribers, devices and encryption keys,
  -- notification preferences, privacy choices, topic follows, member follows,
  -- bans and blocks, sign-in email records, listing plans, add-ons and promo
  -- codes, Itan towns and categories, and admin alert rules. The General Group
  -- itself is kept (its messages go).
  truncate table
    -- news and comments
    public.articles, public.article_versions, public.article_version_tags, public.article_likes,
    public.article_views, public.article_correction_reports, public.ai_article_meta, public.ai_news_seen,
    public.saved_articles, public.comments, public.comment_votes, public.comment_guest_votes, public.comment_reports,
    -- the retired forum (archive)
    archive.forum_threads, archive.forum_posts, archive.forum_reactions, archive.forum_reports, archive.forum_thread_reads,
    archive.forum_polls, archive.forum_poll_options, archive.forum_poll_votes,
    archive.forum_thread_follows, archive.forum_post_revisions,
    -- chats (member content, like posts)
    public.chat_messages, public.chat_envelopes, public.chat_hidden_messages, public.chat_reactions, public.chat_stars,
    public.chat_poll_votes, public.chat_pins, public.chat_reports, public.chat_moderation_actions, public.chat_join_requests,
    public.chat_lookup_log,
    -- businesses and orders
    public.businesses, public.business_ad_slots, public.business_claims, public.business_contact_clicks,
    public.business_featured, public.business_photos, public.business_reviews, public.business_review_moderation_history,
    public.business_verifications, public.products, public.orders, public.order_items, public.order_status_history,
    public.delivery_requests, public.payments, public.payment_events,
    -- paid listing orders, their payments and history, photo reports
    public.listing_orders, public.listing_order_payments, public.listing_order_events, public.business_photo_reports,
    -- community
    public.events, public.history_contributions, public.history_correction_requests, public.history_records,
    public.history_record_sources, public.people, public.people_corrections, public.people_offices, public.people_sources,
    public.people_verifications, public.tourism_destinations, public.tourism_submissions, public.job_postings,
    public.job_applications, public.site_polls, public.site_poll_options, public.site_poll_votes,
    public.map_correction_submissions, public.map_verified_knowledge, public.map_assistant_answers,
    public.itan_stories,
    -- live, radio and media
    public.live_broadcasts, public.live_broadcast_likes, public.live_recordings, public.news_ticker,
    public.episodes, public.radio_song_requests, public.radio_rights_records, public.media_assets,
    public.storage_compressed, public.storage_jobs,
    -- inboxes and moderation history
    public.notifications, public.member_push_queue, public.admin_notification_log, public.support_tickets, public.support_ticket_messages, public.moderation_actions,
    public.moderation_appeals, public.private_enquiries, public.newsletter_pending_confirmations,
    public.newsletter_request_cooldowns, public.push_scheduled_sends,
    -- activity and logs
    public.site_visits, public.reader_presence, public.admin_activity_log, public.admin_activity_summaries,
    public.audit_events, public.ai_activity, public.ai_runs, public.ai_model_calls, public.ai_admin_chat_messages,
    public.ai_admin_chat_actions, public.ai_tick_nonces, public.cron_job_history, public.stream_status_checks,
    public.form_rate_buckets
  restart identity;
  -- Member groups, DMs and channels are member content too; the General Group stays.
  delete from public.chat_conversations where kind <> 'general';
  update public.chat_conversations set last_message_at = null where kind = 'general';

  -- The audit log starts again with this one line.
  perform public.audit_event('staff', 'danger.wipe_content', 'site', null, 'success', '{}'::jsonb);
end;
$$;

revoke all on function public.admin_danger_wipe_content(text) from public, anon;
grant execute on function public.admin_danger_wipe_content(text) to authenticated;
