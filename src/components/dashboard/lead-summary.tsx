import { useFormatter, useTranslations } from 'next-intl'

const stages = ['new', 'attempted', 'booked', 'signed', 'uncontactable', 'not_interested'] as const
const daily = ['today', 'yesterday', 'added'] as const
export type LeadCounts = Record<(typeof stages)[number] | (typeof daily)[number], number>

export function LeadSummary({ counts }: { counts: LeadCounts | null | undefined }) {
  const t = useTranslations('Leads')
  const format = useFormatter()
  if (counts === undefined) return <p role="alert" className="text-sm text-destructive">{t('loadError')}</p>

  return (
    <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
      {([['current', stages], ['activity', daily]] as const).map(([title, keys]) => (
        <section key={title} className="rounded-xl border bg-card p-4 shadow-sm">
          <h2 className="mb-3 text-sm font-semibold">{t(title)}</h2>
          <dl className={`grid grid-cols-3 gap-y-4 ${title === 'current' ? 'md:grid-cols-6' : ''}`}>
            {keys.map(key => (
              <div key={key} className="flex flex-col gap-1 pr-2 [overflow-wrap:anywhere]">
                <dt className="text-xs text-muted-foreground">{t(key)}</dt>
                <dd className="mt-auto text-2xl font-semibold tabular-nums">
                  {counts ? format.number(counts[key]) : '—'}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}
