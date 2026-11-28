import clsx from 'clsx'
import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { Filters } from '@/components/Filters'
import { AdminOnly, Empty, ErrorNote, PageHeader, Pager, Tag } from '@/components/ui'
import { cancelBooking, markFlexRemoved, setBookingDates } from '@/lib/actions'
import { fmtDate, fmtINR, LIFECYCLE_LABEL } from '@/lib/format'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Bookings' }
const PAGE = 50

const VIEWS: { key: string; label: string }[] = [
  { key: 'active', label: 'Active' }, { key: 'ending', label: 'Ending in 30 days' }, { key: 'flex', label: 'Flex not removed' },
  { key: 'dates_pending', label: 'Dates pending' }, { key: 'upcoming', label: 'Upcoming' }, { key: 'ended', label: 'Ended' },
  { key: 'cancelled', label: 'Cancelled' }, { key: 'all', label: 'All' },
]

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePerm('booking.view')
  const sp = await searchParams
  const page = Math.max(1, Number(sp.page) || 1)
  const { districts } = await getRefData()
  const supabase = await supabaseServer()
  // Open on "Dates pending" while undated bookings exist; otherwise Sales lands on an empty Active tab.
  const { count: pending } = await supabase.from('booking_overview').select('id', { count: 'exact', head: true }).eq('lifecycle', 'dates_pending')
  const view = sp.view ?? (pending ? 'dates_pending' : 'active')

  let q = supabase.from('booking_overview').select('*', { count: 'exact' })
  if (view === 'ending') q = q.eq('ending_30d', true)
  else if (view === 'flex') q = q.eq('lifecycle', 'ended_flex_up')
  else if (view !== 'all') q = q.eq('lifecycle', view)
  if (sp.district) q = q.eq('district', sp.district)
  if (sp.q) {
    const term = sp.q.replace(/[%_,()]/g, ' ')
    q = q.or(`client_name.ilike.%${term}%,property_code.ilike.%${term}%,place.ilike.%${term}%,booking_no.ilike.%${term}%`)
  }
  q = view === 'ending' || view === 'active' ? q.order('end_date', { ascending: true }) : q.order('created_at', { ascending: false })
  const { data, count, error } = await q.range((page - 1) * PAGE, page * PAGE - 1)

  const money = session.can('money.view')
  const fins = money && data?.length ? (await supabase.from('booking_financials').select('booking_id, monthly_rate').in('booking_id', data.map((b) => b.id))).data ?? [] : []
  const rateOf = new Map(fins.map((f) => [f.booking_id, f.monthly_rate]))
  const today = new Date().toISOString().slice(0, 10)

  return (
    <>
      <PageHeader title="Bookings" sub="A booking ties a client to a property face for a period. Overlaps are refused by the database."
        actions={session.can('booking.create') && <Link className="btn-primary" href="/bookings/new">New booking</Link>} />
      <nav className="mb-3 flex flex-wrap gap-1">
        {VIEWS.map((v) => (
          <Link key={v.key} href={`?view=${v.key}${sp.district ? `&district=${encodeURIComponent(sp.district)}` : ''}`}
            className={clsx('rounded-md border px-2.5 py-1 text-[13px]', view === v.key ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-surface')}>
            {v.label}{v.key === 'dates_pending' && pending ? ` (${pending})` : ''}
          </Link>
        ))}
      </nav>
      <Filters values={sp} keep={{ view }} fields={[
        { name: 'q', label: 'Search client, property or booking no.' },
        { name: 'district', label: 'District', options: districts.map((d) => ({ value: d.name, label: d.name })) },
      ]} />
      <ErrorNote error={error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[960px]">
          <thead><tr>
            <th className="th">Booking</th><th className="th">Property</th><th className="th">Client</th><th className="th">Face</th>
            <th className="th">Period</th><th className="th">State</th><th className="th">PO</th>
            {money && <th className="th">Monthly<AdminOnly /></th>}<th className="th">Action</th>
          </tr></thead>
          <tbody>
            {(data ?? []).map((b) => (
              <tr key={b.id} className={b.lifecycle === 'ended_flex_up' ? 'bg-orange-50/40' : undefined}>
                <td className="td whitespace-nowrap">{b.booking_no}{b.origin === 'import' && <div className="text-[11px] text-muted">imported</div>}</td>
                <td className="td"><Link className="font-medium text-brand" href={`/properties/${b.property_id}`}>{b.property_code}</Link><div className="text-[12px] text-muted">{b.place} · {b.district}</div></td>
                <td className="td"><Link className="text-brand" href={`/clients/${b.client_id}`}>{b.client_name}</Link>{b.agency_name && <div className="text-[12px] text-muted">via {b.agency_name}</div>}</td>
                <td className="td whitespace-nowrap">{b.face_label === 'POOL' ? `${b.units} units` : b.face_label}</td>
                <td className="td whitespace-nowrap">{b.dates_pending ? <Tag tone="warn">Dates pending</Tag> : `${fmtDate(b.start_date)} – ${fmtDate(b.end_date)}`}</td>
                <td className="td"><Tag tone={b.lifecycle === 'ended_flex_up' || b.lifecycle === 'dates_pending' ? 'warn' : b.lifecycle === 'active' ? 'ok' : 'neutral'}>{LIFECYCLE_LABEL[b.lifecycle]}</Tag></td>
                <td className="td whitespace-nowrap">{b.po_number ?? '—'}{b.has_po_file && <Tag>file</Tag>}</td>
                {money && <td className="td whitespace-nowrap">{fmtINR(rateOf.get(b.id))}</td>}
                <td className="td min-w-[180px]">
                  {b.lifecycle === 'ended_flex_up' && session.can('booking.flex_mark') && (
                    <ActionForm action={markFlexRemoved} hidden={{ booking_id: b.id }} submit="Mark flex removed" tone="plain" confirm={`Confirm the flex for ${b.client_name} has been physically removed from ${b.property_code}?`} success="Recorded." />
                  )}
                  {b.status === 'confirmed' && session.can('booking.create') && (b.lifecycle === 'dates_pending' || b.lifecycle === 'active' || b.lifecycle === 'upcoming') && (
                    <details>
                      <summary className="cursor-pointer text-[13px] text-brand">{b.dates_pending ? 'Enter dates' : 'Change dates'}</summary>
                      <ActionForm action={setBookingDates} hidden={{ booking_id: b.id }} submit="Save dates" className="mt-1 space-y-1">
                        <input name="start_date" type="date" required defaultValue={b.start_date ?? ''} className="input" />
                        <input name="end_date" type="date" required defaultValue={b.end_date ?? ''} min={b.start_date ?? undefined} className="input" />
                      </ActionForm>
                    </details>
                  )}
                  {b.status === 'confirmed' && session.can('booking.cancel') && (b.dates_pending || (b.end_date ?? '') >= today) && (
                    <details>
                      <summary className="cursor-pointer text-[13px] text-st-disputed">Cancel</summary>
                      <ActionForm action={cancelBooking} hidden={{ booking_id: b.id }} submit="Cancel booking" tone="danger" confirm="Cancel this booking? This frees the face." className="mt-1 space-y-1">
                        <input name="reason" required placeholder="Reason" className="input" />
                      </ActionForm>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.length === 0 && <Empty>No bookings in this view.</Empty>}
        <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ ...sp, view }} />
      </div>
    </>
  )
}
