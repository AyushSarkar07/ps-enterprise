import { notFound } from 'next/navigation'
import { ClientForm } from '@/components/ClientForm'
import { PageHeader } from '@/components/ui'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'
import { supabaseServer } from '@/lib/supabase/server'

export const metadata = { title: 'Edit client' }

export default async function EditClient({ params }: { params: Promise<{ id: string }> }) {
  await requirePerm('client.edit')
  const { id } = await params
  const [{ segments }, { data: client }] = await Promise.all([getRefData(), (await supabaseServer()).from('clients').select('*').eq('id', id).maybeSingle()])
  if (!client) notFound()
  return (
    <>
      <PageHeader title={`Edit ${client.name}`} sub="Existing bookings keep the client name they were made under." />
      <ClientForm client={client} segments={segments} />
    </>
  )
}
