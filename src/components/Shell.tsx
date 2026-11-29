'use client'
import clsx from 'clsx'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import type { NavCount, NavIcon, NavItem } from '@/lib/nav'
import { Hills, Mark } from './Brand'

export function Shell({ nav, counts, user, viewer = false, children }: {
  nav: NavItem[]; counts: Record<string, NavCount>; user: { name: string; role: string }; viewer?: boolean; children: React.ReactNode
}) {
  const path = usePathname()
  const [open, setOpen] = useState(false)
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href))
  const groups = ['Estate', 'Sales', 'Control'] as const
  const here = [...nav].sort((a, b) => b.href.length - a.href.length).find((n) => active(n.href))
  const links = (
    <nav className="flex flex-col gap-4 px-3 py-4">
      {groups.map((g) => {
        const items = nav.filter((n) => n.group === g)
        if (!items.length) return null
        return (
          <div key={g}>
            <div className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-rail-ink/50">{g}</div>
            <div className="flex flex-col gap-0.5">
              {items.map((n) => {
                const c = counts[n.href]
                const on = active(n.href)
                return (
                  <Link key={n.href} href={n.href} onClick={() => setOpen(false)} title={c?.hint}
                    className={clsx('group relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors',
                      on ? 'bg-white/10 font-medium text-white' : 'text-rail-ink hover:bg-white/5 hover:text-white')}>
                    {on && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-accent" />}
                    <Icon name={n.icon} className={on ? 'text-accent' : 'text-rail-ink/70 group-hover:text-rail-ink'} />
                    <span className="flex-1">{n.label}</span>
                    {c && c.n > 0 && <CountPill c={c} />}
                  </Link>
                )
              })}
            </div>
          </div>
        )
      })}
    </nav>
  )
  return (
    <div className="min-h-screen md:grid md:grid-cols-[232px_1fr]">
      <aside className="relative hidden bg-rail md:sticky md:top-0 md:flex md:h-screen md:flex-col md:self-start">
        <Brand />
        <div className="relative z-10 flex-1 overflow-y-auto">{links}</div>
        <Hills className="pointer-events-none h-16 w-full shrink-0" />
        <div className="relative z-10 bg-[#0f2e2b]"><UserBox user={user} viewer={viewer} /></div>
      </aside>

      <header className="sticky top-0 z-[1000] flex h-[52px] items-center justify-between bg-rail px-4 md:hidden">
        <Brand compact />
        <button className="rounded-md border border-white/15 px-3 py-1.5 text-[13px] font-medium text-white" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? 'Close' : 'Menu'}
        </button>
      </header>
      {open && (
        <div className="fixed inset-x-0 top-[52px] bottom-0 z-[1000] flex flex-col overflow-y-auto bg-rail md:hidden">
          <div className="flex-1">{links}</div>
          <UserBox user={user} viewer={viewer} />
        </div>
      )}

      <main className="min-h-screen min-w-0 px-4 py-5 md:px-8 md:py-7">
        {here && (
          <div className="eyebrow mb-1.5 flex items-center gap-1.5 text-st-available-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />{here.group}<span className="text-muted/60">/</span><span className="text-muted">{here.label}</span>
          </div>
        )}
        {children}
      </main>
    </div>
  )
}

function CountPill({ c }: { c: NavCount }) {
  const tone = {
    neutral: 'bg-white/10 text-rail-ink',
    ok: 'bg-accent/20 text-accent',
    warn: 'bg-[#f08c3a]/20 text-[#ffb27a]',
    danger: 'bg-st-disputed/25 text-[#ff9b9a]',
  }[c.tone]
  return <span className={clsx('num rounded-full px-2 py-px text-[11px] font-semibold', tone)}>{c.n.toLocaleString('en-IN')}</span>
}

/** The brand mark: an eye whose pupil is the marigold "open to sell" dot. */
function Brand({ compact }: { compact?: boolean }) {
  return (
    <Link href="/" className={clsx('flex items-center gap-2.5', compact ? '' : 'border-b border-white/10 px-5 py-4')}>
      <Mark size={compact ? 28 : 32} />
      <div className="leading-tight">
        <div className="font-display text-[17px] font-bold tracking-tight text-white">PS Enterprise</div>
        {!compact && <div className="text-[11px] text-rail-ink/70">Outdoor media</div>}
      </div>
    </Link>
  )
}

function UserBox({ user, viewer }: { user: { name: string; role: string }; viewer: boolean }) {
  const initials = user.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
  return (
    <div className="flex items-center gap-2.5 border-t border-white/10 px-5 py-3.5 text-[12px]">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent font-display text-[12px] font-bold text-rail">{initials}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-white">{user.name}</div>
        <div className="text-rail-ink/70">{user.role}</div>
      </div>
      {viewer ? (
        <Link href="/login" className="rounded bg-accent px-2 py-1 font-semibold text-rail hover:brightness-110">Staff sign in</Link>
      ) : (
        <form action="/auth/signout" method="post">
          <button className="rounded px-2 py-1 text-rail-ink hover:bg-white/10 hover:text-white">Sign out</button>
        </form>
      )}
    </div>
  )
}

const ICON_PATHS: Record<NavIcon, string> = {
  overview: 'M3 13h7V3H3zM14 21h7V11h-7zM3 21h7v-4H3zM14 7h7V3h-7z',
  properties: 'M4 20V9l8-5 8 5v11M9 20v-6h6v6',
  availability: 'M4 12l5 5L20 6',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  bookings: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4',
  clients: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM21 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  landlords: 'M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2',
  approvals: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  disputes: 'M12 3 2 20h20L12 3zM12 10v4M12 17h.01',
  quality: 'M12 3l8 4v5c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V7l8-4z',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4.9a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.5a7 7 0 0 0-2 1.2l-2.4-.9-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-.9a7 7 0 0 0 2 1.2L10 21h4l.5-2.5a7 7 0 0 0 2-1.2l2.4.9 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
}

export function Icon({ name, className }: { name: NavIcon; className?: string }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={clsx('shrink-0', className)} aria-hidden="true">
      <path d={ICON_PATHS[name]} />
    </svg>
  )
}
