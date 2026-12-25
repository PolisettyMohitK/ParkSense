import { beforeEach, describe, expect, it } from 'vitest'
import type { MySession, ParkingSession, ParkingSpace, ParkingZone, PlaceSummary, Reservation, Vehicle } from '../types'
import { DemoEngine, DemoError } from './engine'

const HOUR = 3_600_000
const [ADMIN, DRIVER] = [1, 3]

function memory() {
  const held = new Map<string, string>()
  return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value), removeItem: (key: string) => void held.delete(key) }
}

describe('demo engine', () => {
  let clock: number
  let store: ReturnType<typeof memory>
  let engine: DemoEngine
  const call = <T,>(method: string, path: string, options: { userId?: number; params?: Record<string, unknown>; body?: Record<string, unknown> } = {}) =>
    engine.handle({ method, path, params: options.params ?? {}, body: options.body ?? {}, userId: options.userId ?? DRIVER }) as T
  const failing = (run: () => unknown): DemoError => {
    try {
      run()
    } catch (error) {
      return error as DemoError
    }
    throw new Error('Expected a refusal')
  }
  const paidZone = () => {
    const place = call<PlaceSummary[]>('GET', 'places').find((item) => (item.hourlyRate ?? 0) > 0)!
    return { place, zone: call<ParkingZone[]>('GET', `places/${place.siteId}/zones`).find((item) => item.availableSpaces > 0)! }
  }
  const book = (extra: Record<string, unknown> = {}) => {
    const { zone } = paidZone()
    const vehicle = call<Vehicle[]>('GET', 'vehicles')[0]
    return call<Reservation>('POST', 'reservations', { body: { zoneId: zone.id, vehicleId: vehicle.id, startTime: new Date(clock).toISOString(), endTime: new Date(clock + 2 * HOUR).toISOString(), ...extra } })
  }

  beforeEach(() => {
    clock = Date.parse('2026-03-02T05:30:00Z')
    store = memory()
    engine = new DemoEngine(store, () => clock)
    for (const row of call<Reservation[]>('GET', 'reservations')) if (row.status === 'CONFIRMED') call('POST', `reservations/${row.id}/cancel`)
  })

  it('takes a driver from booking to payment', () => {
    const { place } = paidZone()
    const booking = book()
    expect(booking.status).toBe('CONFIRMED')
    expect(booking.estimatedAmount).toBe(2 * place.hourlyRate!)

    call('POST', `reservations/${booking.id}/check-in`)
    const stay = call<MySession>('GET', 'me/sessions/active')
    expect(stay.spaceCode).toBe(booking.assignedSpaceCode)

    clock += 2.5 * HOUR
    call('POST', `reservations/${booking.id}/check-out`)
    const done = call<MySession[]>('GET', 'me/sessions').find((row) => row.id === stay.id)!
    expect(done).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PENDING', amount: 3 * place.hourlyRate! })

    call('POST', `me/sessions/${stay.id}/pay`, { body: { method: 'UPI' } })
    expect(call<MySession>('GET', `me/sessions/${stay.id}`).paymentStatus).toBe('PAID')
    expect(call<MySession | ''>('GET', 'me/sessions/active')).toBe('')
  })

  it('never gives one bay to two bookings', () => {
    const first = book()
    const refusal = failing(() =>
      call('POST', 'reservations', { userId: ADMIN, body: { userId: 1, zoneId: first.zoneId, vehicleId: first.vehicleId, assignedSpaceId: first.assignedSpaceId, startTime: first.startTime, endTime: first.endTime } }),
    )
    expect(refusal.status).toBeGreaterThanOrEqual(400)
    expect(failing(() => book()).status).toBe(409)
  })

  it('refuses times that make no sense', () => {
    expect(failing(() => book({ endTime: new Date(clock - HOUR).toISOString() })).status).toBe(400)
    expect(failing(() => book({ startTime: new Date(clock - HOUR).toISOString() })).status).toBe(400)
    expect(failing(() => book({ endTime: new Date(clock + 30 * HOUR).toISOString() })).status).toBe(400)
  })

  it('keeps drivers out of staff pages and other people’s bookings', () => {
    expect(failing(() => call('GET', 'sessions')).status).toBe(403)
    const other = call<Reservation[]>('GET', 'reservations', { userId: ADMIN }).find((row) => row.userId !== DRIVER)!
    expect(failing(() => call('GET', `reservations/${other.id}`)).status).toBe(403)
  })

  it('counts every bay once and follows what a camera reports', () => {
    const zones = call<ParkingZone[]>('GET', 'parking/zones', { userId: ADMIN })
    const zone = zones.find((item) => item.availableSpaces > 1)!
    const bays = call<ParkingSpace[]>('GET', 'parking/spaces', { userId: ADMIN, params: { zoneId: zone.id } })
    expect(bays).toHaveLength(zone.totalSpaces)
    const free = bays.find((bay) => bay.status === 'AVAILABLE')!
    call('POST', 'occupancy/events', { userId: ADMIN, body: { spaceId: free.id, state: 'OCCUPIED', source: 'CAMERA', confidence: 0.97 } })
    const after = call<ParkingZone[]>('GET', 'parking/zones', { userId: ADMIN }).find((item) => item.id === zone.id)!
    expect(after.availableSpaces).toBe(zone.availableSpaces - 1)
    expect(call<ParkingSession | ''>('GET', `sessions/spaces/${free.id}`, { userId: ADMIN })).not.toBe('')
    call('POST', 'occupancy/events', { userId: ADMIN, body: { spaceId: free.id, state: 'VACANT', source: 'CAMERA', confidence: 0.97 } })
    expect(call<ParkingZone[]>('GET', 'parking/zones', { userId: ADMIN }).find((item) => item.id === zone.id)!.availableSpaces).toBe(zone.availableSpaces)
  })

  it('remembers changes after a reload', () => {
    const booking = book()
    engine.flush()
    engine = new DemoEngine(store, () => clock)
    expect(call<Reservation>('GET', `reservations/${booking.id}`).code).toBe(booking.code)
  })

  it('keeps living without ever breaking its own rules', () => {
    for (let i = 0; i < 400; i += 1) {
      clock += 9000
      engine.step()
    }
    for (const zone of call<ParkingZone[]>('GET', 'parking/zones', { userId: ADMIN })) {
      expect(zone.availableSpaces).toBeGreaterThanOrEqual(0)
      expect(zone.occupiedSpaces + zone.availableSpaces).toBeLessThanOrEqual(zone.totalSpaces)
    }
    const active = call<ParkingSession[]>('GET', 'sessions', { userId: ADMIN, params: { status: 'ACTIVE' } })
    expect(new Set(active.map((row) => row.spaceId)).size).toBe(active.length)
  })

  it('turns a measured plot into bays that open once they are confirmed', () => {
    const admin = { userId: ADMIN }
    type Survey = { id: number; profile: string; imported: boolean; layoutJson: string }
    const [survey] = call<Survey[]>('GET', 'parking/sites/1/surveys', admin)
    const planned = JSON.parse(survey.layoutJson).bays as Array<{ code: string }>
    const zone = call<ParkingZone[]>('GET', 'parking/zones', admin).find((item) => item.siteId === 1)!
    const bays = () => call<ParkingSpace[]>('GET', 'parking/spaces', { ...admin, params: { zoneId: zone.id } })
    const before = bays()
    expect(planned.some((bay) => before.some((space) => space.code === bay.code))).toBe(false)

    const added = call<{ spacesCreated: number }>('POST', `parking/sites/1/surveys/${survey.id}/import`, admin)
    expect(added.spacesCreated).toBe(planned.length)
    const waiting = bays().filter((space) => space.verificationStatus === 'PROPOSED')
    expect(waiting).toHaveLength(planned.length)
    expect(failing(() => call('POST', `parking/sites/1/surveys/${survey.id}/import`, admin)).status).toBe(409)

    for (const space of waiting) call('PATCH', `parking/spaces/${space.id}/verify`, { ...admin, params: { status: 'VERIFIED' } })
    expect(bays().filter((space) => space.verificationStatus === 'VERIFIED')).toHaveLength(before.length + planned.length)
  })

  it('lays the same plot out again for another kind of vehicle', () => {
    const count = (profile: string) =>
      call<{ result: { layout: { bays: unknown[] } } }>('POST', 'surveys/sample-plot/layout', { userId: ADMIN, body: { profile } }).result.layout.bays.length
    expect(count('BIKE')).toBeGreaterThan(count('CAR'))
    expect(count('CAR')).toBeGreaterThan(count('BUS'))
    expect(failing(() => call('POST', 'surveys', { userId: ADMIN, body: { profile: 'CAR' } })).status).toBe(400)
  })
})
