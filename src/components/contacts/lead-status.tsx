import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import type { Contact } from '@/types'

const colors = {
  new: 'text-muted-foreground',
  attempted: 'text-blue-700 dark:text-blue-300',
  booked: 'text-amber-700 dark:text-amber-300',
  signed: 'text-emerald-700 dark:text-emerald-300',
  uncontactable: 'text-orange-700 dark:text-orange-300',
  not_interested: 'text-rose-700 dark:text-rose-300',
}

export function LeadStatusFilter({ value, onChange }: {
  value: string
  onChange: (value: string) => void
}) {
  const t = useTranslations('Leads')
  return (
    <select
      aria-label={t('filter')}
      className="h-9 rounded-md border bg-card px-3 text-sm text-foreground"
      value={value}
      onChange={event => onChange(event.target.value)}
    >
      <option value="">{t('all')}</option>
      {Object.keys(colors).map(key => <option key={key} value={key}>{t(key)}</option>)}
    </select>
  )
}

export function LeadStatus({ contact, editable, refresh }: {
  contact: Contact
  editable: boolean
  refresh: () => Promise<void>
}) {
  const t = useTranslations('Leads')
  const [saving, setSaving] = useState(false)
  const status = contact.lead_status
  if (!status) return <>—</>

  async function save(value: string) {
    setSaving(true)
    try {
      const { error } = await createClient().from('contacts')
        .update({ lead_status: value })
        .eq('id', contact.id).eq('lead_status', status)
        .select('id').single()
      if (error) throw error
    } catch {
      toast.error(t('saveError'))
    } finally {
      setSaving(false)
      await refresh()
    }
  }

  return (
    <select
      aria-label={t('edit', { name: contact.name || contact.phone })}
      className={`rounded-md border bg-background p-1.5 text-xs font-medium ${colors[status]}`}
      disabled={!editable || saving}
      value={status}
      onChange={event => void save(event.target.value)}
    >
      {Object.keys(colors).map(key => <option key={key} value={key}>{t(key)}</option>)}
    </select>
  )
}
