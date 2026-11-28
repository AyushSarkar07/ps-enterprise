import type { Metadata, Viewport } from 'next'
import { Bricolage_Grotesque, Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })
const grotesk = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-grotesk', display: 'swap', weight: ['500', '600', '700', '800'] })

export const metadata: Metadata = {
  title: { default: 'PS Enterprise', template: '%s · PS Enterprise' },
  description: 'Outdoor media operations for P.S. Enterprise',
  robots: { index: false, follow: false },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0d2b29' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${grotesk.variable}`}>
      <body>{children}</body>
    </html>
  )
}
