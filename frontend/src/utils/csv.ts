type Cell = string | number | null | undefined

/** One CSV field: quoted when needed, and never run as a formula by a spreadsheet. */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(head: string[], rows: Cell[][]): string {
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
}

/** Saves a table as a file. The mark at the start makes Excel read ₹ and accents correctly. */
export function downloadCsv(name: string, head: string[], rows: Cell[][]) {
  const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(head, rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
