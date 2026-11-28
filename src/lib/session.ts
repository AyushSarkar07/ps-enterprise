import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { supabaseServer } from './supabase/server'

export type Permission =
  | 'property.view' | 'property.submit_change' | 'property.routine_edit' | 'property.op_status'
  | 'rates.base.view' | 'money.view' | 'client.view' | 'client.edit'
  | 'booking.view' | 'booking.create' | 'booking.cancel' | 'booking.flex_mark' | 'po.view' | 'vacancy.export'
  | 'landlord.view' | 'landlord.edit' | 'landlord.bank.view'
  | 'dispute.view' | 'dispute.raise' | 'dispute.resolve'
  | 'approvals.decide' | 'activity.view' | 'import.run' | 'settings.manage'

export interface Session {
  userId: string
  name: string
  roleKey: string
  roleLabel: string
  perms: Set<Permission>
  can: (p: Permission) => boolean
}

/** The signed-in user and their permissions, loaded once per request. */
export const getSession = cache(async (): Promise<Session | null> => {
  const supabase = await supabaseServer()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const [{ data: profile }, { data: perms }] = await Promise.all([
    supabase.from('profiles').select('full_name, role_key, active, roles(label)').eq('user_id', user.id).maybeSingle(),
    supabase.rpc('my_permissions'),
  ])
  if (!profile || !profile.active) return null
  const set = new Set<Permission>(((perms ?? []) as { permission_key: Permission }[]).map((p) => p.permission_key))
  const role = profile.roles as unknown as { label: string } | null
  return { userId: user.id, name: profile.full_name, roleKey: profile.role_key, roleLabel: role?.label ?? profile.role_key, perms: set, can: (p) => set.has(p) }
})

/** For pages: returns the session or sends the user away. The database enforces the same rule. */
export async function requirePerm(p: Permission): Promise<Session> {
  const s = await getSession()
  if (!s) redirect('/login?inactive=1')
  if (!s.can(p)) redirect('/?denied=' + encodeURIComponent(p))
  return s
}
