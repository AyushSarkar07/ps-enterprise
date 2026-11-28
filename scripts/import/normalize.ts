// Reads the Drishti Master Data Template and turns it into staged records plus a list of issues.
// Pure: no database access. Nothing here invents a value the source does not hold: missing GPS,
// dates, rates and segments stay empty and are reported, and nothing is merged on similar names.
import * as XLSX from 'xlsx'

export type Severity = 'error' | 'warning' | 'info'
export interface Issue {
  severity: Severity
  entity: 'property' | 'booking' | 'client' | 'landlord' | 'file'
  sourceRef: string
  code: string
  message: string
  raw?: unknown
}

export interface StagedLandlord { key: number; name: string; phone: string | null; landlordType: 'private' | 'government'; taxName: string | null; taxRate: number | null; notes: string | null; source: object }
export interface StagedClient { key: number; name: string; contactPerson: string | null; phone: string | null; email: string | null; billingAddress: string | null; gstin: string | null; pan: string | null; notes: string | null; source: object }
export interface StagedProperty {
  key: number; code: string; district: string; place: string; holdingType: string; lighting: string
  widthFt: number | null; heightFt: number | null; sideType: 'one' | 'both'; facesCount: number; quantity: number
  baseRate: number | null; landmark: string | null; address: string | null; latitude: number | null; longitude: number | null
  leaseStart: string | null; leaseEnd: string | null; landlordKey: number | null; disputed: boolean
  pooled: boolean; needsReconciliation: boolean; source: object
}
export interface StagedBooking {
  sourceRef: string; propertyKey: number; faceLabel: string; clientKey: number; units: number
  startDate: string | null; endDate: string | null; monthlyRate: number | null; totalAmount: number | null
  poNumber: string | null; agencyName: string | null; notes: string | null; source: object
}
export interface Staged {
  landlords: StagedLandlord[]; clients: StagedClient[]; properties: StagedProperty[]; bookings: StagedBooking[]
  heldBookings: StagedBooking[]; issues: Issue[]
}

const HOLDING_TYPES: Record<string, string> = {
  hoarding: 'hoarding', unipole: 'unipole', billboard: 'billboard', gantry: 'gantry', 'wall-wrap': 'wall_wrap',
  'electric-pole': 'electric_pole', booth: 'booth', kiosk: 'kiosk', 'kiosk + high mast': 'kiosk_high_mast', gsb: 'gsb',
  landmark: 'landmark', 'dropdown façade': 'dropdown_facade', 'dropdown facade': 'dropdown_facade',
  'traffic signal': 'traffic_signal', trivision: 'trivision', other: 'other',
}
const POOLED = new Set(['kiosk', 'kiosk_high_mast', 'electric_pole'])
const LIGHTING: Record<string, string> = { nonlit: 'nonlit', 'non-lit': 'nonlit', frontlit: 'frontlit', 'front-lit': 'frontlit', backlit: 'backlit', 'back-lit': 'backlit', led: 'led' }
const DISTRICTS = new Map([
  ['Siliguri', 'SIL'], ['Darjeeling', 'DAR'], ['Jalpaiguri', 'JAL'], ['Alipurduar', 'ALI'], ['Coochbehar', 'COB'],
  ['Kalimpong', 'KAL'], ['Uttar Dinajpur', 'UTD'], ['Dakshin Dinajpur', 'DKD'], ['Malda', 'MAL'], ['Kishanganj', 'KIS'],
])

type Row = Record<string, unknown>

const str = (v: unknown) => (v == null || String(v).trim() === '' ? null : String(v).trim())
const num = (v: unknown) => {
  if (v == null || String(v).trim() === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const isoDate = (v: unknown): string | null => {
  if (v == null || v === '') return null
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  const s = String(v).trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null
}

function sheet(wb: XLSX.WorkBook, name: string, issues: Issue[]): Row[] {
  const ws = wb.Sheets[name]
  if (!ws) {
    issues.push({ severity: 'error', entity: 'file', sourceRef: name, code: 'missing_sheet', message: `Sheet "${name}" not found` })
    return []
  }
  return XLSX.utils.sheet_to_json<Row>(ws, { defval: null, raw: true })
}

/** "Allocated 75 of 286 poles; Shared site (co-tenancy)" -> parts */
export function parseBookingNotes(notes: string | null) {
  const out = { allocated: null as number | null, ofTotal: null as number | null, totalUnknown: false, agency: null as string | null, shared: false, rest: [] as string[] }
  if (!notes) return out
  for (const part of notes.split(';').map((s) => s.trim()).filter(Boolean)) {
    const alloc = part.match(/^Allocated (\d+) of (\d+|\?) poles$/i)
    const agency = part.match(/^Booked via agency:\s*(.+)$/i)
    if (alloc) {
      out.allocated = Number(alloc[1])
      if (alloc[2] === '?') out.totalUnknown = true
      else out.ofTotal = Number(alloc[2])
    } else if (agency) out.agency = agency[1].trim()
    else if (/^Shared site/i.test(part)) out.shared = true
    else out.rest.push(part)
  }
  return out
}

export function normalizeTemplate(buf: Buffer | ArrayBuffer): Staged {
  const issues: Issue[] = []
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: true })
  const ownerRows = sheet(wb, 'Site Owners', issues)
  const clientRows = sheet(wb, 'Clients', issues)
  const propRows = sheet(wb, 'Properties', issues)
  const bookingRows = sheet(wb, 'Bookings', issues)

  // ----- landlords
  const landlords: StagedLandlord[] = []
  for (const r of ownerRows) {
    const key = num(r.id)
    const name = str(r.name)
    const ref = `Site Owners!id=${r.id}`
    if (key == null || !name) {
      issues.push({ severity: 'error', entity: 'landlord', sourceRef: ref, code: 'missing_required', message: 'Owner row without id or name', raw: r })
      continue
    }
    const type = (str(r.owner_type) ?? 'private').toLowerCase()
    landlords.push({ key, name, phone: str(r.phone), landlordType: type === 'government' ? 'government' : 'private', taxName: str(r.tax_name), taxRate: num(r.tax_rate), notes: str(r.notes), source: r })
    if (!str(r.phone)) issues.push({ severity: 'info', entity: 'landlord', sourceRef: ref, code: 'missing_phone', message: `${name}: no phone number` })
    if (!str(r.account_no)) issues.push({ severity: 'info', entity: 'landlord', sourceRef: ref, code: 'missing_bank', message: `${name}: no bank details` })
  }

  // ----- clients
  const clients: StagedClient[] = []
  const seenClientNames = new Map<string, number>()
  for (const r of clientRows) {
    const key = num(r.id)
    const name = str(r.name)
    const ref = `Clients!id=${r.id}`
    if (key == null || !name) {
      issues.push({ severity: 'error', entity: 'client', sourceRef: ref, code: 'missing_required', message: 'Client row without id or name', raw: r })
      continue
    }
    const lower = name.toLowerCase()
    if (seenClientNames.has(lower)) {
      issues.push({ severity: 'error', entity: 'client', sourceRef: ref, code: 'duplicate_client', message: `"${name}" appears twice (ids ${seenClientNames.get(lower)} and ${key})` })
      continue
    }
    seenClientNames.set(lower, key)
    const segment = str(r.segment)
    if (!segment || segment === 'Other') {
      issues.push({ severity: 'info', entity: 'client', sourceRef: ref, code: 'segment_unassigned', message: `${name}: segment not assigned (template says "${segment ?? ''}")` })
    }
    clients.push({ key, name, contactPerson: str(r.contact_person), phone: str(r.phone), email: str(r.email), billingAddress: str(r.billing_address), gstin: str(r.gstin), pan: str(r.pan), notes: str(r.notes), source: r })
  }
  // Similar names are reported for a person to decide, never merged here.
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  for (let i = 0; i < clients.length; i++) {
    for (let j = i + 1; j < clients.length; j++) {
      const a = norm(clients[i].name), b = norm(clients[j].name)
      if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) {
        issues.push({ severity: 'warning', entity: 'client', sourceRef: `Clients!id=${clients[i].key},${clients[j].key}`, code: 'possible_duplicate_client', message: `"${clients[i].name}" and "${clients[j].name}" may be the same client. Review before merging.` })
      }
    }
  }

  // ----- properties
  const properties: StagedProperty[] = []
  const seenCodes = new Set<string>()
  const landlordKeys = new Set(landlords.map((l) => l.key))
  for (const r of propRows) {
    const key = num(r.id)
    const code = str(r.code)
    const ref = `Properties!${code ?? `id=${r.id}`}`
    const errs: string[] = []
    if (key == null) errs.push('no id')
    if (!code || !/^[A-Z]{3}-\d{4,}$/.test(code)) errs.push(`bad code "${code ?? ''}"`)
    else if (seenCodes.has(code)) errs.push(`duplicate code ${code}`)
    const district = str(r.district)
    if (!district || !DISTRICTS.has(district)) errs.push(`unknown district "${district ?? ''}"`)
    else if (code && !code.startsWith(DISTRICTS.get(district)! + '-')) errs.push(`code ${code} does not match district ${district}`)
    const place = tidyPlace(str(r.place))
    if (!place) errs.push('no place')
    const holdingType = HOLDING_TYPES[(str(r.type) ?? '').toLowerCase()]
    if (!holdingType) errs.push(`unknown holding type "${str(r.type) ?? ''}"`)
    const lighting = LIGHTING[(str(r.illumination) ?? 'nonlit').toLowerCase()]
    if (!lighting) errs.push(`unknown lighting "${str(r.illumination)}"`)
    const side = (str(r.side_type) ?? '').toLowerCase()
    if (side !== 'one' && side !== 'both') errs.push(`unknown side type "${side}"`)
    if (errs.length) {
      issues.push({ severity: 'error', entity: 'property', sourceRef: ref, code: 'invalid_property', message: errs.join('; '), raw: r })
      continue
    }
    seenCodes.add(code!)

    let faces = num(r.faces)
    if (faces == null) {
      faces = side === 'both' ? 2 : 1
      issues.push({ severity: 'info', entity: 'property', sourceRef: ref, code: 'faces_missing', message: `${code}: faces blank, using ${faces} from side type "${side}"` })
    }
    let quantity = num(r.quantity)
    if (quantity == null || quantity < 1) {
      issues.push({ severity: 'warning', entity: 'property', sourceRef: ref, code: 'quantity_missing', message: `${code}: quantity blank, imported as 1` })
      quantity = 1
    }
    const width = num(r.width), height = num(r.height)
    if (!(width && width > 0 && height && height > 0)) issues.push({ severity: 'warning', entity: 'property', sourceRef: ref, code: 'size_missing', message: `${code}: width/height missing or zero` })
    const baseRate = num(r.base_rate)
    if (baseRate == null) issues.push({ severity: 'warning', entity: 'property', sourceRef: ref, code: 'base_rate_missing', message: `${code}: no base rate` })
    const lat = num(r.latitude), lng = num(r.longitude)
    if (lat == null || lng == null) issues.push({ severity: 'info', entity: 'property', sourceRef: ref, code: 'gps_missing', message: `${code}: no GPS coordinates` })
    const landlordKey = num(r.site_owner_id)
    if (landlordKey != null && !landlordKeys.has(landlordKey)) {
      issues.push({ severity: 'error', entity: 'property', sourceRef: ref, code: 'unknown_landlord', message: `${code}: site_owner_id ${landlordKey} not in Site Owners` })
    }
    const status = str(r.status)
    if (status && !['Booked', 'Available', 'Disputed'].includes(status)) {
      issues.push({ severity: 'warning', entity: 'property', sourceRef: ref, code: 'unknown_status', message: `${code}: status "${status}" not recognised; derived from bookings instead` })
    }
    if (str(r.rent_cycle)) {
      issues.push({ severity: 'info', entity: 'property', sourceRef: ref, code: 'rent_cycle_default_ignored', message: `${code}: rent cycle "${str(r.rent_cycle)}" is a template default and was not imported` })
    }

    properties.push({
      key: key!, code: code!, district: district!, place: place!, holdingType, lighting,
      widthFt: width && width > 0 ? width : null, heightFt: height && height > 0 ? height : null,
      sideType: side as 'one' | 'both', facesCount: Math.min(Math.max(faces, 1), 8), quantity,
      baseRate, landmark: str(r.landmark), address: str(r.address), latitude: lat, longitude: lng,
      leaseStart: isoDate(r.lease_start), leaseEnd: isoDate(r.lease_end),
      landlordKey: landlordKey != null && landlordKeys.has(landlordKey) ? landlordKey : null,
      disputed: status === 'Disputed', pooled: POOLED.has(holdingType) && quantity > 1, needsReconciliation: false, source: r,
    })
  }

  // ----- bookings
  const propByKey = new Map(properties.map((p) => [p.key, p]))
  const clientKeys = new Set(clients.map((c) => c.key))
  const bookings: StagedBooking[] = []
  const heldBookings: StagedBooking[] = []
  const byProperty = new Map<number, Row[]>()
  for (const r of bookingRows) {
    const k = num(r.property_id)
    if (k == null) continue
    byProperty.set(k, [...(byProperty.get(k) ?? []), r])
  }

  for (const r of bookingRows) {
    const pk = num(r.property_id), ck = num(r.client_id), faceNo = num(r.face) ?? 1
    const p = pk != null ? propByKey.get(pk) : undefined
    const ref = `Bookings!${p?.code ?? `property_id=${r.property_id}`}#face${faceNo}`
    if (!p) {
      issues.push({ severity: 'error', entity: 'booking', sourceRef: ref, code: 'unknown_property', message: `Booking for property id ${r.property_id} which was not imported`, raw: r })
      continue
    }
    if (ck == null || !clientKeys.has(ck)) {
      issues.push({ severity: 'error', entity: 'booking', sourceRef: ref, code: 'unknown_client', message: `${p.code}: client id ${r.client_id} not in Clients`, raw: r })
      continue
    }
    const status = (str(r.status) ?? 'confirmed').toLowerCase()
    if (status !== 'confirmed') {
      issues.push({ severity: 'warning', entity: 'booking', sourceRef: ref, code: 'not_confirmed', message: `${p.code}: booking status "${status}" skipped`, raw: r })
      continue
    }
    const notes = parseBookingNotes(str(r.notes))
    const start = isoDate(r.start_date), end = isoDate(r.end_date)
    if (start && end && start > end) {
      issues.push({ severity: 'error', entity: 'booking', sourceRef: ref, code: 'date_order', message: `${p.code}: start ${start} after end ${end}`, raw: r })
      continue
    }
    const staged: StagedBooking = {
      sourceRef: ref, propertyKey: p.key, faceLabel: 'A', clientKey: ck, units: 1, startDate: start, endDate: end,
      monthlyRate: num(r.monthly_rate), totalAmount: num(r.total_amount), poNumber: str(r.po_number),
      agencyName: notes.agency, notes: [notes.shared ? 'Shared site (co-tenancy) in source' : null, ...notes.rest].filter(Boolean).join('; ') || null,
      source: r,
    }

    if (p.pooled) {
      staged.faceLabel = 'POOL'
      const siblings = byProperty.get(p.key) ?? []
      if (notes.allocated != null) staged.units = notes.allocated
      else if (siblings.length === 1) {
        staged.units = p.quantity
        issues.push({ severity: 'info', entity: 'booking', sourceRef: ref, code: 'pool_whole_assumed', message: `${p.code}: no allocation recorded; the only client is taken to hold all ${p.quantity} units` })
      } else {
        issues.push({ severity: 'error', entity: 'booking', sourceRef: ref, code: 'pool_allocation_unknown', message: `${p.code}: ${siblings.length} clients share ${p.quantity} units with no allocation recorded`, raw: r })
        p.needsReconciliation = true
        heldBookings.push(staged)
        continue
      }
      if (notes.totalUnknown) {
        p.needsReconciliation = true
        issues.push({ severity: 'warning', entity: 'booking', sourceRef: ref, code: 'pool_total_unknown', message: `${p.code}: "${notes.allocated} of ?" — the pool size this allocation refers to is not recorded (property quantity is ${p.quantity})` })
      }
    } else {
      const faceCount = p.sideType === 'one' ? 1 : Math.max(p.facesCount, 2)
      if (faceNo > faceCount) {
        // A second client on a board with no second face: the same clash Module 3 exists to stop.
        const others = (byProperty.get(p.key) ?? []).filter((x) => x !== r).map((x) => num(x.client_id))
        const names = clients.filter((c) => others.includes(c.key)).map((c) => c.name)
        p.needsReconciliation = true
        issues.push({ severity: 'error', entity: 'booking', sourceRef: ref, code: 'face_overflow',
          message: `${p.code} (${p.place}) has ${faceCount} face(s) but a booking on face ${faceNo}: ${clients.find((c) => c.key === ck)?.name} alongside ${names.join(', ')}. Held back until someone decides which booking stands or the face count is corrected.`, raw: r })
        heldBookings.push(staged)
        continue
      }
      staged.faceLabel = String.fromCharCode(64 + faceNo)
    }
    if (!start || !end) {
      issues.push({ severity: 'info', entity: 'booking', sourceRef: ref, code: 'dates_missing', message: `${p.code}: booking has no dates; it blocks the face until dates are filled in` })
    }
    if (staged.monthlyRate == null) issues.push({ severity: 'info', entity: 'booking', sourceRef: ref, code: 'rate_missing', message: `${p.code}: no monthly rate on booking` })
    bookings.push(staged)
  }

  // Pool capacity check (all imported bookings are undated, so they all overlap).
  for (const p of properties.filter((x) => x.pooled)) {
    const used = bookings.filter((b) => b.propertyKey === p.key).reduce((s, b) => s + b.units, 0)
    // "Allocated 43 of 43" usually quotes the source sub-row, so allocations that add up to the
    // property quantity are consistent. Totals that disagree and do not add up need a person.
    const stated = (byProperty.get(p.key) ?? []).map((r) => parseBookingNotes(str(r.notes))).filter((n) => n.ofTotal != null)
    const mismatched = stated.filter((n) => n.ofTotal !== p.quantity)
    if (mismatched.length && used !== p.quantity) {
      p.needsReconciliation = true
      issues.push({ severity: 'warning', entity: 'property', sourceRef: `Properties!${p.code}`, code: 'pool_total_mismatch',
        message: `${p.code} (${p.place}): quantity ${p.quantity}; allocations ${stated.map((n) => `${n.allocated} of ${n.ofTotal}`).join(', ')} add up to ${used}. ${p.quantity - used} units would show as free.` })
    }
    if (used > p.quantity) {
      p.needsReconciliation = true
      issues.push({ severity: 'error', entity: 'property', sourceRef: `Properties!${p.code}`, code: 'pool_overallocated', message: `${p.code}: ${used} units allocated but quantity is ${p.quantity}` })
      for (const b of bookings.filter((x) => x.propertyKey === p.key)) heldBookings.push(b)
      for (let i = bookings.length - 1; i >= 0; i--) if (bookings[i].propertyKey === p.key) bookings.splice(i, 1)
    }
  }

  // Status cross-check: the source "Booked" flag should agree with whether a booking exists.
  const booked = new Set([...bookings, ...heldBookings].map((b) => b.propertyKey))
  for (const p of properties) {
    const s = (p.source as Row).status
    if (s === 'Booked' && !booked.has(p.key)) issues.push({ severity: 'warning', entity: 'property', sourceRef: `Properties!${p.code}`, code: 'status_without_booking', message: `${p.code}: marked Booked but has no booking row` })
    if (s === 'Available' && booked.has(p.key)) issues.push({ severity: 'warning', entity: 'property', sourceRef: `Properties!${p.code}`, code: 'booking_on_available', message: `${p.code}: marked Available but has a booking row` })
    if (p.disputed && booked.has(p.key)) issues.push({ severity: 'warning', entity: 'property', sourceRef: `Properties!${p.code}`, code: 'booking_on_disputed', message: `${p.code}: disputed in source and also booked` })
  }

  return { landlords, clients, properties, bookings, heldBookings, issues }
}

export function summarize(s: Staged) {
  const bySeverity = { error: 0, warning: 0, info: 0 } as Record<Severity, number>
  const byCode: Record<string, { severity: Severity; count: number }> = {}
  for (const i of s.issues) {
    bySeverity[i.severity]++
    byCode[i.code] = { severity: i.severity, count: (byCode[i.code]?.count ?? 0) + 1 }
  }
  return {
    counts: { landlords: s.landlords.length, clients: s.clients.length, properties: s.properties.length, bookings: s.bookings.length, heldBookings: s.heldBookings.length, disputed: s.properties.filter((p) => p.disputed).length, pooled: s.properties.filter((p) => p.pooled).length, needsReconciliation: s.properties.filter((p) => p.needsReconciliation).length },
    bySeverity, byCode,
  }
}

/**
 * Spelling and punctuation only; the meaning of a place name never changes. The untouched text
 * stays in each record's `source`. Same rules as the 3 Nov 2026 cleanup of ps-drishti-dev.
 */
export function tidyPlace(v: string | null): string | null {
  if (!v) return v
  let t = v.trim().replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',').replace(/,(\S)/g, ', $1')
    .replace(/\bChowpathy\b/gi, 'Chowpatty').replace(/\bCheckost\b/gi, 'Checkpost').replace(/\bCrossng\b/gi, 'Crossing')
    .replace(/\bHottle\b/gi, 'Hotel').replace(/\bCanel\b/gi, 'Canal').replace(/\bSiiguri\b/g, 'Siliguri').replace(/\bSILIGURI\b/g, 'Siliguri')
    .replace(/\b[Ff]ac(?:\.\s*|\s+)(?=[A-Za-z])/g, 'Facing ').replace(/\bmore\b/g, 'More')
    .replace(/\.$/, '')
  t = t.charAt(0).toUpperCase() + t.slice(1)
  return t
}

