import { formatDistanceStrict } from 'date-fns'
import { formatMoney } from './format'
import { passState } from './pass'
import type { MonitoringDevice, MySession, ParkingZone, Reservation } from '../types'

export interface Notice {
  /** Changes when there is something new to say, so a read notice can come back. */
  key: string
  kind: 'full' | 'device' | 'late' | 'closed' | 'pay' | 'booking'
  title: string
  detail: string
  to: string
}

/** What needs a person on the operator's side, most pressing first. */
export function staffNotices({ zones, devices, bookings, now }: { zones: ParkingZone[]; devices: MonitoringDevice[]; bookings: Reservation[]; now: number }): Notice[] {
  const venue = new Map(zones.map((zone) => [zone.id, zone.siteName]))
  const late = bookings
    .filter((item) => passState(item, now) === 'over')
    .map((item): Notice => ({
      key: `late${item.id}`, kind: 'late', title: `${item.plateNumber} has stayed past its booking`,
      detail: `${formatDistanceStrict(now, Date.parse(item.endTime))} over, ${item.siteName ?? item.zoneName}, bay ${item.assignedSpaceCode ?? '?'}`, to: `/gate?code=${item.code}`,
    }))
  const full = zones
    .filter((zone) => zone.totalSpaces > 0 && zone.availableSpaces === 0)
    .map((zone): Notice => ({ key: `full${zone.id}`, kind: 'full', title: `${zone.siteName}, ${zone.name} is full`, detail: 'Send drivers to another level or place', to: `/map?area=${zone.id}` }))
  const down = devices
    .filter((device) => device.status !== 'ONLINE')
    .map((device): Notice => ({
      key: `device${device.id}${device.status}`, kind: 'device', title: `Camera ${device.status === 'OFFLINE' ? 'offline' : 'in maintenance'} at ${venue.get(device.zoneId) ?? device.zoneName}`,
      detail: [device.zoneName, device.lastSeenAt ? `last seen ${formatDistanceStrict(now, Date.parse(device.lastSeenAt))} ago` : null].filter(Boolean).join(', '), to: '/admin/devices',
    }))
  return [...late, ...full, ...down]
}

/** What a driver would want to be told without asking. */
export function driverNotices({ bookings, stays, now }: { bookings: Reservation[]; stays: MySession[]; now: number }): Notice[] {
  const out: Notice[] = []
  for (const item of bookings) {
    const state = passState(item, now)
    const place = item.siteName ?? item.zoneName
    const bay = `Bay ${item.assignedSpaceCode ?? ''}`
    if (state === 'over') out.push({ key: `over${item.id}`, kind: 'late', title: 'You are past your booking', detail: `${place}, ${formatDistanceStrict(now, Date.parse(item.endTime))} over. Extra hours are added to the price.`, to: '/reservations' })
    else if (state === 'parked' && Date.parse(item.endTime) - now < 20 * 60_000) out.push({ key: `ending${item.id}`, kind: 'booking', title: `Your booking ends in ${formatDistanceStrict(Date.parse(item.endTime), now)}`, detail: `${place}, ${bay.toLowerCase()}`, to: '/reservations' })
    else if (state === 'ready') out.push({ key: `ready${item.id}`, kind: 'booking', title: `${bay} is waiting for you`, detail: `${place}. You can check in now.`, to: '/reservations' })
    else if (state === 'early' && Date.parse(item.startTime) - now < 2 * 3_600_000) out.push({ key: `soon${item.id}`, kind: 'booking', title: `${place} in ${formatDistanceStrict(Date.parse(item.startTime), now)}`, detail: `${bay}, ${item.zoneName}`, to: '/reservations' })
  }
  for (const stay of stays) {
    if (stay.paymentStatus === 'PENDING') out.push({ key: `pay${stay.id}`, kind: 'pay', title: `${formatMoney(stay.amount)} to pay`, detail: `Your stay at ${stay.siteName ?? stay.zoneName}`, to: '/reservations' })
  }
  return out
}
