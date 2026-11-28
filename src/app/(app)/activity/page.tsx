import { Filters } from '@/components/Filters'
import { AdminOnly, Empty, ErrorNote, PageHeader, Pager } from '@/components/ui'
import { fmtDateTime } from '@/lib/format'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Activity log' }
const PAGE = 100

const AREAS = [
  { value: 'booking', label: 'Bookings' }, { value: 'property', label: 'Property edits and history' },
  { value: 'change_request', label: 'Approvals' }, { value: 'client', label: 'Clients' }, { value: 'landlord', label: 'Landlords' },
  { value: 'dispute', label: 'Disputes' }, { value: 'user', label: 'Users and roles' }, { value: 'import', label: 'Imports' }, { value: 'export', label: 'Exports' },
]

const short = (v: unknown) => {
  if (v == null) return ''
  const s = JSON.stringify(v)
  return s.length > 160 ? s.slice(0, 157) + '…' : s
}

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePerm('activity.view')
  const sp = await searchParams
  const page = Math.max(1, Number(sp.page) || 1)
  const supabase = await supabaseServer()
  const { data: users } = await supabase.from('profiles').select('user_id, full_name').order('full_name')

  let q = supabase.from('activity_log').select('*', { count: 'exact' })
  if (sp.user) q = q.eq('actor_id', sp.user)
  if (sp.area) q = q.eq('entity_type', sp.area)
  if (sp.q) q = q.or(`entity_label.ilike.%${sp.q.replace(/[%_,()]/g, ' ')}%,summary.ilike.%${sp.q.replace(/[%_,()]/g, ' ')}%`)
  if (sp.from) q = q.gte('occurred_at', sp.from)
  if (sp.to) q = q.lte('occurred_at', sp.to + 'T23:59:59+05:30')
  const { data, count, error } = await q.order('occurred_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1)

  const money = session.can('money.view') && data?.length
    ? new Map(((await supabase.from('activity_log_money').select('*').in('log_id', data.map((d) => d.id))).data ?? []).map((m) => [m.log_id, m]))
    : new Map()

  return (
    <>
      <PageHeader title="Activity log" sub="Every action by every user. Entries cannot be edited or deleted." />
      <Filters values={sp} fields={[
        { name: 'q', label: 'Search code, client or text' },
        { name: 'user', label: 'User', options: (users ?? []).map((u) => ({ value: u.user_id, label: u.full_name })) },
        { name: 'area', label: 'Area', options: AREAS },
        { name: 'from', label: 'From', type: 'date' },
        { name: 'to', label: 'To', type: 'date' },
      ]} />
      <ErrorNote error={error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead><tr><th className="th">When</th><th className="th">Who</th><th className="th">Action</th><th className="th">Record</th><th className="th">Before → after</th><th className="th">Outcome</th></tr></thead>
          <tbody>
            {(data ?? []).map((a) => {
              const m = money.get(a.id)
              return (
                <tr key={a.id} className="align-top">
                  <td className="td whitespace-nowrap">{fmtDateTime(a.occurred_at)}</td>
                  <td className="td">{a.actor_name}<div className="text-[11px] text-muted">{a.actor_role ?? ''}</div></td>
                  <td className="td">{a.action.replace(/[._]/g, ' ')}{a.summary && <div className="text-[12px] text-muted">{a.summary}</div>}</td>
                  <td className="td whitespace-nowrap">{a.entity_label ?? '—'}</td>
                  <td className="td font-mono text-[11px]">
                    {a.before && <div className="text-muted">− {short(a.before)}</div>}
                    {a.after && <div>+ {short(a.after)}</div>}
                    {m && <div className="mt-1 text-brand">₹ {short(m.before)} → {short(m.after)}<AdminOnly /></div>}
                  </td>
                  <td className="td">{a.outcome ?? ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {data?.length === 0 && <Empty>No activity for these filters.</Empty>}
        <Pager page={page} pageSize={PAGE} total={count ?? 0} params={sp} />
      </div>
    </>
  )
}
