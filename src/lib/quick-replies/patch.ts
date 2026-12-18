import { validateInteractivePayload } from '@/lib/whatsapp/interactive'
import { getT } from '@/lib/i18n/translate'

import type { QuickReplyKind } from '@/types'

const t = getT('Api')

export interface StoredQuickReply {
  image_path?: string | null
  kind: QuickReplyKind
  content_text: string | null
  interactive_payload: unknown
}

export type QuickReplyPatchResult =
  | { ok: true; update: Record<string, unknown> }
  | { ok: false; error: string }

export function resolveQuickReplyPatch(
  body: Record<string, unknown>,
  stored: StoredQuickReply,
  accountId?: string,
): QuickReplyPatchResult {
  const update: Record<string, unknown> = {}

  if (typeof body.title === 'string') {
    const title = body.title.trim()
    if (!title) return { ok: false, error: t('common.titleEmpty') }
    update.title = title
  }

  if (body.kind === 'image' || (!('kind' in body) && stored.kind === 'image')) {
    const path = 'image_path' in body ? body.image_path : stored.image_path
    const caption = 'content_text' in body ? body.content_text : stored.kind === 'image' ? stored.content_text : null
    const prefix = `account-${accountId}/quick-replies/`
    if (!accountId || typeof path !== 'string' || !path.startsWith(prefix) ||
        !/^[0-9a-f-]+[.](jpg|png)$/.test(path.slice(prefix.length)) ||
        (caption != null && (typeof caption !== 'string' || caption.length > 1024))) {
      return { ok: false, error: t('quickReplies.invalidImage') }
    }
    return { ok: true, update: {
      ...update, kind: 'image', image_path: path, content_text: caption ?? null, interactive_payload: null,
    } }
  }

  if (stored.kind === 'image') update.image_path = null
  let kind = stored.kind
  if ('kind' in body) {
    if (body.kind !== 'text' && body.kind !== 'interactive') {
      return { ok: false, error: t('quickReplies.kindInvalid') }
    }
    kind = body.kind
    update.kind = kind
    if (kind === 'interactive') {
      update.interactive_payload = body.interactive_payload
      update.content_text = null
    } else {
      update.content_text = body.content_text
      update.interactive_payload = null
    }
  } else {
    if ('content_text' in body) update.content_text = body.content_text ?? null
    if ('interactive_payload' in body) {
      update.interactive_payload = body.interactive_payload ?? null
    }
  }

  const merged = { ...stored, ...update }

  if (merged.content_text != null && typeof merged.content_text !== 'string') {
    return { ok: false, error: t('quickReplies.contentTextRequired') }
  }

  if (kind === 'interactive' || update.interactive_payload != null) {
    const result = validateInteractivePayload(merged.interactive_payload)
    if (!result.ok) return { ok: false, error: result.error }
  }

  if (kind === 'text') {
    const text = merged.content_text
    if (typeof text !== 'string' || !text.trim()) {
      return { ok: false, error: t('quickReplies.contentTextRequired') }
    }
  }

  return { ok: true, update }
}
