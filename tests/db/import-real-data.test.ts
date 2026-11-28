// Loads the real Master Data Template into Postgres through the actual commit path and checks the
// result against the dossier's estate summary. Skipped when the file is not on this machine.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commitImport } from '../../scripts/import/commit'
import { normalizeTemplate } from '../../scripts/import/normalize'
import { as, createDb } from './harness'

const FILE = process.env.DRISHTI_TEMPLATE ?? join(homedir(), 'PS-DRISHTI', 'Drishti-Master-Data-Template.xlsx')

describe.skipIf(!existsSync(FILE))('import of the real master template', () => {
  it('loads every property, holds back clashes, and reproduces the estate status', async () => {
    const db = await createDb()
    const buf = readFileSync(FILE)
    const staged = normalizeTemplate(buf)
    await commitImport(db, staged, { sourceFile: 'Drishti-Master-Data-Template.xlsx', sha256: createHash('sha256').update(buf).digest('hex'), importDate: '2026-11-02' })

    const n = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0].n
    expect(await n('select count(*)::int n from public.properties')).toBe(1050)
    expect(await n('select count(*)::int n from public.bookings')).toBe(920)
    expect(await n('select count(*)::int n from public.clients')).toBe(52)
    expect(await n(`select count(*)::int n from public.disputes where status = 'open'`)).toBe(30)

    const t0 = Date.now()
    const { rows } = await as(db, 'sales', () => db.query<{ status: string; n: number }>(
      `select status, count(*)::int n from public.property_overview group by status order by status`))
    const ms = Date.now() - t0
    const byStatus = Object.fromEntries(rows.map((r) => [r.status, r.n]))
    console.log('status after import', byStatus, `${ms} ms for the full estate`)
    // Dossier: 905 booked (incl. partly), 115 available, 30 disputed.
    expect(byStatus.disputed).toBe(30)
    expect(byStatus.booked + byStatus.partly_booked).toBe(905)
    expect(byStatus.available).toBe(115)

    // Re-importing the same file is refused and changes nothing.
    await expect(commitImport(db, staged, { sourceFile: 'x', sha256: createHash('sha256').update(buf).digest('hex'), importDate: '2026-11-02' })).rejects.toThrow(/already imported/)
    expect(await n('select count(*)::int n from public.properties')).toBe(1050)
  }, 600_000)
})

describe.skipIf(!existsSync(FILE))('import as a single SQL batch', () => {
  it('gives the same estate as the transactional commit path', async () => {
    const { buildImportSql } = await import('../../scripts/import/build-sql')
    const db = await createDb()
    const buf = readFileSync(FILE)
    const { statements } = buildImportSql(normalizeTemplate(buf), { sourceFile: 'Drishti-Master-Data-Template.xlsx', sha256: createHash('sha256').update(buf).digest('hex'), importDate: '2026-11-03' })
    await db.exec('begin')
    for (const s of statements) await db.exec(s)
    await db.exec('commit')
    const n = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0].n
    expect(await n('select count(*)::int n from public.properties')).toBe(1050)
    expect(await n('select count(*)::int n from public.bookings')).toBe(920)
    expect(await n(`select count(*)::int n from public.disputes where status = 'open'`)).toBe(30)
    expect(await n(`select count(*)::int n from public.properties where needs_reconciliation`)).toBe(14)
    const { rows } = await db.query<{ status: string; n: number }>(`select status, count(*)::int n from public.property_state(current_date) group by status`)
    expect(Object.fromEntries(rows.map((r) => [r.status, r.n]))).toEqual({ available: 115, booked: 763, partly_booked: 142, disputed: 30 })
  }, 600_000)
})

describe.skipIf(!existsSync(FILE))('import through the data-only importer', () => {
  it('gives the same estate as the transactional commit path', async () => {
    const { buildImportPayload } = await import('../../scripts/import/build-sql')
    const { fileURLToPath } = await import('node:url')
    const db = await createDb()
    await db.exec(readFileSync(fileURLToPath(new URL('../../supabase/import_master_data.sql', import.meta.url)), 'utf8'))
    const buf = readFileSync(FILE)
    const payload = buildImportPayload(normalizeTemplate(buf), { sourceFile: 'Drishti-Master-Data-Template.xlsx', sha256: createHash('sha256').update(buf).digest('hex'), importDate: '2026-11-03' })
    await db.query('select app.import_master_data($1::jsonb)', [JSON.stringify(payload)])
    const { rows } = await db.query<{ status: string; n: number }>(`select status, count(*)::int n from public.property_state(current_date) group by status`)
    expect(Object.fromEntries(rows.map((r) => [r.status, r.n]))).toEqual({ available: 115, booked: 763, partly_booked: 142, disputed: 30 })
    expect((await db.query<{ n: number }>('select count(*)::int n from public.bookings')).rows[0].n).toBe(920)
    await expect(db.query('select app.import_master_data($1::jsonb)', [JSON.stringify(payload)])).rejects.toThrow(/already imported/)
  }, 600_000)
})
