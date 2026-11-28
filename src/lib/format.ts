const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const num = new Intl.NumberFormat('en-IN')
const day = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const dayTime = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })

export const fmtINR = (v: number | string | null | undefined) => (v == null || v === '' ? '—' : inr.format(Number(v)))
export const fmtNum = (v: number | null | undefined) => (v == null ? '—' : num.format(v))
export const fmtDate = (v: string | null | undefined) => (v ? day.format(new Date(v.length === 10 ? v + 'T00:00:00+05:30' : v)) : '—')
export const fmtDateTime = (v: string | null | undefined) => (v ? dayTime.format(new Date(v)) : '—')
export const fmtSize = (w: number | null, h: number | null, note?: string | null) =>
  note ? note : w && h ? `${Number(w)}×${Number(h)} ft` : '—'

export const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso + 'T00:00:00+05:30').getTime()) / 86_400_000)

export const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
export const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const STATUS_LABEL: Record<string, string> = {
  available: 'Available', partly_booked: 'Partly booked', booked: 'Booked', disputed: 'Disputed',
  maintenance: 'Maintenance', construction: 'Construction',
}
export const LIFECYCLE_LABEL: Record<string, string> = {
  dates_pending: 'Dates pending', upcoming: 'Upcoming', active: 'Active', ended_flex_up: 'Ended · flex up',
  ended: 'Ended', draft: 'Draft', cancelled: 'Cancelled',
}
export const LIGHTING_LABEL: Record<string, string> = { nonlit: 'Non-lit', frontlit: 'Front-lit', backlit: 'Back-lit', led: 'LED' }
export const DISPUTE_REASON: Record<string, string> = {
  ownership_contested: 'Landlord ownership contested', municipal_notice: 'Municipal notice',
  rent_arrears: 'Rent arrears', permission_issue: 'Permission issue', other: 'Other',
}
