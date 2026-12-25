// Turns an Overpass (OpenStreetMap) extract into the small map file the web app draws.
//   node tools/build-city-map.mjs <extract.json> frontend/src/data/hyderabad.json
// Map data (c) OpenStreetMap contributors, ODbL: https://www.openstreetmap.org/copyright
import fs from 'node:fs'

const [input, output] = process.argv.slice(2)
const { elements } = JSON.parse(fs.readFileSync(input, 'utf8'))
const BOX = { south: 17.335, west: 78.29, north: 17.535, east: 78.54 }
const M_PER_LAT = 110_574
const M_PER_LNG = 111_320 * Math.cos((((BOX.south + BOX.north) / 2) * Math.PI) / 180)
const W = (BOX.east - BOX.west) * M_PER_LNG
const H = (BOX.north - BOX.south) * M_PER_LAT
const project = ({ lat, lon }) => [(lon - BOX.west) * M_PER_LNG, (BOX.north - lat) * M_PER_LAT]

function simplify(points, tolerance) {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ax, ay] = points[a]
    const [bx, by] = points[b]
    const length = Math.hypot(bx - ax, by - ay) || 1
    let far = 0
    let at = -1
    for (let i = a + 1; i < b; i += 1) {
      const [px, py] = points[i]
      const d = ax === bx && ay === by ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length
      if (d > far) [far, at] = [d, i]
    }
    if (far > tolerance) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  return points.filter((_, i) => keep[i])
}

/** Joins ways that share an end, so there are fewer, longer lines. */
function join(lines) {
  const key = (p) => `${p[0].toFixed(0)},${p[1].toFixed(0)}`
  const open = new Map()
  const out = new Set()
  for (const line of lines) {
    let current = line
    for (let again = true; again; ) {
      again = false
      for (const [end, flip] of [[key(current[0]), true], [key(current[current.length - 1]), false]]) {
        const other = open.get(end)
        if (!other || !out.has(other) || other === current) continue
        out.delete(other)
        open.delete(key(other[0]))
        open.delete(key(other[other.length - 1]))
        const head = flip ? [...current].reverse() : current
        const tail = key(other[0]) === end ? other : [...other].reverse()
        current = [...head, ...tail.slice(1)]
        again = true
        break
      }
    }
    out.add(current)
    open.set(key(current[0]), current)
    open.set(key(current[current.length - 1]), current)
  }
  return [...out]
}

const size = (points) => {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
}
const inside = (points) => points.some(([x, y]) => x > -300 && y > -300 && x < W + 300 && y < H + 300)
const path = (lines, closed) =>
  lines
    .map((points) => {
      let [x, y] = points[0].map((v) => Math.round(v / 2))
      let d = `M${x} ${y}l`
      const parts = []
      for (const p of points.slice(1)) {
        const [nx, ny] = p.map((v) => Math.round(v / 2))
        if (nx === x && ny === y) continue
        parts.push(`${nx - x} ${ny - y}`)
        ;[x, y] = [nx, ny]
      }
      d += parts.join(' ')
      return parts.length ? d.replace(/ -/g, '-') + (closed ? 'z' : '') : ''
    })
    .join('')

const kinds = { motorway: [], trunk: [], primary: [], secondary: [], tertiary: [], rail: [], water: [], park: [] }
for (const item of elements) {
  const tags = item.tags ?? {}
  if (item.type === 'relation') {
    if (tags.natural !== 'water') continue
    for (const member of item.members ?? []) if (member.role === 'outer' && member.geometry) kinds.water.push(member.geometry.map(project))
    continue
  }
  if (!item.geometry) continue
  const points = item.geometry.map(project)
  const road = tags.highway?.replace('_link', '')
  if (road && kinds[road]) kinds[road].push(points)
  else if (tags.railway === 'rail' || tags.railway === 'subway' || tags.railway === 'light_rail') kinds.rail.push(points)
  else if (tags.natural === 'water' || tags.waterway === 'riverbank') kinds.water.push(points)
  else if (tags.leisure || tags.landuse || tags.natural === 'wood') kinds.park.push(points)
}

const layers = {}
for (const [kind, lines] of Object.entries(kinds)) {
  const area = kind === 'water' || kind === 'park'
  const min = { water: 120, park: 160, tertiary: 140, secondary: 60 }[kind] ?? 40
  const joined = area && kind !== 'water' ? lines : join(lines)
  layers[kind] = path(joined.filter((l) => inside(l) && size(l) > min).map((l) => simplify(l, area ? 9 : 7)).filter((l) => l.length > 1), area)
}
fs.writeFileSync(output, JSON.stringify({ box: BOX, width: Math.round(W / 2), height: Math.round(H / 2), layers }))
console.log(Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, v.length])), fs.statSync(output).size)
