// Runs the real Supabase migrations in an in-process Postgres (PGlite) with a minimal stand-in
// for Supabase's auth schema, so business rules and RLS are tested against actual SQL.
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MIGRATIONS = fileURLToPath(new URL('../../supabase/migrations', import.meta.url))

const SUPABASE_STUB = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, phone text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`

export type Role = 'super_admin' | 'sales' | 'stock_manager' | 'view_only'

export const USERS: Record<Role, string> = {
  super_admin: '00000000-0000-0000-0000-000000000001',
  sales: '00000000-0000-0000-0000-000000000002',
  stock_manager: '00000000-0000-0000-0000-000000000003',
  view_only: '00000000-0000-0000-0000-000000000004',
}

export async function createDb() {
  const db = new PGlite({ extensions: { btree_gist } })
  await db.exec(SUPABASE_STUB)
  for (const f of readdirSync(MIGRATIONS).sort()) {
    if (f.endsWith('_storage.sql')) continue // storage schema only exists on Supabase
    await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'))
  }
  let n = 1
  for (const [role, id] of Object.entries(USERS)) {
    await db.query('insert into auth.users (id, phone) values ($1, $2)', [id, `980000000${n}`])
    await db.query('insert into public.profiles (user_id, full_name, phone, role_key) values ($1, $2, $3, $4)', [
      id, `Test ${role}`, `980000000${n++}`, role,
    ])
  }
  return db
}

/** Run fn as a signed-in user of the given role, exactly as PostgREST would. */
export async function as<T>(db: PGlite, role: Role, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${USERS[role]}', false);`)
  try {
    return await fn()
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
  }
}

export async function rpc<T = any>(db: PGlite, fn: string, args: Record<string, unknown>): Promise<T> {
  const keys = Object.keys(args)
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`
  const res = await db.query<{ r: T }>(sql, keys.map((k) => args[k] as any))
  return res.rows[0].r
}

/** Seed a property directly as the database owner (bypasses approval, used for fixtures only). */
export async function seedProperty(db: PGlite, p: {
  code: string; place?: string; district?: string; type?: string; side?: 'one' | 'both';
  faces?: number; quantity?: number; baseRate?: number
}) {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.properties (code, district_id, place, holding_type, side_type, faces_count, quantity, width_ft, height_ft)
     values ($1, (select id from public.districts where name = $2), $3, $4, $5, $6, $7, 20, 10) returning id`,
    [p.code, p.district ?? 'Siliguri', p.place ?? p.code, p.type ?? 'hoarding', p.side ?? 'one', p.faces ?? 1, p.quantity ?? 1],
  )
  const id = rows[0].id
  await db.query('select app.sync_faces($1)', [id])
  if (p.baseRate != null) await db.query('insert into public.property_rates (property_id, base_rate) values ($1, $2)', [id, p.baseRate])
  return id
}

export async function faceId(db: PGlite, propertyId: string, label: string) {
  const { rows } = await db.query<{ id: string }>('select id from public.property_faces where property_id = $1 and label = $2', [propertyId, label])
  return rows[0].id
}

export async function seedClient(db: PGlite, name: string) {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.clients (code, name) values ('CL-' || lpad(nextval('public.client_code_seq')::text, 4, '0'), $1) returning id`, [name])
  return rows[0].id
}

export async function propertyState(db: PGlite, id: string, asOf?: string) {
  const { rows } = await db.query<any>('select * from public.property_state($1::date) where property_id = $2', [asOf ?? new Date().toISOString().slice(0, 10), id])
  const row = rows[0]
  for (const k of ['free_from', 'booked_until']) if (row[k] instanceof Date) row[k] = row[k].toISOString().slice(0, 10)
  return row
}
