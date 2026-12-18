import { describe, expect, it } from 'vitest'

import { resolveQuickReplyPatch, type StoredQuickReply } from './patch'

const validPayload = {
  kind: 'buttons',
  body: 'Pick one',
  buttons: [{ id: 'yes', title: 'Yes' }],
}

const textRow: StoredQuickReply = {
  kind: 'text',
  content_text: 'Hello there',
  interactive_payload: null,
}

const interactiveRow: StoredQuickReply = {
  kind: 'interactive',
  content_text: null,
  interactive_payload: validPayload,
}

describe('resolveQuickReplyPatch', () => {
  it('allows a title-only edit', () => {
    expect(resolveQuickReplyPatch({ title: ' New ' }, textRow)).toEqual({
      ok: true,
      update: { title: 'New' },
    })
  })

  it('rejects emptying the text of a text quick reply without a kind', () => {
    expect(resolveQuickReplyPatch({ content_text: '   ' }, textRow).ok).toBe(false)
    expect(resolveQuickReplyPatch({ content_text: null }, textRow).ok).toBe(false)
  })

  it('rejects a non-string content_text', () => {
    expect(resolveQuickReplyPatch({ content_text: 42 }, textRow).ok).toBe(false)
  })

  it('rejects clearing the payload of an interactive quick reply without a kind', () => {
    expect(
      resolveQuickReplyPatch({ interactive_payload: null }, interactiveRow).ok,
    ).toBe(false)
  })

  it('accepts a partial text edit on a text row', () => {
    expect(resolveQuickReplyPatch({ content_text: 'Updated' }, textRow)).toEqual({
      ok: true,
      update: { content_text: 'Updated' },
    })
  })

  it('switches kind and clears the other column', () => {
    expect(
      resolveQuickReplyPatch(
        { kind: 'interactive', interactive_payload: validPayload },
        textRow,
      ),
    ).toEqual({
      ok: true,
      update: {
        kind: 'interactive',
        interactive_payload: validPayload,
        content_text: null,
      },
    })
  })

  it('rejects switching to text without content', () => {
    expect(resolveQuickReplyPatch({ kind: 'text' }, interactiveRow).ok).toBe(false)
  })

  it('rejects an unknown kind and an empty title', () => {
    expect(resolveQuickReplyPatch({ kind: 'audio' }, textRow).ok).toBe(false)
    expect(resolveQuickReplyPatch({ title: '  ' }, textRow).ok).toBe(false)
  })

  it('does not re-validate a stale payload on a text row for a title edit', () => {
    const legacy = { ...textRow, interactive_payload: { junk: true } }
    expect(resolveQuickReplyPatch({ title: 'x' }, legacy).ok).toBe(true)
  })
})

describe('image quick replies', () => {
  const image = {
    kind: 'image' as const,
    image_path: 'account-abc/quick-replies/1234.png',
    content_text: null,
    interactive_payload: null,
  }

  it('supports image-only replies and caption edits', () => {
    expect(resolveQuickReplyPatch(image, textRow, 'abc')).toEqual({ ok: true, update: image })
    expect(resolveQuickReplyPatch({ content_text: 'Floor plan' }, image, 'abc')).toMatchObject({
      ok: true, update: { image_path: image.image_path, content_text: 'Floor plan' },
    })
    expect(resolveQuickReplyPatch({ content_text: 'a'.repeat(1025) }, image, 'abc').ok).toBe(false)
  })

  it('rejects missing, foreign, and non-image paths', () => {
    for (const path of [null, 'account-xyz/quick-replies/1.jpg', 'account-abc/quick-replies/../1.jpg',
      'account-abc/quick-replies/1.pdf', 'https://example.com/1.png']) {
      expect(resolveQuickReplyPatch({ ...image, image_path: path }, textRow, 'abc').ok).toBe(false)
    }
  })

  it('clears the saved image when switching back to text', () => {
    expect(resolveQuickReplyPatch({ ...textRow }, image, 'abc')).toMatchObject({
      ok: true, update: { image_path: null, kind: 'text' },
    })
  })
})
