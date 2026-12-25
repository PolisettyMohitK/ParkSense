/** Geometry of the city map: positions, framing and keeping pins apart. No React, so it can be tested. */

export interface MapData {
  box: { south: number; west: number; north: number; east: number }
  width: number
  height: number
  layers: Record<'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'rail' | 'water' | 'park', string>
}

/** Middle of the view in map units, and pixels per map unit. */
export interface MapViewState {
  x: number
  y: number
  k: number
}

export interface Size {
  width: number
  height: number
}

export function project(data: Pick<MapData, 'box' | 'width' | 'height'>, lat: number, lng: number): [number, number] {
  const { box, width, height } = data
  return [((lng - box.west) / (box.east - box.west)) * width, ((box.north - lat) / (box.north - box.south)) * height]
}

export const toScreen = (view: MapViewState, size: Size, [x, y]: [number, number]): [number, number] => [
  (x - view.x) * view.k + size.width / 2,
  (y - view.y) * view.k + size.height / 2,
]

export interface Padding {
  top: number
  right: number
  bottom: number
  left: number
}

export function fit(points: Array<[number, number]>, size: Size, padding: Padding, maxK = 0.42): MapViewState {
  if (points.length === 0) return { x: 0, y: 0, k: 0.1 }
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const w = Math.max(60, size.width - padding.left - padding.right)
  const h = Math.max(60, size.height - padding.top - padding.bottom)
  const k = Math.min(maxK, w / Math.max(1, x1 - x0), h / Math.max(1, y1 - y0))
  return { x: (x0 + x1) / 2 + (padding.right - padding.left) / 2 / k, y: (y0 + y1) / 2 + (padding.bottom - padding.top) / 2 / k, k }
}

/** Pushes pins apart until none overlap. Places a few metres from each other all stay readable. */
export function spread(points: Array<[number, number]>, gap: number, rounds = 40): Array<[number, number]> {
  const out = points.map(([x, y]) => [x, y] as [number, number])
  for (let round = 0; round < rounds; round += 1) {
    let moved = false
    for (let a = 0; a < out.length; a += 1) {
      for (let b = a + 1; b < out.length; b += 1) {
        let dx = out[b][0] - out[a][0]
        let dy = out[b][1] - out[a][1]
        let d = Math.hypot(dx, dy)
        if (d >= gap) continue
        if (d < 0.01) {
          dx = Math.cos(a * 2.4 + b)
          dy = Math.sin(a * 2.4 + b)
          d = 1
        }
        const push = (gap - d) / 2 + 0.2
        out[a][0] -= (dx / d) * push
        out[a][1] -= (dy / d) * push
        out[b][0] += (dx / d) * push
        out[b][1] += (dy / d) * push
        moved = true
      }
    }
    if (!moved) break
  }
  return out
}
