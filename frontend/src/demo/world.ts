import { createRandom } from './random'
import { RUSH, VENUES } from './venues'
import type { SiteSurvey } from '../api/parking'
import type {
  EventSource,
  MonitoringDevice,
  OccupancyEvent,
  OccupancyState,
  OperationalState,
  Organization,
  ParkingSession,
  ParkingSite,
  ParkingSpace,
  ParkingZone,
  Reservation,
  SpaceStatus,
  User,
  Vehicle,
} from '../types'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
/** Hyderabad is UTC+5:30 all year. */
export const IST_OFFSET = 5.5 * HOUR

export type Zone = Omit<ParkingZone, 'totalSpaces' | 'occupiedSpaces' | 'availableSpaces'>
export type Space = Omit<ParkingSpace, 'status'>
export type Session = ParkingSession & { hourlyRate: number | null }

export interface DemoState {
  version: number
  savedAt: number
  nextId: number
  organizations: Organization[]
  sites: ParkingSite[]
  zones: Zone[]
  spaces: Space[]
  users: User[]
  vehicles: Vehicle[]
  devices: MonitoringDevice[]
  reservations: Reservation[]
  sessions: Session[]
  events: OccupancyEvent[]
  /** Without the measured plans themselves; those come from survey.json. `used` holds the bay names that existed before. */
  surveys: Array<Omit<SiteSurvey, 'layoutJson' | 'reportJson'> & { used: string[] }>
}

export const STATE_VERSION = 6

export const DRIVER_ID = 3
const iso = (time: number) => new Date(time).toISOString()

export function code(prefix: string, random: () => number): string {
  const alphabet = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  let out = ''
  for (let i = 0; i < 8; i += 1) out += alphabet[Math.floor(random() * alphabet.length)]
  return `${prefix}-${out}`
}

export function spaceStatus(space: Space): SpaceStatus {
  if (space.operationalState !== 'IN_SERVICE') return 'OUT_OF_SERVICE'
  if (space.occupancyState === 'OCCUPIED') return 'OCCUPIED'
  return space.reserved ? 'RESERVED' : 'AVAILABLE'
}

/** Every started hour is charged, one hour minimum - the same rule as PricingService. */
export function billableHours(ms: number): number {
  return Math.max(1, Math.ceil(Math.floor(Math.max(0, ms) / MINUTE) / 60))
}

export function price(rate: number | null | undefined, ms: number): number {
  return rate && rate > 0 ? rate * billableHours(ms) : 0
}

/* -------------------------------------------------------------------------- *
 * First-run data
 * -------------------------------------------------------------------------- */

const PEOPLE: Array<[string, string, User['role']]> = [
  ['Admin User', 'admin@parking.dev', 'ADMIN'],
  ['Maya Manager', 'manager@parking.dev', 'MANAGER'],
  ['Ravi Driver', 'user@parking.dev', 'USER'],
  ['Ananya Rao', 'ananya@example.com', 'USER'],
  ['Kabir Mehta', 'kabir@example.com', 'USER'],
  ['Sana Iqbal', 'sana@example.com', 'USER'],
  ['Arjun Nair', 'arjun@example.com', 'USER'],
  ['Meera Joshi', 'meera@example.com', 'USER'],
  ['Dev Patel', 'dev@example.com', 'USER'],
  ['Farah Khan', 'farah@example.com', 'USER'],
]

const CARS: Array<[number, string, string, string, string, Vehicle['type']]> = [
  [3, 'TS09AB1234', 'Toyota', 'Corolla', 'White', 'CAR'],
  [3, 'TS09EV0042', 'Tata', 'Nexon EV', 'Blue', 'EV'],
  [4, 'TS07HK2210', 'Hyundai', 'Creta', 'Grey', 'SUV'],
  [5, 'AP28CM7781', 'Honda', 'City', 'Silver', 'CAR'],
  [6, 'TS08JQ5096', 'Maruti Suzuki', 'Baleno', 'Red', 'CAR'],
  [7, 'TS10XE3318', 'MG', 'ZS EV', 'White', 'EV'],
  [8, 'TS13LP8042', 'Kia', 'Seltos', 'White', 'SUV'],
  [9, 'KA05MR6617', 'Skoda', 'Slavia', 'Blue', 'CAR'],
  [10, 'TS11DN2905', 'Volkswagen', 'Virtus', 'Grey', 'CAR'],
]

export function createWorld(now: number): DemoState {
  const random = createRandom(42)
  const created = iso(now - 40 * DAY)
  const state: DemoState = {
    version: STATE_VERSION, savedAt: now, nextId: 10_000,
    organizations: [], sites: [], zones: [], spaces: [], users: [], vehicles: [], devices: [], reservations: [], sessions: [], events: [], surveys: [],
  }

  VENUES.forEach((venue, index) => {
    const organization: Organization = {
      id: index + 1,
      name: index === 0 ? 'Demo Parking Organization' : `${venue.name} Management`,
      code: index === 0 ? 'DEMO' : `PLACE-${venue.slug.toUpperCase()}`,
      contactEmail: `parking@${venue.slug}.example.com`, contactPhone: '+91-40-4000-0000',
      address: `${venue.address}, Hyderabad`, active: true, createdAt: created, updatedAt: created,
    }
    state.organizations.push(organization)
    const site: ParkingSite = {
      id: index + 1, organizationId: organization.id, organizationName: organization.name, name: venue.name,
      code: index === 0 ? 'SITE-1' : `VENUE-${venue.slug.toUpperCase()}`, address: venue.address, city: 'Hyderabad',
      latitude: venue.latitude, longitude: venue.longitude, category: venue.category, description: venue.description,
      coverImageUrl: venue.cover, hourlyRate: venue.rate, openingHours: venue.hours, amenities: venue.amenities,
      active: true, createdAt: created,
    }
    state.sites.push(site)
    for (let level = 1; level <= venue.zones; level += 1) {
      const zone: Zone = {
        id: state.zones.length + 1, siteId: site.id, siteName: site.name,
        name: venue.zones === 1 && index > 0 ? 'Main Lot' : `Level ${level}`, code: index === 0 ? `L${level}` : `P${level}`,
        type: 'STRUCTURED', floor: level === 1 ? 'Ground' : `Level ${level}`, capacity: venue.baysPerZone,
        description: null, active: true, createdAt: created,
      }
      state.zones.push(zone)
      for (let bay = 1; bay <= venue.baysPerZone; bay += 1) {
        const x = 40 + ((bay - 1) % 4) * 92
        const y = 60 + Math.floor((bay - 1) / 4) * 112
        state.spaces.push({
          id: state.spaces.length + 1, zoneId: zone.id, zoneName: zone.name,
          code: `${String.fromCharCode(64 + level)}${String(bay).padStart(2, '0')}`,
          occupancyState: random() < venue.occupancy ? 'OCCUPIED' : 'VACANT', operationalState: 'IN_SERVICE', reserved: false,
          verificationStatus: 'VERIFIED', positionX: x, positionY: y,
          polygon: `[${x},${y} ${x + 70},${y} ${x + 70},${y + 100} ${x},${y + 100}]`,
          label: null, active: true, createdAt: created, updatedAt: created,
        })
      }
    }
  })

  PEOPLE.forEach(([fullName, email, role], index) =>
    state.users.push({
      id: index + 1, fullName, email, role, phone: `+91-90000000${String(index + 1).padStart(2, '0')}`, enabled: true,
      organizationId: 1, organizationName: 'Demo Parking Organization', createdAt: created,
    }),
  )
  CARS.forEach(([ownerId, plateNumber, make, model, color, type], index) =>
    state.vehicles.push({
      id: index + 1, ownerId, ownerName: state.users[ownerId - 1].fullName, plateNumber, make, model, color, type, active: true, createdAt: created,
    }),
  )
  state.zones.forEach((zone) => {
    const offline = zone.id === 9
    state.devices.push({
      id: zone.id, zoneId: zone.id, zoneName: zone.name, name: `${zone.siteName} · ${zone.name} camera`,
      code: `CAM-${String(zone.id).padStart(2, '0')}`, type: 'CAMERA', status: offline ? 'OFFLINE' : 'ONLINE',
      identifier: `cam-${zone.id}`, streamUrl: null, lastSeenAt: iso(now - (offline ? 52 * MINUTE : 20_000)), active: true, createdAt: created,
    })
  })

  // One bay under maintenance, so that state is visible somewhere too.
  const repair = state.spaces.find((space) => space.zoneId === 7 && space.code === 'B09')
  if (repair) Object.assign(repair, { operationalState: 'MAINTENANCE', occupancyState: 'VACANT' })

  // Cars already parked have stays that started within the last few hours.
  for (const space of state.spaces) {
    if (space.occupancyState !== 'OCCUPIED') continue
    const at = now - (8 + random() * 170) * MINUTE
    openSession(state, space, at, 'CAMERA', null, random)
    state.events.push(cameraEvent(state, space, at, 'OCCUPIED', random))
  }
  // And some free bays were in use until a little while ago.
  for (const space of state.spaces) {
    if (space.occupancyState !== 'VACANT' || space.operationalState !== 'IN_SERVICE' || random() > 0.45) continue
    const left = now - (1 + random() * 75) * MINUTE
    const minutes = Math.round(25 + random() * 150)
    const stay = openSession(state, space, left - minutes * MINUTE, 'CAMERA', null, random)
    const amount = price(stay.hourlyRate, minutes * MINUTE)
    Object.assign(stay, {
      status: 'COMPLETED', checkOutAt: iso(left), durationMinutes: minutes, amount, paymentStatus: amount > 0 ? 'PAID' : 'NOT_REQUIRED',
      paymentMethod: amount > 0 ? (random() < 0.7 ? 'UPI' : 'CASH') : null, paymentRef: amount > 0 ? code('PAY', random) : null, paidAt: amount > 0 ? iso(left) : null,
    })
    state.events.push(cameraEvent(state, space, left, 'VACANT', random))
  }
  state.events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))

  seedDriverHistory(state, now, random)
  seedReservations(state, now, random)
  seedArrivals(state, now, random)
  const site = state.sites[0]
  state.surveys.push({
    id: state.nextId++, siteId: site.id, siteName: site.name, surveyJobId: 'sample-plot', profile: 'CAR', status: 'COMPLETED', imported: false,
    createdAt: iso(now - 2 * DAY), used: state.spaces.filter((space) => state.zones.some((zone) => zone.id === space.zoneId && zone.siteId === site.id)).map((space) => space.code ?? ''),
  })
  return state
}

function cameraEvent(state: DemoState, space: Space, at: number, next: OccupancyState, random: () => number): OccupancyEvent {
  const device = state.devices.find((item) => item.zoneId === space.zoneId)
  return {
    id: state.nextId++, spaceId: space.id, spaceCode: space.code, zoneId: space.zoneId, zoneName: space.zoneName, state: next, source: 'CAMERA',
    confidence: 0.9 + random() * 0.09, actorUserId: null, actorName: null, deviceId: device?.id ?? null, deviceName: device?.name ?? null, note: null, occurredAt: iso(at), createdAt: iso(at),
  }
}

export function siteOf(state: DemoState, zoneId: number): ParkingSite | undefined {
  const zone = state.zones.find((item) => item.id === zoneId)
  return state.sites.find((site) => site.id === zone?.siteId)
}

export function openSession(
  state: DemoState, space: Space, at: number, source: EventSource, reservation: Reservation | null, random: () => number,
): Session {
  const rate = siteOf(state, space.zoneId)?.hourlyRate ?? null
  const session: Session = {
    id: state.nextId++, code: code('PS', random), spaceId: space.id, spaceCode: space.code, zoneId: space.zoneId, zoneName: space.zoneName,
    vehicleId: reservation?.vehicleId ?? null, plateNumber: reservation?.plateNumber ?? null, userId: reservation?.userId ?? null,
    userName: reservation?.userName ?? null, reservationId: reservation?.id ?? null, reservationCode: reservation?.code ?? null,
    status: 'ACTIVE', source, checkInAt: iso(at), checkOutAt: null, durationMinutes: null, note: null, amount: null,
    paymentStatus: null, paymentMethod: null, paymentRef: null, paidAt: null, hourlyRate: rate,
  }
  state.sessions.unshift(session)
  return session
}

/** A few finished visits, so the driver has receipts to look at from the start. */
function seedDriverHistory(state: DemoState, now: number, random: () => number) {
  const visits: Array<[number, number, number, 'UPI' | 'CARD' | null]> = [
    [7, 2.2, 134, 'UPI'], [11, 5.1, 62, 'CARD'], [2, 8.4, 48, null], [9, 12.3, 176, 'UPI'],
  ]
  for (const [zoneId, daysAgo, minutes, method] of visits) {
    const space = state.spaces.find((item) => item.zoneId === zoneId && item.occupancyState === 'VACANT')
    if (!space) continue
    const start = now - daysAgo * DAY
    const session = openSession(state, space, start, 'QR', null, random)
    const vehicle = state.vehicles[0]
    const amount = price(session.hourlyRate, minutes * MINUTE)
    Object.assign(session, {
      userId: DRIVER_ID, userName: 'Ravi Driver', vehicleId: vehicle.id, plateNumber: vehicle.plateNumber, status: 'COMPLETED',
      checkOutAt: iso(start + minutes * MINUTE), durationMinutes: minutes, amount,
      paymentStatus: amount > 0 ? 'PAID' : 'NOT_REQUIRED', paymentMethod: amount > 0 ? method : null,
      paymentRef: amount > 0 ? code('PAY', random) : null, paidAt: amount > 0 ? iso(start + (minutes + 1) * MINUTE) : null,
    })
  }
}

function seedReservations(state: DemoState, now: number, random: () => number) {
  const next = Math.ceil(now / (15 * MINUTE)) * 15 * MINUTE
  // owner, vehicle, zone, starts in (minutes), lasts (minutes)
  const plans: Array<[number, number, number, number, number]> = [
    [3, 1, 6, 0, 120], [4, 3, 8, 45, 120], [5, 4, 11, 90, 180], [6, 5, 13, 150, 60], [7, 6, 6, 240, 120], [3, 2, 16, 26 * 60, 120],
  ]
  for (const [userId, vehicleId, zoneId, startsIn, length] of plans) {
    const space = state.spaces.find((item) => item.zoneId === zoneId && spaceStatus(item) === 'AVAILABLE')
    const zone = state.zones.find((item) => item.id === zoneId)
    const site = siteOf(state, zoneId)
    if (!space || !zone || !site) continue
    const start = next + startsIn * MINUTE
    state.reservations.push({
      id: state.nextId++, code: code('RES', random), userId, userName: state.users[userId - 1].fullName, vehicleId,
      plateNumber: state.vehicles[vehicleId - 1].plateNumber, zoneId, zoneName: zone.name, assignedSpaceId: space.id,
      assignedSpaceCode: space.code, status: 'CONFIRMED', startTime: iso(start), endTime: iso(start + length * MINUTE),
      siteId: site.id, siteName: site.name, estimatedAmount: price(site.hourlyRate, length * MINUTE), createdAt: iso(now - 3 * HOUR),
    })
    if (start - now <= 15 * MINUTE) space.reserved = true
  }
}

/** Booked drivers who are already inside: their parked car gets a name, a plate and an end time. */
function seedArrivals(state: DemoState, now: number, random: () => number) {
  // owner, vehicle, zone, arrived (minutes ago), booking ends in (minutes)
  const plans: Array<[number, number, number, number, number]> = [[8, 7, 6, 74, 46], [9, 8, 11, 131, -11], [10, 9, 8, 38, 142]]
  for (const [userId, vehicleId, zoneId, ago, endsIn] of plans) {
    const space = state.spaces.find((item) => item.zoneId === zoneId && item.occupancyState === 'OCCUPIED')
    const session = state.sessions.find((item) => item.spaceId === space?.id && item.status === 'ACTIVE')
    const site = siteOf(state, zoneId)
    if (!space || !session || !site) continue
    const user = state.users[userId - 1]
    const vehicle = state.vehicles[vehicleId - 1]
    const start = now - (ago + 4) * MINUTE
    const end = now + endsIn * MINUTE
    const booking: Reservation = {
      id: state.nextId++, code: code('RES', random), userId, userName: user.fullName, vehicleId, plateNumber: vehicle.plateNumber, zoneId,
      zoneName: space.zoneName, assignedSpaceId: space.id, assignedSpaceCode: space.code, status: 'ACTIVE', startTime: iso(start), endTime: iso(end),
      siteId: site.id, siteName: site.name, estimatedAmount: price(site.hourlyRate, end - start), createdAt: iso(start - 2 * HOUR),
    }
    state.reservations.push(booking)
    Object.assign(session, { vehicleId, plateNumber: vehicle.plateNumber, userId, userName: user.fullName, reservationId: booking.id, reservationCode: booking.code, checkInAt: iso(now - ago * MINUTE), source: 'QR' })
  }
}

/* -------------------------------------------------------------------------- *
 * Traffic history (made up, but stable: same day and area → same numbers)
 * -------------------------------------------------------------------------- */

export interface HourCount { zoneId: number; at: number; arrivals: number; departures: number }

/** How busy a kind of place is at a local hour, 0 to about 1.4. */
export function busyness(category: string | null | undefined, hour: number, weekend: boolean): number {
  const [first, second, weekendFactor] = RUSH[category ?? ''] ?? [11, 18, 1]
  const peak =
    Math.exp(-(((hour - first) / 2.1) ** 2)) + 0.95 * Math.exp(-(((hour - second) / 2.4) ** 2)) + (hour > first && hour < second ? 0.42 : 0)
  return (peak + 0.03) * (weekend ? weekendFactor : 1)
}

export function trafficHistory(state: DemoState, now: number, days = 90): HourCount[] {
  const out: HourCount[] = []
  const today = Math.floor((now + IST_OFFSET) / DAY)
  for (const zone of state.zones) {
    const bays = state.spaces.filter((space) => space.zoneId === zone.id && space.verificationStatus === 'VERIFIED').length
    if (bays === 0) continue
    const category = siteOf(state, zone.id)?.category
    const [first, second] = RUSH[category ?? ''] ?? [11, 18]
    for (let day = today - days; day <= today; day += 1) {
      const random = createRandom(day * 131 + zone.id * 977)
      // 1 January 1970 was a Thursday.
      const weekday = (day + 4) % 7
      const weekend = weekday === 0 || weekday === 6
      for (let hour = 0; hour < 24; hour += 1) {
        const at = day * DAY - IST_OFFSET + hour * HOUR
        const total = Math.round(bays * 0.34 * busyness(category, hour, weekend) * (0.75 + random() * 0.5))
        if (at > now || total === 0) continue
        const arriving = hour < (first + second) / 2 ? 0.66 : 0.38
        const arrivals = Math.round(total * (arriving + (random() - 0.5) * 0.12))
        out.push({ zoneId: zone.id, at, arrivals, departures: total - arrivals })
      }
    }
  }
  return out
}

export type { OccupancyState, OperationalState }
