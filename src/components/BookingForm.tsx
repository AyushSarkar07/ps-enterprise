'use client'
import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { addBookingAttachment, checkBooking, createBooking } from '@/lib/actions'
import { fmtDate, fmtINR } from '@/lib/format'
import { supabaseBrowser } from '@/lib/supabase/browser'

interface Face { id: string; label: string; capacity: number; free: number; freeFrom: string | null }
type Check = Awaited<ReturnType<typeof checkBooking>>

const PO_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

export function BookingForm({ property, faces, clients, defaultClient, canSeeMoney }: {
  property: { id: string; code: string; status: string; needsReconciliation: boolean; baseRate: number | null }
  faces: Face[]; clients: { id: string; name: string }[]; defaultClient?: string; canSeeMoney: boolean
}) {
  const [faceId, setFaceId] = useState(faces[0]?.id ?? '')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [units, setUnits] = useState(1)
  const [check, setCheck] = useState<Check | null>(null)
  const [checking, startCheck] = useTransition()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ id: string; no: string; poWarning?: string } | null>(null)
  const face = faces.find((f) => f.id === faceId)
  const pooled = (face?.capacity ?? 1) > 1

  // Live clash check whenever the face, dates or units change.
  useEffect(() => {
    setCheck(null)
    if (!faceId || !start || !end || start > end) return
    const t = setTimeout(() => startCheck(async () => setCheck(await checkBooking(faceId, start, end, units))), 250)
    return () => clearTimeout(t)
  }, [faceId, start, end, units])

  async function submit(form: FormData) {
    setError(null)
    setSaving(true)
    const res = await createBooking(null, form)
    if (!res?.ok) {
      setSaving(false)
      if (res?.data?.reason) setCheck(res.data)
      return setError(res?.message ?? 'Could not create the booking.')
    }
    const bookingId = res.data.booking_id as string
    let poWarning: string | undefined
    const file = form.get('po_file')
    if (file instanceof File && file.size > 0) {
      if (!PO_TYPES.includes(file.type) || file.size > 10 * 1024 * 1024) poWarning = 'Booking saved, but the PO file was not attached (PDF or image under 10 MB only).'
      else {
        const safe = file.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80)
        const path = `${bookingId}/${Date.now()}-${safe}`
        const up = await supabaseBrowser().storage.from('purchase-orders').upload(path, file, { contentType: file.type })
        const rec = up.error ? null : await addBookingAttachment(bookingId, path, file.name, file.type, file.size)
        if (up.error || !rec?.ok) poWarning = 'Booking saved, but the PO upload failed: ' + (up.error?.message ?? rec?.message)
      }
    }
    setSaving(false)
    setDone({ id: bookingId, no: res.data.booking_no, poWarning })
  }

  if (done) {
    return (
      <div className="card max-w-xl space-y-2 p-4">
        <p className="text-[15px] font-semibold text-ok">Booking {done.no} created.</p>
        {done.poWarning && <p className="text-[13px] text-st-flex">{done.poWarning}</p>}
        <div className="flex gap-2">
          <Link className="btn" href={`/properties/${property.id}`}>Open {property.code}</Link>
          <Link className="btn" href="/bookings">All bookings</Link>
          <Link className="btn-primary" href="/bookings/new">Another booking</Link>
        </div>
      </div>
    )
  }

  const blocked = property.status === 'disputed' || property.status === 'construction' || property.needsReconciliation
  return (
    <form action={submit} className="grid max-w-4xl gap-4 lg:grid-cols-[1fr_320px]">
      <input type="hidden" name="property_id" value={property.id} />
      <div className="card space-y-3 p-3">
        {blocked && <p className="rounded bg-red-50 px-2.5 py-2 text-[13px] text-st-disputed">This property cannot be booked right now ({property.needsReconciliation ? 'imported data needs reconciliation' : property.status}).</p>}
        <div><label className="label">Client *</label>
          <select name="client_id" required defaultValue={defaultClient ?? ''} className="input">
            <option value="" disabled>Choose a client…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <Link href="/clients/new" className="text-[12px] text-brand">New client</Link></div>

        <div><span className="label">Face *</span>
          <div className="flex flex-wrap gap-2">
            {faces.map((f) => (
              <label key={f.id} className={`cursor-pointer rounded-md border px-3 py-1.5 text-[13px] ${faceId === f.id ? 'border-brand bg-brand-soft' : 'border-line'}`}>
                <input type="radio" name="face_id" value={f.id} checked={faceId === f.id} onChange={() => setFaceId(f.id)} className="sr-only" />
                {f.label === 'POOL' ? `Pool · ${f.free}/${f.capacity} free now` : `Face ${f.label} · ${f.free ? 'free now' : f.freeFrom ? 'free ' + fmtDate(f.freeFrom) : 'occupied'}`}
              </label>
            ))}
          </div></div>

        {pooled && (
          <div><label className="label">Units (poles / kiosks) *</label>
            <input name="units" type="number" min={1} max={face?.capacity} value={units} onChange={(e) => setUnits(Math.max(1, Number(e.target.value) || 1))} className="input max-w-[160px]" /></div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Start date *</label><input name="start_date" type="date" required value={start} onChange={(e) => setStart(e.target.value)} className="input" /></div>
          <div><label className="label">End date *</label><input name="end_date" type="date" required min={start || undefined} value={end} onChange={(e) => setEnd(e.target.value)} className="input" /></div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Monthly amount (₹)</label><input name="monthly_rate" type="number" min="0" step="1" className="input" />
            {!canSeeMoney && <p className="mt-0.5 text-[11px] text-muted">Recorded for the owner; not shown back to sales.</p>}</div>
          <div><label className="label">Total for the period (₹)</label><input name="total_amount" type="number" min="0" step="1" className="input" /></div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">PO number</label><input name="po_number" className="input" /></div>
          <div><label className="label">PO file (PDF or photo)</label><input name="po_file" type="file" accept={PO_TYPES.join(',')} className="input py-1" /></div>
        </div>
        <div><label className="label">Booked via agency</label><input name="agency_name" className="input" placeholder="Leave blank if direct" /></div>
        <div><label className="label">Notes</label><textarea name="notes" rows={2} className="input" /></div>

        <div className="flex items-center gap-3">
          <button className="btn-primary" disabled={saving || blocked || (check != null && !check.ok)}>{saving ? 'Saving…' : 'Create booking'}</button>
          {error && <span className="text-[13px] text-st-disputed">{error}</span>}
        </div>
      </div>

      <aside className="card h-fit space-y-2 p-3 text-[13px]">
        <h2 className="h2">Availability check</h2>
        {property.baseRate != null && <p className="text-muted">Base rate {fmtINR(property.baseRate)} / month</p>}
        {!start || !end ? <p className="text-muted">Pick dates to check this face.</p>
          : checking ? <p className="text-muted">Checking…</p>
          : check?.ok ? (
            <div className="space-y-1">
              <p className="font-medium text-ok">Free for these dates.</p>
              {check.maintenance && <p className="text-st-maintenance">Note: the property is marked under maintenance.</p>}
              {check.flex_pending && <p className="text-st-flex">The previous client's flex is still up ({check.flex_pending.map((f: any) => f.client).join(', ')}). Make sure it is removed before mounting.</p>}
            </div>
          ) : check ? (
            <div className="space-y-2">
              <p className="font-medium text-st-disputed">{check.message}</p>
              {(check.conflicts ?? []).map((c: any) => (
                <div key={c.booking_no} className="rounded border border-line px-2 py-1">
                  <b>{c.client}</b> · {c.booking_no}<br />
                  {c.dates_pending ? 'Dates not yet recorded (blocks the face until filled in)' : `${fmtDate(c.start_date)} – ${fmtDate(c.end_date)}`}{c.units > 1 ? ` · ${c.units} units` : ''}
                </div>
              ))}
              {check.earliest_start ? (
                <button type="button" className="btn" onClick={() => {
                  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000
                  const s = check.earliest_start!
                  const e = new Date(Date.parse(s) + days * 86_400_000).toISOString().slice(0, 10)
                  setStart(s); setEnd(e)
                }}>Use earliest free start: {fmtDate(check.earliest_start)}</button>
              ) : check.reason === 'overlap' && <p className="text-muted">No free start can be suggested until the open-ended booking above gets dates.</p>}
            </div>
          ) : null}
      </aside>
    </form>
  )
}
