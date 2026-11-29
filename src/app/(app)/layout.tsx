import { redirect } from 'next/navigation'
import { Shell } from '@/components/Shell'
import { NAV, type NavCount } from '@/lib/nav'
import { isPublicView } from '@/lib/public-view'
import { getSession } from '@/lib/session'
import { getWorkload } from '@/lib/summary'

const n = (v: number) => v.toLocaleString('en-IN')

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession()
  if (!session) redirect('/login?inactive=1')
  const w = await getWorkload(session)
  const s = w.summary

  // Live numbers beside each menu item, from the same summary the dashboard uses.
  const counts: Record<string, NavCount> = {}
  if (s) {
    counts['/properties'] = { n: s.total, tone: 'neutral', hint: `${n(s.total)} properties in the master` }
    counts['/availability'] = { n: s.free_now, tone: 'ok', hint: `${n(s.free_now)} properties free to sell today` }
    const flexAndDates = s.flex_pending + w.datesPendingBookings
    counts['/bookings'] = { n: flexAndDates, tone: s.flex_pending ? 'danger' : 'warn', hint: `${n(w.datesPendingBookings)} bookings need dates · ${n(s.flex_pending)} flex to remove` }
    counts['/approvals'] = { n: s.pending_approvals, tone: 'warn', hint: `${n(s.pending_approvals)} changes waiting for your decision` }
    counts['/disputes'] = { n: s.open_disputes, tone: 'danger', hint: `${n(s.open_disputes)} open disputes · ${n(s.long_disputes)} older than 30 days` }
    counts['/data-quality'] = { n: s.needs_reconciliation + w.openClashes, tone: 'warn', hint: `${n(s.needs_reconciliation)} properties to reconcile · ${n(w.openClashes)} booking clashes to decide` }
  }
  counts['/clients'] = { n: w.clients, tone: 'neutral', hint: `${n(w.clients)} clients` }
  counts['/landlords'] = { n: w.landlords, tone: 'neutral', hint: `${n(w.landlords)} landlords` }

  return (
    <Shell nav={NAV.filter((i) => session.can(i.perm))} counts={counts} user={{ name: session.name, role: session.roleLabel }}
      viewer={isPublicView() && session.name === 'Public viewer' && session.roleKey === 'view_only'}>
      {children}
    </Shell>
  )
}
