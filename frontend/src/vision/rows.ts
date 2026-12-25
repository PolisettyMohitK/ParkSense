import type { Point, Quad } from './detect'

/** Four corners of one row of bays as the camera sees it, starting top left and going round. */
export interface BayRow {
  corners: Quad
  count: number
}

/** Maps the unit square onto four corners, with perspective: bays further away come out narrower. */
export function perspective([a, b, c, d]: Quad): (u: number, v: number) => Point {
  const x1 = b[0] - c[0]
  const x2 = d[0] - c[0]
  const y1 = b[1] - c[1]
  const y2 = d[1] - c[1]
  const sx = a[0] - b[0] + c[0] - d[0]
  const sy = a[1] - b[1] + c[1] - d[1]
  const det = x1 * y2 - x2 * y1
  const g = det === 0 ? 0 : (sx * y2 - x2 * sy) / det
  const h = det === 0 ? 0 : (x1 * sy - sx * y1) / det
  return (u, v) => {
    const w = g * u + h * v + 1
    return [
      (a[0] + (b[0] - a[0] + g * b[0]) * u + (d[0] - a[0] + h * d[0]) * v) / w,
      (a[1] + (b[1] - a[1] + g * b[1]) * u + (d[1] - a[1] + h * d[1]) * v) / w,
    ]
  }
}

/** Cuts a row into equal bays, left to right as the camera sees them. */
export function cutRow(row: BayRow): Quad[] {
  const at = perspective(row.corners)
  return Array.from({ length: row.count }, (_, i): Quad => {
    const from = i / row.count
    const to = (i + 1) / row.count
    return [at(from, 0), at(to, 0), at(to, 1), at(from, 1)]
  })
}

/** The same rows seen from above in metres, two rows to an aisle, so the 3D lot matches the picture. */
export function planOf(rows: BayRow[]): string[] {
  const widest = Math.max(...rows.map((row) => row.count))
  const ordered = rows.map((row, index) => ({ row, index, y: (row.corners[0][1] + row.corners[2][1]) / 2 })).sort((a, b) => a.y - b.y)
  const out: string[][] = []
  ordered.forEach(({ row, index }, place) => {
    const top = Math.floor(place / 2) * 17.4 + (place % 2) * 12
    const left = ((widest - row.count) / 2) * 2.6
    out[index] = Array.from({ length: row.count }, (_, i) => {
      const x = left + i * 2.6
      return JSON.stringify([[x, top], [x + 2.6, top], [x + 2.6, top + 5.4], [x, top + 5.4]])
    })
  })
  return out.flat()
}
