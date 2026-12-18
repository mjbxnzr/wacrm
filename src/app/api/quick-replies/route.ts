import { validReplyImage } from '@/lib/quick-replies/image'
import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { resolveQuickReplyPatch } from '@/lib/quick-replies/patch'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Quick replies are shared across the account. GET lists; POST creates. Mirrors
// the automations route: RLS-scoped read via the user client, service-
// role write after an explicit role check.

export async function GET() {
  try {
    const { supabase } = await getCurrentAccount()
    // RLS (quick_replies_select) scopes to the caller's account.
    const { data, error } = await supabase
      .from('quick_replies')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ quick_replies: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (!title) {
    return NextResponse.json({ error: t('quickReplies.titleRequired') }, { status: 400 })
  }
  const patch = resolveQuickReplyPatch(
    { ...body, kind: body.kind ?? 'text' },
    { kind: 'text', content_text: null, interactive_payload: null },
    ctx.accountId,
  )
  if (!patch.ok) return NextResponse.json({ error: patch.error }, { status: 400 })
  const path = patch.update.image_path
  if (typeof path === 'string' && !await validReplyImage(ctx.supabase, path)) {
    return NextResponse.json({ error: t('quickReplies.invalidImage') }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin()
    .from('quick_replies')
    .insert({
      account_id: ctx.accountId,
      user_id: ctx.userId,
      ...patch.update,
    })
    .select()
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ quick_reply: data }, { status: 201 })
}
