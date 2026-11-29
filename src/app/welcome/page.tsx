import { Hills, Mark } from '@/components/Brand'

export const metadata = { title: 'Welcome' }

// The front page: one lit hoarding against the hills, and a single way in. No sign-in here.
export default function Welcome() {
  return (
    <main className="relative flex min-h-screen flex-col overflow-hidden bg-rail text-white" style={{ backgroundImage: 'none' }}>
      <div className="absolute left-1/2 top-[18%] h-[420px] w-[420px] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl" aria-hidden="true" />

      <header className="relative z-10 flex items-center gap-2.5 px-6 py-5 md:px-10">
        <Mark size={32} />
        <span className="font-display text-[17px] font-bold tracking-tight">PS Enterprise</span>
      </header>

      <section className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col items-center px-5 pb-44 pt-4 text-center md:pb-56">
        <Board />
        <h1 className="mt-10 font-display text-[34px] font-bold leading-[1.05] tracking-tight md:text-[52px]">
          Every board. Every face. <span className="text-accent">Always live.</span>
        </h1>
        <p className="mt-4 max-w-md text-[15px] text-rail-ink/85">
          The live register of P.S. Enterprise hoardings across North Bengal and Sikkim: what is booked, what is free, and until when.
        </p>
        <a href="/enter" className="mt-8 inline-flex items-center gap-2 rounded-full bg-accent px-7 py-3 font-display text-[16px] font-bold text-rail shadow-[0_10px_30px_-8px_rgba(237,161,0,0.7)] transition hover:-translate-y-0.5 hover:brightness-110">
          Enter <span aria-hidden="true">→</span>
        </a>
      </section>

      <Hills className="absolute inset-x-0 bottom-0 h-40 w-full md:h-56" />
      <p className="absolute inset-x-0 bottom-4 z-10 text-center text-[12px] text-rail-ink/60">Outdoor media · Siliguri</p>
    </main>
  )
}

/** A hoarding whose three lamps switch on one after another. */
function Board() {
  return (
    <svg className="w-[260px] md:w-[340px]" viewBox="0 0 270 170" role="img" aria-label="A lit hoarding">
      <style>{`
        .lamp { opacity: .25; animation: on 2.4s ease-in-out infinite; }
        .lamp:nth-of-type(2) { animation-delay: .4s } .lamp:nth-of-type(3) { animation-delay: .8s }
        @keyframes on { 0%, 15% { opacity: .25 } 35%, 100% { opacity: 1 } }
        @media (prefers-reduced-motion: reduce) { .lamp { animation: none; opacity: 1 } }
      `}</style>
      <g>
        <path className="lamp" d="M60 30 38 44M135 30v14M210 30l22 14" stroke="#eda100" strokeOpacity=".45" strokeWidth="16" strokeLinecap="round" />
      </g>
      <path d="M60 30V18M135 30V18M210 30V18" stroke="#c9dcd8" strokeWidth="3" strokeLinecap="round" />
      <path d="M48 18h24M123 18h24M198 18h24" stroke="#eda100" strokeWidth="4" strokeLinecap="round" />
      <rect x="10" y="40" width="250" height="96" rx="6" fill="#f5f4ef" stroke="#c9dcd8" strokeWidth="4" />
      <rect x="22" y="52" width="226" height="72" rx="3" fill="#eda100" />
      <text x="135" y="86" textAnchor="middle" fontSize="24" fontWeight="800" fill="#0d2b29" fontFamily="var(--font-display), sans-serif">PS ENTERPRISE</text>
      <text x="135" y="108" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0d2b29" fillOpacity=".7" fontFamily="var(--font-display), sans-serif" letterSpacing="2.5">OUTDOOR MEDIA</text>
      <path d="M72 136v34M198 136v34" stroke="#c9dcd8" strokeWidth="7" />
    </svg>
  )
}
