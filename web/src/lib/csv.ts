export function csvRow(cells: readonly (string | number)[]): string {
  return cells.map(cell => {
    if (typeof cell === 'number') return String(cell)
    const text = /^[=+@\t\r-]/.test(cell) ? `'${cell}` : cell
    return `"${text.replaceAll('"', '""')}"`
  }).join(',')
}
