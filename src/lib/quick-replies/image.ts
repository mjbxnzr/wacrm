import type { SupabaseClient } from '@supabase/supabase-js'
import { MEDIA_MAX_BYTES_BY_KIND } from '@/lib/storage/upload-media'

// Only called after the path has been scoped to the caller's account.
export async function validReplyImage(db: SupabaseClient, path: string) {
  const { data, error } = await db.storage.from('chat-media').info(path)
  if (error || !data) return false
  const size = data.size ?? data.metadata?.size ?? 0
  const mime = data.contentType ?? data.metadata?.mimetype
  return size > 0 && size <= MEDIA_MAX_BYTES_BY_KIND.image &&
    mime === (path.endsWith('.png') ? 'image/png' : 'image/jpeg')
}
