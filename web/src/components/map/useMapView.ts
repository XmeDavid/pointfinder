import { useEffect, useState } from 'react'
import { useMap } from 'react-map-gl/maplibre'

/**
 * The map to project with, and a number that changes when the distance between places on
 * screen does: zooming, turning, tilting. Dragging moves everything together and is ignored.
 */
export function useMapView() {
  const { current: map } = useMap()
  const [view, setView] = useState(0)
  useEffect(() => {
    if (!map) return
    let frame = 0
    const update = () => {
      frame ||= requestAnimationFrame(() => { frame = 0; setView((n) => n + 1) })
    }
    const events = ['load', 'zoom', 'zoomend', 'rotate', 'pitch', 'resize'] as const
    events.forEach((event) => map.on(event, update))
    update()
    return () => {
      cancelAnimationFrame(frame)
      events.forEach((event) => map.off(event, update))
    }
  }, [map])
  return { map, view }
}
