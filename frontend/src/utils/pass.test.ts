import { describe, expect, it } from 'vitest'
import type { MonitoringDevice, MySession, ParkingSession, ParkingZone, Reservation } from '../types'
import { driverNotices, staffNotices } from './notices'
import { findBookings, findStays, passLine, passLink, passState, readCode } from './pass'

const now = Date.parse('2026-03-02T10:00:00Z')
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString()
const booking = (extra: Partial<Reservation> = {}): Reservation =>
  ({ id: 1, code: 'RES-7K2M9Q', plateNumber: 'TS 09 AB 1234', status: 'CONFIRMED', startTime: at(60), endTime: at(120), zoneName: 'Level 1', siteName: 'Inorbit Mall', assignedSpaceCode: 'A07', ...extra }) as Reservation

describe('passState', () => {
  it('follows a booking through the day', () => {
    expect(passState(booking(), now)).toBe('early')
    expect(passState(booking({ startTime: at(15) }), now)).toBe('ready')
    expect(passState(booking({ status: 'ACTIVE' }), now)).toBe('parked')
    expect(passState(booking({ status: 'ACTIVE', endTime: at(-1) }), now)).toBe('over')
    expect(passState(booking({ startTime: at(-90), endTime: at(-1) }), now)).toBe('ended')
    expect(passState(booking({ status: 'CANCELLED' }), now)).toBe('cancelled')
  })

  it('says how long until check-in', () => {
    expect(passLine(booking(), now)).toBe('Check-in opens in 45 minutes')
  })
})

describe('finding a pass at the gate', () => {
  it('reads links, codes and plates however they are typed', () => {
    const link = passLink('RES-7K2M9Q', 'https://example.test')
    expect(readCode(link)).toBe('RES-7K2M9Q')
    for (const typed of [link, 'res 7k2m9q', 'ts09ab1234', '1234']) expect(findBookings(typed, [booking()], now)).toHaveLength(1)
    expect(findBookings('a', [booking()], now)).toHaveLength(0)
  })

  it('shows the booking that can be used now first', () => {
    const rows = [booking({ id: 1, status: 'CANCELLED', code: 'RES-A' }), booking({ id: 2, startTime: at(5), code: 'RES-B' }), booking({ id: 3, code: 'RES-C' })]
    expect(findBookings('1234', rows, now).map((row) => row.id)).toEqual([2, 3, 1])
  })

  it('finds a car without a booking by its bay', () => {
    const stays = [{ id: 1, status: 'ACTIVE', code: 'STY-1', spaceCode: 'B12' }, { id: 2, status: 'COMPLETED', code: 'STY-2', spaceCode: 'B12' }] as ParkingSession[]
    expect(findStays('b12', stays).map((row) => row.id)).toEqual([1])
  })
})

describe('notices', () => {
  it('tells staff about late cars before full areas before cameras', () => {
    const notices = staffNotices({
      now,
      bookings: [booking({ status: 'ACTIVE', endTime: at(-30) })],
      zones: [{ id: 4, name: 'Level 1', siteName: 'Inorbit Mall', totalSpaces: 10, availableSpaces: 0 } as ParkingZone],
      devices: [{ id: 9, zoneId: 4, zoneName: 'Level 1', status: 'OFFLINE' } as MonitoringDevice, { id: 8, zoneId: 4, status: 'ONLINE' } as MonitoringDevice],
    })
    expect(notices.map((notice) => notice.kind)).toEqual(['late', 'full', 'device'])
    expect(notices[0].detail).toContain('30 minutes over')
  })

  it('reminds a driver to check in and to pay', () => {
    const notices = driverNotices({ now, bookings: [booking({ startTime: at(10) })], stays: [{ id: 5, amount: 80, paymentStatus: 'PENDING', zoneName: 'Level 1' } as MySession] })
    expect(notices.map((notice) => notice.kind)).toEqual(['booking', 'pay'])
  })
})
