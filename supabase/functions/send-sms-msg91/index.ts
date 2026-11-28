// Supabase Auth "Send SMS" hook → MSG91. Supabase generates the OTP and calls this function;
// we deliver it through MSG91's DLT-registered OTP template. Supabase still verifies the code.
//
// Secrets (Edge Functions → Secrets):
//   SEND_SMS_HOOK_SECRET   from Auth → Hooks → Send SMS (starts with v1,whsec_)
//   MSG91_AUTH_KEY         MSG91 dashboard → Authkey
//   MSG91_TEMPLATE_ID      the DLT-approved OTP template; its variable must be ##OTP##
//
// Deploy without JWT verification (the hook signs its own requests):
//   supabase functions deploy send-sms-msg91 --no-verify-jwt
// Then Auth → Hooks → Send SMS → HTTPS → https://<project>.supabase.co/functions/v1/send-sms-msg91
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const fail = (http_code: number, message: string) => json({ error: { http_code, message } }, http_code)

Deno.serve(async (req) => {
  const secret = Deno.env.get('SEND_SMS_HOOK_SECRET')
  const authKey = Deno.env.get('MSG91_AUTH_KEY')
  const templateId = Deno.env.get('MSG91_TEMPLATE_ID')
  if (!secret || !authKey || !templateId) return fail(500, 'SMS hook is not configured')

  let user: { phone: string }, sms: { otp: string }
  try {
    const payload = await req.text()
    ;({ user, sms } = new Webhook(secret.replace('v1,whsec_', '')).verify(payload, Object.fromEntries(req.headers)) as any)
  } catch {
    return fail(401, 'Invalid hook signature')
  }

  // Supabase passes the phone as digits without "+", e.g. 919800000001.
  const mobile = user.phone.replace(/\D/g, '')
  if (!/^91\d{10}$/.test(mobile)) return fail(400, 'Only Indian mobile numbers are supported')

  const url = new URL('https://control.msg91.com/api/v5/otp')
  url.searchParams.set('template_id', templateId)
  url.searchParams.set('mobile', mobile)
  url.searchParams.set('otp', sms.otp)
  url.searchParams.set('otp_expiry', '5')

  const res = await fetch(url, { method: 'POST', headers: { authkey: authKey, 'Content-Type': 'application/json' } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || body.type !== 'success') {
    console.error('MSG91 send failed', res.status, body.message)   // never log the OTP or the number
    return fail(502, `SMS could not be sent: ${body.message ?? res.status}`)
  }
  return json({})
})
