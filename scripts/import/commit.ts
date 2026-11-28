// Writes staged records in ONE transaction: either the whole import lands or none of it does.
// Runs as the database owner (direct Postgres connection), never through the public API.
import type { Staged } from './normalize'
import { summarize } from './normalize'

export interface Sql {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}

export async function commitImport(sql: Sql, staged: Staged, meta: { sourceFile: string; sha256: string; importDate: string }) {
  const errors = staged.issues.filter((i) => i.severity === 'error')
  const one = async <T = any>(q: string, p: unknown[]) => (await sql.query<T>(q, p)).rows[0]

  await sql.query('begin')
  try {
    const dup = await one(`select id from public.import_jobs where file_sha256 = $1 and status = 'committed'`, [meta.sha256])
    if (dup) throw new Error(`This exact file was already imported (job ${dup.id}).`)
    const existing = await one<{ n: number }>(`select count(*)::int as n from public.properties`, [])
    if (existing.n > 0) throw new Error(`The property master already has ${existing.n} records. The initial import only runs into an empty master.`)

    const job = await one<{ id: string }>(
      `insert into public.import_jobs (source_file, file_sha256, kind, status, stats) values ($1, $2, 'master_template', 'committed', $3) returning id`,
      [meta.sourceFile, meta.sha256, JSON.stringify(summarize(staged))])

    const landlordId = new Map<number, string>()
    for (const l of staged.landlords) {
      const r = await one(`insert into public.landlords (code, name, phone, landlord_type, tax_name, tax_rate, notes, source)
        values ('LL-' || lpad(nextval('public.landlord_code_seq')::text, 4, '0'), $1, $2, $3, $4, $5, $6, $7) returning id`,
        [l.name, l.phone, l.landlordType, l.taxName, l.taxRate, l.notes, JSON.stringify(l.source)])
      landlordId.set(l.key, r.id)
    }

    const clientId = new Map<number, string>()
    for (const c of staged.clients) {
      const r = await one(`insert into public.clients (code, name, contact_person, phone, email, billing_address, gstin, pan, remarks, source)
        values ('CL-' || lpad(nextval('public.client_code_seq')::text, 4, '0'), $1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [c.name, c.contactPerson, c.phone, c.email, c.billingAddress, c.gstin, c.pan, c.notes, JSON.stringify(c.source)])
      clientId.set(c.key, r.id)
    }

    const propertyId = new Map<number, string>()
    for (const p of staged.properties) {
      const r = await one(`insert into public.properties (code, district_id, place, location_desc, landmark, latitude, longitude, holding_type,
          width_ft, height_ft, side_type, faces_count, quantity, lighting, landlord_id, lease_start, lease_end, needs_reconciliation, source, approved_at)
        values ($1, (select id from public.districts where name = $2), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, now())
        returning id`,
        [p.code, p.district, p.place, p.address, p.landmark, p.latitude, p.longitude, p.holdingType, p.widthFt, p.heightFt,
         p.sideType, p.facesCount, p.quantity, p.lighting, p.landlordKey != null ? landlordId.get(p.landlordKey) : null,
         p.leaseStart, p.leaseEnd, p.needsReconciliation, JSON.stringify(p.source)])
      propertyId.set(p.key, r.id)
      await sql.query('select app.sync_faces($1)', [r.id])
      if (p.baseRate != null) await sql.query('insert into public.property_rates (property_id, base_rate) values ($1, $2)', [r.id, p.baseRate])
      if (p.disputed) {
        await sql.query(`insert into public.disputes (code, property_id, reason_code, reason_text, reported_on, remarks, source)
          values ('DSP-' || lpad(nextval('public.dispute_code_seq')::text, 4, '0'), $1, 'other', 'Marked "Dispute" in the site list',
                  $2, 'Imported. The original date and reason were not recorded in the source; reported date is the import date.', $3)`,
          [r.id, meta.importDate, JSON.stringify({ import_job: job.id, reported_on_is_import_date: true })])
      }
      await sql.query(`insert into public.activity_log (actor_name, action, entity_type, entity_id, entity_label, property_id, summary, after)
        values ('Import', 'property.imported', 'property', $1, $2, $1, 'Imported from the Excel master', $3)`,
        [r.id, p.code, JSON.stringify({ import_job: job.id, source_file: meta.sourceFile })])
    }
    // New properties continue the estate-wide numbering.
    await sql.query(`select setval('public.property_code_seq', (select coalesce(max(split_part(code, '-', 2)::int), 0) from public.properties))`)

    const clientName = new Map(staged.clients.map((c) => [c.key, c.name]))
    for (const b of staged.bookings) {
      const pid = propertyId.get(b.propertyKey)!
      const face = await one(`select id from public.property_faces where property_id = $1 and label = $2`, [pid, b.faceLabel])
      const r = await one(`insert into public.bookings (property_id, face_id, client_id, client_name_snapshot, units, start_date, end_date,
          status, po_number, agency_name, notes, origin, source)
        values ($1, $2, $3, $4, $5, $6, $7, 'confirmed', $8, $9, $10, 'import', $11) returning id`,
        [pid, face.id, clientId.get(b.clientKey), clientName.get(b.clientKey), b.units, b.startDate, b.endDate,
         b.poNumber, b.agencyName, b.notes, JSON.stringify({ ...b.source as object, import_job: job.id })])
      if (b.monthlyRate != null || b.totalAmount != null) {
        await sql.query('insert into public.booking_financials (booking_id, monthly_rate, total_amount) values ($1, $2, $3)', [r.id, b.monthlyRate, b.totalAmount])
      }
    }

    for (const i of staged.issues) {
      await sql.query(`insert into public.import_issues (job_id, severity, entity, source_ref, issue_code, message, raw) values ($1, $2, $3, $4, $5, $6, $7)`,
        [job.id, i.severity, i.entity, i.sourceRef, i.code, i.message, i.raw == null ? null : JSON.stringify(i.raw)])
    }
    await sql.query(`insert into public.activity_log (actor_name, action, entity_type, entity_id, entity_label, summary, after)
      values ('Import', 'import.committed', 'import', $1, $2, $3, $4)`,
      [job.id, meta.sourceFile, `${staged.properties.length} properties, ${staged.bookings.length} bookings; ${errors.length} rows held for reconciliation`,
       JSON.stringify(summarize(staged))])
    await sql.query('commit')
    return { jobId: job.id }
  } catch (e) {
    await sql.query('rollback')
    throw e
  }
}
