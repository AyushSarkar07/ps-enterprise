import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ActionForm } from '@/components/ActionForm'
import { AdminOnly, Empty, PageHeader, StatusBadge, Tag } from '@/components/ui'
import { saveLandlord, setLandlordBank } from '@/lib/actions'
import { fmtDate, fmtINR } from '@/lib/format'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data } = await (await supabaseServer()).from('landlords').select('name').eq('id', id).maybeSingle()
  return { title: data ? data.name : 'Landlord' }
}

export default async function LandlordDetail({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePerm('landlord.view')
  const { id } = await params
  const supabase = await supabaseServer()
  const money = session.can('money.view')
  const [{ data: l }, { data: boards }, bank] = await Promise.all([
    supabase.from('landlords').select('*').eq('id', id).maybeSingle(),
    supabase.from('property_overview').select('id, code, place, district, holding_type_label, status, lease_start, lease_end').eq('landlord_id', id).order('code'),
    session.can('landlord.bank.view') ? supabase.from('landlord_bank_accounts').select('*').eq('landlord_id', id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  if (!l) notFound()
  const rent = money && boards?.length ? new Map(((await supabase.from('property_financials').select('property_id, rent_paid_out, rent_cycle').in('property_id', boards.map((b) => b.id))).data ?? []).map((r) => [r.property_id, r])) : new Map()
  const b = bank.data as any

  return (
    <>
      <PageHeader title={l.name} sub={<>{l.code} · {l.landlord_type === 'government' ? 'Government' : 'Private'}{l.tax_rate != null ? ` · ${l.tax_name ?? 'tax'} ${l.tax_rate}%` : ''}</>} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="card overflow-x-auto">
          <h2 className="h2 border-b border-line px-3 py-2">Boards held ({boards?.length ?? 0})</h2>
          {boards?.length ? (
            <table className="w-full min-w-[560px]">
              <thead><tr><th className="th">Property</th><th className="th">Type</th><th className="th">Lease</th><th className="th">Status</th>{money && <th className="th">Rent paid out<AdminOnly /></th>}</tr></thead>
              <tbody>
                {boards.map((p) => {
                  const r = rent.get(p.id)
                  return (
                    <tr key={p.id}>
                      <td className="td"><Link className="text-brand" href={`/properties/${p.id}`}>{p.code}</Link><div className="text-[12px] text-muted">{p.place}</div></td>
                      <td className="td">{p.holding_type_label}</td>
                      <td className="td whitespace-nowrap">{p.lease_start ? `${fmtDate(p.lease_start)} – ${fmtDate(p.lease_end)}` : <Tag tone="warn">Not recorded</Tag>}</td>
                      <td className="td"><StatusBadge status={p.status} /></td>
                      {money && <td className="td">{fmtINR(r?.rent_paid_out)}{r?.rent_cycle ? ` · ${r.rent_cycle}` : ''}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : <Empty>No properties linked to this landlord.</Empty>}
        </section>

        <div className="space-y-4">
          {session.can('landlord.bank.view') && (
            <section className="card p-3">
              <h2 className="h2 mb-2">Bank details<AdminOnly /></h2>
              <ActionForm action={setLandlordBank} hidden={{ landlord_id: id }} submit="Save bank details" confirm="Save these bank details? Payments will use them.">
                <div><label className="label">Account holder</label><input name="account_name" defaultValue={b?.account_name ?? ''} className="input" autoComplete="off" /></div>
                <div><label className="label">Account number</label><input name="account_number" defaultValue={b?.account_number ?? ''} className="input" autoComplete="off" inputMode="numeric" /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label">IFSC</label><input name="ifsc" defaultValue={b?.ifsc ?? ''} pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" title="11-character IFSC" className="input uppercase" autoComplete="off" /></div>
                  <div><label className="label">UPI</label><input name="upi" defaultValue={b?.upi ?? ''} className="input" autoComplete="off" /></div>
                </div>
              </ActionForm>
            </section>
          )}
          {session.can('landlord.edit') && (
            <section className="card p-3">
              <h2 className="h2 mb-2">Details</h2>
              <ActionForm action={saveLandlord} hidden={{ landlord_id: id }} submit="Save">
                <div><label className="label">Name *</label><input name="name" required defaultValue={l.name} className="input" /></div>
                <div><label className="label">Phone</label><input name="phone" defaultValue={l.phone ?? ''} className="input" /></div>
                <div><label className="label">Type</label><select name="landlord_type" defaultValue={l.landlord_type} className="input"><option value="private">Private</option><option value="government">Government</option></select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label">Tax name</label><input name="tax_name" defaultValue={l.tax_name ?? ''} className="input" /></div>
                  <div><label className="label">Tax rate %</label><input name="tax_rate" type="number" step="0.01" min="0" max="100" defaultValue={l.tax_rate ?? ''} className="input" /></div>
                </div>
                <div><label className="label">Address</label><textarea name="address" rows={2} defaultValue={l.address ?? ''} className="input" /></div>
                <div><label className="label">Notes</label><textarea name="notes" rows={2} defaultValue={l.notes ?? ''} className="input" /></div>
              </ActionForm>
            </section>
          )}
          {!session.can('landlord.edit') && (
            <section className="card p-3"><dl className="kv"><dt>Phone</dt><dd>{l.phone ?? '—'}</dd><dt>Address</dt><dd>{l.address ?? '—'}</dd></dl></section>
          )}
        </div>
      </div>
    </>
  )
}
