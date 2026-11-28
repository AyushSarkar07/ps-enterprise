/* The PS Enterprise identity: a hoarding on two posts, lit from above, with the hills of North Bengal behind. */

/** The mark: a marigold hoarding panel on two posts with three lamps above. */
export function Mark({ size = 30, ink = '#0d2b29', post = '#c9dcd8' }: { size?: number; ink?: string; post?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M9 4.5v2.5M16 4.5v2.5M23 4.5v2.5" stroke="#eda100" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="3" y="8" width="26" height="14" rx="2" fill="#eda100" />
      <text x="16" y="18.6" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={ink} fontFamily="var(--font-display), sans-serif" letterSpacing="0.3">PS</text>
      <path d="M10 22v8M22 22v8" stroke={post} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

/** Layered hill silhouettes, the Himalayan foothills seen from Siliguri. Purely decorative. */
export function Hills({ className, tones = ['#163f3b', '#12352f', '#0f2e2b'] }: { className?: string; tones?: [string, string, string] | string[] }) {
  return (
    <svg className={className} viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 70 L40 48 L70 60 L110 30 L150 55 L185 38 L230 62 L270 26 L310 52 L350 40 L400 58 V120 H0Z" fill={tones[0]} />
      <path d="M0 88 L50 70 L95 84 L140 62 L190 82 L240 66 L290 86 L335 68 L400 80 V120 H0Z" fill={tones[1]} />
      <path d="M0 104 L60 92 L120 102 L180 90 L250 104 L320 94 L400 100 V120 H0Z" fill={tones[2]} />
    </svg>
  )
}
