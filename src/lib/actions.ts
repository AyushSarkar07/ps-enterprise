'use server'
// Server actions: thin wrappers over the database write API. Permission checks and logging
// happen inside the SQL functions; nothing here is trusted to enforce a rule on its own.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { dbMessage, type ActionState } from './rpc'
import { getSession } from './session'
import { supabaseAdmin } from './supabase/admin'
import { supabaseServer } from './supabase/server'

const s = (f: FormData, k: string) => {
  const v = f.get(k)
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}
const n = (f: FormData, k: string) => {
  const v = s(f, k)
  return v == null ? null : Number(v)
}

async function call(fn: string, args: Record<string, unknown>, paths: string[]): Promise<ActionState> {
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc(fn, args)
  if (error) return { ok: false, message: dbMessage(error) }
  for (const p of paths) revalidatePath(p)
  return { ok: true, data }
}

// ----- properties -------------------------------------------------------------------------------
const CORE_NUMERIC = new Set(['district_id', 'latitude', 'longitude', 'width_ft', 'height_ft', 'faces_count', 'quantity', 'base_rate'])
const CORE_FIELDS = ['district_id', 'city', 'place', 'latitude', 'longitude', 'holding_type', 'width_ft', 'height_ft', 'size_note',
  'side_type', 'faces_count', 'quantity', 'lighting', 'landlord_id', 'lease_start', 'lease_end', 'base_rate']

export async function submitPropertyChange(_: ActionState, form: FormData): Promise<ActionState> {
  const propertyId = s(form, 'property_id')
  const changes: Record<string, unknown> = {}
  for (const k of CORE_FIELDS) {
    if (!form.has(k)) continue
    const raw = s(form, k)
    changes[k] = raw == null ? null : CORE_NUMERIC.has(k) ? Number(raw) : raw
  }
  if (!propertyId) for (const k of Object.keys(changes)) if (changes[k] == null) delete changes[k]
  const res = await call('submit_property_change', { p_property: propertyId, p_changes: changes, p_note: s(form, 'note') }, ['/properties', '/approvals', '/'])
  if (!res?.ok) return res
  const out = res.data as { status: string; property_id: string | null }
  if (out.property_id) redirect(`/properties/${out.property_id}?submitted=${out.status}`)
  redirect(`/properties?submitted=${out.status}`)
}

export async function updatePropertyRoutine(_: ActionState, form: FormData): Promise<ActionState> {
  const id = s(form, 'property_id')!
  return call('update_property_routine', { p_property: id, p_remarks: s(form, 'remarks'), p_landmark: s(form, 'landmark'), p_location_desc: s(form, 'location_desc') }, [`/properties/${id}`])
}

export async function setOpStatus(_: ActionState, form: FormData): Promise<ActionState> {
  const id = s(form, 'property_id')!
  return call('set_property_op_status', { p_property: id, p_status: s(form, 'op_status'), p_note: s(form, 'note') }, [`/properties/${id}`, '/properties', '/'])
}

export async function setPropertyFinancials(_: ActionState, form: FormData): Promise<ActionState> {
  const id = s(form, 'property_id')!
  return call('set_property_financials', { p_property: id, p_rent_paid_out: n(form, 'rent_paid_out'), p_rent_cycle: s(form, 'rent_cycle') }, [`/properties/${id}`])
}

export async function addPropertyPhoto(propertyId: string, path: string, caption: string | null): Promise<ActionState> {
  return call('add_property_photo', { p_property: propertyId, p_path: path, p_caption: caption }, [`/properties/${propertyId}`])
}

// ----- approvals --------------------------------------------------------------------------------
export async function decideChange(_: ActionState, form: FormData): Promise<ActionState> {
  return call('decide_change_request', { p_request: s(form, 'request_id'), p_decision: s(form, 'decision'), p_note: s(form, 'note') }, ['/approvals', '/properties', '/'])
}

export async function withdrawChange(_: ActionState, form: FormData): Promise<ActionState> {
  return call('withdraw_change_request', { p_request: s(form, 'request_id') }, ['/approvals', '/properties'])
}

// ----- bookings ---------------------------------------------------------------------------------
export async function checkBooking(face: string, start: string, end: string, units: number) {
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc('check_booking', { p_face: face, p_start: start, p_end: end, p_units: units })
  if (error) return { ok: false, message: dbMessage(error) }
  return data as { ok: boolean; reason?: string; message?: string; conflicts?: any[]; earliest_start?: string | null; capacity_units?: number; peak_units?: number; maintenance?: boolean; flex_pending?: any[] | null }
}

export async function createBooking(_: ActionState, form: FormData): Promise<ActionState> {
  const res = await call('create_booking', {
    p_client: s(form, 'client_id'), p_property: s(form, 'property_id'), p_face: s(form, 'face_id'),
    p_start: s(form, 'start_date'), p_end: s(form, 'end_date'), p_units: n(form, 'units') ?? 1,
    p_monthly_rate: n(form, 'monthly_rate'), p_total_amount: n(form, 'total_amount'),
    p_po_number: s(form, 'po_number'), p_notes: s(form, 'notes'), p_agency_name: s(form, 'agency_name'),
  }, ['/bookings', '/properties', '/availability', '/'])
  if (!res?.ok) return res
  const out = res.data as { ok: boolean; booking_id?: string; message?: string }
  if (!out.ok) return { ok: false, message: out.message, data: out }
  return { ok: true, data: out }
}

export async function addBookingAttachment(bookingId: string, path: string, fileName: string, mime: string, size: number): Promise<ActionState> {
  return call('add_booking_attachment', { p_booking: bookingId, p_path: path, p_file_name: fileName, p_mime: mime, p_size: size }, ['/bookings'])
}

export async function setBookingDates(_: ActionState, form: FormData): Promise<ActionState> {
  const res = await call('set_booking_dates', { p_booking: s(form, 'booking_id'), p_start: s(form, 'start_date'), p_end: s(form, 'end_date') }, ['/bookings', '/properties', '/availability', '/'])
  if (!res?.ok) return res
  const out = res.data as { ok: boolean; message?: string; earliest_start?: string }
  return out.ok ? { ok: true } : { ok: false, message: out.message + (out.earliest_start ? ` Earliest free start: ${out.earliest_start}.` : '') }
}

export async function setBookingAmount(_: ActionState, form: FormData): Promise<ActionState> {
  return call('set_booking_amount', { p_booking: s(form, 'booking_id'), p_monthly_rate: n(form, 'monthly_rate'), p_total_amount: n(form, 'total_amount') }, ['/bookings'])
}

export async function cancelBooking(_: ActionState, form: FormData): Promise<ActionState> {
  return call('cancel_booking', { p_booking: s(form, 'booking_id'), p_reason: s(form, 'reason') }, ['/bookings', '/properties', '/availability', '/'])
}

export async function markFlexRemoved(_: ActionState, form: FormData): Promise<ActionState> {
  return call('mark_flex_removed', { p_booking: s(form, 'booking_id'), p_note: s(form, 'note') }, ['/bookings', '/properties', '/availability', '/'])
}

// ----- clients, landlords -----------------------------------------------------------------------
export async function saveClient(_: ActionState, form: FormData): Promise<ActionState> {
  const id = s(form, 'client_id')
  const fields: Record<string, unknown> = {}
  for (const k of ['name', 'contact_person', 'phone', 'email', 'billing_address', 'gstin', 'pan', 'remarks']) fields[k] = s(form, k)
  fields.segment_id = n(form, 'segment_id')
  fields.is_agency = form.get('is_agency') === 'on'
  if (id) fields.active = form.get('active') === 'on'
  const res = await call('save_client', { p_client: id, p_fields: fields }, ['/clients'])
  if (!res?.ok) return res
  redirect(`/clients/${res.data}`)
}

export async function saveLandlord(_: ActionState, form: FormData): Promise<ActionState> {
  const id = s(form, 'landlord_id')
  const fields: Record<string, unknown> = {}
  for (const k of ['name', 'phone', 'landlord_type', 'address', 'tax_name', 'notes']) fields[k] = s(form, k)
  fields.tax_rate = n(form, 'tax_rate')
  const res = await call('save_landlord', { p_landlord: id, p_fields: fields }, ['/landlords'])
  if (!res?.ok) return res
  redirect(`/landlords/${res.data}`)
}

export async function setLandlordBank(_: ActionState, form: FormData): Promise<ActionState> {
  const id = s(form, 'landlord_id')!
  return call('set_landlord_bank', { p_landlord: id, p_account_name: s(form, 'account_name'), p_account_number: s(form, 'account_number'), p_ifsc: s(form, 'ifsc'), p_upi: s(form, 'upi') }, [`/landlords/${id}`])
}

// ----- disputes ---------------------------------------------------------------------------------
export async function raiseDispute(_: ActionState, form: FormData): Promise<ActionState> {
  return call('raise_dispute', { p_property: s(form, 'property_id'), p_reason_code: s(form, 'reason_code'), p_reason_text: s(form, 'reason_text'), p_reported_on: s(form, 'reported_on'), p_remarks: s(form, 'remarks') }, ['/disputes', '/properties', '/'])
}

export async function resolveDispute(_: ActionState, form: FormData): Promise<ActionState> {
  return call('resolve_dispute', { p_dispute: s(form, 'dispute_id'), p_resolution: s(form, 'resolution'), p_resolved_on: s(form, 'resolved_on') }, ['/disputes', '/properties', '/'])
}

// ----- data quality -----------------------------------------------------------------------------
export async function clearReconciliation(_: ActionState, form: FormData): Promise<ActionState> {
  return call('clear_reconciliation', { p_property: s(form, 'property_id'), p_note: s(form, 'note') }, ['/data-quality', '/properties'])
}

export async function resolveImportIssue(_: ActionState, form: FormData): Promise<ActionState> {
  return call('resolve_import_issue', { p_issue: n(form, 'issue_id'), p_resolution: s(form, 'resolution'), p_note: s(form, 'note') }, ['/data-quality'])
}

// ----- settings ---------------------------------------------------------------------------------
export async function saveSegment(_: ActionState, form: FormData): Promise<ActionState> {
  return call('save_client_segment', { p_id: n(form, 'id'), p_name: s(form, 'name'), p_active: form.get('active') !== 'off' }, ['/settings', '/clients'])
}

/** Register a staff member: creates their phone sign-in, then their profile and role. */
export async function addUser(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await getSession()
  if (!session?.can('settings.manage')) return { ok: false, message: 'You do not have permission to do that.' }
  const digits = (s(form, 'phone') ?? '').replace(/\D/g, '').slice(-10)
  if (digits.length !== 10) return { ok: false, message: 'Enter a 10-digit mobile number.' }
  const name = s(form, 'full_name')
  if (!name) return { ok: false, message: 'Name is required.' }
  const { data, error } = await supabaseAdmin().auth.admin.createUser({ phone: '+91' + digits, phone_confirm: true })
  if (error || !data.user) return { ok: false, message: error?.message ?? 'Could not create the sign-in.' }
  return call('save_profile', { p_user: data.user.id, p_full_name: name, p_phone: '+91' + digits, p_role: s(form, 'role_key'), p_active: true }, ['/settings'])
}

export async function updateUser(_: ActionState, form: FormData): Promise<ActionState> {
  return call('save_profile', { p_user: s(form, 'user_id'), p_full_name: s(form, 'full_name'), p_phone: s(form, 'phone'), p_role: s(form, 'role_key'), p_active: form.get('active') === 'on' }, ['/settings'])
}
