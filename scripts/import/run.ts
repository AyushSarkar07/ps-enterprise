// Usage:
//   npm run import:dry -- --file "/path/Drishti-Master-Data-Template.xlsx" [--out reports/]
//   DATABASE_URL=postgres://... npm run import:commit -- --file "/path/....xlsx"
// The dry run writes a reconciliation report and touches no database.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import pg from 'pg'
import { commitImport } from './commit'
import { normalizeTemplate, summarize, type Staged } from './normalize'

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : undefined
}

function report(staged: Staged, file: string) {
  const s = summarize(staged)
  const lines = [
    `# Import preview: ${basename(file)}`, '',
    `Generated ${new Date().toISOString()}. Nothing has been written to the database.`, '',
    '## Records', '', '| Entity | Will import |', '|---|---:|',
    ...Object.entries(s.counts).map(([k, v]) => `| ${k} | ${v} |`), '',
    '## Issues by type', '', '| Severity | Issue | Count |', '|---|---|---:|',
    ...Object.entries(s.byCode).sort((a, b) => ['error', 'warning', 'info'].indexOf(a[1].severity) - ['error', 'warning', 'info'].indexOf(b[1].severity) || b[1].count - a[1].count)
      .map(([code, v]) => `| ${v.severity} | ${code} | ${v.count} |`), '',
    '## Errors and warnings (need a decision)', '',
    ...staged.issues.filter((i) => i.severity !== 'info').map((i) => `- **${i.severity}** \`${i.code}\` ${i.sourceRef}: ${i.message}`), '',
  ]
  return lines.join('\n')
}

async function main() {
  const file = arg('file')
  if (!file) throw new Error('--file is required')
  const buf = readFileSync(file)
  const sha256 = createHash('sha256').update(buf).digest('hex')
  const staged = normalizeTemplate(buf)
  const out = arg('out') ?? 'reports'
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'import-preview.md'), report(staged, file))
  writeFileSync(join(out, 'import-issues.json'), JSON.stringify(staged.issues, null, 2))
  console.log(JSON.stringify(summarize(staged), null, 2))
  console.log(`Report: ${join(out, 'import-preview.md')}`)

  if (process.argv.includes('--commit')) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL is required to commit (Supabase: Project Settings → Database → connection string)')
    const client = new pg.Client({ connectionString: url })
    await client.connect()
    try {
      const { jobId } = await commitImport(client, staged, { sourceFile: basename(file), sha256, importDate: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) })
      console.log(`Committed as import job ${jobId}`)
    } finally {
      await client.end()
    }
  }
}

main().catch((e) => {
  console.error(e.message ?? e)
  process.exit(1)
})
