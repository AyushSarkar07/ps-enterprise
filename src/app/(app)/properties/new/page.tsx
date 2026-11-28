import { PropertyForm } from '@/components/PropertyForm'
import { PageHeader } from '@/components/ui'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Add property' }

export default async function NewProperty() {
  const session = await requirePerm('property.submit_change')
  const { districts, holdingTypes } = await getRefData()
  const { data: landlords } = await (await supabaseServer()).from('landlords').select('id, name, code').order('name')
  return (
    <>
      <PageHeader title="Add property" sub="The property code is assigned when the owner approves (DISTRICT-NNNN, continuing the estate numbering)." />
      <PropertyForm initial={{}} isOwner={session.can('approvals.decide')}
        districts={districts.map((d) => ({ value: String(d.id), label: d.name }))}
        types={holdingTypes.map((t) => ({ value: t.key, label: t.label }))}
        landlords={(landlords ?? []).map((l) => ({ value: l.id, label: `${l.name} (${l.code})` }))} />
    </>
  )
}
