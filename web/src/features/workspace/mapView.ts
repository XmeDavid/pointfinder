import type { MapRef } from 'react-map-gl/maplibre'

export interface Point { lat: number; lng: number }
interface Area { left: number; top: number; right: number; bottom: number }

/** The part of the map that no bar, card or panel covers, in map pixels. Null when a full sheet hides it. */
export function freeMapArea(box: DOMRect, covers: DOMRect[]): Area | null {
  const area = { left: 0, top: 0, right: box.width, bottom: box.height }
  for (const cover of covers) {
    if (!cover.width || !cover.height) continue
    if (cover.width > box.width * 0.7) {
      if (cover.top + cover.height / 2 < box.top + box.height / 2) area.top = Math.max(area.top, cover.bottom - box.top)
      else area.bottom = Math.min(area.bottom, cover.top - box.top)
    } else if (cover.left + cover.width / 2 < box.left + box.width / 2) {
      area.left = Math.max(area.left, cover.right - box.left)
    } else area.right = Math.min(area.right, cover.left - box.left)
  }
  return area.right - area.left > 80 && area.bottom - area.top > 80 ? area : null
}

/** What the builder's bar and cards cover, so the first look at the map keeps every base clear of them. */
export const buildPadding = (phone: boolean) =>
  phone ? { top: 140, right: 48, bottom: 310, left: 48 } : { top: 140, right: 72, bottom: 72, left: 420 }

const MARGIN = 56

/** Brings a place into the free part of the map. A place already in view leaves the map alone unless `zoom` asks for a closer look. */
export function showOnMap(map: MapRef, point: Point, zoom?: number) {
  const box = map.getContainer().getBoundingClientRect()
  const area = freeMapArea(box, [...document.querySelectorAll('[data-map-cover]')].map((element) => element.getBoundingClientRect()))
  if (!area) return
  const at = map.project([point.lng, point.lat])
  const x = Math.min(MARGIN, (area.right - area.left) / 3)
  const y = Math.min(MARGIN, (area.bottom - area.top) / 3)
  const visible = at.x >= area.left + x && at.x <= area.right - x && at.y >= area.top + y && at.y <= area.bottom - y
  const near = zoom ?? (map.getZoom() < 11 ? 15 : map.getZoom())
  if (visible && near === map.getZoom()) return
  map.easeTo({
    center: [point.lng, point.lat],
    zoom: near,
    offset: [(area.left + area.right - box.width) / 2, (area.top + area.bottom - box.height) / 2],
    duration: 320,
  })
}
