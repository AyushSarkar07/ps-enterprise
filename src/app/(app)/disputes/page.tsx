import clsx from 'clsx'
import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { Empty, ErrorNote, PageHeader, Tag } from '@/components/ui'
import { resolveDispute } from '@/lib/actions'
import { daysSince, DISPUTE_REASON, fmtDate } from '@/lib/format'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Disputes' }

export default async function DisputesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const session = await requirePerm('dispute.view')
  const { status = 'open' } = await searchParams
  const supabase = await supabaseServer()
  const { data, error } = await supabase.from('disputes')
    .select('*, properties(id, code, place, districts(name))')
    .eq('status', status).order('reported_on', { ascending: true })
  const today = new Date().toISOString().slice(0, 10)

  return (
    <>
      <PageHeader title="Disputed properties" sub="Disputed boards are out of sale until resolved. Resolved disputes stay here as history." />
      <nav className="mb-3 flex gap-1">
        {['open', 'resolved'].map((s) => (
          <Link key={s} href={`?status=${s}`} className={clsx('rounded-md border px-2.5 py-1 text-[13px] capitalize', status === s ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-surface')}>{s}</Link>
        ))}
      </nav>
      <ErrorNote error={error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px]">
          <thead><tr>
            <th className="th">Dispute</th><th className="th">Property</th><th className="th">Reason</th><th className="th">Reported</th>
            <th className="th">{status === 'open' ? 'Open for' : 'Resolution'}</th>{status === 'open' && session.can('dispute.resolve') && <th className="th">Resolve</th>}
          </tr></thead>
          <tbody>
            {(data ?? []).map((d) => {
              const p = d.properties as any
              const age = daysSince(d.reported_on)
              const imported = (d.source as any)?.reported_on_is_import_date
              return (
                <tr key={d.id}>
                  <td className="td whitespace-nowrap">{d.code}</td>
                  <td className="td"><Link className="font-medium text-brand" href={`/properties/${p?.id}`}>{p?.code}</Link><div className="text-[12px] text-muted">{p?.place} · {p?.districts?.name}</div></td>
                  <td className="td">{DISPUTE_REASON[d.reason_code]}{d.reason_text && <div className="text-[12px] text-muted">{d.reason_text}</div>}</td>
                  <td className="td whitespace-nowrap">{fmtDate(d.reported_on)}{imported && <div className="text-[11px] text-muted">import date; actual date unknown</div>}</td>
                  <td className="td">{status === 'open'
                    ? <span className={clsx(age > 30 && 'font-semibold text-st-disputed')}>{age} {age === 1 ? 'day' : 'days'}{imported ? '+' : ''}</span>
                    : <>{d.resolution}<div className="text-[12px] text-muted">{fmtDate(d.resolved_on)}</div></>}</td>
                  {status === 'open' && session.can('dispute.resolve') && (
                    <td className="td min-w-[240px]">
                      <details>
                        <summary className="cursor-pointer text-[13px] text-brand">Resolve…</summary>
                        <ActionForm action={resolveDispute} hidden={{ dispute_id: d.id }} submit="Mark resolved" confirm="Mark this dispute resolved? The property returns to sale." className="mt-1 space-y-1">
                          <input name="resolution" required placeholder="How it was resolved" className="input" />
                          <input name="resolved_on" type="date" defaultValue={today} max={today} className="input" />
                        </ActionForm>
                      </details>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
        {data?.length === 0 && <Empty>{status === 'open' ? 'No open disputes.' : 'No resolved disputes yet.'}</Empty>}
      </div>
      {status === 'open' && <p className="mt-2 text-[12px] text-muted">To flag a new dispute, open the property and use “Flag as disputed”. <Tag>30+ days</Tag> disputes are highlighted on the dashboard.</p>}
    </>
  )
}
