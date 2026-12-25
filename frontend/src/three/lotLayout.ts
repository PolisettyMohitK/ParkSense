/**
 * Where every bay, aisle and car goes in the 3D lot.
 *
 * Surveyed and hand-placed lots keep their true positions. Lots that were entered as a plain grid with
 * no room to drive between the rows are laid out again as a real car park: pairs of rows facing a
 * driving aisle, with as many rows as suit the shape of the screen.
 */
import { boundsOf, buildSceneLayout, type BayInput, type Point2 } from './hololit'

export const BAY_WIDTH = 2.6
export const BAY_LENGTH = 5.4
export const AISLE_WIDTH = 6.6
const EDGE = 1.5
/** Anything narrower than this between two rows cannot be driven through. */
const DRIVABLE_GAP = 4.2

export interface LotBay {
  id: number
  code: string
  x: number
  z: number
  width: number
  length: number
  /** Turn of the bay around the vertical axis; 0 means the parked car's nose points to -Z. */
  angle: number
  /** Which side the aisle is on: 1 = toward +Z, -1 = toward -Z, 0 = no aisle beside this bay. */
  mouth: 1 | -1 | 0
  aisleZ: number | null
}

export interface LotPlan {
  bays: LotBay[]
  aisles: number[]
  /** Slab size in metres. */
  width: number
  depth: number
  /** True when the rows were spread out to make room for aisles. */
  arranged: boolean
}

interface Row {
  z: number
  length: number
  bays: Array<{ id: number; code: string; x: number; z: number; width: number; length: number; angle: number }>
}

function isUpright(outline: Point2[]): boolean {
  if (outline.length !== 4) return false
  const box = boundsOf(outline)
  return outline.every(
    ([x, y]) => Math.min(Math.abs(x - box.minX), Math.abs(x - box.maxX)) < 0.05 && Math.min(Math.abs(y - box.minY), Math.abs(y - box.maxY)) < 0.05,
  )
}

/** Rows and columns that fill a view of this shape best (depth looks shorter from above at an angle). */
export function bestRows(count: number, aspect: number): number {
  let best = 1
  let bestMiss = Infinity
  for (const rows of [1, 2, 4, 6, 8]) {
    if (rows > 1 && count / rows < 2) break
    const columns = Math.ceil(count / rows)
    const width = columns * BAY_WIDTH + EDGE * 2
    const depth = rows * BAY_LENGTH + Math.max(1, rows / 2) * AISLE_WIDTH + EDGE
    const miss = Math.abs(Math.log(width / (depth * 0.72) / aspect))
    if (miss < bestMiss) {
      bestMiss = miss
      best = rows
    }
  }
  return best
}

export function planLot(inputs: readonly BayInput[], aspect = 2.2): LotPlan {
  const scene = buildSceneLayout(inputs)
  if (scene.bays.length === 0) return { bays: [], aisles: [], width: 24, depth: 16, arranged: true }

  const measured = scene.bays.map((bay) => {
    const box = boundsOf(bay.outline)
    const across = box.maxX - box.minX
    const along = box.maxY - box.minY
    const sideways = bay.angle !== 0
    return {
      id: bay.id, code: bay.code, x: bay.centroid[0], z: bay.centroid[1], width: sideways ? along : across, length: sideways ? across : along,
      angle: sideways ? Math.PI / 2 : 0,
    }
  })

  // Bays drawn by hand and bays measured in metres can share an area; their positions cannot be compared.
  const sizes = measured.map((bay) => bay.width)
  if (Math.max(...sizes) > Math.min(...sizes) * 6) return arrange(measured, aspect)

  const regular = scene.bays.every((bay) => isUpright(bay.outline)) && measured.every((bay) => bay.angle === 0)
  const rows: Row[] = []
  for (const bay of [...measured].sort((a, b) => a.z - b.z)) {
    const row = rows[rows.length - 1]
    if (row && Math.abs(bay.z - row.z) < bay.length * 0.4) row.bays.push(bay)
    else rows.push({ z: bay.z, length: bay.length, bays: [bay] })
  }
  const gaps = rows.slice(1).map((row, index) => row.z - row.length / 2 - (rows[index].z + rows[index].length / 2))
  const blocked = rows.some((_, index) => {
    const before = index === 0 ? Infinity : gaps[index - 1]
    const after = index === rows.length - 1 ? Infinity : gaps[index]
    return before < DRIVABLE_GAP && after < DRIVABLE_GAP
  })
  const generated = scene.bays.every((bay) => bay.synthetic)

  if (regular && (blocked || generated || rows.every((row) => row.length < 4.4))) return arrange(measured, aspect)

  // Real positions: aisles are the gaps that are there.
  const aisles: number[] = []
  gaps.forEach((gap, index) => {
    if (regular && gap >= DRIVABLE_GAP) aisles.push(rows[index].z + rows[index].length / 2 + gap / 2)
  })
  const bays: LotBay[] = measured.map((bay) => {
    const aisle = aisles.length ? aisles.reduce((a, b) => (Math.abs(b - bay.z) < Math.abs(a - bay.z) ? b : a)) : null
    const beside = aisle !== null && Math.abs(aisle - bay.z) < bay.length / 2 + AISLE_WIDTH
    return { ...bay, mouth: beside ? (aisle > bay.z ? 1 : -1) : 0, aisleZ: beside ? aisle : null }
  })
  return { bays, aisles, width: scene.width + EDGE, depth: scene.depth + EDGE, arranged: false }
}

function arrange(items: Array<{ id: number; code: string }>, aspect: number): LotPlan {
  const ordered = [...items].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }) || a.id - b.id)
  const rows = bestRows(ordered.length, aspect)
  const columns = Math.ceil(ordered.length / rows)
  const aisleCount = Math.max(1, rows / 2)
  const depth = rows * BAY_LENGTH + aisleCount * AISLE_WIDTH + EDGE
  const width = columns * BAY_WIDTH + EDGE * 2 + 1.4
  const top = -depth / 2 + EDGE / 2
  const aisles = Array.from({ length: aisleCount }, (_, pair) => top + pair * (BAY_LENGTH * 2 + AISLE_WIDTH) + BAY_LENGTH + AISLE_WIDTH / 2)

  const bays: LotBay[] = ordered.map((item, index) => {
    const row = Math.floor(index / columns)
    const inRow = Math.min(columns, ordered.length - row * columns)
    const column = index - row * columns
    const aisleZ = aisles[Math.floor(row / 2)]
    const above = row % 2 === 0
    return {
      id: item.id, code: item.code,
      x: (column - (inRow - 1) / 2) * BAY_WIDTH - ((columns - inRow) / 2) * BAY_WIDTH,
      z: aisleZ + (above ? -1 : 1) * (AISLE_WIDTH / 2 + BAY_LENGTH / 2),
      width: BAY_WIDTH, length: BAY_LENGTH, angle: above ? 0 : Math.PI, mouth: above ? 1 : -1, aisleZ,
    }
  })
  return { bays, aisles, width, depth, arranged: true }
}

/* -------------------------------------------------------------------------- *
 * Driving
 * -------------------------------------------------------------------------- */

export interface Pose { x: number; z: number; heading: number }

export interface DrivePath {
  /** Pose at a distance (metres) along the way from the entrance to the parked position. */
  at(distance: number): Pose
  length: number
  /** Distance at which the car leaves the straight aisle and starts turning in. */
  turn: number
}

/** Parked cars sit a little toward the back of the picture, so the number painted at the front of the bay stays visible. */
export const PARK_SETBACK = 0.42

export function parkedPose(bay: LotBay): Pose {
  const back = bay.mouth === 0 ? 0 : -PARK_SETBACK
  return { x: bay.x, z: bay.z + back, heading: bay.mouth === -1 ? Math.PI : bay.angle }
}

/** Entrance on the left, one-way along the aisle, then one smooth turn, nose first. */
export function drivePath(bay: LotBay, startX: number): DrivePath | null {
  if (bay.aisleZ === null || bay.mouth === 0) return null
  const parked = parkedPose(bay)
  const side = -bay.mouth // direction from the aisle to the bay along Z
  const laneZ = bay.aisleZ - side * 0.95
  const radius = Math.min(4.4, Math.abs(parked.z - laneZ) - 0.4)
  const from: Point2 = [bay.x - radius, laneZ]
  const to: Point2 = [bay.x, laneZ + side * radius]
  const points: Point2[] = [[Math.min(startX, from[0] - 0.5), laneZ]]
  const steps = 22
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    const k = 0.56
    const c1: Point2 = [from[0] + radius * k, from[1]]
    const c2: Point2 = [to[0], to[1] - side * radius * k]
    const u = 1 - t
    points.push([
      u * u * u * from[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * to[0],
      u * u * u * from[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * to[1],
    ])
  }
  points.push([parked.x, parked.z])
  const reach = [0]
  for (let i = 1; i < points.length; i += 1) reach.push(reach[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  const length = reach[reach.length - 1]
  // Heading 0 looks along -Z; +X is a quarter turn clockwise from above.
  const headingOf = (i: number) => {
    const a = points[Math.max(0, Math.min(points.length - 2, i))]
    const b = points[Math.max(1, Math.min(points.length - 1, i + 1))]
    return Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]))
  }
  return {
    length,
    turn: reach[1],
    at(distance) {
      const d = Math.max(0, Math.min(length, distance))
      let i = 1
      while (i < reach.length - 1 && reach[i] < d) i += 1
      const t = reach[i] === reach[i - 1] ? 0 : (d - reach[i - 1]) / (reach[i] - reach[i - 1])
      const a = points[i - 1]
      const b = points[i]
      const here = headingOf(i - 1)
      const next = headingOf(i)
      const swing = Math.atan2(Math.sin(next - here), Math.cos(next - here))
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, heading: here + (i <= 1 ? 0 : swing * t) }
    },
  }
}

/** Bay under a point on the ground, or null. */
export function bayAt(plan: LotPlan, x: number, z: number): LotBay | null {
  for (const bay of plan.bays) {
    const cos = Math.cos(-bay.angle)
    const sin = Math.sin(-bay.angle)
    const dx = x - bay.x
    const dz = z - bay.z
    const lx = dx * cos + dz * sin
    const lz = -dx * sin + dz * cos
    if (Math.abs(lx) <= bay.width / 2 && Math.abs(lz) <= bay.length / 2) return bay
  }
  return null
}
