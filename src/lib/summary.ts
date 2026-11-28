import 'server-only'
import { cache } from 'react'
import type { Session } from './session'
import { supabaseServer } from './supabase/server'

export type EstateSummary = {
  total: number; by_status: Record<string, number>; flex_pending: number; dates_pending_properties: number
  needs_reconciliation: number; free_now: number; free_30: number; free_60: number; ending_30: number
  no_gps: number; no_lease: number; no_landlord: number; no_base_rate: number; no_photo: number
  pending_approvals: number; open_disputes: number; long_disputes: number
  by_district: { district: string; total: number; booked: number; free: number; disputed: number }[]
}

export interface Workload {
  summary: EstateSummary | null
  error: { message: string } | null
  /** Bookings (not properties) still waiting for dates. */
  datesPendingBookings: number
  /** Import clashes where two bookings claim one face; the owner decides each. */
  openClashes: number
  clients: number
  landlords: number
}

const count = (r: { count: number | null }) => r.count ?? 0

/**
 * Everything the menu counts and the dashboard to-do list need, computed live and shared by the
 * layout and the page within one request. Each query runs as the signed-in user, so RLS decides
 * what is counted; counts a role cannot act on are not requested.
 */
export const getWorkload = cache(async (session: Session): Promise<Workload> => {
  const supabase = await supabaseServer()
  const zero = Promise.resolve({ count: 0 })
  const [sum, pending, clashes, clients, landlords] = await Promise.all([
    supabase.rpc('estate_summary'),
    session.can('booking.view') ? supabase.from('booking_overview').select('id', { count: 'exact', head: true }).eq('lifecycle', 'dates_pending') : zero,
    session.can('import.run')
      ? supabase.from('import_issues').select('id', { count: 'exact', head: true }).eq('issue_code', 'face_overflow').eq('resolution', 'open')
      : zero,
    session.can('client.view') ? supabase.from('clients').select('id', { count: 'exact', head: true }) : zero,
    session.can('landlord.view') ? supabase.from('landlords').select('id', { count: 'exact', head: true }) : zero,
  ])
  return {
    summary: (sum.data as EstateSummary | null) ?? null,
    error: sum.error,
    datesPendingBookings: count(pending),
    openClashes: count(clashes),
    clients: count(clients),
    landlords: count(landlords),
  }
})
