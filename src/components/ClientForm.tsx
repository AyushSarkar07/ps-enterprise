import { ActionForm } from './ActionForm'
import { saveClient } from '@/lib/actions'
import type { Segment } from '@/lib/refdata'

export function ClientForm({ client, segments }: { client?: Record<string, any>; segments: Segment[] }) {
  const v = (k: string) => client?.[k] ?? ''
  return (
    <div className="card max-w-3xl p-3">
      <ActionForm action={saveClient} hidden={{ client_id: client?.id }} submit={client ? 'Save client' : 'Create client'} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="label">Client name *</label><input name="name" required defaultValue={v('name')} className="input" /></div>
        <div><label className="label">Segment</label>
          <select name="segment_id" defaultValue={v('segment_id')} className="input">
            <option value="">Not assigned</option>
            {segments.filter((s) => s.active || s.id === client?.segment_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></div>
        <div className="flex items-end gap-4 pb-1.5">
          <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="is_agency" defaultChecked={!!client?.is_agency} /> Agency</label>
          {client && <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="active" defaultChecked={client.active} /> Active</label>}
        </div>
        <div><label className="label">Contact person</label><input name="contact_person" defaultValue={v('contact_person')} className="input" /></div>
        <div><label className="label">Phone</label><input name="phone" inputMode="tel" defaultValue={v('phone')} className="input" /></div>
        <div><label className="label">Email</label><input name="email" type="email" defaultValue={v('email')} className="input" /></div>
        <div><label className="label">GSTIN</label><input name="gstin" defaultValue={v('gstin')} pattern="[0-9]{2}[A-Za-z0-9]{10}[0-9A-Za-z][Zz][0-9A-Za-z]" title="15-character GSTIN" className="input uppercase" /></div>
        <div><label className="label">PAN</label><input name="pan" defaultValue={v('pan')} pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]" title="10-character PAN" className="input uppercase" /></div>
        <div className="sm:col-span-2"><label className="label">Billing address</label><textarea name="billing_address" rows={2} defaultValue={v('billing_address')} className="input" /></div>
        <div className="sm:col-span-2"><label className="label">Internal remarks</label><textarea name="remarks" rows={2} defaultValue={v('remarks')} className="input" /></div>
      </ActionForm>
    </div>
  )
}
