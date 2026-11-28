import Link from 'next/link'
import { notFound } from 'next/navigation'
import { EstateMap } from '@/components/EstateMapLoader'
import { AdminOnly, Empty, PageHeader, Stat, Tag } from '@/components/ui'
import { addDays, fmtDate, fmtINR, LIFECYCLE_LABEL, todayIST } from '@/lib/format'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data } = await (await supabaseServer()).from('clients').select('name').eq('id', id).maybeSingle()
  return { title: data ? data.name : 'Client' }
}

export default async function Client360({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const session = await requirePerm('client.view')
  const { id } = await params
  const sp = await searchParams
  const to = sp.to ?? todayIST()
  const from = sp.from ?? addDays(to, -365)
  const money = session.can('money.view')
  const supabase = await supabaseServer()

  const [{ data: c }, { data: summary }, { data: bookings }, value] = await Promise.all([
    supabase.from('clients').select('*, client_segments(name)').eq('id', id).maybeSingle(),
    supabase.rpc('client_summary', { p_from: from, p_to: to }).eq('client_id', id).maybeSingle(),
    supabase.from('booking_overview').select('*').eq('client_id', id).neq('status', 'cancelled').order('start_date', { ascending: false, nullsFirst: true }),
    money ? supabase.rpc('client_value', { p_from: from, p_to: to }).eq('client_id', id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  if (!c) notFound()
  const s = summary as any
  const v = value.data as any
  const live = (bookings ?? []).filter((b) => ['active', 'dates_pending', 'ended_flex_up'].includes(b.lifecycle))
  const propIds = [...new Set(live.map((b) => b.property_id))]
  const { data: pins } = propIds.length
    ? await supabase.from('property_overview').select('id, code, place, district, holding_type_label, status, latitude, longitude, width_ft, height_ft').in('id', propIds)
    : { data: [] }
  const fins = money && bookings?.length ? (await supabase.from('booking_financials').select('booking_id, monthly_rate').in('booking_id', bookings.map((b) => b.id))).data ?? [] : []
  const rateOf = new Map(fins.map((f) => [f.booking_id, f.monthly_rate]))

  return (
    <>
      <PageHeader title={c.name} sub={<>{c.code} · {(c.client_segments as any)?.name ?? 'Segment not assigned'}{c.is_agency ? ' · agency' : ''}</>}
        actions={<>
          {session.can('booking.create') && <Link className="btn-primary" href={`/bookings/new?client=${id}`}>New booking</Link>}
          {session.can('client.edit') && <Link className="btn" href={`/clients/${id}/edit`}>Edit</Link>}
        </>} />

      <form className="card mb-3 flex flex-wrap items-end gap-2 p-2.5">
        <div><label className="label">From</label><input type="date" name="from" defaultValue={from} className="input" /></div>
        <div><label className="label">To</label><input type="date" name="to" defaultValue={to} className="input" /></div>
        <button className="btn-primary">Apply period</button>
      </form>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Bookings in period" value={s?.bookings ?? 0} />
        <Stat label="Active now" value={s?.active_now ?? 0} />
        <Stat label="Boards booked now" value={s?.properties_now ?? 0} />
        <Stat label="Distinct boards in period" value={s?.properties_in_period ?? 0} />
        <Stat label="Average duration" value={s?.avg_days ? `${s.avg_days} days` : '—'} />
        {money && <Stat label="Value in period (admin)" value={fmtINR(v?.value)} />}
      </div>
      {s?.undated > 0 && <p className="mt-2 text-[13px] text-st-flex">{s.undated} imported bookings have no dates yet, so they are not in the period figures.</p>}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="card overflow-x-auto">
          <h2 className="h2 border-b border-line px-3 py-2">Booking history</h2>
          {bookings?.length ? (
            <table className="w-full min-w-[620px]">
              <thead><tr><th className="th">Property</th><th className="th">Face</th><th className="th">Period</th><th className="th">State</th><th className="th">PO</th>{money && <th className="th">Monthly<AdminOnly /></th>}</tr></thead>
              <tbody>
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td className="td"><Link className="text-brand" href={`/properties/${b.property_id}`}>{b.property_code}</Link><div className="text-[12px] text-muted">{b.place}</div></td>
                    <td className="td">{b.face_label === 'POOL' ? `${b.units} units` : b.face_label}</td>
                    <td className="td whitespace-nowrap">{b.dates_pending ? <Tag tone="warn">Dates pending</Tag> : `${fmtDate(b.start_date)} – ${fmtDate(b.end_date)}`}</td>
                    <td className="td">{LIFECYCLE_LABEL[b.lifecycle]}</td>
                    <td className="td">{b.po_number ?? '—'}</td>
                    {money && <td className="td">{fmtINR(rateOf.get(b.id))}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No bookings yet.</Empty>}
        </section>

        <div className="space-y-4">
          <section className="card p-3">
            <h2 className="h2 mb-2">Contact</h2>
            <dl className="kv">
              <dt>Contact person</dt><dd>{c.contact_person ?? '—'}</dd>
              <dt>Phone</dt><dd>{c.phone ? <a className="text-brand" href={`tel:${c.phone}`}>{c.phone}</a> : '—'}</dd>
              <dt>Email</dt><dd>{c.email ?? '—'}</dd>
              <dt>Billing address</dt><dd>{c.billing_address ?? '—'}</dd>
              <dt>GSTIN</dt><dd>{c.gstin ?? '—'}</dd>
              <dt>PAN</dt><dd>{c.pan ?? '—'}</dd>
              <dt>Remarks</dt><dd>{c.remarks ?? '—'}</dd>
            </dl>
          </section>
          <section className="card overflow-hidden">
            <h2 className="h2 border-b border-line px-3 py-2">Boards now ({propIds.length})</h2>
            <EstateMap points={(pins ?? []) as any} height={300} />
          </section>
        </div>
      </div>
    </>
  )
}
