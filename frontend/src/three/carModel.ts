import * as THREE from 'three'

/** What each part of a car is made of; the car material reads this per vertex. */
const PART = { paint: 0, glass: 1, rubber: 2, headlight: 3, taillight: 4, rim: 5, plate: 6 } as const

export type CarKind = 'sedan' | 'hatch' | 'suv'
export const CAR_KINDS: CarKind[] = ['sedan', 'hatch', 'suv']

interface Soup { position: number[]; normal: number[]; part: number[] }

function add(soup: Soup, geometry: THREE.BufferGeometry, part: number) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  const position = flat.attributes.position
  const normal = flat.attributes.normal
  for (let i = 0; i < position.count; i += 1) {
    soup.position.push(position.getX(i), position.getY(i), position.getZ(i))
    soup.normal.push(normal.getX(i), normal.getY(i), normal.getZ(i))
    soup.part.push(part)
  }
  geometry.dispose()
  if (flat !== geometry) flat.dispose()
}

/** Skin a list of cross-sections (each the same number of [x, y] points) placed along Z. */
function loft(sections: Array<{ z: number; points: Array<[number, number]> }>, caps = true): THREE.BufferGeometry {
  const ring = sections[0].points.length
  const position: number[] = []
  const index: number[] = []
  for (const { z, points } of sections) for (const [x, y] of points) position.push(x, y, z)
  for (let s = 0; s < sections.length - 1; s += 1) {
    for (let i = 0; i < ring - 1; i += 1) {
      const a = s * ring + i
      const b = a + 1
      const c = a + ring
      const d = c + 1
      index.push(a, c, b, b, c, d)
    }
  }
  if (caps) {
    const cap = (s: number, flip: boolean) => {
      const base = s * ring
      const centre = position.length / 3
      const mean = sections[s].points.reduce((sum, [, y]) => sum + y, 0) / ring
      position.push(0, mean, sections[s].z)
      for (let i = 0; i < ring - 1; i += 1) index.push(...(flip ? [centre, base + i + 1, base + i] : [centre, base + i, base + i + 1]))
    }
    cap(0, false)
    cap(sections.length - 1, true)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

const mirror = (half: Array<[number, number]>): Array<[number, number]> => [
  ...half.map(([x, y]): [number, number] => [-x, y]),
  ...half.slice(0, -1).reverse(),
]

/** Lower body: rounded shoulders, slight tuck at the sill. */
function bodySection(width: number, top: number, bottom: number): Array<[number, number]> {
  const h = top - bottom
  return mirror([
    [width * 0.86, bottom], [width * 0.97, bottom + h * 0.12], [width, bottom + h * 0.38], [width * 0.99, bottom + h * 0.62],
    [width * 0.955, bottom + h * 0.82], [width * 0.86, bottom + h * 0.95], [width * 0.62, top], [width * 0.3, top + 0.012], [0, top + 0.016],
  ])
}

function cabinSection(base: number, roof: number, bottom: number, top: number): Array<[number, number]> {
  const h = top - bottom
  return mirror([
    [base, bottom], [base + (roof - base) * 0.42, bottom + h * 0.42], [base + (roof - base) * 0.82, bottom + h * 0.8], [roof * 0.95, bottom + h * 0.94],
    [roof * 0.78, top], [roof * 0.4, top + h * 0.02], [0, top + h * 0.03],
  ])
}

interface Shape {
  length: number
  /** z, half width, top, bottom - from nose to tail */
  body: Array<[number, number, number, number]>
  /** z, base half width, roof half width, base height, roof height */
  cabin: Array<[number, number, number, number, number]>
  /** The painted roof panel: from z to z, by how much it is narrower than the glass */
  roof: [number, number]
  wheel: { z: [number, number]; radius: number; x: number }
  head: [number, number, number]
  tail: [number, number, number]
}

const SHAPES: Record<CarKind, Shape> = {
  sedan: {
    length: 4.36,
    body: [
      [-2.18, 0.58, 0.56, 0.36], [-2.13, 0.7, 0.63, 0.28], [-1.98, 0.8, 0.69, 0.23], [-1.6, 0.865, 0.75, 0.2], [-1.1, 0.89, 0.81, 0.2], [-0.7, 0.9, 0.87, 0.2],
      [0, 0.905, 0.9, 0.2], [0.8, 0.905, 0.92, 0.2], [1.4, 0.895, 0.935, 0.2], [1.85, 0.86, 0.93, 0.24], [2.06, 0.79, 0.88, 0.3], [2.15, 0.68, 0.8, 0.38], [2.18, 0.56, 0.72, 0.44],
    ],
    cabin: [
      [-0.86, 0.72, 0.7, 0.84, 0.85], [-0.58, 0.79, 0.7, 0.86, 1.04], [-0.28, 0.81, 0.64, 0.88, 1.24], [0.02, 0.82, 0.61, 0.89, 1.37], [0.4, 0.82, 0.605, 0.9, 1.425],
      [0.85, 0.82, 0.6, 0.9, 1.415], [1.2, 0.81, 0.6, 0.91, 1.34], [1.52, 0.79, 0.62, 0.92, 1.18], [1.82, 0.74, 0.68, 0.92, 0.94],
    ],
    roof: [0.05, 1.12], wheel: { z: [-1.36, 1.3], radius: 0.335, x: 0.8 }, head: [0.55, 0.61, -2.05], tail: [0.56, 0.79, 2.1],
  },
  hatch: {
    length: 3.94,
    body: [
      [-1.97, 0.56, 0.6, 0.38], [-1.92, 0.69, 0.68, 0.3], [-1.77, 0.79, 0.75, 0.24], [-1.4, 0.85, 0.82, 0.21], [-0.95, 0.875, 0.88, 0.21], [-0.5, 0.885, 0.92, 0.21],
      [0.4, 0.89, 0.95, 0.21], [1.2, 0.88, 0.97, 0.21], [1.65, 0.85, 0.97, 0.26], [1.86, 0.78, 0.92, 0.32], [1.95, 0.67, 0.84, 0.4], [1.97, 0.55, 0.74, 0.46],
    ],
    cabin: [
      [-0.8, 0.72, 0.7, 0.9, 0.91], [-0.52, 0.78, 0.69, 0.91, 1.12], [-0.22, 0.8, 0.64, 0.92, 1.34], [0.08, 0.81, 0.62, 0.93, 1.46], [0.5, 0.81, 0.615, 0.94, 1.51],
      [1, 0.81, 0.61, 0.95, 1.5], [1.38, 0.8, 0.61, 0.96, 1.43], [1.66, 0.77, 0.63, 0.96, 1.24], [1.86, 0.72, 0.67, 0.95, 0.97],
    ],
    roof: [0.1, 1.42], wheel: { z: [-1.24, 1.22], radius: 0.33, x: 0.785 }, head: [0.54, 0.67, -1.84], tail: [0.6, 0.86, 1.88],
  },
  suv: {
    length: 4.4,
    body: [
      [-2.2, 0.62, 0.72, 0.44], [-2.15, 0.75, 0.82, 0.34], [-2.0, 0.85, 0.9, 0.28], [-1.6, 0.905, 0.96, 0.25], [-1.0, 0.925, 1.0, 0.25], [-0.6, 0.93, 1.03, 0.25],
      [0.4, 0.935, 1.05, 0.25], [1.4, 0.93, 1.06, 0.25], [1.9, 0.9, 1.05, 0.3], [2.1, 0.83, 0.99, 0.37], [2.18, 0.72, 0.9, 0.45], [2.2, 0.6, 0.8, 0.52],
    ],
    cabin: [
      [-0.92, 0.76, 0.74, 1.0, 1.01], [-0.68, 0.82, 0.73, 1.02, 1.22], [-0.38, 0.845, 0.7, 1.03, 1.46], [-0.08, 0.855, 0.68, 1.04, 1.59], [0.4, 0.86, 0.675, 1.05, 1.65],
      [1.1, 0.86, 0.67, 1.05, 1.645], [1.6, 0.85, 0.67, 1.06, 1.59], [1.9, 0.82, 0.69, 1.06, 1.42], [2.08, 0.77, 0.72, 1.04, 1.08],
    ],
    roof: [-0.05, 1.66], wheel: { z: [-1.36, 1.34], radius: 0.375, x: 0.82 }, head: [0.6, 0.82, -2.07], tail: [0.66, 0.97, 2.13],
  },
}

/** Straight-line reading of a table of stations at any z. */
function read(table: number[][], z: number): number[] {
  let i = 1
  while (i < table.length - 1 && table[i][0] < z) i += 1
  const a = table[i - 1]
  const b = table[i]
  const t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0])))
  return a.map((value, k) => value + (b[k] - value) * t)
}

/** Low, smooth and clearly a car. Nose toward -Z, wheels on y = 0, centred on the origin. */
export function buildCar(kind: CarKind): THREE.BufferGeometry {
  const shape = SHAPES[kind]
  const soup: Soup = { position: [], normal: [], part: [] }

  add(soup, loft(shape.body.map(([z, width, top, bottom]) => ({ z, points: bodySection(width, top, bottom) }))), PART.paint)
  add(soup, loft(shape.cabin.map(([z, base, roof, bottom, top]) => ({ z, points: cabinSection(base, roof, bottom - 0.02, top) }))), PART.glass)

  const [from, to] = shape.roof
  const panel = Array.from({ length: 9 }, (_, i) => from + ((to - from) * i) / 8)
  add(
    soup,
    loft(panel.map((z, i) => {
      const [, , roof, , top] = read(shape.cabin, z)
      const w = roof * (i === 0 || i === 8 ? 0.84 : 0.93)
      return { z, points: mirror([[w, top - 0.035], [w * 0.93, top + 0.006], [w * 0.7, top + 0.022], [w * 0.35, top + 0.03], [0, top + 0.033]]) }
    }), false),
    PART.paint,
  )

  const { wheel } = shape
  for (const z of wheel.z) {
    const [, width] = read(shape.body, z)
    for (const side of [-1, 1]) {
      const arch = new THREE.CircleGeometry(wheel.radius + 0.065, 22)
      arch.rotateY((side * Math.PI) / 2)
      arch.translate(side * (width + 0.004), wheel.radius, z)
      add(soup, arch, PART.rubber)
      const tyre = new THREE.CylinderGeometry(wheel.radius, wheel.radius, 0.22, 20)
      tyre.rotateZ(Math.PI / 2)
      tyre.translate(side * (width - 0.085), wheel.radius, z)
      add(soup, tyre, PART.rubber)
      const rim = new THREE.CircleGeometry(wheel.radius * 0.64, 18)
      rim.rotateY((side * Math.PI) / 2)
      rim.translate(side * (width + 0.028), wheel.radius, z)
      add(soup, rim, PART.rim)
    }
  }

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, part: number, yaw = 0) => {
    const geometry = new THREE.BoxGeometry(w, h, d)
    if (yaw) geometry.rotateY(yaw)
    geometry.translate(x, y, z)
    add(soup, geometry, part)
  }
  const [hx, hy, hz] = shape.head
  const [tx, ty, tz] = shape.tail
  for (const side of [-1, 1]) {
    box(0.3, 0.065, 0.1, side * hx, hy, hz, PART.headlight, side * -0.42)
    box(0.36, 0.06, 0.08, side * tx * 0.86, ty, tz - 0.02, PART.taillight, side * 0.32)
    const [, width, top] = read(shape.body, -0.55)
    box(0.13, 0.1, 0.09, side * (width + 0.03), top + 0.06, -0.52, PART.paint)
  }
  box(0.7, 0.035, 0.05, 0, ty, tz + 0.045, PART.taillight)
  box(0.44, 0.1, 0.03, 0, ty - 0.24, shape.length / 2 - 0.005, PART.plate)
  box(0.86, 0.12, 0.05, 0, hy - 0.15, -shape.length / 2 + 0.02, PART.rubber)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(soup.position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(soup.normal, 3))
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(soup.part, 1))
  return geometry
}
