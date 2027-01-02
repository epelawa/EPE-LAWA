alter table public.media_assets drop constraint if exists media_assets_kind_check;
alter table public.media_assets drop constraint if exists media_kind;
alter table public.media_assets add constraint media_kind check (kind in ('image', 'video_thumb', 'document', 'gallery', 'external', 'video', 'animation'));
