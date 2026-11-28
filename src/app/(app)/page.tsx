import clsx from 'clsx'
import Link from 'next/link'
import { ErrorNote, Stat, StatusBadge, STATUS_COLOR } from '@/components/ui'
import { fmtDate } from '@/lib/format'
import { requirePerm, type Permission, type Session } from '@/lib/session'
import { getWorkload, type EstateSummary, type Workload } from '@/lib/summary'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Overview' }

const n = (v: number) => v.toLocaleString('en-IN')
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)

export default async function Dashboard() {
  const session = await requirePerm('property.view')
  const supabase = await supabaseServer()
  const [w, freeing] = await Promise.all([
    getWorkload(session),
    supabase.from('property_overview').select('id, code, place, district, holding_type_label, status')
      .in('status', ['available', 'partly_booked']).eq('needs_reconciliation', false).order('district').order('code').limit(6),
  ])
  const s = w.summary
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()))
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">{greeting}, {session.name.split(' ')[0]}</h1>
          <p className="mt-0.5 text-[13px] text-muted">Here&apos;s the estate today, and what needs you.</p>
        </div>
        <p className="text-[12px] text-muted">Live as of {fmtDate(new Date().toISOString())} · worked out from bookings, faces and disputes on every load</p>
      </div>
      <ErrorNote error={w.error} />
      {s && (
        <>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Occupancy s={s} />
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Free to sell today" value={s.free_now} href="/availability" tone={STATUS_COLOR.available} note={`${n(s.free_30)} within 30 days`} />
              <Stat label="Bookings ending ≤ 30 days" value={s.ending_30} href="/bookings?view=ending" note="Renew or release" />
              <Stat label="Flex still up" value={s.flex_pending} href="/bookings?view=flex" note="Ended, not yet removed" />
              {session.can('approvals.decide')
                ? <Stat label="Approvals waiting" value={s.pending_approvals} href="/approvals" note="Property changes" />
                : <Stat label="Open disputes" value={s.open_disputes} href="/disputes" tone={STATUS_COLOR.disputed} note="Out of sale" />}
            </div>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <TodoList session={session} w={w} s={s} />
            <section className="card self-start">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <h2 className="h2">Free to sell now</h2>
                <Link href="/availability" className="text-[12px] font-medium text-brand hover:underline">All {n(s.free_now)} →</Link>
              </div>
              <ul>
                {(freeing.data ?? []).map((p) => (
                  <li key={p.id} className="border-b border-line last:border-0">
                    <Link href={`/properties/${p.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-canvas">
                      <div className="min-w-0 flex-1">
                        <div className="num text-[13px] font-semibold text-brand">{p.code}</div>
                        <div className="truncate text-[12px] text-muted">{p.place} · {p.holding_type_label}</div>
                      </div>
                      <StatusBadge status={p.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <Districts s={s} />
        </>
      )}
    </>
  )
}

/* ---------- Occupancy: hero number plus one stacked bar of the whole estate ---------- */

const SEGMENTS: { key: string; label: string }[] = [
  { key: 'booked', label: 'Booked' }, { key: 'partly_booked', label: 'Partly booked' },
  { key: 'available', label: 'Available' }, { key: 'disputed', label: 'Disputed' },
  { key: 'maintenance', label: 'Maintenance' }, { key: 'construction', label: 'Construction' },
]

function Occupancy({ s }: { s: EstateSummary }) {
  const st = (k: string) => s.by_status[k] ?? 0
  const earning = st('booked') + st('partly_booked')
  const segs = SEGMENTS.map((g) => ({ ...g, v: st(g.key) })).filter((g) => g.v > 0)
  // Drawn as a hoarding: lamps on top, a heavy frame, two posts underneath.
  return (
    <section className="relative pt-2.5 pb-7">
      <div className="absolute inset-x-0 top-0 flex justify-around px-[18%]" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className="flex flex-col items-center">
            <span className="h-1.5 w-8 rounded-full bg-accent shadow-[0_5px_14px_2px_rgba(237,161,0,0.7)]" />
            <span className="h-1.5 w-1 bg-rail" />
          </span>
        ))}
      </div>
      <div className="absolute bottom-0 left-[22%] h-8 w-2.5 rounded-b bg-rail" aria-hidden="true" />
      <div className="absolute bottom-0 right-[22%] h-8 w-2.5 rounded-b bg-rail" aria-hidden="true" />
      <div className="relative h-full rounded-xl border-[3px] border-rail bg-surface px-5 py-5 shadow-[0_10px_30px_-14px_rgba(13,43,41,0.45)]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow text-st-available-ink">Occupancy · whole estate</div>
          <div className="num mt-2 text-[64px] font-extrabold leading-[0.9]">{pct(earning, s.total)}<span className="text-[30px] text-muted">%</span></div>
          <p className="mt-2 text-[13px] text-muted"><b className="text-ink">{n(earning)}</b> of {n(s.total)} properties have at least one face booked</p>
        </div>
        <Link href="/properties" className="btn">Open the master</Link>
      </div>

      {/* One bar, 2px surface gaps between segments, rounded only at the ends. Hover a segment for its count. */}
      <div className="mt-5 flex h-4 gap-[2px]" role="img" aria-label={segs.map((g) => `${g.label} ${g.v}`).join(', ')}>
        {segs.map((g, i) => (
          <Link key={g.key} href={`/properties?status=${g.key}`} style={{ flexGrow: g.v, background: STATUS_COLOR[g.key] }}
            className={clsx('group relative min-w-[6px] outline-offset-2 hover:brightness-110', i === 0 && 'rounded-l', i === segs.length - 1 && 'rounded-r')}>
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[12px] text-white shadow group-hover:block">
              {g.label}: <b>{n(g.v)}</b> · {pct(g.v, s.total)}%
            </span>
          </Link>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {segs.map((g) => (
          <li key={g.key}>
            <Link href={`/properties?status=${g.key}`} className="flex items-center gap-1.5 text-[12px] hover:underline">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS_COLOR[g.key] }} />
              <span className="text-muted">{g.label}</span> <b className="num">{n(g.v)}</b>
            </Link>
          </li>
        ))}
      </ul>
      </div>
    </section>
  )
}

/* ---------- To-do: what each role can act on, most blocking first ---------- */

type Todo = {
  key: string; perm: Permission | Permission[]; kind: 'blocks' | 'follow' | 'fill'
  title: string; detail: string; n: number; href: string; cta: string; of?: number
}

const KIND = {
  blocks: { label: 'Blocks sales', dot: 'bg-st-disputed' },
  follow: { label: 'Follow up', dot: 'bg-st-flex' },
  fill: { label: 'Fill in the master', dot: 'bg-st-booked' },
} as const

function TodoList({ session, w, s }: { session: Session; w: Workload; s: EstateSummary }) {
  const all: Todo[] = [
    { key: 'dates', perm: 'booking.create', kind: 'blocks', n: w.datesPendingBookings, href: '/bookings?view=dates_pending', cta: 'Enter dates',
      title: 'Enter dates for imported bookings', detail: 'An undated booking holds its face indefinitely, so nothing can be sold after it.' },
    { key: 'clashes', perm: 'import.run', kind: 'blocks', n: w.openClashes, href: '/data-quality', cta: 'Decide',
      title: 'Decide booking clashes', detail: 'Two clients were listed on the same face. The second booking was held back at import.' },
    { key: 'recon', perm: 'import.run', kind: 'blocks', n: s.needs_reconciliation, href: '/data-quality', cta: 'Reconcile',
      title: 'Reconcile flagged properties', detail: 'Their imported figures disagree, so they cannot be booked until checked.' },
    { key: 'flex', perm: 'booking.flex_mark', kind: 'blocks', n: s.flex_pending, href: '/bookings?view=flex', cta: 'Mark removed',
      title: 'Take down ended flex', detail: 'The booking is over but the flex is still up, so the face cannot be resold.' },
    { key: 'approvals', perm: 'approvals.decide', kind: 'follow', n: s.pending_approvals, href: '/approvals', cta: 'Review',
      title: 'Approve property changes', detail: 'New properties and core edits stay off the live master until you decide.' },
    { key: 'ending', perm: 'booking.create', kind: 'follow', n: s.ending_30, href: '/bookings?view=ending', cta: 'Call clients',
      title: 'Renew or release bookings ending soon', detail: 'These end within 30 days. Offer the renewal before the face goes back on sale.' },
    { key: 'disputes', perm: 'dispute.resolve', kind: 'follow', n: s.open_disputes, href: '/disputes', cta: 'Review',
      title: 'Work through open disputes', detail: s.long_disputes
        ? `${n(s.long_disputes)} are older than 30 days. Disputed boards earn nothing until resolved.`
        : 'Disputed boards earn nothing until resolved. Record the real reason for each imported one.' },
    { key: 'gps', perm: 'property.submit_change', kind: 'fill', n: s.no_gps, of: s.total, href: '/map', cta: 'Add locations',
      title: 'Add GPS locations', detail: 'Needed for the estate map and for the client route plan.' },
    { key: 'rate', perm: ['property.submit_change', 'rates.base.view'], kind: 'fill', n: s.no_base_rate, of: s.total, href: session.can('import.run') ? '/data-quality' : '/properties', cta: 'Add rates',
      title: 'Add base rates', detail: 'The rate card price shown on availability and the vacancy PDF.' },
    { key: 'photo', perm: 'property.routine_edit', kind: 'fill', n: s.no_photo, of: s.total, href: '/properties', cta: 'Add photos',
      title: 'Add field photos', detail: 'The vacancy PDF uses the latest photo of each board.' },
    { key: 'landlord', perm: 'landlord.edit', kind: 'fill', n: s.no_landlord, of: s.total, href: '/landlords', cta: 'Link landlords',
      title: 'Link landlords', detail: 'Who owns the land under each structure, for rent and lease follow-up.' },
    { key: 'lease', perm: 'property.submit_change', kind: 'fill', n: s.no_lease, of: s.total, href: '/properties?missing=lease', cta: 'Add leases',
      title: 'Record lease dates', detail: 'So expiring land leases can be renewed in time.' },
  ]
  const mine = all.filter((t) => (Array.isArray(t.perm) ? t.perm : [t.perm]).every((p) => session.can(p)))
  const open = mine.filter((t) => t.n > 0)
  const done = mine.filter((t) => t.n === 0)

  return (
    <section className="card self-start">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div>
          <h2 className="h2">To-do</h2>
          <p className="text-[12px] text-muted">For {session.roleLabel}, most urgent first. Each count is live.</p>
        </div>
        <span className="num shrink-0 whitespace-nowrap rounded-full bg-canvas px-2.5 py-1 text-[12px] font-semibold">{open.length} open</span>
      </div>
      {open.length === 0 && <p className="px-4 py-8 text-center text-[13px] text-muted">Nothing waiting on you.</p>}
      {(['blocks', 'follow', 'fill'] as const).map((k) => {
        const items = open.filter((t) => t.kind === k)
        if (!items.length) return null
        return (
          <div key={k}>
            <div className="flex items-center gap-2 bg-[#faf9f5] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
              <span className={clsx('h-1.5 w-1.5 rounded-full', KIND[k].dot)} />{KIND[k].label}
            </div>
            <ul>
              {items.map((t) => (
                <li key={t.key} className="border-t border-line first:border-t-0">
                  <Link href={t.href} className="group flex items-start gap-3 px-4 py-3 hover:bg-canvas">
                    <span className="mt-0.5 h-4 w-4 shrink-0 rounded border-2 border-line group-hover:border-brand" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-[14px] font-medium">{t.title}</span>
                        <span className="num text-[13px] font-semibold text-muted">{n(t.n)}{t.of ? ` of ${n(t.of)}` : ''}</span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-muted">{t.detail}</p>
                      {t.of ? (
                        <div className="mt-2 flex items-center gap-2" title={`${pct(t.of - t.n, t.of)}% filled in`}>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-canvas">
                            <div className="h-full rounded-full bg-st-booked" style={{ width: `${pct(t.of - t.n, t.of)}%` }} />
                          </div>
                          <span className="num w-9 text-right text-[11px] text-muted">{pct(t.of - t.n, t.of)}%</span>
                        </div>
                      ) : null}
                    </div>
                    <span className="mt-0.5 shrink-0 whitespace-nowrap text-[12px] font-medium text-brand group-hover:underline">{t.cta} →</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
      {done.length > 0 && (
        <div className="border-t border-line px-4 py-2.5 text-[12px] text-muted">
          <span className="font-medium text-ok">✓ Done:</span> {done.map((t) => t.title).join(' · ')}
        </div>
      )}
    </section>
  )
}

/* ---------- Districts: a table with an inline occupancy bar per row ---------- */

function Districts({ s }: { s: EstateSummary }) {
  return (
    <section className="card mt-4 overflow-x-auto">
      <div className="border-b border-line px-4 py-3">
        <h2 className="h2">Estate by district</h2>
        <p className="text-[12px] text-muted">Occupancy is properties with at least one face booked.</p>
      </div>
      <table className="w-full min-w-[640px]">
        <thead><tr>
          <th className="th">District</th><th className="th text-right">Total</th><th className="th text-right">Booked</th>
          <th className="th text-right">Free (any face)</th><th className="th text-right">Disputed</th><th className="th w-[34%]">Occupancy</th>
        </tr></thead>
        <tbody>
          {s.by_district.map((d) => {
            const occ = pct(d.booked, d.total)
            return (
              <tr key={d.district} className="hover:bg-canvas">
                <td className="td"><Link className="font-medium text-brand hover:underline" href={`/properties?district=${encodeURIComponent(d.district)}`}>{d.district}</Link></td>
                <td className="td num text-right">{n(d.total)}</td>
                <td className="td num text-right">{n(d.booked)}</td>
                <td className="td num text-right">{d.free ? <Link className="text-brand hover:underline" href={`/availability?district=${encodeURIComponent(d.district)}`}>{n(d.free)}</Link> : '0'}</td>
                <td className="td num text-right">{n(d.disputed)}</td>
                <td className="td">
                  <div className="flex items-center gap-2" title={`${d.district}: ${n(d.booked)} of ${n(d.total)} booked (${occ}%)`}>
                    <div className="h-2 flex-1 rounded-full bg-canvas">
                      <div className="h-full rounded-full bg-st-booked" style={{ width: `${occ}%` }} />
                    </div>
                    <span className="num w-10 text-right text-[12px] font-semibold">{occ}%</span>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
