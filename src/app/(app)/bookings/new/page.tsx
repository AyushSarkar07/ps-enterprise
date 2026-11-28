import Link from 'next/link'
import { BookingForm } from '@/components/BookingForm'
import { PageHeader, StatusBadge } from '@/components/ui'
import { fmtSize } from '@/lib/format'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'New booking' }

export default async function NewBooking({ searchParams }: { searchParams: Promise<{ property?: string; q?: string; client?: string }> }) {
  const session = await requirePerm('booking.create')
  const sp = await searchParams
  const supabase = await supabaseServer()
  const today = new Date().toISOString().slice(0, 10)

  if (!sp.property) {
    const term = (sp.q ?? '').toLowerCase().replace(/[%_,()]/g, ' ').trim()
    const { data } = term
      ? await supabase.from('property_overview').select('id, code, place, district, holding_type_label, width_ft, height_ft, size_note, status').ilike('search_text', `%${term}%`).order('code').limit(30)
      : { data: [] as any[] }
    return (
      <>
        <PageHeader title="New booking" sub="Step 1 of 2 · choose the property" />
        <form className="card mb-3 flex gap-2 p-2.5">
          <input name="q" defaultValue={sp.q} placeholder="Property code or place, e.g. SIL-0123 or Sevoke Road" className="input" autoFocus />
          {sp.client && <input type="hidden" name="client" value={sp.client} />}
          <button className="btn-primary">Search</button>
        </form>
        {term && (
          <div className="card divide-y divide-line">
            {(data ?? []).map((p) => (
              <Link key={p.id} href={`/bookings/new?property=${p.id}${sp.client ? `&client=${sp.client}` : ''}`} className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-canvas">
                <span><b className="text-brand">{p.code}</b> · {p.place}<span className="block text-[12px] text-muted">{p.district} · {p.holding_type_label} · {fmtSize(p.width_ft, p.height_ft, p.size_note)}</span></span>
                <StatusBadge status={p.status} />
              </Link>
            ))}
            {data?.length === 0 && <p className="px-3 py-4 text-[13px] text-muted">No property matches “{sp.q}”.</p>}
          </div>
        )}
      </>
    )
  }

  const [{ data: property }, { data: faces }, { data: clients }, rate] = await Promise.all([
    supabase.from('property_overview').select('id, code, place, district, holding_type_label, status, side_type, needs_reconciliation').eq('id', sp.property).maybeSingle(),
    supabase.rpc('face_state', { p_as_of: today }).eq('property_id', sp.property),
    supabase.from('clients').select('id, name').eq('active', true).order('name'),
    supabase.from('property_rates').select('base_rate').eq('property_id', sp.property).maybeSingle(),
  ])
  if (!property) return <PageHeader title="New booking" sub="Property not found." />

  return (
    <>
      <PageHeader title="New booking" sub={<>Step 2 of 2 · <b>{property.code}</b> {property.place} · {property.district} · <Link className="text-brand" href="/bookings/new">change property</Link></>} />
      <BookingForm
        property={{ id: property.id, code: property.code, status: property.status, needsReconciliation: property.needs_reconciliation, baseRate: rate.data?.base_rate ?? null }}
        faces={(faces ?? []).map((f: any) => ({ id: f.face_id, label: f.label, capacity: f.capacity_units, free: f.free_units, freeFrom: f.free_from }))}
        clients={(clients ?? []).map((c) => ({ id: c.id, name: c.name }))}
        defaultClient={sp.client}
        canSeeMoney={session.can('money.view')} />
    </>
  )
}
