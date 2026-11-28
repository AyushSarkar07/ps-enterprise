'use client'
import { useActionState, useState } from 'react'
import { submitPropertyChange } from '@/lib/actions'
import type { ActionState } from '@/lib/rpc'

interface Option { value: string; label: string }
export interface PropertyValues {
  district_id?: number | null; city?: string | null; place?: string | null; latitude?: number | null; longitude?: number | null
  holding_type?: string | null; width_ft?: number | null; height_ft?: number | null; size_note?: string | null
  side_type?: string | null; faces_count?: number | null; quantity?: number | null; lighting?: string | null
  landlord_id?: string | null; lease_start?: string | null; lease_end?: string | null; base_rate?: number | null
}

/**
 * Add or edit the approval-controlled fields of a property. Nothing here changes the live record:
 * it creates a change request (applied at once only when the owner submits it).
 */
export function PropertyForm({ propertyId, initial, districts, types, landlords, isOwner }: {
  propertyId?: string; initial: PropertyValues; districts: Option[]; types: Option[]; landlords: Option[]; isOwner: boolean
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(submitPropertyChange, null)
  const [w, setW] = useState(initial.width_ft ?? '')
  const [h, setH] = useState(initial.height_ft ?? '')
  const [side, setSide] = useState(initial.side_type ?? 'one')
  const area = Number(w) > 0 && Number(h) > 0 ? Math.round(Number(w) * Number(h) * 100) / 100 : null
  const v = (k: keyof PropertyValues) => (initial[k] ?? '') as string | number

  return (
    <form action={action} className="space-y-4">
      {propertyId && <input type="hidden" name="property_id" value={propertyId} />}
      <fieldset className="card grid gap-3 p-3 sm:grid-cols-2">
        <legend className="h2 px-1">Identity and location</legend>
        <div><label className="label">District *</label>
          <select name="district_id" defaultValue={v('district_id')} className="input" required>
            <option value="">Choose…</option>{districts.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select></div>
        <div><label className="label">City / town</label><input name="city" defaultValue={v('city')} className="input" /></div>
        <div className="sm:col-span-2"><label className="label">Place / locality *</label><input name="place" defaultValue={v('place')} className="input" required /></div>
        <div><label className="label">Latitude</label><input name="latitude" type="number" step="0.000001" min="-90" max="90" defaultValue={v('latitude')} className="input" placeholder="26.727100" /></div>
        <div><label className="label">Longitude</label><input name="longitude" type="number" step="0.000001" min="-180" max="180" defaultValue={v('longitude')} className="input" placeholder="88.395300" /></div>
        <p className="text-[12px] text-muted sm:col-span-2">Take coordinates on site (Google Maps → long-press the board → copy). Leave blank rather than guess; the property will show under “Location pending”.</p>
      </fieldset>

      <fieldset className="card grid gap-3 p-3 sm:grid-cols-3">
        <legend className="h2 px-1">Structure</legend>
        <div><label className="label">Holding type *</label>
          <select name="holding_type" defaultValue={v('holding_type')} className="input" required>
            <option value="">Choose…</option>{types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select></div>
        <div><label className="label">Width (ft)</label><input name="width_ft" type="number" step="0.01" min="0.01" value={w} onChange={(e) => setW(e.target.value)} className="input" /></div>
        <div><label className="label">Height (ft)</label><input name="height_ft" type="number" step="0.01" min="0.01" value={h} onChange={(e) => setH(e.target.value)} className="input" /></div>
        <div><label className="label">Area</label><div className="input bg-canvas">{area ? `${area.toLocaleString('en-IN')} sq ft` : '—'}</div></div>
        <div className="sm:col-span-2"><label className="label">Composite size (if not a single rectangle)</label><input name="size_note" defaultValue={v('size_note')} className="input" placeholder="11x5+6x5+11x5+6x5" /></div>
        <div><label className="label">Side *</label>
          <select name="side_type" value={side} onChange={(e) => setSide(e.target.value)} className="input">
            <option value="one">One side</option><option value="both">Both sides</option>
          </select></div>
        <div><label className="label">Faces</label><input name="faces_count" type="number" min={side === 'both' ? 2 : 1} max="8" defaultValue={v('faces_count') || (side === 'both' ? 2 : 1)} className="input" /></div>
        <div><label className="label">Quantity (poles / units)</label><input name="quantity" type="number" min="1" defaultValue={v('quantity') || 1} className="input" /></div>
        <div><label className="label">Lighting</label>
          <select name="lighting" defaultValue={v('lighting') || 'nonlit'} className="input">
            <option value="nonlit">Non-lit</option><option value="frontlit">Front-lit</option><option value="backlit">Back-lit</option><option value="led">LED</option>
          </select></div>
      </fieldset>

      <fieldset className="card grid gap-3 p-3 sm:grid-cols-3">
        <legend className="h2 px-1">Landlord, lease and base rate</legend>
        <div><label className="label">Landlord</label>
          <select name="landlord_id" defaultValue={v('landlord_id')} className="input">
            <option value="">Not linked</option>{landlords.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select></div>
        <div><label className="label">Lease start</label><input name="lease_start" type="date" defaultValue={v('lease_start')} className="input" /></div>
        <div><label className="label">Lease end</label><input name="lease_end" type="date" defaultValue={v('lease_end')} className="input" /></div>
        <div><label className="label">Base rate (₹ / month)</label><input name="base_rate" type="number" min="0" step="1" defaultValue={v('base_rate')} className="input" /></div>
      </fieldset>

      <div className="card space-y-2 p-3">
        <label className="label" htmlFor="note">Note for the owner</label>
        <input id="note" name="note" className="input" placeholder="Why this change (e.g. resurveyed on site)" />
        <div className="flex items-center gap-3">
          <button className="btn-primary" disabled={pending}>{pending ? 'Submitting…' : isOwner ? 'Save' : 'Submit for approval'}</button>
          {state && !state.ok && <span className="text-[13px] text-st-disputed">{state.message}</span>}
        </div>
        {!isOwner && <p className="text-[12px] text-muted">The current values stay live until the owner approves.</p>}
      </div>
    </form>
  )
}
