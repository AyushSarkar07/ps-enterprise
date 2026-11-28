import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['@react-pdf/renderer'],
  // pdfkit loads its built-in fonts (Helvetica etc.) by computed path, which file tracing misses,
  // so the vacancy PDF failed on Vercel with "Cannot find module .../standard-fonts/Helvetica.cjs".
  outputFileTracingIncludes: {
    '/availability/pdf': ['./node_modules/pdfkit/js/standard-fonts/**', './node_modules/@react-pdf/pdfkit/**'],
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()' },
      ],
    }]
  },
}

export default nextConfig
