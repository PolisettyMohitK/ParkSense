/**
 * Tells parked bays from empty ones in a photo. Runs in the browser: the picture never leaves the device.
 *
 * 1. Every bay is straightened into the same small upright patch, whatever the camera angle. Averaging
 *    many pixels per cell removes the grain of the asphalt.
 * 2. The bare ground of this very picture is found: the commonest brightness and colour just outside the
 *    ends of the bays. Everything is measured against it, so sun, cloud and paving do not matter.
 * 3. Nine simple measurements (edges, contrast, colour, how much bare ground is left) go into a small
 *    logistic model. The vision service uses the same steps and the same numbers.
 */
import { perspective } from './rows'

export type Point = [number, number]
export type Quad = [Point, Point, Point, Point]

/** Red, green, blue, alpha per pixel, as a canvas gives them. */
export interface Picture {
  width: number
  height: number
  data: Uint8ClampedArray | Uint8Array
}

export interface BayOutline {
  id: string
  /** Corners in pixels: top left, top right, bottom right, bottom left. */
  corners: Quad
}

export interface BayReading {
  id: string
  occupied: boolean
  /** Chance that something is parked here, 0 to 1. */
  score: number
  /** 0 = could be either, 1 = certain. */
  confidence: number
}

const ACROSS = 16
const ALONG = 32
/** Samples per cell in each direction. */
const FINE = 4

interface Patch {
  /** Brightness on a log scale, so shade is the same step down everywhere. */
  tone: Float64Array
  /** Colour without brightness, two values per cell. */
  tint: Float64Array
  /** Share of the patch that lies inside the picture. */
  inside: number
}

function patchOf({ width, height, data }: Picture, corners: Quad, u0: number, u1: number, v0: number, v1: number, across: number, along: number): Patch {
  const at = perspective(corners)
  const tone = new Float64Array(across * along)
  const tint = new Float64Array(across * along * 2)
  let inside = 0
  for (let row = 0; row < along; row += 1) {
    for (let column = 0; column < across; column += 1) {
      let r = 0
      let g = 0
      let b = 0
      for (let j = 0; j < FINE; j += 1) {
        for (let i = 0; i < FINE; i += 1) {
          const [x, y] = at(u0 + ((column * FINE + i + 0.5) / (across * FINE)) * (u1 - u0), v0 + ((row * FINE + j + 0.5) / (along * FINE)) * (v1 - v0))
          if (x >= 0 && y >= 0 && x < width && y < height) inside += 1
          const p = (Math.min(height - 1, Math.max(0, Math.trunc(y))) * width + Math.min(width - 1, Math.max(0, Math.trunc(x)))) * 4
          r += data[p]
          g += data[p + 1]
          b += data[p + 2]
        }
      }
      const cells = FINE * FINE
      const light = (0.299 * r + 0.587 * g + 0.114 * b) / cells
      const cell = row * across + column
      tone[cell] = Math.log(light + 10)
      tint[cell * 2] = (r / cells - light) / (light + 10)
      tint[cell * 2 + 1] = (b / cells - light) / (light + 10)
    }
  }
  return { tone, tint, inside: inside / (across * along * FINE * FINE) }
}

const middleOf = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const half = sorted.length >> 1
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}

/** Brightness and colour of the bare ground in this picture. */
export function groundOf(picture: Picture, bays: Quad[]): { tone: number; tint: [number, number] } | null {
  const tones: number[] = []
  const reds: number[] = []
  const blues: number[] = []
  for (const corners of bays) {
    for (const [from, to] of [[-0.42, -0.1], [1.1, 1.42], [0.1, 0.9]]) {
      const patch = patchOf(picture, corners, 0.1, 0.9, from, to, 8, 6)
      if (patch.inside < 0.98) continue
      patch.tone.forEach((value, i) => {
        tones.push(value)
        reds.push(patch.tint[i * 2])
        blues.push(patch.tint[i * 2 + 1])
      })
    }
  }
  if (tones.length === 0) return null
  const [low, high, bins] = [2.3, 5.6, 60]
  const step = (high - low) / bins
  const count = new Float64Array(bins + 4)
  for (const value of tones) {
    const bin = Math.floor((value - low) / step)
    if (bin >= 0 && bin < bins) count[bin + 2] += 1
  }
  let best = 0
  let most = -1
  for (let i = 0; i < bins; i += 1) {
    const near = count[i] + 2 * count[i + 1] + 3 * count[i + 2] + 2 * count[i + 3] + count[i + 4]
    if (near > most) {
      most = near
      best = i
    }
  }
  const peak = low + (best + 0.5) * step
  const near = tones.map((_, i) => i).filter((i) => Math.abs(tones[i] - peak) < 0.14)
  if (near.length === 0) return null
  return { tone: middleOf(near.map((i) => tones[i])), tint: [middleOf(near.map((i) => reds[i])), middleOf(near.map((i) => blues[i]))] }
}

/** The nine measurements of one bay, in the order of WEIGHTS. */
export function measureBay(picture: Picture, corners: Quad, ground: { tone: number; tint: [number, number] }): number[] {
  const { tone, tint } = patchOf(picture, corners, 0.1, 0.9, 0.08, 0.92, ACROSS, ALONG)
  const cells = tone.length
  const level = tone.map((value) => value - ground.tone)
  let edge = 0
  let edges = 0
  let away = 0
  let colour = 0
  let bright = 0
  let dark = 0
  let bare = 0
  const rows: number[] = []
  for (let row = 0; row < ALONG; row += 1) {
    let sum = 0
    for (let column = 0; column < ACROSS; column += 1) {
      const i = row * ACROSS + column
      const value = level[i]
      sum += value
      away += Math.min(Math.abs(value), 1.2)
      colour += Math.min(Math.hypot(tint[i * 2] - ground.tint[0], tint[i * 2 + 1] - ground.tint[1]), 0.5)
      if (value > 0.22) bright += 1
      if (value < -1.05) dark += 1
      if (Math.abs(value) < 0.16) bare += 1
      if (row > 0 && column > 0) {
        const step = Math.min(Math.abs(value - level[i - 1]) + Math.abs(value - level[i - ACROSS]), 1)
        edge += step
        if (step > 0.22) edges += 1
      }
    }
    rows.push(sum / ACROSS)
  }
  const pairs = (ACROSS - 1) * (ALONG - 1)
  const sorted = Float64Array.from(level).sort()
  const mean = rows.reduce((a, b) => a + b, 0) / ALONG
  return [
    edge / pairs, edges / pairs, sorted[Math.floor(cells * 0.9)] - sorted[Math.floor(cells * 0.1)], away / cells, colour / cells, bright / cells, dark / cells,
    Math.sqrt(rows.reduce((a, b) => a + (b - mean) ** 2, 0) / ALONG), bare / cells,
  ]
}

/** One weight per measurement, then the offset. Fitted on computer-made pictures; see docs/architecture/camera-algorithm.md. */
export const WEIGHTS = [7.396, 4.189, 1.086, 0.748, 6.118, 3.356, 3.348, 4.017, -0.817, -5.393]

/** Reads every bay of one picture. */
export function readBays(picture: Picture, bays: BayOutline[]): BayReading[] {
  const ground = groundOf(picture, bays.map((bay) => bay.corners))
  return bays.map(({ id, corners }) => {
    if (!ground) return { id, occupied: false, score: 0.5, confidence: 0 }
    const sum = measureBay(picture, corners, ground).reduce((total, value, i) => total + value * WEIGHTS[i], WEIGHTS[WEIGHTS.length - 1])
    const score = 1 / (1 + Math.exp(-sum))
    return { id, score, occupied: score >= 0.5, confidence: Math.abs(score - 0.5) * 2 }
  })
}
