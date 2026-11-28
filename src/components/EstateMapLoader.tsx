'use client'
import dynamic from 'next/dynamic'

export interface MapPoint {
  id: string; code: string; place: string; district: string; holding_type_label: string; status: string
  latitude: number | string | null; longitude: number | string | null; width_ft?: number | null; height_ft?: number | null
}

// Leaflet touches `window`, so it only loads in the browser.
const Inner = dynamic(() => import('./EstateMapInner'), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-[13px] text-muted">Loading map…</div>,
})

export function EstateMap({ points, height = 520 }: { points: MapPoint[]; height?: number }) {
  const located = points.filter((p) => p.latitude != null && p.longitude != null)
  return (
    <div style={{ height }} className="relative">
      {located.length === 0
        ? <div className="flex h-full items-center justify-center px-6 text-center text-[13px] text-muted">None of these properties has GPS coordinates yet. They are listed under Location pending.</div>
        : <Inner points={located} />}
    </div>
  )
}
