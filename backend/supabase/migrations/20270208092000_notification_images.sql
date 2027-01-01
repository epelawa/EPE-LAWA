alter table public.notifications add column image_key text;
alter table public.notifications add column image_alt text;
alter table public.notifications add constraint notification_image_key check(image_key is null or image_key ~ '^media/broadcast/[a-zA-Z0-9/_.-]+\.webp$');
alter table public.notifications add constraint notification_image_alt check(image_alt is null or length(image_alt)<=300);
grant select(image_key,image_alt) on public.notifications to authenticated;
-- Retain push-only images too: a delayed/offline device may still fetch one.
create table public.notification_media (
 id uuid primary key default gen_random_uuid(), image_key text not null,
 created_at timestamptz not null default now(), created_by uuid references auth.users(id) on delete set null,
 check(image_key ~ '^media/broadcast/[a-zA-Z0-9/_.-]+\.webp$')
);
alter table public.notification_media enable row level security;
revoke all on public.notification_media from public,anon,authenticated;
grant all on public.notification_media to service_role;
create function public.admin_broadcast_image(p_title text,p_body text,p_url text,p_image_key text,p_image_alt text,p_in_app boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer:=0;
begin
 if not coalesce(public.staff_full_admin(),false) then raise exception using errcode='42501',message='forbidden'; end if;
 if length(trim(coalesce(p_title,''))) not between 1 and 140 or length(trim(coalesce(p_body,''))) not between 1 and 1000
   or coalesce(length(p_image_alt),0)>300 or (p_image_key is not null and (p_image_key !~ '^media/broadcast/[a-zA-Z0-9/_.-]+\.webp$' or strpos(p_image_key,'..')>0))
   or (p_url is not null and (p_url !~ '^/[A-Za-z0-9/_?=&%.-]*$' or p_url ~ '^//' or length(p_url)>300))
 then raise exception using errcode='22023',message='invalid_broadcast'; end if;
 if p_image_key is not null then insert into public.notification_media(image_key,created_by) values(p_image_key,auth.uid()); end if;
 if p_in_app then
   if (select count(*) from public.profiles p join auth.users u on u.id=p.user_id where p.deleted_at is null and u.email_confirmed_at is not null and not exists(select 1 from public.staff_profiles s where s.user_id=p.user_id)) > 10000 then raise exception 'broadcast_limit_exceeded'; end if;
   insert into public.notifications(user_id,kind,title,body,url,image_key,image_alt)
   select p.user_id,'admin_message',trim(p_title),trim(p_body),p_url,p_image_key,nullif(trim(p_image_alt),'') from public.profiles p join auth.users u on u.id=p.user_id
   where p.deleted_at is null and u.email_confirmed_at is not null and not exists(select 1 from public.staff_profiles s where s.user_id=p.user_id);
   get diagnostics n=row_count;
 end if;
 perform public.audit_event('staff','member.broadcast','notification',null,'success',jsonb_build_object('recipient_count',n,'image',p_image_key is not null));
 return n;
end $$;
revoke all on function public.admin_broadcast_image(text,text,text,text,text,boolean) from public,anon;
grant execute on function public.admin_broadcast_image(text,text,text,text,text,boolean) to authenticated;
