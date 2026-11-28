import 'server-only'
import { addDays, todayIST } from './format'
import { fetchAll } from './refdata'
import type { supabaseServer } from './supabase/server'

type Client = Awaited<ReturnType<typeof supabaseServer>>
export type AvailabilityParams = Record<string, string | undefined>

export interface AvailableRow {
  id: string; code: string; place: string; district: string; city: string | null; landmark: string | null
  holding_type: string; holding_type_label: string; width_ft: number | null; height_ft: number | null; area_sqft: number | null
  size_note: string | null; side_type: string; faces_total: number; faces_free: number; units_total: number; units_free: number
  lighting: string; status: string; free_from: string | null; booked_until: string | null; flex_pending: boolean; needs_reconciliation: boolean
}

const COLS = 'id, code, place, district, city, landmark, holding_type, holding_type_label, width_ft, height_ft, area_sqft, size_note, side_type, faces_total, faces_free, units_total, units_free, lighting, status, free_from, booked_until, flex_pending, needs_reconciliation'

/**
 * Saleable inventory for a window. "now" = has a free face today (flex removed, no dispute,
 * not under construction, data reconciled). "30"/"60" = becomes free within that many days.
 * "date" = free on that specific date, computed with property_state for that date.
 */
export async function getAvailability(supabase: Client, sp: AvailabilityParams) {
  const window = sp.window ?? 'now'
  const today = todayIST()
  const apply = (q: any) => {
    if (sp.district) q = q.eq('district', sp.district)
    if (sp.city) q = q.ilike('city', `%${sp.city.replace(/[%_,()]/g, ' ')}%`)
    if (sp.q) q = q.ilike('search_text', `%${sp.q.toLowerCase().replace(/[%_,()]/g, ' ')}%`)
    if (sp.type) q = q.eq('holding_type', sp.type)
    if (sp.lighting) q = q.eq('lighting', sp.lighting)
    if (sp.side) q = q.eq('side_type', sp.side)
    if (sp.min_area) q = q.gte('area_sqft', Number(sp.min_area))
    return q.eq('needs_reconciliation', false)
  }

  if (window === 'date' && sp.date) {
    const { data: state, error } = await fetchAll<{ property_id: string }>((from, to) =>
      supabase.rpc('property_state', { p_as_of: sp.date }).in('status', ['available', 'partly_booked']).select('property_id').range(from, to) as any)
    if (error) return { rows: [] as AvailableRow[], error, window, asOf: sp.date }
    const ids = state.map((s) => s.property_id)
    const rows: AvailableRow[] = []
    for (let i = 0; i < ids.length; i += 150) {
      const { data, error: e } = await apply(supabase.from('property_overview').select(COLS).in('id', ids.slice(i, i + 150)))
      if (e) return { rows, error: e, window, asOf: sp.date }
      rows.push(...(data ?? []))
    }
    return { rows: rows.sort((a, b) => a.code.localeCompare(b.code)), error: null, window, asOf: sp.date }
  }

  const { data, error } = await fetchAll<AvailableRow>((from, to) => {
    let q = apply(supabase.from('property_overview').select(COLS))
    if (window === 'now') q = q.in('status', ['available', 'partly_booked'])
    else q = q.not('status', 'in', '(disputed,construction)').lte('free_from', addDays(today, window === '60' ? 60 : 30))
    return q.order('free_from', { ascending: true }).order('code').range(from, to)
  })
  return { rows: data, error, window, asOf: today }
}
