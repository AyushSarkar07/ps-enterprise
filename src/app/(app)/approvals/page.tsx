import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { Empty, PageHeader, Stat } from '@/components/ui'
import { decideChange } from '@/lib/actions'
import { fmtDateTime, fmtINR } from '@/lib/format'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Approvals' }

const LABEL: Record<string, string> = {
  district_id: 'District', city: 'City / town', place: 'Place', latitude: 'Latitude', longitude: 'Longitude', holding_type: 'Holding type',
  width_ft: 'Width (ft)', height_ft: 'Height (ft)', size_note: 'Composite size', side_type: 'Side', faces_count: 'Faces', quantity: 'Quantity',
  lighting: 'Lighting', landlord_id: 'Landlord', lease_start: 'Lease start', lease_end: 'Lease end', base_rate: 'Base rate',
}

export default async function ApprovalsPage() {
  await requirePerm('approvals.decide')
  const supabase = await supabaseServer()
  const { districts, holdingTypes } = await getRefData()
  const since = new Date(Date.now() - 86_400_000).toISOString()
  const [{ data: pending }, { count: approvedToday }, { count: returned }, { data: profiles }, { data: landlords }] = await Promise.all([
    supabase.from('property_change_requests').select('*, properties(code, place)').eq('status', 'pending').order('submitted_at'),
    supabase.from('property_change_requests').select('id', { count: 'exact', head: true }).eq('status', 'approved').gte('decided_at', since),
    supabase.from('property_change_requests').select('id', { count: 'exact', head: true }).eq('status', 'returned'),
    supabase.from('profiles').select('user_id, full_name'),
    supabase.from('landlords').select('id, name'),
  ])
  const who = new Map((profiles ?? []).map((p) => [p.user_id, p.full_name]))
  const show = (k: string, v: unknown) => {
    if (v == null || v === '') return '—'
    if (k === 'district_id') return districts.find((d) => d.id === Number(v))?.name ?? String(v)
    if (k === 'holding_type') return holdingTypes.find((h) => h.key === v)?.label ?? String(v)
    if (k === 'landlord_id') return landlords?.find((l) => l.id === v)?.name ?? String(v)
    if (k === 'base_rate') return fmtINR(v as number)
    return String(v)
  }

  return (
    <>
      <PageHeader title="Approvals" sub="New properties and core edits. Nothing changes the live master until you approve. Oldest first." />
      <div className="mb-4 grid grid-cols-3 gap-2 sm:max-w-lg">
        <Stat label="Awaiting" value={pending?.length ?? 0} />
        <Stat label="Approved, last 24 h" value={approvedToday ?? 0} />
        <Stat label="Sent back" value={returned ?? 0} />
      </div>
      {!pending?.length && <div className="card"><Empty>Nothing waiting for approval.</Empty></div>}
      <div className="space-y-3">
        {(pending ?? []).map((r) => {
          const prop = r.properties as { code: string; place: string } | null
          return (
            <article key={r.id} className="card">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
                <div>
                  <b>{r.kind === 'create' ? 'New property' : <Link className="text-brand" href={`/properties/${r.property_id}`}>{prop?.code}</Link>}</b>
                  <span className="text-muted"> · {r.kind === 'create' ? r.proposed.place : prop?.place}</span>
                </div>
                <span className="text-[12px] text-muted">{who.get(r.submitted_by) ?? 'Unknown'} · {fmtDateTime(r.submitted_at)}</span>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead><tr><th className="th">Field</th>{r.kind === 'update' && <th className="th">Current (live)</th>}<th className="th">Proposed</th></tr></thead>
                  <tbody>
                    {Object.entries(r.proposed as Record<string, unknown>).map(([k, v]) => (
                      <tr key={k}>
                        <td className="td text-muted">{LABEL[k] ?? k}</td>
                        {r.kind === 'update' && <td className="td line-through decoration-st-disputed/50">{show(k, (r.base_snapshot as any)?.[k])}</td>}
                        <td className="td font-medium">{show(k, v)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {r.note && <p className="px-3 pt-2 text-[13px]"><span className="text-muted">Note:</span> {r.note}</p>}
              <div className="flex flex-wrap items-start gap-3 p-3">
                <ActionForm action={decideChange} hidden={{ request_id: r.id, decision: 'approve' }} submit="Approve" success="Approved." className="flex" />
                <details className="flex-1">
                  <summary className="btn cursor-pointer list-none">Reject or send back…</summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <ActionForm action={decideChange} hidden={{ request_id: r.id, decision: 'return' }} submit="Send back" tone="plain" className="flex flex-1 gap-2">
                      <input name="note" required placeholder="What needs fixing" className="input" />
                    </ActionForm>
                    <ActionForm action={decideChange} hidden={{ request_id: r.id, decision: 'reject' }} submit="Reject" tone="danger" confirm="Reject this change? The live record stays as it is." className="flex flex-1 gap-2">
                      <input name="note" required placeholder="Reason" className="input" />
                    </ActionForm>
                  </div>
                </details>
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}
