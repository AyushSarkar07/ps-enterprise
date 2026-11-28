import Link from 'next/link'
import { EstateMap } from '@/components/EstateMapLoader'
import { Filters } from '@/components/Filters'
import { ErrorNote, PageHeader, StatusBadge } from '@/components/ui'
import { STATUS_COLOR } from '@/components/ui'
import { STATUS_LABEL } from '@/lib/format'
import { fetchAll, getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Estate map' }

export default async function MapPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePerm('property.view')
  const sp = await searchParams
  const { districts, holdingTypes } = await getRefData()
  const supabase = await supabaseServer()
  const { data: clients } = await supabase.from('clients').select('id, name').order('name')

  const { data, error } = await fetchAll<any>((from, to) => {
    let q = supabase.from('property_overview').select('id, code, place, district, city, holding_type_label, status, latitude, longitude, width_ft, height_ft')
    if (sp.district) q = q.eq('district', sp.district)
    if (sp.city) q = q.ilike('city', `%${sp.city}%`)
    if (sp.type) q = q.eq('holding_type', sp.type)
    if (sp.status) q = q.eq('status', sp.status)
    if (sp.client) q = q.contains('current_client_ids', [sp.client])
    return q.order('code').range(from, to)
  })
  const located = data.filter((p) => p.latitude != null)
  const pending = data.filter((p) => p.latitude == null)
  const clientName = sp.client ? clients?.find((c) => c.id === sp.client)?.name : null

  return (
    <>
      <PageHeader title={clientName ? `${clientName} · boards on the map` : 'Estate map'}
        sub={`${data.length} properties in view · ${located.length} on the map · ${pending.length} location pending`} />
      <Filters values={sp} fields={[
        { name: 'district', label: 'District', options: districts.map((d) => ({ value: d.name, label: d.name })) },
        { name: 'type', label: 'Holding type', options: holdingTypes.map((h) => ({ value: h.key, label: h.label })) },
        { name: 'status', label: 'Status', options: Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })) },
        { name: 'client', label: 'Client view', options: (clients ?? []).map((c) => ({ value: c.id, label: c.name })) },
      ]} />
      <ErrorNote error={error} />
      <div className="mb-2 flex flex-wrap gap-3 text-[12px]">
        {Object.entries(STATUS_LABEL).map(([k, l]) => <span key={k} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLOR[k] }} />{l}</span>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="card overflow-hidden"><EstateMap points={located} height={560} /></div>
        <section className="card max-h-[560px] overflow-y-auto">
          <h2 className="h2 sticky top-0 border-b border-line bg-surface px-3 py-2">Location pending ({pending.length})</h2>
          <p className="px-3 pt-2 text-[12px] text-muted">These have no GPS yet and are not placed on the map. Add coordinates from the property&apos;s edit screen after a site visit.</p>
          <ul className="divide-y divide-line">
            {pending.slice(0, 300).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[13px]">
                <span><Link className="text-brand" href={`/properties/${p.id}`}>{p.code}</Link> <span className="text-muted">{p.place}</span></span>
                <StatusBadge status={p.status} />
              </li>
            ))}
          </ul>
          {pending.length > 300 && <p className="px-3 py-2 text-[12px] text-muted">Showing 300 of {pending.length}. Narrow the filters to see the rest.</p>}
        </section>
      </div>
    </>
  )
}
