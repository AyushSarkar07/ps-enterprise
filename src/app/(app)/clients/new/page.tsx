import { ClientForm } from '@/components/ClientForm'
import { PageHeader } from '@/components/ui'
import { getRefData } from '@/lib/refdata'
import { requirePerm } from '@/lib/session'

export const metadata = { title: 'Add client' }

export default async function NewClient() {
  await requirePerm('client.edit')
  const { segments } = await getRefData()
  return (
    <>
      <PageHeader title="Add client" sub="Check the client list first: names are matched exactly, so “Shyam Steel” and “SHYAM STEEL” would be two clients." />
      <ClientForm segments={segments} />
    </>
  )
}
