import Link from 'next/link'
import { Filters } from '@/components/Filters'
import { Empty, ErrorNote, PageHeader, Pager, StatusBadge, Tag } from '@/components/ui'
import { fmtDate, fmtSize, LIGHTING_LABEL, STATUS_LABEL } from '@/lib/format'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Properties' }
type SP = Record<string, string | undefined>

// Each sort ends on code so the order is stable across pages.
const SORTS: Record<string, { label: string; by: { col: string; asc: boolean }[] }> = {
  code: { label: 'Code', by: [{ col: 'code', asc: true }] },
  place: { label: 'Place A–Z', by: [{ col: 'place', asc: true }, { col: 'code', asc: true }] },
  district: { label: 'District, then place', by: [{ col: 'district', asc: true }, { col: 'place', asc: true }, { col: 'code', asc: true }] },
  client: { label: 'Current client', by: [{ col: 'current_clients', asc: true }, { col: 'code', asc: true }] },
  status: { label: 'Status', by: [{ col: 'status', asc: true }, { col: 'code', asc: true }] },
  booked_until: { label: 'Booked until (soonest first)', by: [{ col: 'booked_until', asc: true }, { col: 'code', asc: true }] },
  size: { label: 'Size (largest first)', by: [{ col: 'area_sqft', asc: false }, { col: 'code', asc: true }] },
}
const PAGE_SIZES = ['50', '100', '250', 'all']

export default async function PropertiesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePerm('property.view')
  const sp = await searchParams
  const page = Math.max(1, Number(sp.page) || 1)
  const sort = SORTS[sp.sort ?? ''] ? sp.sort! : 'code'
  const showAll = sp.per === 'all'
  const PAGE = showAll ? 2000 : PAGE_SIZES.includes(sp.per ?? '') ? Number(sp.per) : 50
  const { districts, holdingTypes } = await getRefData()
  const supabase = await supabaseServer()
  const { data: clients } = session.can('client.view') ? await supabase.from('clients').select('id, name').order('name') : { data: [] }
  const clientName = sp.client ? clients?.find((c) => c.id === sp.client)?.name : null

  let q = supabase.from('property_overview')
    .select('id, code, place, district, holding_type_label, width_ft, height_ft, size_note, side_type, faces_total, faces_free, units_total, units_free, lighting, status, flex_pending, dates_pending, booked_until, current_clients, needs_reconciliation', { count: 'exact' })
  if (sp.q) q = q.ilike('search_text', `%${sp.q.toLowerCase().replace(/[%_,()]/g, ' ')}%`)
  if (sp.district) q = q.eq('district', sp.district)
  if (sp.type) q = q.eq('holding_type', sp.type)
  if (sp.status) q = q.eq('status', sp.status)
  if (sp.lighting) q = q.eq('lighting', sp.lighting)
  if (sp.side) q = q.eq('side_type', sp.side)
  if (sp.landlord) q = q.eq('landlord_id', sp.landlord)
  if (sp.client) q = q.contains('current_client_ids', [sp.client])
  if (sp.flex === '1') q = q.eq('flex_pending', true)
  if (sp.recon === '1') q = q.eq('needs_reconciliation', true)
  if (sp.missing === 'gps') q = q.is('latitude', null)
  if (sp.missing === 'lease') q = q.or('lease_start.is.null,lease_end.is.null')
  for (const o of SORTS[sort].by) q = q.order(o.col, { ascending: o.asc, nullsFirst: false })
  // "All" pages through PostgREST's 1,000-row cap so the whole estate can be listed at once.
  let { data, count, error } = await q.range((page - 1) * PAGE, Math.min(page * PAGE, (page - 1) * PAGE + 1000) - 1)
  if (showAll && !error && data && count && data.length < count) {
    const rest = await q.range(data.length, count - 1)
    if (rest.error) error = rest.error
    else data = [...data, ...(rest.data ?? [])]
  }

  return (
    <>
      <PageHeader title={clientName ? `Properties · ${clientName}` : 'Properties'}
        sub={clientName
          ? <>{(count ?? 0).toLocaleString('en-IN')} properties currently booked by {clientName}. <Link className="text-brand hover:underline" href={`/clients/${sp.client}`}>Open client 360 →</Link></>
          : 'Every structure in one master. Status is worked out from bookings, faces and disputes.'}
        actions={session.can('property.submit_change') && <Link href="/properties/new" className="btn-primary">Add property</Link>} />
      <Filters values={sp} fields={[
        { name: 'q', label: 'Search code, place or client', placeholder: 'SIL-0123, Hill Cart Road, Elegant' },
        { name: 'district', label: 'District', options: districts.map((d) => ({ value: d.name, label: d.name })) },
        { name: 'type', label: 'Holding type', options: holdingTypes.map((h) => ({ value: h.key, label: h.label })) },
        { name: 'status', label: 'Status', options: Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })) },
        { name: 'lighting', label: 'Lighting', options: Object.entries(LIGHTING_LABEL).map(([value, label]) => ({ value, label })) },
        { name: 'side', label: 'Side', options: [{ value: 'one', label: 'One side' }, { value: 'both', label: 'Both sides' }] },
        { name: 'flex', label: 'Flex', options: [{ value: '1', label: 'Ended, flex up' }] },
        ...(clients?.length ? [{ name: 'client', label: 'Client (booked now)', options: clients.map((c) => ({ value: c.id, label: c.name })) }] : []),
        { name: 'sort', label: 'Sort by', allLabel: null, options: Object.entries(SORTS).map(([value, o]) => ({ value, label: o.label })) },
        { name: 'per', label: 'Rows', allLabel: null, options: PAGE_SIZES.map((v) => ({ value: v, label: v === 'all' ? 'All' : v })) },
      ]} />
      <ErrorNote error={error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead>
            <tr>
              <th className="th">Code</th><th className="th">Location</th><th className="th">District</th><th className="th">Type</th>
              <th className="th">Size</th><th className="th">Side</th><th className="th">Lighting</th><th className="th">Current client</th>
              <th className="th">Booked until</th><th className="th">Status</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((p) => (
              <tr key={p.id} className="hover:bg-canvas">
                <td className="td whitespace-nowrap"><Link href={`/properties/${p.id}`} className="font-medium text-brand">{p.code}</Link></td>
                <td className="td">{p.place}</td>
                <td className="td whitespace-nowrap">{p.district}</td>
                <td className="td whitespace-nowrap">{p.holding_type_label}</td>
                <td className="td whitespace-nowrap">{fmtSize(p.width_ft, p.height_ft, p.size_note)}</td>
                <td className="td whitespace-nowrap">{p.side_type === 'both' ? `Both · ${p.faces_free}/${p.faces_total} free` : 'One'}{p.units_total > 1 && p.faces_total === 1 ? ` · ${p.units_free}/${p.units_total} units` : ''}</td>
                <td className="td whitespace-nowrap">{LIGHTING_LABEL[p.lighting]}</td>
                <td className="td">{(p.current_clients ?? []).join(', ') || '—'}</td>
                <td className="td whitespace-nowrap">{p.dates_pending ? <Tag tone="warn">Dates pending</Tag> : fmtDate(p.booked_until)}</td>
                <td className="td">
                  <div className="flex flex-wrap gap-1">
                    <StatusBadge status={p.status} />
                    {p.flex_pending && <Tag tone="warn">Flex up</Tag>}
                    {p.needs_reconciliation && <Tag tone="danger">Reconcile</Tag>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.length === 0 && <Empty>No properties match these filters.</Empty>}
        {showAll
          ? <p className="px-3 py-2 text-[13px] text-muted">Showing all {(count ?? 0).toLocaleString('en-IN')} properties.</p>
          : <Pager page={page} pageSize={PAGE} total={count ?? 0} params={sp} />}
      </div>
    </>
  )
}
