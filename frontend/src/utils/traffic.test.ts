import { describe, expect, it } from 'vitest'
import { fit, project, spread, toScreen } from '../components/mapView'
import { csvCell, toCsv } from './csv'
import { busiest, byDay, hourName, hourRange } from './traffic'

describe('hours', () => {
  it('names hours the way people say them', () => {
    expect([0, 9, 12, 18, 24].map(hourName)).toEqual(['12 am', '9 am', '12 pm', '6 pm', '12 am'])
    expect([18, 11, 23].map(hourRange)).toEqual(['6–7 pm', '11 am–12 pm', '11 pm–12 am'])
  })
  it('finds the busiest hour, or none', () => {
    expect(busiest([{ dayOfWeek: 1, hour: 9, events: 4 }, { dayOfWeek: 5, hour: 18, events: 11 }])).toEqual({ day: 'Fri', hour: 18, events: 11 })
    expect(busiest([])).toBeNull()
  })
  it('adds hours up into days', () => {
    const at = (day: number, hour: number) => new Date(2026, 2, day, hour).toISOString()
    const days = byDay([{ bucket: at(3, 9), occupiedEvents: 2, vacantEvents: 1, netEvents: 0 }, { bucket: at(2, 10), occupiedEvents: 5, vacantEvents: 0, netEvents: 0 }, { bucket: at(3, 20), occupiedEvents: 4, vacantEvents: 6, netEvents: 0 }])
    expect(days.map((day) => [day.arrivals, day.departures])).toEqual([[5, 0], [6, 7]])
  })
})

describe('CSV files', () => {
  it('quotes what needs quoting', () => {
    expect(toCsv(['Bay', 'Note'], [['A01', 'says "hi", twice'], ['A02', null]])).toBe('Bay,Note\r\nA01,"says ""hi"", twice"\r\nA02,')
  })
  it('never lets a spreadsheet run typed text as a formula', () => {
    expect(csvCell('=1+1')).toBe("'=1+1")
    expect(csvCell(-40)).toBe('-40')
  })
})

describe('city map', () => {
  const map = { box: { south: 17, west: 78, north: 18, east: 79 }, width: 1000, height: 1000 }
  it('puts places where they belong', () => {
    expect(project(map, 17.5, 78.25)).toEqual([250, 500])
  })
  it('keeps every place inside the frame', () => {
    const size = { width: 800, height: 500 }
    const points: Array<[number, number]> = [[100, 100], [900, 700], [400, 300]]
    const view = fit(points, size, { top: 40, right: 40, bottom: 40, left: 40 })
    for (const [x, y] of points.map((point) => toScreen(view, size, point))) {
      expect(x).toBeGreaterThanOrEqual(39.9)
      expect(x).toBeLessThanOrEqual(760.1)
      expect(y).toBeGreaterThanOrEqual(39.9)
      expect(y).toBeLessThanOrEqual(460.1)
    }
  })
  it('separates pins that sit on each other', () => {
    const out = spread([[10, 10], [10, 10], [14, 10]], 30)
    for (let a = 0; a < 3; a += 1) for (let b = a + 1; b < 3; b += 1) expect(Math.hypot(out[a][0] - out[b][0], out[a][1] - out[b][1])).toBeGreaterThan(29)
  })
})
