// Public read-only access, at the owner's request (29 Nov 2026). With PUBLIC_VIEW=1 a visitor
// who is not signed in is signed in as the "Public viewer" account (View only role: properties,
// bookings, clients, landlords and disputes; no money, no edits). Staff still sign in with their
// phone at /login to work. Every read still goes through the same RLS policies.

export function isPublicView(): boolean {
  return process.env.PUBLIC_VIEW === '1' || process.env.PUBLIC_VIEW === 'true'
}

export function viewerEmail(): string | undefined {
  return process.env.PUBLIC_VIEWER_EMAIL
}

/** The viewer's sign-in, held only in server-side env vars. */
export function viewerCredentials() {
  const email = process.env.PUBLIC_VIEWER_EMAIL
  const password = process.env.PUBLIC_VIEWER_PASSWORD
  if (!email || !password) throw new Error('PUBLIC_VIEW needs PUBLIC_VIEWER_EMAIL and PUBLIC_VIEWER_PASSWORD')
  return { email, password }
}
