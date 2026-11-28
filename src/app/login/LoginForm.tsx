'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { supabaseBrowser } from '@/lib/supabase/browser'

// Phone + OTP only. shouldCreateUser is false: only numbers the owner has registered can sign in.
export function LoginForm() {
  const router = useRouter()
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const e164 = () => '+91' + phone.replace(/\D/g, '').slice(-10)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (phone.replace(/\D/g, '').length < 10) return setError('Enter a 10-digit mobile number.')
    setBusy(true)
    const { error } = await supabaseBrowser().auth.signInWithOtp({ phone: e164(), options: { shouldCreateUser: false } })
    setBusy(false)
    if (error) return setError(/signups not allowed/i.test(error.message) ? 'This number is not registered. Ask the owner to add you.' : error.message)
    setSent(true)
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const { error } = await supabaseBrowser().auth.verifyOtp({ phone: e164(), token: code.trim(), type: 'sms' })
    setBusy(false)
    if (error) return setError('That code is not valid or has expired.')
    router.replace('/')
    router.refresh()
  }

  return sent ? (
    <form onSubmit={verify} className="space-y-3">
      <div>
        <label className="label" htmlFor="code">Code sent to {e164()}</label>
        <input id="code" className="input tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
          value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
      </div>
      {error && <p className="text-[13px] text-st-disputed">{error}</p>}
      <button className="btn-primary w-full justify-center" disabled={busy || code.trim().length < 6}>{busy ? 'Checking…' : 'Sign in'}</button>
      <button type="button" className="w-full text-[13px] text-brand" onClick={() => { setSent(false); setCode('') }}>Use a different number</button>
    </form>
  ) : (
    <form onSubmit={send} className="space-y-3">
      <div>
        <label className="label" htmlFor="phone">Mobile number</label>
        <div className="flex">
          <span className="rounded-l-md border border-r-0 border-line bg-canvas px-2.5 py-1.5 text-muted">+91</span>
          <input id="phone" className="input rounded-l-none" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
        </div>
      </div>
      {error && <p className="text-[13px] text-st-disputed">{error}</p>}
      <button className="btn-primary w-full justify-center" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
    </form>
  )
}
