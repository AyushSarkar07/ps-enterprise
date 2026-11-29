import { NextResponse, type NextRequest } from 'next/server'

// The front page's Enter button: remember the visitor has seen it, then open the dashboard.
export function GET(request: NextRequest) {
  const res = NextResponse.redirect(new URL('/', request.url), { status: 303 })
  res.cookies.set('ps_entered', '1', { maxAge: 60 * 60 * 24 * 365, path: '/', sameSite: 'lax', httpOnly: true })
  return res
}
