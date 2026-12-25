// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import lot from './fixtures/lot.json'
import { groundOf, readBays, type Picture, type Quad } from './detect'
import { cutRow, perspective, planOf } from './rows'
import { SAMPLE_FRAMES, SAMPLE_ROWS } from './samples'

/** The same picture and answers are used by vision-service/tests/test_occupancy.py. */
function lotPicture(): Picture {
  const rgb = gunzipSync(readFileSync(fileURLToPath(new URL('./fixtures/lot-320x180.rgb.gz', import.meta.url))))
  const data = new Uint8ClampedArray(lot.width * lot.height * 4)
  for (let i = 0; i < lot.width * lot.height; i += 1) data.set([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], 255], i * 4)
  return { width: lot.width, height: lot.height, data }
}
const outlines = lot.bays.map((bay) => ({ id: bay.code, corners: bay.corners as unknown as Quad }))

describe('readBays', () => {
  it('finds every parked car and no others', () => {
    const reading = readBays(lotPicture(), outlines)
    expect(reading.filter((bay) => bay.occupied).map((bay) => bay.id)).toEqual(lot.bays.filter((bay) => bay.taken).map((bay) => bay.code))
  })

  it('gives the same scores as the vision service', () => {
    readBays(lotPicture(), outlines).forEach((bay, i) => expect(bay.score).toBeCloseTo(lot.bays[i].score, 3))
  })

  it('still works when the whole picture is darker', () => {
    const picture = lotPicture()
    const dim = { ...picture, data: picture.data.map((value) => value * 0.6) }
    expect(readBays(dim, outlines).map((bay) => bay.occupied)).toEqual(lot.bays.map((bay) => bay.taken))
  })

  it('calls plain ground free, whatever its colour', () => {
    for (const shade of [30, 120, 230]) {
      const data = new Uint8ClampedArray(200 * 120 * 4).map((_, i) => (i % 4 === 3 ? 255 : shade + ((i * 7919) % 9) - 4))
      const reading = readBays({ width: 200, height: 120, data }, [{ id: 'A1', corners: [[60, 40], [100, 40], [100, 90], [60, 90]] }])
      expect(reading[0].occupied).toBe(false)
    }
  })

  it('does not guess when a bay lies outside the picture', () => {
    const reading = readBays(lotPicture(), [{ id: 'X', corners: [[900, 900], [950, 900], [950, 990], [900, 990]] }])
    expect(reading[0]).toMatchObject({ occupied: false, confidence: 0 })
    expect(groundOf(lotPicture(), [])).toBeNull()
  })
})

describe('rows of bays', () => {
  it('meets the four corners exactly', () => {
    const corners: Quad = [[0.27, 0.29], [0.77, 0.31], [0.8, 0.43], [0.22, 0.4]]
    const at = perspective(corners)
    ;[at(0, 0), at(1, 0), at(1, 1), at(0, 1)].forEach((point, i) => {
      expect(point[0]).toBeCloseTo(corners[i][0])
      expect(point[1]).toBeCloseTo(corners[i][1])
    })
  })

  it('cuts neighbours that share an edge', () => {
    const bays = cutRow(SAMPLE_ROWS[0])
    expect(bays).toHaveLength(7)
    for (let i = 1; i < bays.length; i += 1) expect(bays[i][0]).toEqual(bays[i - 1][1])
  })

  it('matches the bays of the sample pictures', () => {
    SAMPLE_ROWS.flatMap(cutRow).forEach((corners, i) =>
      corners.forEach(([x, y], k) => {
        expect(x * lot.width).toBeCloseTo(lot.bays[i].corners[k][0], 0)
        expect(y * lot.height).toBeCloseTo(lot.bays[i].corners[k][1], 0)
      }),
    )
    expect(SAMPLE_FRAMES.map((frame) => frame.taken.length)).toEqual([4, 10, 7])
  })

  it('leaves an aisle between two rows seen from above', () => {
    const plan = planOf(SAMPLE_ROWS).map((text) => JSON.parse(text) as number[][])
    expect(plan).toHaveLength(14)
    expect(plan[7][0][1] - plan[0][2][1]).toBeGreaterThan(6)
  })
})
