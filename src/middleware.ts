import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { isPublicView, viewerCredentials, viewerEmail } from '@/lib/public-view'

// Refreshes the Supabase session cookie on every request and sends signed-out users to /login.
export async function middleware(request: NextRequest) {
  // The front page comes first: open to everyone, no sign-in. Enter (/enter) remembers it was seen.
  const path = request.nextUrl.pathname
  if (path === '/welcome' || path === '/enter') return NextResponse.next({ request })
  if (path === '/' && !request.cookies.has('ps_entered')) return NextResponse.redirect(new URL('/welcome', request.url))
  let response = NextResponse.next({ request })
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        for (const { name, value } of list) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of list) response.cookies.set(name, value, options)
      },
    },
  })
  let { data: { user } } = await supabase.auth.getUser()
  const isLogin = request.nextUrl.pathname.startsWith('/login')
  // Public read-only access: visitors browse as the View-only "Public viewer"; /login stays open for staff.
  if (!user && !isLogin && isPublicView()) {
    const { data, error } = await supabase.auth.signInWithPassword(viewerCredentials())
    if (!error) user = data.user
  }
  const isViewer = !!user && isPublicView() && user.email === viewerEmail()
  if (!user && !isLogin) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    return NextResponse.redirect(url)
  }
  if (user && isLogin && !isViewer) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    return NextResponse.redirect(url)
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)'],
}
