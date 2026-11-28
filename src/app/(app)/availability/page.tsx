import clsx from 'clsx'
import Link from 'next/link'
import { Filters } from '@/components/Filters'
import { Empty, ErrorNote, PageHeader, StatusBadge, Tag } from '@/components/ui'
import { getAvailability } from '@/lib/availability'
import { fmtDate, fmtINR, fmtSize, LIGHTING_LABEL } from '@/lib/format'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Availability' }

const WINDOWS = [{ key: 'now', label: 'Free now' }, { key: '30', label: 'Free within 30 days' }, { key: '60', label: 'Free within 60 days' }, { key: 'date', label: 'Free on a date' }]

export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePerm('property.view')
  const sp = await searchParams
  const { districts, holdingTypes } = await getRefData()
  const supabase = await supabaseServer()
  const { rows, error, window, asOf } = await getAvailability(supabase, sp)
  const showRate = session.can('rates.base.view')
  const rates = showRate && rows.length
    ? new Map(((await supabase.from('property_rates').select('property_id, base_rate').in('property_id', rows.slice(0, 300).map((r) => r.id))).data ?? []).map((r) => [r.property_id, r.base_rate]))
    : new Map()
  const pdfQuery = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString()

  return (
    <>
      <PageHeader title="Availability" sub={`What can be sold, worked out from bookings, faces, flex removal and disputes · ${rows.length} properties`}
        actions={session.can('vacancy.export') && rows.length > 0 && (
          <a className="btn-primary" href={`/availability/pdf?${pdfQuery}`} target="_blank" rel="noreferrer">{rows.length > 200 ? `Vacancy PDF (first 200 of ${rows.length}; filter to get the rest)` : `Vacancy PDF (${rows.length} pages)`}</a>
        )} />
      <nav className="mb-3 flex flex-wrap gap-1">
        {WINDOWS.map((w) => (
          <Link key={w.key} href={`?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => v)) as Record<string, string>, window: w.key }).toString()}`}
            className={clsx('rounded-md border px-2.5 py-1 text-[13px]', window === w.key ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-surface')}>{w.label}</Link>
        ))}
      </nav>
      <Filters values={sp} keep={{ window }} fields={[
        ...(window === 'date' ? [{ name: 'date', label: 'Free on', type: 'date' as const }] : []),
        { name: 'q', label: 'Locality or code' },
        { name: 'district', label: 'District', options: districts.map((d) => ({ value: d.name, label: d.name })) },
        { name: 'type', label: 'Holding type', options: holdingTypes.map((h) => ({ value: h.key, label: h.label })) },
        { name: 'lighting', label: 'Lighting', options: Object.entries(LIGHTING_LABEL).map(([value, label]) => ({ value, label })) },
        { name: 'side', label: 'Side', options: [{ value: 'one', label: 'One side' }, { value: 'both', label: 'Both sides' }] },
        { name: 'min_area', label: 'Min. area (sq ft)', options: [100, 200, 400, 600, 1000].map((n) => ({ value: String(n), label: `${n}+` })) },
      ]} />
      {window === 'date' && !sp.date && <p className="mb-3 text-[13px] text-muted">Pick a date and apply.</p>}
      <ErrorNote error={error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px]">
          <thead><tr>
            <th className="th">Code</th><th className="th">Location</th><th className="th">Type</th><th className="th">Size</th>
            <th className="th">Lighting</th><th className="th">Free</th><th className="th">Free from</th>{showRate && <th className="th text-right">Base rate</th>}<th className="th">Status</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-canvas">
                <td className="td"><Link className="font-medium text-brand" href={`/properties/${r.id}`}>{r.code}</Link></td>
                <td className="td">{r.place}<div className="text-[12px] text-muted">{r.district}</div></td>
                <td className="td">{r.holding_type_label}</td>
                <td className="td whitespace-nowrap">{fmtSize(r.width_ft, r.height_ft, r.size_note)}</td>
                <td className="td">{LIGHTING_LABEL[r.lighting]}</td>
                <td className="td whitespace-nowrap">{r.units_total > r.faces_total ? `${r.units_free}/${r.units_total} units` : r.side_type === 'both' ? `${r.faces_free}/${r.faces_total} faces` : r.faces_free ? 'Whole' : '—'}</td>
                <td className="td whitespace-nowrap">{window === 'date' ? fmtDate(asOf) : r.status === 'available' || r.status === 'partly_booked' ? 'Now' : fmtDate(r.free_from)}</td>
                {showRate && <td className="td text-right">{fmtINR(rates.get(r.id))}</td>}
                <td className="td"><div className="flex flex-wrap gap-1"><StatusBadge status={r.status} />{r.flex_pending && <Tag tone="warn">Flex up</Tag>}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>Nothing is free for these filters.</Empty>}
      </div>
      <p className="mt-2 text-[12px] text-muted">Properties whose imported data still needs reconciling are left out until the owner clears them.</p>
    </>
  )
}
