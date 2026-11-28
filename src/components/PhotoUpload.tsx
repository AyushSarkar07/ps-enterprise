'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { addPropertyPhoto } from '@/lib/actions'
import { supabaseBrowser } from '@/lib/supabase/browser'

const TYPES = ['image/jpeg', 'image/png', 'image/webp']

// Uploads straight to the private bucket (storage policy checks the permission), then records it.
export function PhotoUpload({ propertyId }: { propertyId: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function onFile(file: File | undefined) {
    if (!file) return
    if (!TYPES.includes(file.type)) return setMsg('Use a JPG, PNG or WebP photo.')
    if (file.size > 10 * 1024 * 1024) return setMsg('Photo is larger than 10 MB.')
    setBusy(true)
    setMsg(null)
    const ext = file.type.split('/')[1].replace('jpeg', 'jpg')
    const path = `${propertyId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
    const { error } = await supabaseBrowser().storage.from('property-photos').upload(path, file, { contentType: file.type, upsert: false })
    if (error) {
      setBusy(false)
      return setMsg(error.message)
    }
    const res = await addPropertyPhoto(propertyId, path, null)
    setBusy(false)
    setMsg(res?.ok ? 'Photo added.' : res?.message ?? 'Could not save the photo.')
    router.refresh()
  }

  return (
    <div className="mt-3 flex items-center gap-2">
      <label className="btn cursor-pointer">
        {busy ? 'Uploading…' : 'Add field photo'}
        <input type="file" accept={TYPES.join(',')} capture="environment" className="hidden" disabled={busy}
          onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {msg && <span className="text-[13px] text-muted">{msg}</span>}
    </div>
  )
}
