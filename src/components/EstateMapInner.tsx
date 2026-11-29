'use client'
import 'leaflet/dist/leaflet.css'
import Link from 'next/link'
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet'
import { useEffect } from 'react'
import { STATUS_LABEL } from '@/lib/format'
import type { MapPoint } from './EstateMapLoader'

const COLOR: Record<string, string> = {
  available: '#1a7f37', partly_booked: '#0969da', booked: '#3b4a5e', disputed: '#cf222e', maintenance: '#9a6700', construction: '#6e7781',
}

function Fit({ points }: { points: MapPoint[] }) {
  const map = useMap()
  useEffect(() => {
    const ll = points.map((p) => [Number(p.latitude), Number(p.longitude)] as [number, number])
    if (ll.length === 1) map.setView(ll[0], 15)
    else map.fitBounds(ll, { padding: [24, 24] })
  }, [map, points])
  return null
}

export default function EstateMapInner({ points }: { points: MapPoint[] }) {
  return (
    <MapContainer center={[26.72, 88.43]} zoom={9} scrollWheelZoom className="h-full w-full">
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        // OSM refuses tiles without a Referer, and the app's Referrer-Policy (same-origin) strips it.
        referrerPolicy="strict-origin-when-cross-origin" />
      <Fit points={points} />
      {points.map((p) => (
        <CircleMarker key={p.id} center={[Number(p.latitude), Number(p.longitude)]} radius={6}
          pathOptions={{ color: '#fff', weight: 1, fillColor: COLOR[p.status] ?? '#666', fillOpacity: 0.9 }}>
          <Popup>
            <div className="text-[13px]">
              <Link href={`/properties/${p.id}`} className="font-semibold text-brand">{p.code}</Link>
              <div>{p.place}</div>
              <div className="text-muted">{p.district} · {p.holding_type_label}{p.width_ft && p.height_ft ? ` · ${Number(p.width_ft)}×${Number(p.height_ft)}` : ''}</div>
              <div style={{ color: COLOR[p.status] }}>{STATUS_LABEL[p.status]}</div>
            </div>
          </Popup>
        </CircleMarker>
      ))}
    </MapContainer>
  )
}
