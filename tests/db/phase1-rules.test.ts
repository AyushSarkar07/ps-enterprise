// The twelve Phase 1 acceptance scenarios, plus the integrity guarantees behind them.
import { beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, createDb, faceId, propertyState, rpc, seedClient, seedProperty, USERS } from './harness'

let db: PGlite
let elegant: string
let srmb: string

beforeEach(async () => {
  db = await createDb()
  elegant = await seedClient(db, 'Elegant')
  srmb = await seedClient(db, 'SRMB')
})

const book = (role: Parameters<typeof as>[1], args: Record<string, unknown>) =>
  as(db, role, () => rpc(db, 'create_booking', args))

describe('1 · normal booking', () => {
  it('creates the booking and the property shows as booked for those dates', async () => {
    const p = await seedProperty(db, { code: 'SIL-0001', baseRate: 20000 })
    const f = await faceId(db, p, 'A')
    const r = await book('sales', { p_client: elegant, p_property: p, p_face: f, p_start: '2027-01-01', p_end: '2027-03-31', p_monthly_rate: 18000 })
    expect(r.ok).toBe(true)
    expect(r.booking_no).toMatch(/^BK-\d{5}$/)
    expect((await propertyState(db, p, '2027-02-01')).status).toBe('booked')
    expect((await propertyState(db, p, '2026-12-01')).status).toBe('available')
    expect((await propertyState(db, p, '2027-02-01')).free_from).toBe('2027-04-01')
  })
})

describe('2 · overlapping booking', () => {
  it('is blocked, names the clash and proposes the earliest free start', async () => {
    const p = await seedProperty(db, { code: 'SIL-0002' })
    const f = await faceId(db, p, 'A')
    await book('sales', { p_client: elegant, p_property: p, p_face: f, p_start: '2027-01-01', p_end: '2027-03-31' })
    const r = await book('sales', { p_client: srmb, p_property: p, p_face: f, p_start: '2027-03-15', p_end: '2027-04-30' })
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('overlap')
    expect(r.conflicts[0]).toMatchObject({ client: 'Elegant', start_date: '2027-01-01', end_date: '2027-03-31' })
    expect(r.earliest_start).toBe('2027-04-01')
    const { rows } = await db.query(`select count(*)::int n from public.bookings`)
    expect(rows[0]).toEqual({ n: 1 })
    const log = await db.query<any>(`select outcome from public.activity_log where action = 'booking.blocked'`)
    expect(log.rows).toHaveLength(1)
  })

  it('is refused by the database even when the API layer is skipped', async () => {
    const p = await seedProperty(db, { code: 'SIL-0003' })
    const f = await faceId(db, p, 'A')
    const ins = `insert into public.bookings (property_id, face_id, client_id, client_name_snapshot, start_date, end_date) values ($1,$2,$3,'x',$4,$5)`
    await db.query(ins, [p, f, elegant, '2027-01-01', '2027-01-31'])
    await expect(db.query(ins, [p, f, srmb, '2027-01-31', '2027-02-28'])).rejects.toThrow(/no_overlap_on_exclusive_face/)
  })
})

describe('3 · two-sided property', () => {
  it('books face A and face B independently', async () => {
    const p = await seedProperty(db, { code: 'SIL-0004', side: 'both', faces: 2 })
    const a = await faceId(db, p, 'A')
    const b = await faceId(db, p, 'B')
    expect((await book('sales', { p_client: elegant, p_property: p, p_face: a, p_start: '2027-01-01', p_end: '2027-03-31' })).ok).toBe(true)
    expect((await propertyState(db, p, '2027-02-01')).status).toBe('partly_booked')
    expect((await book('sales', { p_client: srmb, p_property: p, p_face: b, p_start: '2027-01-01', p_end: '2027-03-31' })).ok).toBe(true)
    expect((await propertyState(db, p, '2027-02-01')).status).toBe('booked')
  })

  it('gives a one-sided property only one face', async () => {
    const p = await seedProperty(db, { code: 'SIL-0005', side: 'one', faces: 1 })
    const { rows } = await db.query(`select label from public.property_faces where property_id = $1`, [p])
    expect(rows).toEqual([{ label: 'A' }])
  })
})

describe('4 and 5 · booking expiry and flex removal', () => {
  it('keeps the board occupied after the end date until the flex is marked removed', async () => {
    const p = await seedProperty(db, { code: 'SIL-0006' })
    const f = await faceId(db, p, 'A')
    const r = await book('sales', { p_client: elegant, p_property: p, p_face: f, p_start: '2026-06-01', p_end: '2026-10-31' })
    const today = await propertyState(db, p)
    expect(today.flex_pending).toBe(true)
    expect(today.status).toBe('booked')
    expect(today.units_free).toBe(0)

    await expect(as(db, 'view_only', () => rpc(db, 'mark_flex_removed', { p_booking: r.booking_id }))).rejects.toThrow(/Permission denied/)
    await as(db, 'stock_manager', () => rpc(db, 'mark_flex_removed', { p_booking: r.booking_id, p_note: 'Removed by field team' }))

    const after = await propertyState(db, p)
    expect(after.flex_pending).toBe(false)
    expect(after.status).toBe('available')
    const { rows } = await db.query<any>(`select actor_id, action from public.activity_log where action = 'booking.flex_removed'`)
    expect(rows[0].actor_id).toBe(USERS.stock_manager)
  })

  it('does not allow marking flex removed on a booking still running', async () => {
    const p = await seedProperty(db, { code: 'SIL-0007' })
    const f = await faceId(db, p, 'A')
    const r = await book('sales', { p_client: elegant, p_property: p, p_face: f, p_start: '2026-10-01', p_end: '2027-01-31' })
    await expect(as(db, 'stock_manager', () => rpc(db, 'mark_flex_removed', { p_booking: r.booking_id }))).rejects.toThrow(/not ended/)
  })
})

describe('6 and 7 · owner approval', () => {
  it('queues a Stock Manager base-rate edit and keeps the old rate live until approved', async () => {
    const p = await seedProperty(db, { code: 'SIL-0008', baseRate: 20000 })
    const r = await as(db, 'stock_manager', () => rpc(db, 'submit_property_change', { p_property: p, p_changes: { base_rate: 25000 } }))
    expect(r.status).toBe('pending')
    const live = await db.query<any>(`select base_rate::int from public.property_rates where property_id = $1`, [p])
    expect(live.rows[0].base_rate).toBe(20000)

    await as(db, 'super_admin', () => rpc(db, 'decide_change_request', { p_request: r.request_id, p_decision: 'approve' }))
    const after = await db.query<any>(`select base_rate::int from public.property_rates where property_id = $1`, [p])
    expect(after.rows[0].base_rate).toBe(25000)
  })

  it('leaves the record unchanged on rejection, and a reason is required', async () => {
    const p = await seedProperty(db, { code: 'SIL-0009', baseRate: 20000 })
    const r = await as(db, 'stock_manager', () => rpc(db, 'submit_property_change', { p_property: p, p_changes: { base_rate: 5000, place: 'Typo Road' } }))
    await expect(as(db, 'super_admin', () => rpc(db, 'decide_change_request', { p_request: r.request_id, p_decision: 'reject' }))).rejects.toThrow(/reason/)
    await as(db, 'super_admin', () => rpc(db, 'decide_change_request', { p_request: r.request_id, p_decision: 'reject', p_note: 'Rate too low' }))
    const live = await db.query<any>(`select p.place, r.base_rate::int from public.properties p join public.property_rates r on r.property_id = p.id where p.id = $1`, [p])
    expect(live.rows[0]).toEqual({ place: 'SIL-0009', base_rate: 20000 })
    const log = await db.query<any>(`select outcome, before, after from public.activity_log where action = 'property.change_rejected'`)
    expect(log.rows[0].outcome).toBe('rejected')
    expect(log.rows[0].before).toEqual({ base_rate: 20000, place: 'SIL-0009' })
  })

  it('creates a new property only on approval, with the next estate code', async () => {
    await seedProperty(db, { code: 'JAL-0041' })
    await db.query(`select setval('public.property_code_seq', 41)`)
    const r = await as(db, 'stock_manager', () => rpc(db, 'submit_property_change', {
      p_property: null,
      p_changes: { district_id: 3, place: 'Dhupguri Chowpathy', holding_type: 'hoarding', side_type: 'both', faces_count: 2, width_ft: 30, height_ft: 20, base_rate: 15000 },
    }))
    expect((await db.query(`select count(*)::int n from public.properties`)).rows[0]).toEqual({ n: 1 })
    const d = await as(db, 'super_admin', () => rpc(db, 'decide_change_request', { p_request: r.request_id, p_decision: 'approve' }))
    const { rows } = await db.query<any>(`select code, area_sqft::int from public.properties where id = $1`, [d.property_id])
    expect(rows[0]).toEqual({ code: 'JAL-0042', area_sqft: 600 })
    expect((await db.query(`select count(*)::int n from public.property_faces where property_id = $1`, [d.property_id])).rows[0]).toEqual({ n: 2 })
  })

  it('refuses to approve a request whose property changed underneath it', async () => {
    const p = await seedProperty(db, { code: 'SIL-0010', baseRate: 20000 })
    const r1 = await as(db, 'stock_manager', () => rpc(db, 'submit_property_change', { p_property: p, p_changes: { base_rate: 21000 } }))
    await as(db, 'super_admin', () => rpc(db, 'submit_property_change', { p_property: p, p_changes: { base_rate: 30000 } }))
    await expect(as(db, 'super_admin', () => rpc(db, 'decide_change_request', { p_request: r1.request_id, p_decision: 'approve' }))).rejects.toThrow(/changed after/)
  })

  it('does not let a Stock Manager write the property table directly', async () => {
    const p = await seedProperty(db, { code: 'SIL-0011' })
    await expect(as(db, 'stock_manager', () => db.query(`update public.properties set place = 'x' where id = $1`, [p]))).rejects.toThrow(/permission denied/)
    await expect(as(db, 'stock_manager', () => rpc(db, 'decide_change_request', { p_request: p, p_decision: 'approve' }))).rejects.toThrow(/Permission denied/)
  })
})

describe('8 · money visibility is enforced by the database', () => {
  it('hides booked rates, rent and bank details from Sales, and base rate from View Only', async () => {
    const p = await seedProperty(db, { code: 'SIL-0012', baseRate: 20000 })
    const f = await faceId(db, p, 'A')
    const r = await book('sales', { p_client: elegant, p_property: p, p_face: f, p_start: '2027-01-01', p_end: '2027-01-31', p_monthly_rate: 17500 })
    await db.query(`insert into public.landlords (code, name) values ('LL-0001', 'Sandip Ghosh')`)
    await db.query(`insert into public.landlord_bank_accounts (landlord_id, account_number) select id, '123456789' from public.landlords`)

    const count = (sql: string) => db.query<any>(sql).then((x) => x.rows.length)
    for (const role of ['sales', 'stock_manager', 'view_only'] as const) {
      await as(db, role, async () => {
        expect(await count('select * from public.booking_financials')).toBe(0)
        expect(await count('select * from public.landlord_bank_accounts')).toBe(0)
        expect(await count('select * from public.activity_log_money')).toBe(0)
      })
    }
    await as(db, 'sales', async () => expect(await count('select * from public.property_rates')).toBe(1))
    await as(db, 'view_only', async () => expect(await count('select * from public.property_rates')).toBe(0))
    await as(db, 'super_admin', async () => {
      const { rows } = await db.query<any>('select monthly_rate::int from public.booking_financials where booking_id = $1', [r.booking_id])
      expect(rows[0].monthly_rate).toBe(17500)
    })
    await expect(as(db, 'sales', () => db.query(`insert into public.booking_financials (booking_id, monthly_rate) values ($1, 1)`, [r.booking_id]))).rejects.toThrow(/permission denied/)
  })

  it('gives a deactivated user no access at all', async () => {
    await seedProperty(db, { code: 'SIL-0013' })
    await db.query(`update public.profiles set active = false where user_id = $1`, [USERS.sales])
    await as(db, 'sales', async () => {
      expect((await db.query('select * from public.properties')).rows).toHaveLength(0)
    })
  })
})

describe('9 · vacancy data', () => {
  it('exposes no money columns in the overview the vacancy PDF is built from', async () => {
    const { rows } = await db.query<any>(`select column_name from information_schema.columns where table_name = 'property_overview'`)
    const cols = rows.map((r: any) => r.column_name)
    for (const banned of ['monthly_rate', 'total_amount', 'rent_paid_out', 'profit', 'base_rate']) expect(cols).not.toContain(banned)
  })
})

describe('10 · disputes', () => {
  it('takes a disputed property out of sale and into the register', async () => {
    const p = await seedProperty(db, { code: 'COB-0014' })
    const f = await faceId(db, p, 'A')
    await as(db, 'stock_manager', () => rpc(db, 'raise_dispute', { p_property: p, p_reason_code: 'ownership_contested', p_reason_text: 'Two owners claim the land' }))
    expect((await propertyState(db, p)).status).toBe('disputed')
    const r = await book('sales', { p_client: elegant, p_property: p, p_face: f, p_start: '2027-01-01', p_end: '2027-01-31' })
    expect(r).toMatchObject({ ok: false, reason: 'disputed' })
    await expect(as(db, 'stock_manager', () => rpc(db, 'resolve_dispute', { p_dispute: p, p_resolution: 'x' }))).rejects.toThrow(/Permission denied/)
    const d = await db.query<any>(`select id from public.disputes`)
    await as(db, 'super_admin', () => rpc(db, 'resolve_dispute', { p_dispute: d.rows[0].id, p_resolution: 'Agreement signed with the rightful owner' }))
    expect((await propertyState(db, p)).status).toBe('available')
    expect((await db.query(`select status from public.disputes`)).rows).toEqual([{ status: 'resolved' }])
  })
})

describe('12 · pooled inventory (poles and kiosks)', () => {
  it('treats 75 of 286 poles as 75, leaving 211 sellable', async () => {
    const p = await seedProperty(db, { code: 'DAR-0418', type: 'kiosk', side: 'both', faces: 2, quantity: 286 })
    const pool = await faceId(db, p, 'POOL')
    expect((await book('sales', { p_client: elegant, p_property: p, p_face: pool, p_start: '2027-01-01', p_end: '2027-06-30', p_units: 75 })).ok).toBe(true)
    const s = await propertyState(db, p, '2027-02-01')
    expect(s).toMatchObject({ status: 'partly_booked', units_total: 286, units_free: 211 })
    expect((await book('sales', { p_client: srmb, p_property: p, p_face: pool, p_start: '2027-03-01', p_end: '2027-04-30', p_units: 211 })).ok).toBe(true)
    const over = await book('sales', { p_client: srmb, p_property: p, p_face: pool, p_start: '2027-04-15', p_end: '2027-05-15', p_units: 1 })
    expect(over).toMatchObject({ ok: false, reason: 'overlap', earliest_start: '2027-05-01' })
    // non-overlapping pool bookings do not add up against each other
    expect((await book('sales', { p_client: srmb, p_property: p, p_face: pool, p_start: '2027-05-01', p_end: '2027-05-31', p_units: 211 })).ok).toBe(true)
  })
})

describe('audit trail', () => {
  it('cannot be edited or deleted by anyone', async () => {
    await seedProperty(db, { code: 'SIL-0015', baseRate: 1 })
    await db.query(`select app.log('test', 'property', null, 'x')`)
    await expect(db.query(`update public.activity_log set summary = 'tampered'`)).rejects.toThrow(/append-only/)
    await expect(db.query(`delete from public.activity_log`)).rejects.toThrow(/append-only/)
  })

  it('stops an owner approving their own request', async () => {
    const p = await seedProperty(db, { code: 'SIL-0016' })
    const { rows } = await db.query<any>(
      `insert into public.property_change_requests (kind, property_id, proposed, base_snapshot, submitted_by) values ('update', $1, '{"place":"x"}', '{"place":"SIL-0016"}', $2) returning id`,
      [p, USERS.super_admin])
    await expect(as(db, 'super_admin', () => rpc(db, 'decide_change_request', { p_request: rows[0].id, p_decision: 'approve' }))).rejects.toThrow(/own request/)
  })
})

describe('undated imported bookings', () => {
  it('block the face until dates are filled in, then free it after the end date', async () => {
    const p = await seedProperty(db, { code: 'JAL-0017' })
    const f = await faceId(db, p, 'A')
    const { rows } = await db.query<any>(
      `insert into public.bookings (property_id, face_id, client_id, client_name_snapshot, origin) values ($1,$2,$3,'Elegant','import') returning id`, [p, f, elegant])
    const s = await propertyState(db, p)
    expect(s).toMatchObject({ status: 'booked', dates_pending: true, free_from: null })
    expect((await book('sales', { p_client: srmb, p_property: p, p_face: f, p_start: '2028-01-01', p_end: '2028-01-31' })).ok).toBe(false)
    await as(db, 'sales', () => rpc(db, 'set_booking_dates', { p_booking: rows[0].id, p_start: '2026-04-01', p_end: '2026-12-31' }))
    expect((await propertyState(db, p)).free_from).toBe('2027-01-01')
    expect((await book('sales', { p_client: srmb, p_property: p, p_face: f, p_start: '2027-01-01', p_end: '2027-01-31' })).ok).toBe(true)
  })
})

describe('dashboard, client value and reconciliation', () => {
  it('computes the dashboard from live records and keeps client value admin-only', async () => {
    const p = await seedProperty(db, { code: 'SIL-0020', baseRate: 10000 })
    const f = await faceId(db, p, 'A')
    await book('sales', { p_client: elegant, p_property: p, p_face: f, p_start: '2026-01-01', p_end: '2026-12-31', p_monthly_rate: 12000 })
    const s = await as(db, 'view_only', () => rpc(db, 'estate_summary', {}))
    expect(s).toMatchObject({ total: 1, by_status: { booked: 1 }, no_gps: 1 })
    await expect(as(db, 'sales', () => rpc(db, 'client_value', { p_from: '2026-01-01', p_to: '2026-06-30' }))).rejects.toThrow(/Permission denied/)
    const { rows } = await as(db, 'super_admin', () => db.query<any>(`select value::int from public.client_value('2026-01-01', '2026-06-30')`))
    expect(rows[0].value).toBeGreaterThan(70000) // ~6 months × 12,000, pro-rated by day
    expect(rows[0].value).toBeLessThan(73000)
  })

  it('blocks new bookings on a property flagged for reconciliation until the owner clears it', async () => {
    const p = await seedProperty(db, { code: 'DAR-0021', type: 'kiosk', quantity: 386 })
    await db.query(`update public.properties set needs_reconciliation = true where id = $1`, [p])
    const pool = await faceId(db, p, 'POOL')
    expect(await book('sales', { p_client: elegant, p_property: p, p_face: pool, p_start: '2027-01-01', p_end: '2027-01-31', p_units: 10 }))
      .toMatchObject({ ok: false, reason: 'needs_reconciliation' })
    await expect(as(db, 'stock_manager', () => rpc(db, 'clear_reconciliation', { p_property: p, p_note: 'x' }))).rejects.toThrow(/Permission denied/)
    await as(db, 'super_admin', () => rpc(db, 'clear_reconciliation', { p_property: p, p_note: 'Counted 386 poles on site; allocations confirmed with clients' }))
    expect((await book('sales', { p_client: elegant, p_property: p, p_face: pool, p_start: '2027-01-01', p_end: '2027-01-31', p_units: 10 })).ok).toBe(true)
  })

  it('logs vacancy exports and refuses them to roles without the permission', async () => {
    await as(db, 'sales', () => rpc(db, 'log_export', { p_kind: 'vacancy_pdf', p_count: 12, p_filters: { district: 'Siliguri' } }))
    await expect(as(db, 'view_only', () => rpc(db, 'log_export', { p_kind: 'vacancy_pdf', p_count: 1, p_filters: {} }))).rejects.toThrow(/Permission denied/)
    expect((await db.query(`select count(*)::int n from public.activity_log where action = 'export.vacancy_pdf'`)).rows[0]).toEqual({ n: 1 })
  })
})
