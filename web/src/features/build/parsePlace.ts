export interface Place { lat: number; lng: number }

const NUMBER = '(-?\\d{1,3}(?:\\.\\d+)?)'
const PAIR = `${NUMBER}\\s*,\\s*${NUMBER}`

/** Where map services keep the place in their addresses, most exact first: the pin, then the search, then the view. */
const LINK_PATTERNS = [
  /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
  /[?&#]mlat=(-?\d+(?:\.\d+)?)&mlon=(-?\d+(?:\.\d+)?)/,
  new RegExp(`[?&](?:q|query|ll|sll|daddr|destination|coordinate|center|cp)=(?:loc:)?${PAIR}`),
  new RegExp(`/(?:place|search|dir)/(?:[^@]*/)?\\+?${PAIR}`),
  new RegExp(`@${PAIR}`),
  /#map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/,
]
const SHORT_LINK = /(maps\.app\.goo\.gl|goo\.gl\/maps|osm\.org\/go|maps\.apple)/i
const DEGREES = /(\d{1,3})\s*°\s*(\d{1,2}(?:[.,]\d+)?)?\s*['’′]?\s*(\d{1,2}(?:[.,]\d+)?)?\s*(?:["”″]|''|’’)?\s*([NSEWO])/gi

function place(lat: string | number, lng: string | number): Place | null {
  const at = { lat: Number(lat), lng: Number(lng) }
  return Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180 && (at.lat !== 0 || at.lng !== 0) ? at : null
}

function fromDegrees(text: string): Place | null {
  const parts = [...text.matchAll(DEGREES)].map(([, degrees, minutes = '0', seconds = '0', side]) => ({
    side: side.toUpperCase(),
    value: Number(degrees) + Number(minutes.replace(',', '.')) / 60 + Number(seconds.replace(',', '.')) / 3600,
  }))
  const lat = parts.find((part) => 'NS'.includes(part.side))
  // West is O in Portuguese (oeste) and east is O in German (Ost), so a lone O says nothing.
  const lng = parts.find((part) => 'EW'.includes(part.side))
  if (!lat || !lng) return null
  return place(lat.side === 'S' ? -lat.value : lat.value, lng.side === 'W' ? -lng.value : lng.value)
}

/**
 * Reads a place from what people copy: "38.7223, -9.1393", "38,7223 -9,1393", degrees and minutes,
 * or the long address of a map page. Works on the device; nothing is looked up.
 */
export function parsePlace(input: string): Place | 'short-link' | null {
  const raw = input.trim()
  let text = raw
  try { text = decodeURIComponent(raw) } catch { /* A stray % is still readable as typed. */ }
  if (/^geo:/i.test(text)) text = text.slice(4).split(/[?;]/)[0]
  if (/^https?:|^(www|maps|goo)\.|\.\w{2,}\//i.test(text)) {
    for (const pattern of LINK_PATTERNS) {
      const match = text.match(pattern)
      const at = match && place(match[1], match[2])
      if (at) return at
    }
    return SHORT_LINK.test(text) ? 'short-link' : null
  }
  if (text.includes('°')) return fromDegrees(text)
  const plain = text.match(new RegExp(`^\\(?${NUMBER}\\s*[,;\\s]\\s*${NUMBER}\\)?$`))
  if (plain) return place(plain[1], plain[2])
  const comma = text.match(/^(-?\d{1,3},\d+)\s*[;\s]\s*(-?\d{1,3},\d+)$/)
  return comma ? place(comma[1].replace(',', '.'), comma[2].replace(',', '.')) : null
}
