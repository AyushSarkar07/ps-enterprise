// Sends the import, as data, to the temporary one-time gate (public.import_master_gate) over the
// REST API, for projects where no direct Postgres connection string is available. The gate checks
// and burns its token, then app.import_master_data() writes everything in one transaction.
//   npx tsx scripts/import/send-via-gate.ts --file <template.xlsx> --token-file <path>
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { buildImportPayload } from './build-sql'
import { normalizeTemplate } from './normalize'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : undefined }
const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))

async function main() {
  const file = arg('file')!
  const token = readFileSync(arg('token-file')!, 'utf8').trim()
  const buf = readFileSync(file)
  const payload = buildImportPayload(normalizeTemplate(buf), {
    sourceFile: basename(file), sha256: createHash('sha256').update(buf).digest('hex'), importDate: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
  })
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/import_master_gate`, {
    method: 'POST',
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token, p_payload: payload }),
  })
  const text = await res.text()
  console.log(res.status, text.slice(0, 500))
  if (res.ok) console.log(`Import job ${payload.job.id} committed`)
  else process.exit(1)
}
main().catch((e) => { console.error(e.message); process.exit(1) })
