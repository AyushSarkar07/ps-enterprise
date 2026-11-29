import { Hills, Mark } from '@/components/Brand'
import { isPublicView } from '@/lib/public-view'
import { LoginForm } from './LoginForm'

export const metadata = { title: 'Sign in' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ inactive?: string }> }) {
  const { inactive } = await searchParams
  return (
    <div className="grid min-h-screen md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* The scene: one lit hoarding against the hills at dusk. */}
      <div className="relative flex min-h-[260px] flex-col overflow-hidden bg-rail px-6 py-6 md:px-12 md:py-10">
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-accent/15 blur-2xl" aria-hidden="true" />
        <div className="relative flex items-center gap-2.5">
          <Mark size={34} />
          <div className="font-display text-[18px] font-bold tracking-tight text-white">PS Enterprise</div>
        </div>
        <div className="relative z-10 my-auto max-w-md pt-8 pb-20 md:pt-0 md:pb-44">
          <p className="eyebrow text-accent">Outdoor media · North Bengal &amp; Sikkim</p>
          <h1 className="mt-3 font-display text-[30px] font-bold leading-[1.05] tracking-tight text-white md:text-[44px]">
            Every board.<br />Every face.<br /><span className="text-accent">Always live.</span>
          </h1>
          <p className="mt-4 max-w-sm text-[14px] text-rail-ink/80">Bookings, vacancies, landlords and disputes for the whole estate, in one place.</p>
        </div>
        <Hills className="absolute inset-x-0 bottom-0 h-20 w-full md:h-40" />
        <BoardScene />
      </div>

      <div className="flex items-center justify-center bg-canvas px-4 py-10">
        <div className="w-full max-w-sm">
          <h2 className="font-display text-[24px] font-bold tracking-tight">Sign in</h2>
          <p className="mt-1 mb-6 text-[13px] text-muted">Use the mobile number the owner registered for you. We&apos;ll text a 6-digit code.</p>
          {inactive && <p className="mb-3 rounded-md bg-orange-50 px-2.5 py-2 text-[13px] text-st-flex">Your account is not active. Ask the owner to enable it.</p>}
          <div className="card p-5"><LoginForm /></div>
          {isPublicView()
            ? <p className="mt-6 text-center text-[13px]"><a href="/" className="font-medium text-brand hover:underline">Browse without signing in (read-only) →</a></p>
            : <p className="mt-6 text-center text-[12px] text-muted">Only for P.S. Enterprise staff.</p>}
        </div>
      </div>
    </div>
  )
}

/** A roadside hoarding standing on the front ridge, hidden on narrow screens. */
function BoardScene() {
  return (
    <svg className="absolute bottom-6 right-8 hidden w-[200px] md:block lg:right-12 lg:w-[240px]" viewBox="0 0 270 190" aria-hidden="true">
      <path d="M60 22v-10M135 22v-10M210 22v-10" stroke="#eda100" strokeWidth="3" strokeLinecap="round" />
      <path d="M48 12h24M123 12h24M198 12h24" stroke="#c9dcd8" strokeWidth="3" strokeLinecap="round" />
      <path d="M60 22 40 32M135 22 135 32M210 22 230 32" stroke="#eda100" strokeOpacity="0.35" strokeWidth="14" strokeLinecap="round" />
      <rect x="10" y="30" width="250" height="100" rx="5" fill="#f5f4ef" stroke="#c9dcd8" strokeWidth="4" />
      <rect x="22" y="42" width="226" height="76" rx="2" fill="#eda100" />
      <text x="135" y="78" textAnchor="middle" fontSize="22" fontWeight="800" fill="#0d2b29" fontFamily="var(--font-display), sans-serif">YOUR BRAND</text>
      <text x="135" y="100" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0d2b29" fillOpacity="0.7" fontFamily="var(--font-display), sans-serif" letterSpacing="2">AVAILABLE NOW</text>
      <path d="M70 130v58M200 130v58" stroke="#c9dcd8" strokeWidth="7" />
      <path d="M70 160 200 140M70 140 200 160" stroke="#c9dcd8" strokeOpacity="0.5" strokeWidth="2.5" />
    </svg>
  )
}
