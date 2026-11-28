import { ActionForm } from '@/components/ActionForm'
import { PageHeader, Tag } from '@/components/ui'
import { addUser, saveSegment, updateUser } from '@/lib/actions'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Settings' }

export default async function SettingsPage() {
  const session = await requirePerm('settings.manage')
  const supabase = await supabaseServer()
  const [{ data: users }, { data: roles }, { data: matrix }, { data: perms }, { segments }] = await Promise.all([
    supabase.from('profiles').select('*').order('full_name'),
    supabase.from('roles').select('*').order('sort_order'),
    supabase.from('role_permissions').select('role_key, permission_key'),
    supabase.from('permissions').select('*').order('key'),
    getRefData(),
  ])
  const has = new Set((matrix ?? []).map((m) => `${m.role_key}:${m.permission_key}`))

  return (
    <>
      <PageHeader title="Settings" sub="Who can sign in, what each role can do, and client segments." />

      <section className="card mb-4 overflow-x-auto">
        <h2 className="h2 border-b border-line px-3 py-2">Users</h2>
        <table className="w-full min-w-[760px]">
          <thead><tr><th className="th">Name</th><th className="th">Mobile</th><th className="th">Role</th><th className="th">Active</th><th className="th" /></tr></thead>
          <tbody>
            {(users ?? []).map((u) => (
              <tr key={u.user_id}>
                <td className="td" colSpan={5}>
                  <ActionForm action={updateUser} hidden={{ user_id: u.user_id }} submit="Save" tone="plain" className="grid grid-cols-[1.3fr_1fr_1fr_70px_auto] items-center gap-2">
                    <input name="full_name" defaultValue={u.full_name} required className="input" />
                    <input name="phone" defaultValue={u.phone} required className="input" />
                    <select name="role_key" defaultValue={u.role_key} className="input">{(roles ?? []).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
                    <label className="flex items-center gap-1 text-[13px]"><input type="checkbox" name="active" defaultChecked={u.active} disabled={u.user_id === session.userId} />{u.user_id === session.userId && <input type="hidden" name="active" value="on" />}</label>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="border-t border-line p-3">
          <h3 className="mb-2 text-[13px] font-semibold">Add a staff member</h3>
          <ActionForm action={addUser} submit="Add user" resetOnSuccess success="Added. They can now sign in with this number." className="flex flex-wrap items-end gap-2">
            <div><label className="label">Name</label><input name="full_name" required className="input" /></div>
            <div><label className="label">Mobile (10 digits)</label><input name="phone" required inputMode="tel" className="input" /></div>
            <div><label className="label">Role</label><select name="role_key" className="input">{(roles ?? []).filter((r) => r.key !== 'super_admin').map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}<option value="super_admin">Super Admin</option></select></div>
          </ActionForm>
          <p className="mt-2 text-[12px] text-muted">Deactivating a user removes all access immediately. Their history stays in the activity log.</p>
        </div>
      </section>

      <section className="card mb-4 overflow-x-auto">
        <h2 className="h2 border-b border-line px-3 py-2">Role permissions <span className="text-[12px] font-normal text-muted">(enforced in the database)</span></h2>
        <table className="w-full min-w-[720px]">
          <thead><tr><th className="th">Permission</th>{(roles ?? []).map((r) => <th key={r.key} className="th text-center">{r.label}</th>)}</tr></thead>
          <tbody>
            {(perms ?? []).map((p) => (
              <tr key={p.key}>
                <td className="td">{p.label}{p.is_money && <Tag tone="info">money</Tag>}</td>
                {(roles ?? []).map((r) => <td key={r.key} className="td text-center">{has.has(`${r.key}:${p.key}`) ? '✓' : ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card p-3">
        <h2 className="h2 mb-2">Client segments</h2>
        <div className="flex flex-wrap gap-2">
          {segments.map((s) => (
            <ActionForm key={s.id} action={saveSegment} hidden={{ id: String(s.id) }} submit="Save" tone="plain" className="flex items-center gap-1 rounded border border-line p-1.5">
              <input name="name" defaultValue={s.name} className="input w-40" />
              <select name="active" defaultValue={s.active ? 'on' : 'off'} className="input w-24"><option value="on">Active</option><option value="off">Hidden</option></select>
            </ActionForm>
          ))}
        </div>
        <ActionForm action={saveSegment} submit="Add segment" resetOnSuccess className="mt-3 flex gap-2">
          <input name="name" required placeholder="New segment" className="input w-56" />
        </ActionForm>
      </section>
    </>
  )
}
