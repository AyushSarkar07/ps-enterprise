import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer'
import { NextResponse, type NextRequest } from 'next/server'
import { getAvailability, type AvailableRow } from '@/lib/availability'
import { fmtDate, fmtSize, LIGHTING_LABEL } from '@/lib/format'
import { getSession } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const runtime = 'nodejs'
const MAX_PAGES = 200

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 11, fontFamily: 'Helvetica', color: '#1f2328' },
  head: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 2, borderBottomColor: '#0f5e5a', paddingBottom: 8, marginBottom: 14 },
  brand: { fontSize: 16, fontFamily: 'Helvetica-Bold', color: '#0f5e5a' },
  sub: { fontSize: 9, color: '#5b636e' },
  photo: { width: '100%', height: 300, objectFit: 'cover', marginBottom: 14, backgroundColor: '#f6f7f9' },
  nophoto: { width: '100%', height: 300, marginBottom: 14, backgroundColor: '#f6f7f9', alignItems: 'center', justifyContent: 'center' },
  code: { fontSize: 20, fontFamily: 'Helvetica-Bold', marginBottom: 2 },
  place: { fontSize: 13, marginBottom: 12 },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#e3e6ea', paddingVertical: 5 },
  k: { width: 130, color: '#5b636e' },
  v: { flex: 1 },
  price: { marginTop: 14, padding: 10, backgroundColor: '#e5f1f0', flexDirection: 'row', justifyContent: 'space-between' },
  priceV: { fontSize: 14, fontFamily: 'Helvetica-Bold', color: '#0f5e5a' },
  foot: { position: 'absolute', bottom: 24, left: 36, right: 36, fontSize: 8, color: '#5b636e', flexDirection: 'row', justifyContent: 'space-between' },
})

const rupees = (n: number | null | undefined) => (n == null ? 'On request' : 'Rs. ' + Number(n).toLocaleString('en-IN') + ' / month')

function Sheet({ r, photo, rate, date, i, n }: { r: AvailableRow; photo: Buffer | null; rate: number | null | undefined; date: string; i: number; n: number }) {
  const rows: [string, string][] = [
    ['District', r.district], ['Location', [r.place, r.landmark].filter(Boolean).join(' · ')], ['Holding type', r.holding_type_label],
    ['Dimensions', fmtSize(r.width_ft, r.height_ft, r.size_note) + (r.area_sqft ? ` (${Number(r.area_sqft).toLocaleString('en-IN')} sq ft)` : '')],
    ['Lighting', LIGHTING_LABEL[r.lighting] ?? r.lighting], ['Side', r.side_type === 'both' ? `Both sides (${r.faces_free} of ${r.faces_total} faces free)` : 'One side'],
  ]
  if (r.units_total > r.faces_total) rows.push(['Units free', `${r.units_free} of ${r.units_total}`])
  return (
    <Page size="A4" style={s.page}>
      <View style={s.head}>
        <View><Text style={s.brand}>P.S. Enterprise</Text><Text style={s.sub}>Outdoor media · North Bengal &amp; Sikkim</Text></View>
        <View><Text style={[s.sub, { textAlign: 'right' }]}>Vacancy list</Text><Text style={[s.sub, { textAlign: 'right' }]}>{date}</Text></View>
      </View>
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      {photo ? <Image src={photo} style={s.photo} /> : <View style={s.nophoto}><Text style={s.sub}>Photo to follow</Text></View>}
      <Text style={s.code}>{r.code}</Text>
      <Text style={s.place}>{r.place}</Text>
      {rows.map(([k, v]) => <View key={k} style={s.row}><Text style={s.k}>{k}</Text><Text style={s.v}>{v}</Text></View>)}
      <View style={s.price}><Text>Base rental</Text><Text style={s.priceV}>{rupees(rate)}</Text></View>
      <View style={s.foot} fixed><Text>Subject to availability at the time of confirmation.</Text><Text>{i} / {n}</Text></View>
    </Page>
  )
}

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session?.can('vacancy.export')) return NextResponse.json({ error: 'Not allowed' }, { status: 403 })
  const supabase = await supabaseServer()
  const sp = Object.fromEntries(request.nextUrl.searchParams.entries())
  const { rows: all, error } = await getAvailability(supabase, sp)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const rows = all.slice(0, MAX_PAGES)
  if (!rows.length) return NextResponse.json({ error: 'Nothing is free for these filters' }, { status: 404 })
  const ids = rows.map((r) => r.id)

  // Only the base rate is read here. Booked rates and profit live in tables this query never touches.
  const [{ data: rates }, { data: photos }] = await Promise.all([
    supabase.from('property_rates').select('property_id, base_rate').in('property_id', ids),
    supabase.from('property_photos').select('property_id, storage_path, uploaded_at').in('property_id', ids).order('uploaded_at', { ascending: false }),
  ])
  const rateOf = new Map((rates ?? []).map((r) => [r.property_id, r.base_rate as number | null]))
  const latest = new Map<string, string>()
  for (const p of photos ?? []) if (!latest.has(p.property_id)) latest.set(p.property_id, p.storage_path)
  const signed = latest.size ? (await supabase.storage.from('property-photos').createSignedUrls([...latest.values()], 300)).data ?? [] : []
  const urlOf = new Map(signed.map((x) => [x.path, x.signedUrl]))
  const bytes = new Map<string, Buffer>()
  await Promise.all([...latest.entries()].map(async ([pid, path]) => {
    const url = urlOf.get(path)
    if (!url) return
    const res = await fetch(url)
    if (res.ok) bytes.set(pid, Buffer.from(await res.arrayBuffer()))
  }))

  const date = fmtDate(new Date().toISOString())
  const pdf = await renderToBuffer(
    <Document title="P.S. Enterprise · Vacancy list" author="P.S. Enterprise" creator="PS Enterprise">
      {rows.map((r, i) => <Sheet key={r.id} r={r} photo={bytes.get(r.id) ?? null} rate={rateOf.get(r.id)} date={date} i={i + 1} n={rows.length} />)}
    </Document>,
  )
  await supabase.rpc('log_export', { p_kind: 'vacancy_pdf', p_count: rows.length, p_filters: sp }).then(() => undefined, () => undefined)
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="PS-Enterprise-vacancy-${new Date().toISOString().slice(0, 10)}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
