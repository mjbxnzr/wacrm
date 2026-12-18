import { validReplyImage } from '@/lib/quick-replies/image'
import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isUuid } from '@/lib/api/v1/pagination'
import {
  resolveQuickReplyPatch,
  type StoredQuickReply,
} from '@/lib/quick-replies/patch'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

function notFound() {
  return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
}

// Update / delete a single quick reply. Quick replies are account-
// shared, so every mutation is scoped by `account_id` (the service-role
// client bypasses the agent-gated RLS, so both the role check and the
// account scope are enforced here).

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })
  }
  if (!isUuid(id)) return notFound()

  const { data: stored, error: loadError } = await supabaseAdmin()
    .from('quick_replies')
    .select('kind, content_text, interactive_payload, image_path')
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle()
  if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 })
  if (!stored) return notFound()

  const patch = resolveQuickReplyPatch(body, stored as StoredQuickReply, ctx.accountId)
  if (!patch.ok) return NextResponse.json({ error: patch.error }, { status: 400 })
  const path = patch.update.image_path
  if (typeof path === 'string' && !await validReplyImage(ctx.supabase, path)) {
    return NextResponse.json({ error: t('quickReplies.invalidImage') }, { status: 400 })
  }

  if (Object.keys(patch.update).length === 0) {
    return NextResponse.json({ ok: true })
  }

  const { data: updated, error } = await supabaseAdmin()
    .from('quick_replies')
    .update(patch.update)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id')
  if (!error && updated?.length && stored.image_path && patch.update.image_path !== stored.image_path) {
    await ctx.supabase.storage.from('chat-media').remove([stored.image_path])
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }

  if (!isUuid(id)) return notFound()

  const { data: deleted, error } = await supabaseAdmin()
    .from('quick_replies')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id, image_path')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!deleted || deleted.length === 0) return notFound()
  if (deleted[0].image_path) {
    await ctx.supabase.storage.from('chat-media').remove([deleted[0].image_path])
  }
  return NextResponse.json({ ok: true })
}
