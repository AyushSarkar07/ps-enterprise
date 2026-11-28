import clsx from 'clsx'
import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { Empty, PageHeader, Stat, Tag } from '@/components/ui'
import { clearReconciliation, resolveImportIssue } from '@/lib/actions'
import { fmtDateTime } from '@/lib/format'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Data quality' }

export default async function DataQuality({ searchParams }: { searchParams: Promise<{ severity?: string; code?: string }> }) {
  await requirePerm('import.run')
  const sp = await searchParams
  const severity = sp.severity ?? 'error'
  const supabase = await supabaseServer()
  const [{ data: summary }, { data: jobs }, { data: recon }] = await Promise.all([
    supabase.rpc('estate_summary'),
    supabase.from('import_jobs').select('*').order('created_at', { ascending: false }).limit(10),
    supabase.from('property_overview').select('id, code, place, district, holding_type_label, units_total').eq('needs_reconciliation', true).order('code'),
  ])
  let iq = supabase.from('import_issues').select('*').eq('resolution', 'open').eq('severity', severity).order('id').limit(200)
  if (sp.code) iq = iq.eq('issue_code', sp.code)
  const { data: issues } = await iq
  const s = summary as any
  const total = s?.total ?? 0
  const pct = (missing: number) => (total ? Math.round(((total - missing) / total) * 100) : 0)

  return (
    <>
      <PageHeader title="Data quality" sub="What is missing or inconsistent in the master, and the import findings still to resolve. Nothing here is filled in by guesswork." />
      {s && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label={`GPS · ${pct(s.no_gps)}% filled`} value={`${s.no_gps} missing`} href="/map" />
          <Stat label={`Lease dates · ${pct(s.no_lease)}%`} value={`${s.no_lease} missing`} href="/properties?missing=lease" />
          <Stat label={`Landlord linked · ${pct(s.no_landlord)}%`} value={`${s.no_landlord} missing`} href="/landlords" />
          <Stat label={`Base rate · ${pct(s.no_base_rate)}%`} value={`${s.no_base_rate} missing`} />
          <Stat label={`Photos · ${pct(s.no_photo)}%`} value={`${s.no_photo} missing`} />
          <Stat label="Properties with undated bookings" value={s.dates_pending_properties} href="/bookings?view=dates_pending" />
        </div>
      )}

      <section className="card mt-4">
        <h2 className="h2 border-b border-line px-3 py-2">Needs reconciliation before it can be sold ({recon?.length ?? 0})</h2>
        {recon?.length ? (
          <ul className="divide-y divide-line">
            {recon.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2">
                <div className="text-[13px]"><Link className="font-medium text-brand" href={`/properties/${p.id}`}>{p.code}</Link> {p.place} · {p.district} · {p.holding_type_label}{p.units_total > 1 ? ` · ${p.units_total} units` : ''}
                  <div className="text-[12px] text-muted"><Link className="text-brand" href={`?severity=error&code=`}>See the import findings</Link> for what disagrees.</div></div>
                <ActionForm action={clearReconciliation} hidden={{ property_id: p.id }} submit="Mark reconciled" tone="plain" confirm="Confirm the bookings and quantities on this property now match the ground truth?" className="flex gap-2">
                  <input name="note" required placeholder="What you checked / changed" className="input min-w-[220px]" />
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing awaiting reconciliation.</Empty>}
      </section>

      <section className="card mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <h2 className="h2">Open import findings</h2>
          <nav className="flex gap-1">
            {['error', 'warning', 'info'].map((v) => (
              <Link key={v} href={`?severity=${v}`} className={clsx('rounded-md border px-2 py-0.5 text-[12px] capitalize', severity === v ? 'border-brand bg-brand-soft text-brand' : 'border-line')}>{v}</Link>
            ))}
          </nav>
        </div>
        {issues?.length ? (
          <ul className="divide-y divide-line">
            {issues.map((i) => (
              <li key={i.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2 text-[13px]">
                <div className="max-w-3xl"><Tag tone={i.severity === 'error' ? 'danger' : i.severity === 'warning' ? 'warn' : 'neutral'}>{i.issue_code}</Tag> <span className="text-muted">{i.source_ref}</span><div>{i.message}</div></div>
                <ActionForm action={resolveImportIssue} hidden={{ issue_id: String(i.id), resolution: 'resolved' }} submit="Resolved" tone="plain" className="flex gap-2">
                  <input name="note" required placeholder="Note" className="input min-w-[180px]" />
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : <Empty>No open {severity} findings.</Empty>}
      </section>

      <section className="card mt-4 overflow-x-auto">
        <h2 className="h2 border-b border-line px-3 py-2">Import history</h2>
        <table className="w-full min-w-[560px]">
          <thead><tr><th className="th">When</th><th className="th">File</th><th className="th">Status</th><th className="th">Result</th></tr></thead>
          <tbody>
            {(jobs ?? []).map((j) => (
              <tr key={j.id}>
                <td className="td whitespace-nowrap">{fmtDateTime(j.created_at)}</td>
                <td className="td">{j.source_file}<div className="font-mono text-[10px] text-muted">{j.file_sha256.slice(0, 16)}</div></td>
                <td className="td">{j.status}</td>
                <td className="td text-[12px]">{Object.entries(j.stats?.counts ?? {}).map(([k, v]) => `${k} ${v}`).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!jobs?.length && <Empty>No imports yet. Run <code>npm run import:dry</code> then <code>import:commit</code> from a trusted machine.</Empty>}
      </section>
    </>
  )
}
