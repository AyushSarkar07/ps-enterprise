import { notFound } from 'next/navigation'
import { PropertyForm } from '@/components/PropertyForm'
import { PageHeader } from '@/components/ui'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Edit property' }

export default async function EditProperty({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePerm('property.submit_change')
  const { id } = await params
  const supabase = await supabaseServer()
  const [{ districts, holdingTypes }, { data: p }, { data: rate }, { data: landlords }] = await Promise.all([
    getRefData(),
    supabase.from('properties').select('*').eq('id', id).maybeSingle(),
    supabase.from('property_rates').select('base_rate').eq('property_id', id).maybeSingle(),
    supabase.from('landlords').select('id, name, code').order('name'),
  ])
  if (!p) notFound()
  return (
    <>
      <PageHeader title={`Edit ${p.code}`} sub="Changes to these fields go to the owner for approval." />
      <PropertyForm propertyId={id} isOwner={session.can('approvals.decide')}
        initial={{ ...p, latitude: p.latitude == null ? null : Number(p.latitude), longitude: p.longitude == null ? null : Number(p.longitude),
          width_ft: p.width_ft == null ? null : Number(p.width_ft), height_ft: p.height_ft == null ? null : Number(p.height_ft),
          base_rate: rate?.base_rate == null ? null : Number(rate.base_rate) }}
        districts={districts.map((d) => ({ value: String(d.id), label: d.name }))}
        types={holdingTypes.map((t) => ({ value: t.key, label: t.label }))}
        landlords={(landlords ?? []).map((l) => ({ value: l.id, label: `${l.name} (${l.code})` }))} />
    </>
  )
}
