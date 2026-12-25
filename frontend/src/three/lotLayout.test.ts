import { describe, expect, it } from 'vitest'
import { AISLE_WIDTH, BAY_LENGTH, bayAt, bestRows, drivePath, parkedPose, planLot } from './lotLayout'

const grid = (count: number, columns = 4, dx = 92, dy = 112) =>
  Array.from({ length: count }, (_, i) => {
    const x = 40 + (i % columns) * dx
    const y = 60 + Math.floor(i / columns) * dy
    return { id: i + 1, code: `A${String(i + 1).padStart(2, '0')}`, positionX: x, positionY: y, polygon: `[${x},${y} ${x + 70},${y} ${x + 70},${y + 100} ${x},${y + 100}]` }
  })

describe('planLot', () => {
  it('opens aisles in a grid nobody could drive through', () => {
    const plan = planLot(grid(24))
    expect(plan.arranged).toBe(true)
    expect(plan.aisles.length).toBeGreaterThan(0)
    for (const bay of plan.bays) {
      expect(bay.aisleZ).not.toBeNull()
      expect(Math.abs(bay.z - (bay.aisleZ as number))).toBeCloseTo(AISLE_WIDTH / 2 + BAY_LENGTH / 2)
    }
  })

  it('never puts two bays on top of each other, and keeps them all on the slab', () => {
    for (const count of [1, 3, 10, 14, 20, 28, 45]) {
      const plan = planLot(grid(count), 1)
      expect(plan.bays).toHaveLength(count)
      plan.bays.forEach((a, i) => {
        expect(Math.abs(a.x) + a.width / 2).toBeLessThanOrEqual(plan.width / 2)
        expect(Math.abs(a.z) + a.length / 2).toBeLessThanOrEqual(plan.depth / 2 + 0.01)
        plan.bays.slice(i + 1).forEach((b) => {
          const apart = Math.abs(a.x - b.x) >= a.width - 0.01 || Math.abs(a.z - b.z) >= a.length - 0.01
          expect(apart).toBe(true)
        })
      })
    }
  })

  it('goes wide on a wide screen and deep on a phone', () => {
    expect(bestRows(24, 2.6)).toBe(2)
    expect(bestRows(24, 0.9)).toBe(4)
  })

  it('keeps a real layout exactly where it is', () => {
    // Two rows of full-size bays with a 6 m aisle between them, in metres times ten.
    const rows = [0, 110].flatMap((y, row) =>
      Array.from({ length: 5 }, (_, i) => ({ id: row * 5 + i + 1, code: `${row}${i}`, polygon: `[[${i * 25},${y}],[${i * 25 + 25},${y}],[${i * 25 + 25},${y + 50}],[${i * 25},${y + 50}]]` })),
    )
    const plan = planLot(rows)
    expect(plan.arranged).toBe(false)
    expect(plan.aisles).toHaveLength(1)
    expect(plan.bays[0].x).toBeCloseTo(-5)
    expect(plan.bays[0].z).toBeCloseTo(-5.5)
  })

  it('leaves angled survey bays alone', () => {
    const angled = [0, 1, 2].map((i) => ({ id: i + 1, code: `S${i}`, polygon: `[[${i * 30 + 10},0],[${i * 30 + 35},0],[${i * 30 + 25},50],[${i * 30},50]]` }))
    const plan = planLot(angled)
    expect(plan.arranged).toBe(false)
    expect(plan.bays.every((bay) => bay.mouth === 0)).toBe(true)
  })

  it('handles an empty area', () => {
    expect(planLot([]).bays).toEqual([])
  })
})

describe('drivePath', () => {
  it('ends parked, nose away from the aisle', () => {
    const plan = planLot(grid(24))
    for (const bay of plan.bays) {
      const path = drivePath(bay, -plan.width / 2 - 6)!
      const end = path.at(path.length)
      const parked = parkedPose(bay)
      expect(end.x).toBeCloseTo(parked.x)
      expect(end.z).toBeCloseTo(parked.z)
      expect(Math.cos(end.heading - parked.heading)).toBeCloseTo(1, 1)
      // Starts by driving along +X.
      expect(Math.cos(path.at(0.1).heading + Math.PI / 2)).toBeCloseTo(1, 2)
    }
  })

  it('has no jumps along the way', () => {
    const plan = planLot(grid(12))
    const path = drivePath(plan.bays[7], -20)!
    let last = path.at(0)
    for (let d = 0.1; d <= path.length; d += 0.1) {
      const here = path.at(d)
      expect(Math.hypot(here.x - last.x, here.z - last.z)).toBeLessThan(0.12)
      expect(Math.abs(Math.atan2(Math.sin(here.heading - last.heading), Math.cos(here.heading - last.heading)))).toBeLessThan(0.12)
      last = here
    }
  })
})

describe('bayAt', () => {
  it('finds the bay under a point and nothing in the aisle', () => {
    const plan = planLot(grid(24))
    expect(bayAt(plan, plan.bays[5].x, plan.bays[5].z)?.id).toBe(plan.bays[5].id)
    expect(bayAt(plan, 0, plan.aisles[0])).toBeNull()
  })
})
