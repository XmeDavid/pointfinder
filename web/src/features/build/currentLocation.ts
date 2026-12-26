import { watchLocation } from '@/platform/geolocation'

export interface FoundLocation { lat: number; lng: number; accuracy: number }

/** One position fix. Rejects with `denied` or `unavailable`. */
export async function currentLocation(): Promise<FoundLocation> {
  let stop: Promise<() => void> | undefined
  try {
    return await new Promise<FoundLocation>((resolve, reject) => {
      stop = watchLocation(
        ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
        (state) => { if (state === 'denied' || state === 'unavailable') reject(new Error(state)) },
      )
    })
  } finally {
    void stop?.then((end) => end())
  }
}
