import Link from 'next/link'
import { Filters } from '@/components/Filters'
import { AdminOnly, Empty, ErrorNote, PageHeader, Tag } from '@/components/ui'
import { addDays, fmtINR, todayIST } from '@/lib/format'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Clients' }

export default async function ClientsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePerm('client.view')
  const sp = await searchParams
  const { segments } = await getRefData()
  const supabase = await supabaseServer()
  const to = todayIST()
  const from = addDays(to, -365)
  const money = session.can('money.view')

  let q = supabase.from('clients').select('id, code, name, segment_id, is_agency, active, client_segments(name)').order('name')
  if (sp.segment) q = sp.segment === 'none' ? q.is('segment_id', null) : q.eq('segment_id', Number(sp.segment))
  if (sp.q) q = q.ilike('name', `%${sp.q.replace(/[%_]/g, ' ')}%`)
  if (sp.status !== 'all') q = q.eq('active', sp.status !== 'inactive')
  const [{ data: clients, error }, { data: summary }, value] = await Promise.all([
    q,
    supabase.rpc('client_summary', { p_from: from, p_to: to }),
    money ? supabase.rpc('client_value', { p_from: from, p_to: to }) : Promise.resolve({ data: [] }),
  ])
  const sum = new Map((summary ?? []).map((s: any) => [s.client_id, s]))
  const val = new Map(((value.data ?? []) as any[]).map((v) => [v.client_id, v]))
  let rows = (clients ?? []).map((c) => ({ ...c, s: sum.get(c.id) as any, v: val.get(c.id) as any }))
  if (sp.sort === 'value' && money) rows = rows.sort((a, b) => Number(b.v?.value ?? 0) - Number(a.v?.value ?? 0))
  if (sp.sort === 'active') rows = rows.sort((a, b) => (b.s?.properties_now ?? 0) - (a.s?.properties_now ?? 0))

  return (
    <>
      <PageHeader title="Clients" sub="Rolled up over the last 12 months."
        actions={session.can('client.edit') && <Link className="btn-primary" href="/clients/new">Add client</Link>} />
      <Filters values={sp} fields={[
        { name: 'q', label: 'Search name' },
        { name: 'segment', label: 'Segment', options: [{ value: 'none', label: 'Not assigned' }, ...segments.map((s) => ({ value: String(s.id), label: s.name }))] },
        { name: 'status', label: 'Status', options: [{ value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'Active and inactive' }] },
        { name: 'sort', label: 'Sort by', options: [{ value: 'active', label: 'Boards booked now' }, ...(money ? [{ value: 'value', label: 'Value, 12 months' }] : [])] },
      ]} />
      <ErrorNote error={error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead><tr>
            <th className="th">Client</th><th className="th">Segment</th><th className="th text-right">Active bookings</th>
            <th className="th text-right">Boards booked now</th><th className="th text-right">Boards, 12 months</th><th className="th text-right">Undated</th>
            {money && <th className="th text-right">Value, 12 months<AdminOnly /></th>}
          </tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="hover:bg-canvas">
                <td className="td"><Link className="font-medium text-brand" href={`/clients/${c.id}`}>{c.name}</Link>{c.is_agency && <Tag>agency</Tag>}{!c.active && <Tag>inactive</Tag>}</td>
                <td className="td">{(c.client_segments as any)?.name ?? <Tag tone="warn">Not assigned</Tag>}</td>
                <td className="td text-right">{c.s?.active_now ?? 0}</td>
                <td className="td text-right">{c.s?.properties_now ?? 0}</td>
                <td className="td text-right">{c.s?.properties_in_period ?? 0}</td>
                <td className="td text-right">{c.s?.undated ? <span className="text-st-flex">{c.s.undated}</span> : 0}</td>
                {money && <td className="td text-right" title={c.v?.unpriced_bookings ? `${c.v.unpriced_bookings} bookings have no rate` : undefined}>{fmtINR(c.v?.value)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>No clients match.</Empty>}
      </div>
      {money && <p className="mt-2 text-[12px] text-muted">Value pro-rates each dated booking&apos;s monthly rate to the days inside the period. Undated imported bookings are not counted until their dates are entered.</p>}
    </>
  )
}
