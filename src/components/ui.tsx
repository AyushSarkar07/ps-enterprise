import clsx from 'clsx'
import Link from 'next/link'
import { STATUS_LABEL } from '@/lib/format'

const STATUS_CLASS: Record<string, string> = {
  available: 'text-st-available-ink bg-accent-soft border-[#f3d27a]',
  partly_booked: 'text-st-partly-ink bg-[#efedfc] border-[#cfc8f3]',
  booked: 'text-st-booked-ink bg-brand-soft border-[#b9ddd6]',
  disputed: 'text-st-disputed-ink bg-[#fdecec] border-[#f5c2c1]',
  maintenance: 'text-st-maintenance bg-[#f6f0e4] border-[#e2d3b4]',
  construction: 'text-st-construction bg-[#f0f1f1] border-[#d9dcdc]',
}

/** Chart fills. Validated as a set for colour-blind separation; labels always accompany them. */
export const STATUS_COLOR: Record<string, string> = {
  booked: '#00897b', partly_booked: '#6250d6', available: '#eda100', disputed: '#e34948', maintenance: '#8a6d3b', construction: '#7b8584',
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] font-medium whitespace-nowrap', STATUS_CLASS[status] ?? 'border-line')}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_COLOR[status] ?? 'currentColor' }} />
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}

export function Tag({ tone = 'neutral', children }: { tone?: 'neutral' | 'warn' | 'danger' | 'info' | 'ok'; children: React.ReactNode }) {
  const c = { neutral: 'bg-canvas text-muted border-line', warn: 'bg-orange-50 text-st-flex border-orange-200', danger: 'bg-red-50 text-st-disputed border-red-200', info: 'bg-[#efedfc] text-st-partly-ink border-[#cfc8f3]', ok: 'bg-green-50 text-ok border-green-200' }[tone]
  return <span className={clsx('inline-flex items-center rounded border px-1.5 py-0.5 text-[12px] whitespace-nowrap', c)}>{children}</span>
}

export function AdminOnly() {
  return <span title="Visible to the Super Admin only" className="ml-1 rounded bg-brand-soft px-1 text-[10px] font-semibold uppercase tracking-wide text-brand">Admin</span>
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="h1">{title}</h1>
        {sub && <p className="mt-0.5 text-[13px] text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-10 text-center text-[13px] text-muted">{children}</div>
}

export function ErrorNote({ error }: { error: { message: string } | null | undefined }) {
  if (!error) return null
  return <div className="card mb-3 border-red-200 bg-red-50 px-3 py-2 text-[13px] text-st-disputed">Could not load data: {error.message}</div>
}

export function Pager({ page, pageSize, total, params }: { page: number; pageSize: number; total: number; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const href = (p: number) => '?' + new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>, page: String(p) }).toString()
  return (
    <div className="flex items-center justify-between px-3 py-2 text-[13px] text-muted">
      <span>{total.toLocaleString('en-IN')} records · page {page} of {pages}</span>
      <span className="flex gap-2">
        {page > 1 ? <Link className="btn" href={href(page - 1)}>Previous</Link> : <span className="btn opacity-40">Previous</span>}
        {page < pages ? <Link className="btn" href={href(page + 1)}>Next</Link> : <span className="btn opacity-40">Next</span>}
      </span>
    </div>
  )
}

export function Stat({ label, value, href, tone, note }: { label: string; value: number | string; href?: string; tone?: string; note?: string }) {
  const body = (
    <div className="card h-full px-4 py-3.5 transition hover:-translate-y-0.5 hover:border-accent hover:shadow-[0_10px_24px_-14px_rgba(13,43,41,0.4)]">
      <div className="flex items-center gap-1.5 text-[12px] text-muted">
        {tone && <span className="h-2 w-2 rounded-full" style={{ background: tone }} />}{label}
      </div>
      <div className="num mt-1.5 text-[30px] font-bold leading-none">{typeof value === 'number' ? value.toLocaleString('en-IN') : value}</div>
      {note && <div className="mt-1.5 text-[12px] text-muted">{note}</div>}
    </div>
  )
  return href ? <Link href={href} className="block">{body}</Link> : body
}
