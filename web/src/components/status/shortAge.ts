/** "11 min" or "2 hr" in the reader's language: how old something is, short enough for a marker or a row. */
export function shortAge(ms: number, locale: string): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000))
  const [value, unit] = minutes < 60 ? [minutes, 'minute'] : minutes < 1440 ? [Math.floor(minutes / 60), 'hour'] : [Math.floor(minutes / 1440), 'day']
  return new Intl.NumberFormat(locale, { style: 'unit', unit: unit as string, unitDisplay: 'short' }).format(value as number)
}
