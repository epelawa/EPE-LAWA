import 'server-only';
import type { StaffClient } from './supabase';
import { storeLogoDataUrl } from '../../main/lib/media-r2';
import { publicMediaUrl } from '../../main/lib/media';
/** Persist the image reference before any push can escape. Fail rather than silently omit it. */
export async function prepareBroadcast(db: StaffClient, input: { title: string; body: string; url?: string; imageData?: string; imageAlt?: string; inApp: boolean }) {
  let key: string | null = null;
  let image: string | undefined;
  if (input.imageData) {
    if (input.imageData.length > 2_800_000) throw new Error('Image too large. Choose a smaller picture.');
    const stored = await storeLogoDataUrl(input.imageData, 'broadcast', 'media/broadcast');
    if (!('key' in stored)) throw new Error('The picture could not be stored. Nothing was sent.');
    key = stored.key;
    image = publicMediaUrl(key) ?? undefined;
    if (!image) throw new Error('Public image delivery is not configured. Nothing was sent.');
  }
  const saved = await db.rpc('admin_broadcast_image', {
    p_title: input.title, p_body: input.body, p_url: input.url ?? null, p_image_key: key,
    p_image_alt: (input.imageAlt ?? '').slice(0,300) || null, p_in_app: input.inApp,
  });
  if (saved.error) throw new Error('Broadcast was not sent. Check permissions, image references and database migration readiness.');
  return { image, members: input.inApp ? Number(saved.data) : -1 };
}
