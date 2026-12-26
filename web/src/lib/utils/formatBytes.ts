/** Human-readable size, e.g. "1.5 MB", in the reader's number format. Shared by every resource list. */
export function formatBytes(bytes: number, language = 'en'): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const step = bytes < 1 ? 0 : Math.min(Math.floor(Math.log2(bytes) / 10), units.length - 1)
  const size = bytes / 1024 ** step
  return `${size.toLocaleString(language, { maximumFractionDigits: size < 100 ? 1 : 0 })} ${units[step]}`
}
