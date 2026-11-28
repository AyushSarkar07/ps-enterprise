import 'server-only'
import { cache } from 'react'
import { supabaseServer } from './supabase/server'

export interface District { id: number; name: string; code_prefix: string }
export interface HoldingType { key: string; label: string; is_pooled: boolean }
export interface Segment { id: number; name: string; active: boolean }

export const getRefData = cache(async () => {
  const supabase = await supabaseServer()
  const [d, h, s] = await Promise.all([
    supabase.from('districts').select('id, name, code_prefix').order('sort_order'),
    supabase.from('holding_types').select('key, label, is_pooled').eq('active', true).order('sort_order'),
    supabase.from('client_segments').select('id, name, active').order('sort_order'),
  ])
  return { districts: (d.data ?? []) as District[], holdingTypes: (h.data ?? []) as HoldingType[], segments: (s.data ?? []) as Segment[] }
})

/** PostgREST caps responses (1,000 rows on Supabase by default); page through for full-estate views. */
export async function fetchAll<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999)
    if (error) return { data: out, error }
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return { data: out, error: null }
  }
}
