// Turns the staged import into a list of SQL statements with ids assigned up front, so the whole
// import can run inside one database call (one transaction) when no direct Postgres connection is
// available. Mirrors commit.ts statement for statement.
import { randomUUID } from 'node:crypto'
import type { Staged } from './normalize'
import { summarize } from './normalize'

const lit = (v: unknown): string => {
  if (v == null) return 'null'
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  return `'${String(v).replace(/'/g, "''")}'`
}
const json = (v: unknown) => (v == null ? 'null' : `${lit(JSON.stringify(v))}::jsonb`)

export function buildImportSql(staged: Staged, meta: { sourceFile: string; sha256: string; importDate: string }) {
  const out: string[] = []
  const jobId = randomUUID()

  out.push(`do $$ begin
    if exists (select 1 from public.import_jobs where file_sha256 = ${lit(meta.sha256)} and status = 'committed') then
      raise exception 'This exact file was already imported';
    end if;
    if exists (select 1 from public.properties) then
      raise exception 'The property master is not empty; the initial import only runs into an empty master';
    end if;
  end $$`)
  out.push(`insert into public.import_jobs (id, source_file, file_sha256, kind, status, stats, committed_at)
    values (${lit(jobId)}, ${lit(meta.sourceFile)}, ${lit(meta.sha256)}, 'master_template', 'committed', ${json(summarize(staged))}, now())`)

  const landlordId = new Map<number, string>()
  for (const l of staged.landlords) {
    const id = randomUUID()
    landlordId.set(l.key, id)
    out.push(`insert into public.landlords (id, code, name, phone, landlord_type, tax_name, tax_rate, notes, source)
      values (${lit(id)}, 'LL-' || lpad(nextval('public.landlord_code_seq')::text, 4, '0'), ${lit(l.name)}, ${lit(l.phone)},
              ${lit(l.landlordType)}, ${lit(l.taxName)}, ${lit(l.taxRate)}, ${lit(l.notes)}, ${json(l.source)})`)
  }

  const clientId = new Map<number, string>()
  for (const c of staged.clients) {
    const id = randomUUID()
    clientId.set(c.key, id)
    out.push(`insert into public.clients (id, code, name, contact_person, phone, email, billing_address, gstin, pan, remarks, source)
      values (${lit(id)}, 'CL-' || lpad(nextval('public.client_code_seq')::text, 4, '0'), ${lit(c.name)}, ${lit(c.contactPerson)},
              ${lit(c.phone)}, ${lit(c.email)}, ${lit(c.billingAddress)}, ${lit(c.gstin)}, ${lit(c.pan)}, ${lit(c.notes)}, ${json(c.source)})`)
  }

  const propertyId = new Map<number, string>()
  for (const p of staged.properties) {
    const id = randomUUID()
    propertyId.set(p.key, id)
    out.push(`insert into public.properties (id, code, district_id, place, location_desc, landmark, latitude, longitude, holding_type,
        width_ft, height_ft, side_type, faces_count, quantity, lighting, landlord_id, lease_start, lease_end, needs_reconciliation, source, approved_at)
      values (${lit(id)}, ${lit(p.code)}, (select id from public.districts where name = ${lit(p.district)}), ${lit(p.place)}, ${lit(p.address)},
              ${lit(p.landmark)}, ${lit(p.latitude)}, ${lit(p.longitude)}, ${lit(p.holdingType)}, ${lit(p.widthFt)}, ${lit(p.heightFt)},
              ${lit(p.sideType)}, ${lit(p.facesCount)}, ${lit(p.quantity)}, ${lit(p.lighting)},
              ${lit(p.landlordKey != null ? landlordId.get(p.landlordKey) : null)}, ${lit(p.leaseStart)}, ${lit(p.leaseEnd)},
              ${lit(p.needsReconciliation)}, ${json(p.source)}, now())`)
    out.push(`select app.sync_faces(${lit(id)})`)
    if (p.baseRate != null) out.push(`insert into public.property_rates (property_id, base_rate) values (${lit(id)}, ${lit(p.baseRate)})`)
    if (p.disputed) {
      out.push(`insert into public.disputes (code, property_id, reason_code, reason_text, reported_on, remarks, source)
        values ('DSP-' || lpad(nextval('public.dispute_code_seq')::text, 4, '0'), ${lit(id)}, 'other', 'Marked "Dispute" in the site list',
                ${lit(meta.importDate)}, 'Imported. The original date and reason were not recorded in the source; reported date is the import date.',
                ${json({ import_job: jobId, reported_on_is_import_date: true })})`)
    }
    out.push(`insert into public.activity_log (actor_name, action, entity_type, entity_id, entity_label, property_id, summary, after)
      values ('Import', 'property.imported', 'property', ${lit(id)}, ${lit(p.code)}, ${lit(id)}, 'Imported from the Excel master',
              ${json({ import_job: jobId, source_file: meta.sourceFile })})`)
  }
  out.push(`select setval('public.property_code_seq', (select coalesce(max(split_part(code, '-', 2)::int), 0) from public.properties))`)

  const clientName = new Map(staged.clients.map((c) => [c.key, c.name]))
  for (const b of staged.bookings) {
    const id = randomUUID()
    const pid = propertyId.get(b.propertyKey)!
    out.push(`insert into public.bookings (id, property_id, face_id, client_id, client_name_snapshot, units, start_date, end_date,
        status, po_number, agency_name, notes, origin, source)
      values (${lit(id)}, ${lit(pid)}, (select id from public.property_faces where property_id = ${lit(pid)} and label = ${lit(b.faceLabel)}),
              ${lit(clientId.get(b.clientKey))}, ${lit(clientName.get(b.clientKey))}, ${lit(b.units)}, ${lit(b.startDate)}, ${lit(b.endDate)},
              'confirmed', ${lit(b.poNumber)}, ${lit(b.agencyName)}, ${lit(b.notes)}, 'import', ${json({ ...(b.source as object), import_job: jobId })})`)
    if (b.monthlyRate != null || b.totalAmount != null) {
      out.push(`insert into public.booking_financials (booking_id, monthly_rate, total_amount) values (${lit(id)}, ${lit(b.monthlyRate)}, ${lit(b.totalAmount)})`)
    }
  }

  for (const i of staged.issues) {
    out.push(`insert into public.import_issues (job_id, severity, entity, source_ref, issue_code, message, raw)
      values (${lit(jobId)}, ${lit(i.severity)}, ${lit(i.entity)}, ${lit(i.sourceRef)}, ${lit(i.code)}, ${lit(i.message)}, ${json(i.raw)})`)
  }
  const errors = staged.issues.filter((i) => i.severity === 'error').length
  out.push(`insert into public.activity_log (actor_name, action, entity_type, entity_id, entity_label, summary, after)
    values ('Import', 'import.committed', 'import', ${lit(jobId)}, ${lit(meta.sourceFile)},
            ${lit(`${staged.properties.length} properties, ${staged.bookings.length} bookings; ${errors} rows held for reconciliation`)},
            ${json(summarize(staged))})`)
  return { statements: out, jobId }
}

/** The same import as plain data (no SQL), for the data-only gate public.import_master_data(). */
export function buildImportPayload(staged: Staged, meta: { sourceFile: string; sha256: string; importDate: string }) {
  const jobId = randomUUID()
  const landlordId = new Map(staged.landlords.map((l) => [l.key, randomUUID()]))
  const clientId = new Map(staged.clients.map((c) => [c.key, randomUUID()]))
  const propertyId = new Map(staged.properties.map((p) => [p.key, randomUUID()]))
  const clientName = new Map(staged.clients.map((c) => [c.key, c.name]))
  return {
    job: { id: jobId, source_file: meta.sourceFile, file_sha256: meta.sha256, import_date: meta.importDate, stats: summarize(staged) },
    landlords: staged.landlords.map((l) => ({ id: landlordId.get(l.key), name: l.name, phone: l.phone, landlord_type: l.landlordType, tax_name: l.taxName, tax_rate: l.taxRate, notes: l.notes, source: l.source })),
    clients: staged.clients.map((c) => ({ id: clientId.get(c.key), name: c.name, contact_person: c.contactPerson, phone: c.phone, email: c.email, billing_address: c.billingAddress, gstin: c.gstin, pan: c.pan, remarks: c.notes, source: c.source })),
    properties: staged.properties.map((p) => ({
      id: propertyId.get(p.key), code: p.code, district: p.district, place: p.place, location_desc: p.address, landmark: p.landmark,
      latitude: p.latitude, longitude: p.longitude, holding_type: p.holdingType, width_ft: p.widthFt, height_ft: p.heightFt,
      side_type: p.sideType, faces_count: p.facesCount, quantity: p.quantity, lighting: p.lighting,
      landlord_id: p.landlordKey != null ? landlordId.get(p.landlordKey) : null, lease_start: p.leaseStart, lease_end: p.leaseEnd,
      needs_reconciliation: p.needsReconciliation, base_rate: p.baseRate, disputed: p.disputed, source: p.source,
    })),
    bookings: staged.bookings.map((b) => ({
      id: randomUUID(), property_id: propertyId.get(b.propertyKey), face_label: b.faceLabel, client_id: clientId.get(b.clientKey),
      client_name: clientName.get(b.clientKey), units: b.units, start_date: b.startDate, end_date: b.endDate,
      po_number: b.poNumber, agency_name: b.agencyName, notes: b.notes, monthly_rate: b.monthlyRate, total_amount: b.totalAmount,
      source: { ...(b.source as object), import_job: jobId },
    })),
    issues: staged.issues.map((i) => ({ severity: i.severity, entity: i.entity, source_ref: i.sourceRef, issue_code: i.code, message: i.message, raw: i.raw ?? null })),
  }
}
