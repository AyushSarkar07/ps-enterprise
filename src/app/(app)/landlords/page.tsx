import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { Empty, ErrorNote, PageHeader, Tag } from '@/components/ui'
import { saveLandlord } from '@/lib/actions'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Landlords' }

export default async function LandlordsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requirePerm('landlord.view')
  const { q } = await searchParams
  const supabase = await supabaseServer()
  let query = supabase.from('landlords').select('id, code, name, phone, landlord_type, tax_rate, properties(count)').order('name')
  if (q) query = query.ilike('name', `%${q.replace(/[%_]/g, ' ')}%`)
  const [{ data, error }, { count: unlinked }] = await Promise.all([
    query,
    supabase.from('properties').select('id', { count: 'exact', head: true }).is('landlord_id', null),
  ])

  return (
    <>
      <PageHeader title="Landlords" sub={`Owners of the land under each structure. ${unlinked ?? 0} properties have no landlord linked yet.`} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <form className="card mb-3 flex gap-2 p-2.5"><input name="q" defaultValue={q} placeholder="Search name" className="input" /><button className="btn-primary">Search</button></form>
          <ErrorNote error={error} />
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead><tr><th className="th">Landlord</th><th className="th">Phone</th><th className="th">Type</th><th className="th text-right">Boards held</th></tr></thead>
              <tbody>
                {(data ?? []).map((l) => (
                  <tr key={l.id} className="hover:bg-canvas">
                    <td className="td"><Link className="font-medium text-brand" href={`/landlords/${l.id}`}>{l.name}</Link><div className="text-[12px] text-muted">{l.code}</div></td>
                    <td className="td">{l.phone ?? <Tag tone="warn">Missing</Tag>}</td>
                    <td className="td">{l.landlord_type === 'government' ? <Tag tone="info">Government{l.tax_rate != null ? ` · ${l.tax_rate}% tax` : ''}</Tag> : 'Private'}</td>
                    <td className="td text-right">{(l.properties as unknown as { count: number }[])[0]?.count ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data?.length === 0 && <Empty>No landlords found.</Empty>}
          </div>
        </div>
        {session.can('landlord.edit') && (
          <section className="card h-fit p-3">
            <h2 className="h2 mb-2">Add landlord</h2>
            <ActionForm action={saveLandlord} submit="Add landlord">
              <div><label className="label">Name *</label><input name="name" required className="input" /></div>
              <div><label className="label">Phone</label><input name="phone" inputMode="tel" className="input" /></div>
              <div><label className="label">Type</label><select name="landlord_type" className="input"><option value="private">Private</option><option value="government">Government</option></select></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label">Tax name</label><input name="tax_name" className="input" placeholder="e.g. Municipal tax" /></div>
                <div><label className="label">Tax rate %</label><input name="tax_rate" type="number" step="0.01" min="0" max="100" className="input" /></div>
              </div>
              <div><label className="label">Address</label><textarea name="address" rows={2} className="input" /></div>
            </ActionForm>
            <p className="mt-2 text-[12px] text-muted">Bank details are added on the landlord&apos;s page by the owner. Linking a landlord to a property goes through approval.</p>
          </section>
        )}
      </div>
    </>
  )
}
