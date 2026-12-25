/** A, B … Z, AA, AB … */
export function rowName(index: number): string {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

/** The free bay closest to one that was just taken, going by its number. */
export function nearestFree<T extends { code?: string | null; status: string }>(bays: T[], taken: T): T | undefined {
  const inOrder = [...bays].sort((a, b) => (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true }))
  const from = inOrder.indexOf(taken)
  return inOrder.map((bay, i) => ({ bay, away: Math.abs(i - from) })).filter(({ bay }) => bay !== taken && bay.status === 'AVAILABLE').sort((a, b) => a.away - b.away)[0]?.bay
}

const rowOf = (code: string) => /^[A-Za-z]*/.exec(code)![0].toUpperCase()

/** Moves the rows of a new plan past the rows that exist already, so "A01" is never two different bays. */
export function freshNames(codes: string[], used: string[]): string[] {
  const taken = new Set(used.map(rowOf))
  const renamed = new Map<string, string>()
  let next = 0
  for (const row of [...new Set(codes.map(rowOf))].sort((a, b) => a.length - b.length || a.localeCompare(b))) {
    while (taken.has(rowName(next))) next += 1
    renamed.set(row, rowName(next))
    next += 1
  }
  return codes.map((code) => renamed.get(rowOf(code))! + code.slice(rowOf(code).length))
}
