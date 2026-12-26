/** Walking distances: whole tens of metres up close, one decimal of a kilometre further out. */
export function formatDistance(meters: number, language = 'en'): string {
  const far = meters >= 1000
  return new Intl.NumberFormat(language, { style: 'unit', unit: far ? 'kilometer' : 'meter', maximumFractionDigits: far ? 1 : 0 })
    .format(far ? meters / 1000 : meters < 20 ? Math.round(meters) : Math.round(meters / 10) * 10)
}
