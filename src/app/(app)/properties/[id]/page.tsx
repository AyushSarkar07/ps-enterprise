import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ActionForm } from '@/components/ActionForm'
import { PhotoUpload } from '@/components/PhotoUpload'
import { AdminOnly, Empty, PageHeader, StatusBadge, Tag } from '@/components/ui'
import { raiseDispute, setOpStatus, setPropertyFinancials, updatePropertyRoutine } from '@/lib/actions'
import { DISPUTE_REASON, fmtDate, fmtDateTime, fmtINR, fmtSize, LIFECYCLE_LABEL, LIGHTING_LABEL } from '@/lib/format'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data } = await (await supabaseServer()).from('properties').select('code, place').eq('id', id).maybeSingle()
  return { title: data ? `${data.code} · ${data.place}` : 'Property' }
}

export default async function PropertyDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ submitted?: string }> }) {
  const session = await requirePerm('property.view')
  const { id } = await params
  const { submitted } = await searchParams
  const supabase = await supabaseServer()
  const today = new Date().toISOString().slice(0, 10)

  const [{ data: o }, { data: p }, faces, bookings, photos, history, pending, rate, fin] = await Promise.all([
    supabase.from('property_overview').select('*').eq('id', id).maybeSingle(),
    supabase.from('properties').select('*, landlords(id, code, name, phone, landlord_type)').eq('id', id).maybeSingle(),
    supabase.rpc('face_state', { p_as_of: today }).eq('property_id', id),
    supabase.from('booking_overview').select('*').eq('property_id', id).neq('status', 'cancelled').order('start_date', { ascending: false, nullsFirst: true }).limit(30),
    supabase.from('property_photos').select('id, storage_path, caption, taken_on, uploaded_at').eq('property_id', id).order('uploaded_at', { ascending: false }),
    supabase.from('activity_log').select('id, occurred_at, actor_name, action, summary, outcome').eq('property_id', id).order('occurred_at', { ascending: false }).limit(40),
    supabase.from('property_change_requests').select('id, kind, proposed, base_snapshot, submitted_at, status').eq('property_id', id).eq('status', 'pending'),
    session.can('rates.base.view') ? supabase.from('property_rates').select('base_rate, rate_unit').eq('property_id', id).maybeSingle() : Promise.resolve({ data: null }),
    session.can('money.view') ? supabase.from('property_financials').select('rent_paid_out, rent_cycle').eq('property_id', id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  if (!o || !p) notFound()

  const money = session.can('money.view')
  const fins = money && bookings.data?.length
    ? (await supabase.from('booking_financials').select('booking_id, monthly_rate').in('booking_id', bookings.data.map((b) => b.id))).data ?? []
    : []
  const rateOf = new Map(fins.map((f) => [f.booking_id, f.monthly_rate]))
  const photoUrls = photos.data?.length
    ? (await supabase.storage.from('property-photos').createSignedUrls(photos.data.map((ph) => ph.storage_path), 3600)).data ?? []
    : []
  const landlord = p.landlords as { id: string; code: string; name: string; phone: string | null; landlord_type: string } | null

  return (
    <>
      <PageHeader title={`${o.code} · ${o.place}`}
        sub={<span className="flex flex-wrap items-center gap-1.5">{o.district} · {o.holding_type_label} · <StatusBadge status={o.status} />
          {o.flex_pending && <Tag tone="warn">Booking ended, flex not removed</Tag>}
          {o.needs_reconciliation && <Tag tone="danger">Imported data needs reconciliation</Tag>}</span>}
        actions={<>
          {session.can('booking.create') && !['disputed', 'construction'].includes(o.status) && <Link className="btn-primary" href={`/bookings/new?property=${id}`}>New booking</Link>}
          {session.can('property.submit_change') && <Link className="btn" href={`/properties/${id}/edit`}>Edit core details</Link>}
        </>} />

      {submitted && <div className="card mb-3 border-green-200 bg-green-50 px-3 py-2 text-[13px]">{submitted === 'pending' ? 'Submitted to the owner for approval. The current values stay live until it is approved.' : 'Saved and applied.'}</div>}
      {(pending.data ?? []).length > 0 && (
        <div className="card mb-3 border-blue-200 bg-blue-50 px-3 py-2 text-[13px]">
          A change to {Object.keys(pending.data![0].proposed).join(', ')} is waiting for owner approval (submitted {fmtDateTime(pending.data![0].submitted_at)}).
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <section className="card p-3">
            <h2 className="h2 mb-2">Photos</h2>
            {photoUrls.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {photoUrls.map((u, i) => u.signedUrl && (
                  <figure key={u.path} className="overflow-hidden rounded border border-line">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={u.signedUrl} alt={photos.data![i].caption ?? o.code} className="aspect-[4/3] w-full object-cover" />
                    <figcaption className="px-2 py-1 text-[11px] text-muted">{i === 0 && <b className="text-brand">Latest · </b>}{fmtDate(photos.data![i].taken_on)}</figcaption>
                  </figure>
                ))}
              </div>
            ) : <p className="text-[13px] text-muted">No photos yet.</p>}
            {session.can('property.routine_edit') && <PhotoUpload propertyId={id} />}
          </section>

          <section className="card">
            <h2 className="h2 border-b border-line px-3 py-2">Faces and current occupancy</h2>
            <table className="w-full">
              <thead><tr><th className="th">Face</th><th className="th">Capacity</th><th className="th">In use</th><th className="th">Free now</th><th className="th">Free from</th></tr></thead>
              <tbody>
                {(faces.data ?? []).map((f: any) => (
                  <tr key={f.face_id}>
                    <td className="td font-medium">{f.label === 'POOL' ? 'Pool' : `Face ${f.label}`}</td>
                    <td className="td">{f.capacity_units === 1 ? 'Whole face' : `${f.capacity_units} units`}</td>
                    <td className="td">{f.used_units}{f.flex_pending_units > 0 && <Tag tone="warn">flex up ×{f.flex_pending_units}</Tag>}</td>
                    <td className="td">{f.free_units}</td>
                    <td className="td">{f.free_units > 0 ? 'Now' : f.free_from ? fmtDate(f.free_from) : f.dates_pending ? <Tag tone="warn">Dates pending</Tag> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card overflow-x-auto">
            <h2 className="h2 border-b border-line px-3 py-2">Bookings</h2>
            {bookings.data?.length ? (
              <table className="w-full min-w-[560px]">
                <thead><tr><th className="th">Booking</th><th className="th">Client</th><th className="th">Face</th><th className="th">Period</th><th className="th">State</th>{money && <th className="th">Monthly<AdminOnly /></th>}</tr></thead>
                <tbody>
                  {bookings.data.map((b) => (
                    <tr key={b.id}>
                      <td className="td">{b.booking_no}</td>
                      <td className="td"><Link className="text-brand" href={`/clients/${b.client_id}`}>{b.client_name}</Link></td>
                      <td className="td">{b.face_label}{b.capacity_units > 1 && ` · ${b.units} units`}</td>
                      <td className="td whitespace-nowrap">{b.dates_pending ? <Tag tone="warn">Dates pending</Tag> : `${fmtDate(b.start_date)} – ${fmtDate(b.end_date)}`}</td>
                      <td className="td">{LIFECYCLE_LABEL[b.lifecycle]}</td>
                      {money && <td className="td">{fmtINR(rateOf.get(b.id))}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty>No bookings on this property.</Empty>}
          </section>

          <section className="card">
            <h2 className="h2 border-b border-line px-3 py-2">History</h2>
            <ul className="divide-y divide-line">
              {(history.data ?? []).map((h) => (
                <li key={h.id} className="px-3 py-2 text-[13px]">
                  <div className="flex justify-between gap-3"><span className="font-medium">{h.action.replace(/[._]/g, ' ')}</span><span className="text-muted whitespace-nowrap">{fmtDateTime(h.occurred_at)}</span></div>
                  <div className="text-muted">{h.actor_name}{h.summary ? ` · ${h.summary}` : ''}{h.outcome ? ` · ${h.outcome}` : ''}</div>
                </li>
              ))}
            </ul>
            {!history.data?.length && <Empty>No history yet.</Empty>}
          </section>
        </div>

        <div className="space-y-4">
          <section className="card p-3">
            <h2 className="h2 mb-2">Specification</h2>
            <dl className="kv">
              <dt>Holding type</dt><dd>{o.holding_type_label}</dd>
              <dt>Size</dt><dd>{fmtSize(o.width_ft, o.height_ft, o.size_note)}{o.area_sqft ? ` · ${Number(o.area_sqft).toLocaleString('en-IN')} sq ft` : ''}</dd>
              <dt>Side</dt><dd>{o.side_type === 'both' ? `Both sides · ${o.faces_total} ${o.faces_total === 1 ? "face" : "faces"}` : 'One side'}</dd>
              <dt>Quantity</dt><dd>{o.quantity}</dd>
              <dt>Lighting</dt><dd>{LIGHTING_LABEL[o.lighting]}</dd>
              <dt>Operational</dt><dd className="capitalize">{o.op_status}</dd>
            </dl>
          </section>

          <section className="card p-3">
            <h2 className="h2 mb-2">Location</h2>
            <dl className="kv">
              <dt>District</dt><dd>{o.district}</dd>
              <dt>City / town</dt><dd>{o.city ?? '—'}</dd>
              <dt>Place</dt><dd>{o.place}</dd>
              <dt>Description</dt><dd>{p.location_desc ?? '—'}</dd>
              <dt>Landmark</dt><dd>{o.landmark ?? '—'}</dd>
              <dt>GPS</dt><dd>{o.latitude != null ? <a className="text-brand" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${o.latitude},${o.longitude}`}>{o.latitude}, {o.longitude}</a> : <Tag tone="warn">Location pending</Tag>}</dd>
            </dl>
          </section>

          {session.can('rates.base.view') && (
            <section className="card p-3">
              <h2 className="h2 mb-2">Commercial</h2>
              <dl className="kv">
                <dt>Base rate</dt><dd>{rate.data?.base_rate != null ? `${fmtINR(rate.data.base_rate)} / ${rate.data.rate_unit}` : <Tag tone="warn">Not set</Tag>}</dd>
                {money && <><dt>Rent paid out<AdminOnly /></dt><dd>{fmtINR(fin.data?.rent_paid_out)}{fin.data?.rent_cycle ? ` · ${fin.data.rent_cycle.replace('_', ' ')}` : ''}</dd></>}
              </dl>
              {money && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[13px] text-brand">Update rent paid out</summary>
                  <ActionForm action={setPropertyFinancials} hidden={{ property_id: id }} submit="Save rent" className="mt-2 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div><label className="label">Rent (₹)</label><input name="rent_paid_out" type="number" min="0" step="1" defaultValue={fin.data?.rent_paid_out ?? ''} className="input" /></div>
                      <div><label className="label">Cycle</label>
                        <select name="rent_cycle" defaultValue={fin.data?.rent_cycle ?? ''} className="input">
                          <option value="">Not known</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="half_yearly">Half-yearly</option><option value="yearly">Yearly</option>
                        </select></div>
                    </div>
                  </ActionForm>
                </details>
              )}
            </section>
          )}

          <section className="card p-3">
            <h2 className="h2 mb-2">Landlord and lease</h2>
            <dl className="kv">
              <dt>Landlord</dt><dd>{landlord ? <Link className="text-brand" href={`/landlords/${landlord.id}`}>{landlord.name}</Link> : <Tag tone="warn">Not linked</Tag>}</dd>
              <dt>Type</dt><dd className="capitalize">{landlord?.landlord_type ?? '—'}</dd>
              <dt>Lease</dt><dd>{p.lease_start || p.lease_end ? `${fmtDate(p.lease_start)} – ${fmtDate(p.lease_end)}` : <Tag tone="warn">Not recorded</Tag>}</dd>
            </dl>
          </section>

          {session.can('property.routine_edit') && (
            <section className="card p-3">
              <h2 className="h2 mb-2">Routine details <span className="text-[12px] font-normal text-muted">(no approval needed)</span></h2>
              <ActionForm action={updatePropertyRoutine} hidden={{ property_id: id }} submit="Save">
                <div><label className="label">Location description</label><input name="location_desc" defaultValue={p.location_desc ?? ''} className="input" /></div>
                <div><label className="label">Landmark</label><input name="landmark" defaultValue={p.landmark ?? ''} className="input" /></div>
                <div><label className="label">Remarks</label><textarea name="remarks" defaultValue={p.remarks ?? ''} rows={2} className="input" /></div>
              </ActionForm>
            </section>
          )}

          {session.can('property.op_status') && (
            <section className="card p-3">
              <h2 className="h2 mb-2">Operational status</h2>
              <ActionForm action={setOpStatus} hidden={{ property_id: id }} submit="Update status" confirm="Change the operational status of this property?">
                <select name="op_status" defaultValue={p.op_status} className="input">
                  <option value="normal">Normal</option><option value="maintenance">Maintenance</option><option value="construction">Construction</option>
                </select>
                <input name="note" placeholder="Reason (optional)" className="input" />
              </ActionForm>
              <p className="mt-1 text-[12px] text-muted">Maintenance does not end bookings. Construction blocks new bookings.</p>
            </section>
          )}

          {session.can('dispute.raise') && !o.open_dispute_id && (
            <section className="card p-3">
              <details>
                <summary className="h2 cursor-pointer">Flag as disputed</summary>
                <ActionForm action={raiseDispute} hidden={{ property_id: id }} submit="Flag dispute" tone="danger" confirm="Flag this property as disputed? It will be taken out of sale." className="mt-2 space-y-2">
                  <select name="reason_code" className="input" required>
                    {Object.entries(DISPUTE_REASON).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <input name="reason_text" placeholder="What happened" className="input" required />
                  <div><label className="label">Date reported</label><input name="reported_on" type="date" defaultValue={today} className="input" /></div>
                </ActionForm>
              </details>
            </section>
          )}
          {o.open_dispute_id && <Link href="/disputes" className="card block border-red-200 bg-red-50 p-3 text-[13px] text-st-disputed">This property has an open dispute and is out of sale. Open the register →</Link>}
        </div>
      </div>
    </>
  )
}
