import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LocateFixed, MapPinPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Scene } from '@/components/illustration/Scene'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { currentLocation } from './currentLocation'
import { parsePlace, type Place } from './parsePlace'

export interface PlaceBaseCardProps {
  /** The game has no bases yet, so this is where building starts. */
  first: boolean
  /** A place found but not confirmed; the map shows it. */
  spot: Place | null
  onFound: (place: Place) => void
  /** Where the organizer is, when the browser already may say so: a better start than the whole world. */
  onNearby?: (place: Place) => void
  onPlace: () => void
  onCancel?: () => void
}

/** Where does the base go? Tap the map, stand on the spot, or paste a place. */
export function PlaceBaseCard({ first, spot, onFound, onNearby, onPlace, onCancel }: PlaceBaseCardProps) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [locating, setLocating] = useState(false)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const nearby = useRef(onNearby)
  useEffect(() => {
    let active = true
    // Only with a permission given earlier; opening a game never asks for one.
    void navigator.permissions?.query({ name: 'geolocation' })
      .then((permission) => permission.state === 'granted' ? currentLocation() : null)
      .then((found) => { if (active && found) nearby.current?.(found) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  async function locate() {
    setProblem(null)
    setLocating(true)
    try {
      const found = await currentLocation()
      setAccuracy(found.accuracy)
      onFound({ lat: found.lat, lng: found.lng })
    } catch (error) {
      setProblem(t((error as Error).message === 'denied' ? 'build.place.denied' : 'build.place.unavailable'))
    } finally {
      setLocating(false)
    }
  }

  function find(event: FormEvent) {
    event.preventDefault()
    const found = parsePlace(text)
    if (!found || found === 'short-link') {
      setProblem(t(found ? 'build.place.shortLink' : 'build.place.notUnderstood'))
      return
    }
    setProblem(null)
    setAccuracy(null)
    onFound(found)
  }

  return (
    <section className="p-4" aria-labelledby="place-base-title" data-testid="place-base-card">
      <div className="flex items-center gap-3 md:block">
        {first && !spot && <Scene name="first-base" size={148} eager className="h-20 w-20 shrink-0 md:mx-auto md:mb-1 md:h-37 md:w-37" />}
        <div className="min-w-0">
          <h2 id="place-base-title" className="text-xl font-bold leading-tight text-foreground md:text-2xl">
            {t(spot ? 'build.place.confirmTitle' : first ? 'build.compose.firstBase' : 'build.place.title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {spot
              ? accuracy != null && accuracy > 20
                ? t('build.place.accuracy', { count: Math.round(accuracy) })
                : t('build.place.confirmHint')
              : t(first ? 'build.compose.firstBaseHint' : 'build.place.hint')}
          </p>
        </div>
      </div>
      {spot ? (
        <Button className="mt-3 min-h-11 w-full text-base" onClick={onPlace} data-testid="place-confirm">
          <MapPinPlus size={18} aria-hidden />
          {t('build.place.confirm')}
        </Button>
      ) : (
        <>
          <Button variant={first ? 'default' : 'outline'} className="mt-3 min-h-11 w-full" loading={locating} onClick={() => void locate()} data-testid="place-use-location">
            {!locating && <LocateFixed size={18} aria-hidden />}
            {t(locating ? 'build.place.locating' : 'build.place.useLocation')}
          </Button>
          <form onSubmit={find} className="mt-3">
            <label htmlFor="place-paste" className="text-xs text-muted-foreground">{t('build.place.paste')}</label>
            <div className="mt-1 flex gap-2">
              <Input id="place-paste" className="min-h-11 min-w-0" value={text} autoComplete="off" onChange={(event) => setText(event.target.value)} placeholder="38.7223, -9.1393" data-testid="place-paste" />
              <Button type="submit" variant="outline" className="min-h-11 shrink-0" disabled={!text.trim()} data-testid="place-find">{t('build.place.find')}</Button>
            </div>
          </form>
        </>
      )}
      {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
      {onCancel && <Button variant="ghost" className="mt-1 min-h-11 w-full" onClick={onCancel}>{t('common.cancel')}</Button>}
    </section>
  )
}
