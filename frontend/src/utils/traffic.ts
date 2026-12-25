import type { HeatmapCell, UtilizationPoint } from '../types'

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** "6 pm" */
export function hourName(hour: number): string {
  const h = ((hour % 24) + 24) % 24
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`
}

/** "6–7 pm" or "11 am–12 pm" */
export function hourRange(hour: number): string {
  const [from, to] = [hourName(hour), hourName(hour + 1)]
  return from.slice(-2) === to.slice(-2) ? `${from.slice(0, -3)}–${to}` : `${from}–${to}`
}

export function busiest(cells: HeatmapCell[]): { day: string; hour: number; events: number } | null {
  const top = cells.reduce<HeatmapCell | null>((best, cell) => (cell.events > (best?.events ?? 0) ? cell : best), null)
  return top ? { day: DAYS[top.dayOfWeek - 1], hour: top.hour, events: top.events } : null
}

/** Hourly counts added up into calendar days in the viewer's time zone. */
export function byDay(points: UtilizationPoint[]): Array<{ at: Date; arrivals: number; departures: number }> {
  const days = new Map<number, { at: Date; arrivals: number; departures: number }>()
  for (const point of points) {
    const at = new Date(point.bucket)
    at.setHours(0, 0, 0, 0)
    const row = days.get(at.getTime()) ?? { at, arrivals: 0, departures: 0 }
    row.arrivals += point.occupiedEvents
    row.departures += point.vacantEvents
    days.set(at.getTime(), row)
  }
  return [...days.values()].sort((a, b) => a.at.getTime() - b.at.getTime())
}
