import { describe, expect, it } from 'vitest'
import { freshNames, nearestFree, rowName } from './bayNames'

describe('bay names', () => {
  it('counts rows past Z', () => {
    expect([0, 25, 26, 27, 51, 52].map(rowName)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA'])
  })

  it('keeps a plan as it is when nothing is taken', () => {
    expect(freshNames(['A01', 'A02', 'B01'], [])).toEqual(['A01', 'A02', 'B01'])
  })

  it('offers the closest free bay when one is taken', () => {
    const bays = [['A01', 'AVAILABLE'], ['A02', 'OCCUPIED'], ['A10', 'OCCUPIED'], ['A09', 'OCCUPIED'], ['A11', 'AVAILABLE'], ['A12', 'AVAILABLE']].map(([code, status]) => ({ code, status }))
    expect(nearestFree(bays, bays[2])?.code).toBe('A11')
    expect(nearestFree([bays[2], bays[3]], bays[2])).toBeUndefined()
  })

  it('moves new rows past the rows in use', () => {
    expect(freshNames(['A01', 'B01', 'B02'], ['A01', 'A12', 'C03'])).toEqual(['B01', 'D01', 'D02'])
  })
})
