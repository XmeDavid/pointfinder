import { useState, useCallback, useRef, useEffect } from 'react'
import Map, { NavigationControl } from 'react-map-gl/maplibre'
import type { MapMouseEvent, MapRef, PaddingOptions } from 'react-map-gl/maplibre'
import 'maplibre-gl/dist/maplibre-gl.css'
import { DARK_STYLE_URL } from '@/lib/tile-sources'
import { useTranslation } from 'react-i18next'
import { onForeground } from '@/platform/lifecycle'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useMapCamera } from './useMapCamera'

interface GameMapProps {
  className?: string
  initialCenter?: [number, number]  // [lng, lat]
  initialZoom?: number
  children?: React.ReactNode
  mapStyle?: string
  /** Array of [lng, lat] points the map opens on, until someone moves it by hand */
  fitPoints?: [number, number][]
  /** Pixels to keep clear around those points. When the panels over the map change, an untouched map fits again. */
  fitPadding?: number | PaddingOptions
  /** Callback to receive the map ref instance for external control (flyTo, getCenter, etc.) */
  onMapRef?: (ref: MapRef | null) => void
  /** Called when the map background is clicked (not a marker) */
  onClick?: (event: MapMouseEvent) => void
  persistenceKey?: string
}

export function GameMap({
  className = 'h-full w-full',
  initialCenter = [-9.17, 38.7075],
  initialZoom = 13,
  children,
  mapStyle,
  fitPoints,
  fitPadding = 80,
  onMapRef,
  onClick,
  persistenceKey,
}: GameMapProps) {
  const { t } = useTranslation()
  const mapRef = useRef<MapRef>(null)
  const camera = useMapCamera(mapRef, persistenceKey)
  const loaded = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const [mounted, setMounted] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  const retry = () => {
    loaded.current = false
    setStatus('loading')
    setAttempt((value) => value + 1)
  }
  useEffect(() => {
    if (status !== 'loading') return
    const timeout = window.setTimeout(() => {
      if (!loaded.current) setStatus('error')
    }, 15_000)
    return () => window.clearTimeout(timeout)
  }, [attempt, status])
  useEffect(() => onForeground(() => {
    const map = mapRef.current?.getMap()
    map?.resize()
    map?.triggerRepaint()
  }), [])

  const stopMapEvents = useRef<(() => void) | undefined>(undefined)
  const setMapRef = useCallback((ref: MapRef | null) => {
    stopMapEvents.current?.()
    mapRef.current = ref
    if (ref) {
      setMounted(true)
      const map = ref.getMap()
      const lost = () => { loaded.current = false; setStatus('error') }
      const ready = () => { loaded.current = true; setStatus('ready') }
      const restored = () => { setStatus('loading'); map.once('idle', ready) }
      map.on('webglcontextlost', lost)
      map.on('webglcontextrestored', restored)
      stopMapEvents.current = () => {
        map.off('webglcontextlost', lost)
        map.off('webglcontextrestored', restored)
        map.off('idle', ready)
      }
    } else stopMapEvents.current = undefined
    onMapRef?.(ref)
  }, [onMapRef])
  const fittedTo = useRef<string | null>(null)

  const [viewState, setViewState] = useState({
    longitude: initialCenter[0],
    latitude: initialCenter[1],
    zoom: initialZoom,
  })

  const handleMove = useCallback((evt: { viewState: typeof viewState }) => {
    setViewState(evt.viewState)
  }, [])

  // Fits when the map and the points are both there, whichever comes last, and again for a new
  // set of panels. A place the person moved to by hand always stays.
  const { ready, hasCamera, interacted } = camera
  useEffect(() => {
    if (!ready || hasCamera || !fitPoints || fitPoints.length === 0 || !mapRef.current) return
    const room = JSON.stringify(fitPadding)
    if (fittedTo.current === room || (fittedTo.current && interacted.current)) return
    fittedTo.current = room

    if (fitPoints.length === 1) {
      mapRef.current.flyTo({ center: fitPoints[0], zoom: 15, duration: 800 })
      return
    }

    const lngs = fitPoints.map(p => p[0])
    const lats = fitPoints.map(p => p[1])
    mapRef.current.fitBounds(
      [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
      { padding: fitPadding, duration: 800 }
    )
  }, [mounted, fitPoints, fitPadding, ready, hasCamera, interacted])

  return (
    <div className={cn('relative isolate [&_.maplibregl-map]:[font-family:inherit]!', className)} data-testid="map-wrapper">
      <Map
        key={attempt}
        ref={setMapRef}
        {...viewState}
        onMove={handleMove}
        onMoveStart={camera.onMoveStart}
        onMoveEnd={camera.onMoveEnd}
        onClick={onClick}
        mapStyle={mapStyle ?? DARK_STYLE_URL}
        style={{ width: '100%', height: '100%' }}
        attributionControl={{ compact: true }}
        onLoad={() => { loaded.current = true; setStatus('ready'); camera.onLoad() }}
        onError={(event) => {
          // One missing tile leaves a gap; only a map that cannot start is unavailable.
          if (!loaded.current && !('tile' in event)) setStatus('error')
        }}
      >
        <NavigationControl position="bottom-right" />
        {children}
      </Map>
      {status !== 'ready' && (
        <div className="safe-page pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <OverlayPanel className="pointer-events-auto max-w-sm text-center" role={status === 'error' ? 'alert' : 'status'} data-testid="map-load-status">
            <p className="text-sm">{t(status === 'error' ? 'build.mapUnavailable' : 'build.mapLoading')}</p>
            {status === 'error' && <Button variant="outline" className="mt-3" onClick={retry}>{t('common.retry')}</Button>}
          </OverlayPanel>
        </div>
      )}
    </div>
  )
}
