import { freshNames } from '../utils/bayNames'
import { createRandom } from './random'
import plans from './survey.json'
import { VENUES } from './venues'
import {
  DAY, HOUR, IST_OFFSET, MINUTE, STATE_VERSION, billableHours, busyness, code, createWorld, openSession, price, siteOf, spaceStatus, trafficHistory,
  type DemoState, type HourCount, type Session, type Space, type Zone,
} from './world'
import type {
  EventSource, MySession, OccupancyChangedEvent, OccupancyEvent, OccupancyState, OperationalState, ParkingSite, PaymentMethod, PlaceSummary,
  Reservation, User, VerificationStatus,
} from '../types'

export class DemoError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export interface DemoRequest {
  method: string
  path: string
  params: Record<string, unknown>
  body: Record<string, unknown>
  userId: number | null
}

const STORE_KEY = 'parksense.demo'
const OPEN: Reservation['status'][] = ['PENDING', 'CONFIRMED', 'ACTIVE']
const GRACE = 15 * MINUTE
const iso = (time: number) => new Date(time).toISOString()
const bad = (message: string) => new DemoError(400, message)
const conflict = (message: string) => new DemoError(409, message)
const forbidden = (message: string) => new DemoError(403, message)
const missing = (what: string, id: unknown) => new DemoError(404, `${what} ${id} was not found`)

type Listener = (event: OccupancyChangedEvent) => void

/**
 * The backend's rules, in the browser: bookings, holds, check-in, stays, pricing, payments and live
 * occupancy, kept in step with the Java services. Cars also come and go on their own.
 */
export class DemoEngine {
  private state: DemoState
  private listeners = new Set<Listener>()
  private random = createRandom(Date.now() % 2147483647)
  private history: HourCount[] | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  /** Area on screen right now: most of the made-up traffic goes there, so there is something to see. */
  focusZoneId: number | null = null
  /** Bay the visitor has picked and may be about to book: made-up cars stay out of it. */
  pickedBayId: number | null = null

  constructor(private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null, private now: () => number = Date.now) {
    this.state = this.load() ?? createWorld(this.now())
    this.settle()
  }

  /* ---------------------------------------------------------------- *
   * Saving
   * ---------------------------------------------------------------- */

  private load(): DemoState | null {
    try {
      const raw = this.storage?.getItem(STORE_KEY)
      const state = raw ? (JSON.parse(raw) as DemoState) : null
      if (!state || state.version !== STATE_VERSION) return null
      // After a long break the parked cars would all show day-long stays, so walk-ins get fresh ones.
      const away = this.now() - state.savedAt
      if (away > 4 * HOUR) {
        for (const session of state.sessions) {
          if (session.status === 'ACTIVE' && session.userId === null) session.checkInAt = iso(this.now() - (8 + this.random() * 150) * MINUTE)
        }
      }
      return state
    } catch {
      return null
    }
  }

  private save() {
    if (!this.storage || this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.flush()
    }, 400)
  }

  flush() {
    try {
      this.state.savedAt = this.now()
      // Finished walk-ins pile up; the latest few hundred are plenty.
      if (this.state.sessions.length > 700) {
        this.state.sessions = this.state.sessions.filter((session, index) => index < 500 || session.status === 'ACTIVE' || session.userId !== null)
      }
      this.state.events = this.state.events.slice(0, 200)
      this.storage?.setItem(STORE_KEY, JSON.stringify(this.state))
    } catch {
      /* storage full or blocked: the demo simply lasts until the tab closes */
    }
  }

  reset() {
    this.storage?.removeItem(STORE_KEY)
    this.state = createWorld(this.now())
    this.history = null
    this.settle()
  }

  /* ---------------------------------------------------------------- *
   * Live traffic
   * ---------------------------------------------------------------- */

  subscribe(listener: Listener) {
    this.listeners.add(listener)
    if (!this.timer) this.schedule()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0 && this.timer) {
        clearTimeout(this.timer)
        this.timer = null
      }
    }
  }

  private schedule() {
    this.timer = setTimeout(() => {
      this.step()
      this.schedule()
    }, 3200 + this.random() * 3600)
  }

  /** One car arrives or leaves, steering each area toward how busy it should be at this hour. */
  step(): OccupancyEvent | null {
    this.settle()
    const zones = this.state.zones.filter((zone) => zone.active)
    const focused = zones.find((zone) => zone.id === this.focusZoneId)
    const zone = focused && this.random() < 0.7 ? focused : zones[Math.floor(this.random() * zones.length)]
    if (!zone) return null
    const site = siteOf(this.state, zone.id)
    const local = new Date(this.now() + IST_OFFSET)
    const weekend = local.getUTCDay() === 0 || local.getUTCDay() === 6
    const usual = VENUES.find((venue) => venue.name === site?.name)?.occupancy ?? 0.55
    const target = Math.min(0.92, Math.max(0.3, usual * (0.72 + 0.32 * Math.min(1.2, busyness(site?.category, local.getUTCHours(), weekend)))))
    const bays = this.bays(zone.id).filter((space) => space.operationalState === 'IN_SERVICE' && space.occupancyState !== 'UNKNOWN')
    const taken = bays.filter((space) => space.occupancyState === 'OCCUPIED')
    const free = bays.filter((space) => space.occupancyState === 'VACANT' && !space.reserved && space.id !== this.pickedBayId)
    const share = bays.length ? taken.length / bays.length : 0
    const arrive = this.random() < 0.5 + (target - share) * 1.6
    // Never touch the visitor's own car: only walk-ins move by themselves.
    const pool = arrive ? free : taken.filter((space) => this.activeStay(space.id)?.userId == null)
    const space = pool[Math.floor(this.random() * pool.length)]
    if (!space) return null
    return this.record(space, arrive ? 'OCCUPIED' : 'VACANT', 'CAMERA', null, null)
  }

  /** Time-based housekeeping: holds open 15 minutes before a booking, unused bookings expire. */
  private settle() {
    const now = this.now()
    for (const reservation of this.state.reservations) {
      if (reservation.status === 'CONFIRMED' && Date.parse(reservation.endTime) <= now) reservation.status = 'EXPIRED'
    }
    const held = new Set(
      this.state.reservations
        .filter((item) => item.status === 'CONFIRMED' && Date.parse(item.startTime) - now <= GRACE)
        .map((item) => item.assignedSpaceId),
    )
    for (const space of this.state.spaces) space.reserved = held.has(space.id)
    for (const device of this.state.devices) if (device.status === 'ONLINE') device.lastSeenAt = iso(now - 9_000)
  }

  private record(space: Space, next: OccupancyState, source: EventSource, actor: User | null, note: string | null): OccupancyEvent {
    const now = this.now()
    const event: OccupancyEvent = {
      id: this.state.nextId++, spaceId: space.id, spaceCode: space.code, zoneId: space.zoneId, zoneName: space.zoneName, state: next, source,
      confidence: source === 'CAMERA' ? 0.9 + this.random() * 0.09 : null, actorUserId: actor?.id ?? null, actorName: actor?.fullName ?? null,
      note, occurredAt: iso(now), createdAt: iso(now),
    }
    this.state.events.unshift(event)
    if (next !== 'UNKNOWN') space.occupancyState = next
    space.updatedAt = iso(now)
    if (next === 'OCCUPIED') this.startStay(space, now, source)
    else if (next === 'VACANT') this.endStay(space, now)
    this.settle()
    this.save()
    const change: OccupancyChangedEvent = {
      spaceId: space.id, spaceCode: space.code, zoneId: space.zoneId, zoneName: space.zoneName, state: next, source, occurredAt: iso(now),
    }
    this.listeners.forEach((listener) => listener(change))
    return event
  }

  private activeStay(spaceId: number) {
    return this.state.sessions.find((session) => session.spaceId === spaceId && session.status === 'ACTIVE')
  }

  private startStay(space: Space, at: number, source: EventSource) {
    if (this.activeStay(space.id)) return
    const booking = this.state.reservations
      .filter((item) => item.assignedSpaceId === space.id && item.status === 'CONFIRMED' && Date.parse(item.startTime) - GRACE <= at && Date.parse(item.endTime) > at)
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))[0]
    if (booking) booking.status = 'ACTIVE'
    openSession(this.state, space, at, source, booking ?? null, this.random)
  }

  private endStay(space: Space, at: number): Session | null {
    const session = this.activeStay(space.id)
    if (!session) return null
    const stayed = Math.max(0, at - Date.parse(session.checkInAt))
    const booking = this.state.reservations.find((item) => item.id === session.reservationId)
    // Bookings pay for the slot they held; staying longer is charged too.
    const billed = booking ? Math.max(stayed, Date.parse(booking.endTime) - Date.parse(booking.startTime)) : stayed
    if (booking && OPEN.includes(booking.status)) booking.status = 'COMPLETED'
    const amount = price(session.hourlyRate, billed)
    Object.assign(session, {
      status: 'COMPLETED', checkOutAt: iso(at), durationMinutes: Math.floor(stayed / MINUTE), amount, paymentStatus: amount > 0 ? 'PENDING' : 'NOT_REQUIRED',
    })
    // Walk-ins settle at the exit barrier.
    if (session.userId === null && amount > 0) {
      const method: PaymentMethod = this.random() < 0.7 ? 'UPI' : this.random() < 0.5 ? 'CARD' : 'CASH'
      Object.assign(session, { paymentStatus: 'PAID', paymentMethod: method, paymentRef: code('PAY', this.random), paidAt: iso(at) })
    }
    return session
  }

  /* ---------------------------------------------------------------- *
   * Read helpers
   * ---------------------------------------------------------------- */

  bays(zoneId: number): Space[] {
    return this.state.spaces.filter((space) => space.zoneId === zoneId && space.active && space.verificationStatus === 'VERIFIED')
  }

  private count(zoneId: number) {
    const tally = { AVAILABLE: 0, OCCUPIED: 0, RESERVED: 0, OUT_OF_SERVICE: 0 }
    const bays = this.bays(zoneId)
    for (const bay of bays) tally[spaceStatus(bay)] += 1
    return { totalSpaces: bays.length, occupied: tally.OCCUPIED, available: tally.AVAILABLE, reserved: tally.RESERVED, outOfService: tally.OUT_OF_SERVICE }
  }

  private zoneRow(zone: Zone) {
    const count = this.count(zone.id)
    return { ...zone, totalSpaces: count.totalSpaces, occupiedSpaces: count.occupied, availableSpaces: count.available }
  }

  private summary(site: ParkingSite, params: Record<string, unknown>): PlaceSummary {
    const zones = this.state.zones.filter((zone) => zone.siteId === site.id && zone.active)
    const counts = zones.map((zone) => this.count(zone.id))
    const total = (key: 'totalSpaces' | 'available' | 'occupied') => counts.reduce((sum, item) => sum + item[key], 0)
    const lat = Number(params.lat)
    const lng = Number(params.lng)
    const known = Number.isFinite(lat) && Number.isFinite(lng) && params.lat != null && site.latitude != null && site.longitude != null
    return {
      siteId: site.id, name: site.name, organizationName: site.organizationName, category: site.category, address: site.address, city: site.city,
      latitude: site.latitude, longitude: site.longitude,
      distanceKm: known ? Math.round(distanceKm(lat, lng, site.latitude as number, site.longitude as number) * 10) / 10 : null,
      coverImageUrl: site.coverImageUrl,
      photoUrls: VENUES.find((venue) => venue.name === site.name)?.photos ?? (site.coverImageUrl ? [site.coverImageUrl] : []),
      hourlyRate: site.hourlyRate, openingHours: site.openingHours, amenities: (site.amenities ?? '').split(',').filter(Boolean),
      zoneCount: zones.length, totalSpaces: total('totalSpaces'), availableSpaces: total('available'), occupiedSpaces: total('occupied'),
    }
  }

  private mine(session: Session): MySession {
    const site = siteOf(this.state, session.zoneId)
    const running = session.status === 'ACTIVE' ? price(session.hourlyRate, this.now() - Date.parse(session.checkInAt)) : session.amount
    return { ...session, siteId: site?.id, siteName: site?.name, hourlyRate: session.hourlyRate ?? 0, amount: running, currency: 'INR' }
  }

  private staffRow(session: Session) {
    const { hourlyRate: _rate, ...row } = session
    return row
  }

  private find<T extends { id: number }>(list: T[], id: unknown, what: string): T {
    const row = list.find((item) => item.id === Number(id))
    if (!row) throw missing(what, id)
    return row
  }

  /* ---------------------------------------------------------------- *
   * Bookings
   * ---------------------------------------------------------------- */

  private book(user: User, body: Record<string, unknown>): Reservation {
    const now = this.now()
    const start = Date.parse(String(body.startTime))
    const end = Date.parse(String(body.endTime))
    if (!(end > start)) throw bad('End time must be after start time')
    if (start < now - 5 * MINUTE) throw bad('Start time cannot be in the past')
    if (end - start > DAY) throw bad('A booking can last at most 24 hours')
    if (start > now + 30 * DAY) throw bad('Bookings open 30 days in advance')

    const staff = user.role !== 'USER'
    const owner = staff && body.userId != null ? this.find(this.state.users, body.userId, 'User') : user
    const vehicle = this.find(this.state.vehicles, body.vehicleId, 'Vehicle')
    if (vehicle.ownerId !== owner.id) throw forbidden(staff ? 'The vehicle does not belong to the selected driver' : 'You can only reserve with your own vehicle')
    if (!vehicle.active) throw bad('This vehicle has been removed from your account')
    const overlaps = (item: Reservation) => OPEN.includes(item.status) && Date.parse(item.startTime) < end && Date.parse(item.endTime) > start
    if (this.state.reservations.some((item) => item.vehicleId === vehicle.id && overlaps(item))) {
      throw conflict(`Vehicle ${vehicle.plateNumber} already has a booking in that period`)
    }
    const zone = this.find(this.state.zones, body.zoneId, 'Area')
    const site = siteOf(this.state, zone.id)
    if (!zone.active || !site?.active) throw bad('This parking area is not accepting bookings')

    const startsNow = start - now <= GRACE
    const taken = (space: Space) => this.state.reservations.some((item) => item.assignedSpaceId === space.id && overlaps(item))
    let space: Space | undefined
    if (body.assignedSpaceId != null) {
      space = this.find(this.state.spaces, body.assignedSpaceId, 'Bay')
      if (space.operationalState !== 'IN_SERVICE') throw conflict(`Space ${space.code} is out of service`)
      if (startsNow && space.occupancyState === 'OCCUPIED') throw conflict(`Space ${space.code} is occupied right now - pick another one`)
      if (taken(space)) throw conflict(`Space ${space.code} is already booked for that period`)
    } else {
      space = this.bays(zone.id).find(
        (item) => item.operationalState === 'IN_SERVICE' && !taken(item) && !(startsNow && item.occupancyState === 'OCCUPIED'),
      )
      if (!space) throw conflict(`No space is available in ${zone.name} for that period`)
    }
    const reservation: Reservation = {
      id: this.state.nextId++, code: code('RES', this.random), userId: owner.id, userName: owner.fullName, vehicleId: vehicle.id,
      plateNumber: vehicle.plateNumber, zoneId: zone.id, zoneName: zone.name, assignedSpaceId: space.id, assignedSpaceCode: space.code,
      status: 'CONFIRMED', startTime: iso(start), endTime: iso(end), siteId: site.id, siteName: site.name,
      estimatedAmount: price(site.hourlyRate, end - start), createdAt: iso(now),
    }
    this.state.reservations.push(reservation)
    this.settle()
    return reservation
  }

  private booking(user: User, id: unknown): Reservation {
    const reservation = this.find(this.state.reservations, id, 'Booking')
    if (user.role === 'USER' && reservation.userId !== user.id) throw forbidden('You can only manage your own reservations')
    return reservation
  }

  private assertOpen(reservation: Reservation) {
    if (!OPEN.includes(reservation.status)) throw bad(`Reservation is already ${reservation.status}`)
  }

  private bookingAction(user: User, id: unknown, action: string): unknown {
    const reservation = this.booking(user, id)
    const space = this.state.spaces.find((item) => item.id === reservation.assignedSpaceId)
    const now = this.now()
    if (action === 'cancel') {
      if (reservation.status === 'ACTIVE') throw bad('You are checked in - check out instead of cancelling')
      this.assertOpen(reservation)
      reservation.status = 'CANCELLED'
      this.settle()
      return reservation
    }
    if (action === 'complete') {
      if (user.role === 'USER') throw forbidden('Only staff can complete a reservation manually')
      this.assertOpen(reservation)
      if (reservation.status === 'ACTIVE' && space?.occupancyState === 'OCCUPIED') this.record(space, 'VACANT', 'QR', user, 'Closed by staff')
      else reservation.status = 'COMPLETED'
      this.settle()
      return reservation
    }
    if (action === 'check-in') {
      if (reservation.status !== 'CONFIRMED') throw bad(`Only a confirmed booking can be checked in (status is ${reservation.status})`)
      if (now < Date.parse(reservation.startTime) - GRACE) throw bad('Too early - check-in opens 15 minutes before your booking starts')
      if (now >= Date.parse(reservation.endTime)) throw bad('This booking has already ended')
      if (!space) throw conflict('No space is assigned to this booking - please contact staff')
      if (space.occupancyState === 'OCCUPIED') throw conflict(`Space ${space.code} is still occupied - please contact staff`)
      this.record(space, 'OCCUPIED', 'QR', user, `Self check-in for ${reservation.code}`)
      return reservation
    }
    if (reservation.status !== 'ACTIVE' || !space) throw bad('You are not checked in for this booking')
    this.record(space, 'VACANT', 'QR', user, `Self check-out for ${reservation.code}`)
    const session = this.state.sessions.find((item) => item.reservationId === reservation.id)
    if (!session) throw conflict('No parking session found for this booking')
    return this.mine(session)
  }

  private pay(session: Session, method: unknown) {
    if (session.status !== 'COMPLETED') throw bad('Payment is taken after check-out')
    if (session.paymentStatus === 'PAID') throw bad(`This stay is already paid (${session.paymentRef})`)
    if (session.paymentStatus !== 'PENDING') throw bad('Nothing to pay - parking here is complimentary')
    Object.assign(session, { paymentStatus: 'PAID', paymentMethod: method, paymentRef: code('PAY', this.random), paidAt: iso(this.now()) })
  }

  /* ---------------------------------------------------------------- *
   * Analytics
   * ---------------------------------------------------------------- */

  private counts(params: Record<string, unknown>) {
    this.history ??= trafficHistory(this.state, this.now())
    const from = params.from ? Date.parse(String(params.from)) : this.now() - 30 * DAY
    const to = params.to ? Date.parse(String(params.to)) : this.now()
    const zoneId = params.zoneId != null && params.zoneId !== '' ? Number(params.zoneId) : null
    return this.history.filter((item) => (zoneId === null || item.zoneId === zoneId) && item.at > from && item.at <= to)
  }

  private analytics(kind: string, params: Record<string, unknown>) {
    if (kind === 'summary') {
      const counts = this.state.zones.map((zone) => this.count(zone.id))
      const total = (key: keyof ReturnType<DemoEngine['count']>) => counts.reduce((sum, item) => sum + item[key], 0)
      const finished = this.state.sessions.filter((item) => item.durationMinutes != null)
      const events = this.counts({}).reduce((sum, item) => sum + item.arrivals + item.departures, 0) + this.state.events.length
      return {
        zones: counts.length, spaces: total('totalSpaces'), occupied: total('occupied'), available: total('available'), reserved: total('reserved'),
        outOfService: total('outOfService'), utilizationRate: total('occupied') / Math.max(1, total('totalSpaces')), occupancyEvents: events,
        activeReservations: this.state.reservations.filter((item) => item.status === 'CONFIRMED' || item.status === 'ACTIVE').length,
        activeSessions: this.state.sessions.filter((item) => item.status === 'ACTIVE').length,
        averageSessionMinutes: finished.length ? finished.reduce((sum, item) => sum + (item.durationMinutes ?? 0), 0) / finished.length : 0,
        devices: this.state.devices.length,
      }
    }
    if (kind === 'utilization') {
      const buckets = new Map<number, [number, number]>()
      for (const item of this.counts(params)) {
        const bucket = buckets.get(item.at) ?? [0, 0]
        bucket[0] += item.arrivals
        bucket[1] += item.departures
        buckets.set(item.at, bucket)
      }
      return [...buckets].sort((a, b) => a[0] - b[0]).map(([at, [occupiedEvents, vacantEvents]]) => ({
        bucket: iso(at), occupiedEvents, vacantEvents, netEvents: occupiedEvents - vacantEvents,
      }))
    }
    const cells = new Array<number>(168).fill(0)
    for (const item of this.counts(params)) {
      const local = new Date(item.at + IST_OFFSET)
      cells[((local.getUTCDay() || 7) - 1) * 24 + local.getUTCHours()] += item.arrivals + item.departures
    }
    return cells.map((events, index) => ({ dayOfWeek: Math.floor(index / 24) + 1, hour: index % 24, events }))
  }

  /* ---------------------------------------------------------------- *
   * Everything the operator can create, edit and delete
   * ---------------------------------------------------------------- */

  private saveRow(kind: string, id: number | null, body: Record<string, unknown>, user: User): unknown {
    const now = iso(this.now())
    const fields = Object.fromEntries(Object.entries(body).filter(([key, value]) => value !== undefined && key !== 'id' && key !== 'password'))
    const put = <T extends { id: number }>(list: T[], what: string, extra: Partial<T>): T => {
      if (id !== null) return Object.assign(this.find(list, id, what), fields, extra)
      const row = { id: this.state.nextId++, active: true, createdAt: now, ...fields, ...extra } as unknown as T
      list.push(row)
      return row
    }
    const taken = (list: Array<{ id: number }>, key: string, message: string) => {
      const value = String(fields[key] ?? '').toLowerCase()
      if (value && list.some((row) => row.id !== id && String((row as unknown as Record<string, unknown>)[key] ?? '').toLowerCase() === value)) throw conflict(message)
    }
    switch (kind) {
      case 'organizations':
        taken(this.state.organizations, 'code', `Organization code ${String(fields.code)} is already in use`)
        return put(this.state.organizations, 'Organization', { updatedAt: now })
      case 'sites': {
        const organization = this.find(this.state.organizations, fields.organizationId, 'Organization')
        const site = put(this.state.sites, 'Site', { organizationName: organization.name } as Partial<ParkingSite>)
        for (const zone of this.state.zones) if (zone.siteId === site.id) zone.siteName = site.name
        return site
      }
      case 'zones': {
        const site = this.find(this.state.sites, fields.siteId, 'Site')
        const zone = put(this.state.zones, 'Zone', { siteName: site.name } as Partial<Zone>)
        for (const space of this.state.spaces) if (space.zoneId === zone.id) space.zoneName = zone.name
        return this.zoneRow(zone)
      }
      case 'spaces': {
        const zone = this.find(this.state.zones, fields.zoneId, 'Zone')
        const others = this.state.spaces.filter((space) => space.zoneId === zone.id && space.id !== id)
        if (!fields.code) fields.code = id === null ? `N${String(others.length + 1).padStart(2, '0')}` : this.find(this.state.spaces, id, 'Space').code
        if (others.some((space) => space.code === fields.code)) throw conflict(`Space ${String(fields.code)} already exists in ${zone.name}`)
        const space = put(this.state.spaces, 'Space', { zoneName: zone.name, updatedAt: now } as Partial<Space>)
        space.occupancyState ??= 'VACANT'
        space.reserved ??= false
        return { ...space, status: spaceStatus(space) }
      }
      case 'vehicles': {
        if (user.role === 'USER') fields.ownerId = user.id
        const owner = this.find(this.state.users, fields.ownerId ?? user.id, 'User')
        fields.plateNumber = String(fields.plateNumber ?? '').toUpperCase().replace(/\s+/g, '')
        if (this.state.vehicles.some((row) => row.id !== id && row.active && row.plateNumber === fields.plateNumber)) {
          throw conflict(`${fields.plateNumber} is already registered`)
        }
        return put(this.state.vehicles, 'Vehicle', { ownerId: owner.id, ownerName: owner.fullName })
      }
      case 'users': {
        taken(this.state.users, 'email', 'An account with this email already exists')
        const organization = this.state.organizations.find((row) => row.id === Number(fields.organizationId))
        return put(this.state.users, 'User', {
          organizationName: organization?.name ?? null, enabled: fields.enabled === undefined ? true : Boolean(fields.enabled),
        } as Partial<User>)
      }
      default: {
        const zone = this.find(this.state.zones, fields.zoneId, 'Zone')
        taken(this.state.devices, 'code', `Device code ${String(fields.code)} is already in use`)
        return put(this.state.devices, 'Device', { zoneName: zone.name })
      }
    }
  }

  private removeRow(kind: string, id: number, user: User) {
    const { state } = this
    const drop = <T extends { id: number }>(list: T[], what: string) => {
      this.find(list, id, what)
      list.splice(list.findIndex((row) => row.id === id), 1)
    }
    switch (kind) {
      case 'organizations':
        if (state.sites.some((site) => site.organizationId === id)) throw conflict('This organization still has sites - remove them first')
        return drop(state.organizations, 'Organization')
      case 'sites':
        if (state.zones.some((zone) => zone.siteId === id)) throw conflict('This site still has parking areas - remove them first')
        return drop(state.sites, 'Site')
      case 'zones':
        if (state.sessions.some((row) => row.zoneId === id) || state.reservations.some((row) => row.zoneId === id)) {
          throw conflict('This area has parking history and cannot be deleted')
        }
        state.spaces = state.spaces.filter((space) => space.zoneId !== id)
        return drop(state.zones, 'Zone')
      case 'spaces':
        if (state.sessions.some((row) => row.spaceId === id) || state.reservations.some((row) => row.assignedSpaceId === id)) {
          throw conflict('This space has history or bookings and cannot be deleted - set it out of service instead')
        }
        return drop(state.spaces, 'Space')
      case 'vehicles': {
        const vehicle = this.find(state.vehicles, id, 'Vehicle')
        if (user.role === 'USER' && vehicle.ownerId !== user.id) throw forbidden('You can only manage your own vehicles')
        if (state.reservations.some((row) => row.vehicleId === id && OPEN.includes(row.status))) throw conflict('This vehicle has an open booking - cancel it first')
        vehicle.active = false
        return undefined
      }
      case 'users':
        if (id === user.id) throw bad('You cannot delete your own account')
        if (state.reservations.some((row) => row.userId === id)) throw conflict('This person has bookings on record - disable the account instead')
        return drop(state.users, 'User')
      default:
        return drop(state.devices, 'Device')
    }
  }

  /* ---------------------------------------------------------------- *
   * Routes
   * ---------------------------------------------------------------- */

  handle({ method, path, params, body, userId }: DemoRequest): unknown {
    const user = this.state.users.find((item) => item.id === userId)
    if (!user) throw new DemoError(401, 'The demo session has ended')
    this.settle()
    const result = this.route(user, method.toUpperCase(), path.replace(/^\/+|\/+$/g, '').split('/'), params, body)
    if (method.toUpperCase() !== 'GET') this.save()
    // Hand out copies: screens must never be able to edit the demo's data directly.
    return result === undefined || result === null ? '' : (JSON.parse(JSON.stringify(result)) as unknown)
  }

  user(id: number): User | undefined {
    return this.state.users.find((item) => item.id === id)
  }

  private route(user: User, method: string, path: string[], params: Record<string, unknown>, body: Record<string, unknown>): unknown {
    const [root, a, b, c, d] = path
    const { state } = this
    const staff = user.role !== 'USER'
    const needStaff = () => {
      if (!staff) throw forbidden('This page is for parking staff')
    }
    const get = method === 'GET'

    if (root === 'auth' && a === 'me') return user
    if (root === 'auth') throw bad('Leave the demo first to use a real account')

    if (root === 'me') {
      const own = state.sessions.filter((row) => row.userId === user.id)
      if (a === undefined) return Object.assign(user, { fullName: body.fullName ?? user.fullName, phone: body.phone ?? null })
      if (a === 'password') throw bad('Demo accounts have no password to change')
      if (b === undefined) return own.sort((x, y) => Date.parse(y.checkInAt) - Date.parse(x.checkInAt)).map((row) => this.mine(row))
      if (b === 'active') {
        const active = own.find((row) => row.status === 'ACTIVE')
        return active ? this.mine(active) : ''
      }
      const session = this.find(own, b, 'Stay')
      if (c === 'pay') this.pay(session, body.method)
      return this.mine(session)
    }

    if (root === 'places') return this.places(a, b, c, d, params)

    if (root === 'reservations') {
      if (a === undefined) {
        if (!get) return this.book(user, body)
        const wanted = staff ? (params.userId != null ? Number(params.userId) : null) : user.id
        return state.reservations.filter((row) => wanted === null || row.userId === wanted).sort((x, y) => Date.parse(y.startTime) - Date.parse(x.startTime))
      }
      if (b) return this.bookingAction(user, a, b)
      const reservation = this.booking(user, a)
      if (method === 'DELETE') {
        if (reservation.status === 'ACTIVE') throw bad('Check the vehicle out before deleting an active booking')
        if (state.sessions.some((row) => row.reservationId === reservation.id)) throw conflict('This booking has a parking session on record and cannot be deleted')
        state.reservations = state.reservations.filter((row) => row !== reservation)
        this.settle()
        return undefined
      }
      return reservation
    }

    if (root === 'vehicles') {
      if (get) return state.vehicles.filter((row) => row.active && (staff ? params.ownerId == null || row.ownerId === Number(params.ownerId) : row.ownerId === user.id))
      if (method === 'DELETE') return this.removeRow('vehicles', Number(a), user)
      return this.saveRow('vehicles', a ? Number(a) : null, body, user)
    }

    needStaff()

    if (root === 'sessions') {
      if (a === 'spaces') {
        const active = this.activeStay(Number(b))
        return active ? this.staffRow(active) : ''
      }
      if (a === undefined) {
        return state.sessions
          .filter((row) => (params.status == null || row.status === params.status) && (params.spaceId == null || row.spaceId === Number(params.spaceId)))
          .sort((x, y) => Date.parse(y.checkInAt) - Date.parse(x.checkInAt)).map((row) => this.staffRow(row))
      }
      const session = this.find(state.sessions, a, 'Stay')
      if (b === 'pay') this.pay(session, body.method)
      return this.staffRow(session)
    }

    if (root === 'occupancy') {
      if (a === 'events') {
        const space = this.find(state.spaces, body.spaceId, 'Space')
        if (space.operationalState !== 'IN_SERVICE') throw conflict(`Space ${space.code} is out of service`)
        return this.record(space, body.state as OccupancyState, (body.source as EventSource) ?? 'MANUAL', user, (body.note as string) ?? null)
      }
      const list = state.events.filter((row) => (a === 'spaces' ? row.spaceId : row.zoneId) === Number(b))
      return c === 'latest' ? (list[0] ?? '') : list
    }

    if (root === 'analytics') return this.analytics(a, params)
    if (root === 'surveys') {
      if (b !== 'layout') throw bad('Measuring a new walk needs the ParkSense server. This demo comes with one finished survey, at Banjara Hills Campus.')
      return { id: a, status: 'completed', result: this.plan(String(body.profile), []) }
    }
    if (root === 'parking') return this.parking(user, method, path.slice(1), params, body)

    const lists = { organizations: state.organizations, users: state.users, devices: state.devices } as const
    if (root in lists) {
      const kind = root as keyof typeof lists
      if (get && a) return this.find<{ id: number }>(lists[kind] as Array<{ id: number }>, a, 'Record')
      if (get) return kind === 'devices' && params.zoneId != null ? state.devices.filter((row) => row.zoneId === Number(params.zoneId)) : lists[kind]
      if (method === 'DELETE') return this.removeRow(kind, Number(a), user)
      return this.saveRow(kind, a ? Number(a) : null, body, user)
    }
    throw missing('Page', path.join('/'))
  }

  private places(a: string | undefined, b: string | undefined, c: string | undefined, d: string | undefined, params: Record<string, unknown>) {
    const { state } = this
    if (a === undefined) {
      const text = String(params.q ?? '').trim().toLowerCase()
      return state.sites
        .filter((site) => site.active && (!params.category || site.category === params.category))
        .filter((site) => `${site.name} ${site.city} ${site.address} ${site.category}`.toLowerCase().includes(text))
        .map((site) => this.summary(site, params))
        .sort((x, y) => (x.distanceKm != null && y.distanceKm != null ? x.distanceKm - y.distanceKm : x.name.localeCompare(y.name)))
    }
    const site = this.find(state.sites, a, 'Place')
    const zones = state.zones.filter((zone) => zone.siteId === site.id && zone.active)
    if (b === 'quote') {
      const length = Date.parse(String(params.end)) - Date.parse(String(params.start))
      return {
        siteId: site.id, startTime: params.start, endTime: params.end, complimentary: !site.hourlyRate, hourlyRate: site.hourlyRate ?? 0,
        billableHours: billableHours(length), amount: price(site.hourlyRate, length), currency: 'INR',
      }
    }
    if (b === 'zones' && c && d === 'spaces') {
      return this.bays(Number(c)).map((space) => ({
        id: space.id, code: space.code, label: space.label, status: spaceStatus(space), positionX: space.positionX, positionY: space.positionY, polygon: space.polygon,
      }))
    }
    if (b === 'zones') {
      return zones.map((zone) => {
        const count = this.count(zone.id)
        return {
          id: zone.id, siteId: zone.siteId, name: zone.name, code: zone.code, type: zone.type, floor: zone.floor, description: zone.description,
          totalSpaces: count.totalSpaces, occupiedSpaces: count.occupied, availableSpaces: count.available, reservedSpaces: count.reserved,
        }
      })
    }
    const organization = state.organizations.find((row) => row.id === site.organizationId)
    return {
      summary: this.summary(site, params), description: site.description, contactEmail: organization?.contactEmail,
      contactPhone: organization?.contactPhone, zones: zones.map((zone) => this.zoneRow(zone)),
    }
  }

  /** The measured plan of the sample plot, laid out for one kind of vehicle. */
  private plan(profile: string, used: string[]) {
    const report = plans[(profile in plans ? profile : 'CAR') as keyof typeof plans]
    const names = freshNames(report.layout.bays.map((bay) => bay.code), used)
    return { ...report, layout: { ...report.layout, bays: report.layout.bays.map((bay, i) => ({ ...bay, code: names[i] })) } }
  }

  private surveys(siteId: number, method: string, surveyId: string | undefined, action: string | undefined, body: Record<string, unknown>, user: User): unknown {
    const site = this.find(this.state.sites, siteId, 'Site')
    const zone = this.state.zones.find((row) => row.siteId === site.id)
    const show = ({ used, ...survey }: DemoState['surveys'][number]) => {
      const report = this.plan(survey.profile, used)
      return { ...survey, layoutJson: JSON.stringify(report.layout), reportJson: JSON.stringify(report) }
    }
    if (surveyId === undefined) {
      if (method === 'GET') return this.state.surveys.filter((row) => row.siteId === site.id).sort((a, b) => b.id - a.id).map(show)
      const survey = {
        id: this.state.nextId++, siteId: site.id, siteName: site.name, surveyJobId: String(body.surveyJobId), profile: String(body.profile ?? 'CAR'), status: 'COMPLETED',
        imported: false, createdAt: iso(this.now()), used: zone ? this.bays(zone.id).map((space) => space.code ?? '') : [],
      }
      this.state.surveys.push(survey)
      return show(survey)
    }
    const survey = this.find(this.state.surveys, surveyId, 'Survey')
    if (action !== 'import') return show(survey)
    if (survey.imported) throw conflict('Survey has already been imported')
    if (!zone) throw bad('Create at least one parking zone for this site before importing a layout')
    const held = new Set(this.bays(zone.id).map((space) => space.code))
    const bays = this.plan(survey.profile, survey.used).layout.bays.filter((bay) => !held.has(bay.code))
    for (const bay of bays) {
      this.saveRow('spaces', null, {
        zoneId: zone.id, code: bay.code, polygon: JSON.stringify(bay.polygon), positionX: bay.centre[0], positionY: bay.centre[1], verificationStatus: 'PROPOSED', operationalState: 'IN_SERVICE',
      }, user)
    }
    Object.assign(survey, { imported: true, importedSpaceCount: bays.length, importedAt: iso(this.now()) })
    return { surveyId: survey.id, zoneId: zone.id, zoneName: zone.name, spacesCreated: bays.length }
  }

  private parking(user: User, method: string, path: string[], params: Record<string, unknown>, body: Record<string, unknown>): unknown {
    const [kind, id, action] = path
    const { state } = this
    if (kind === 'sites' && action === 'surveys') return this.surveys(Number(id), method, path[3], path[4], body, user)
    if (method === 'DELETE') return this.removeRow(kind, Number(id), user)
    if (method === 'POST' || method === 'PUT') return this.saveRow(kind, id ? Number(id) : null, body, user)
    if (method === 'PATCH') {
      const space = this.find(state.spaces, id, 'Space')
      if (action === 'verify') space.verificationStatus = params.status as VerificationStatus
      else {
        if (space.occupancyState === 'OCCUPIED' && params.state !== 'IN_SERVICE') throw conflict(`A car is parked in ${space.code} - record it leaving first`)
        space.operationalState = params.state as OperationalState
      }
      space.updatedAt = iso(this.now())
      return { ...space, status: spaceStatus(space) }
    }
    if (kind === 'sites') {
      if (id) return this.find(state.sites, id, 'Site')
      return state.sites.filter((site) => params.organizationId == null || site.organizationId === Number(params.organizationId))
    }
    if (kind === 'zones') {
      if (!id) return state.zones.filter((zone) => params.siteId == null || zone.siteId === Number(params.siteId)).map((zone) => this.zoneRow(zone))
      const zone = this.find(state.zones, id, 'Zone')
      if (action !== 'occupancy') return this.zoneRow(zone)
      const count = this.count(zone.id)
      return { zoneId: zone.id, zoneName: zone.name, zoneCode: zone.code, ...count, occupancyRate: count.occupied / Math.max(1, count.totalSpaces) }
    }
    return state.spaces.filter((space) => space.active && (params.zoneId == null || space.zoneId === Number(params.zoneId))).map((space) => ({ ...space, status: spaceStatus(space) }))
  }
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180
  const h = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

let shared: DemoEngine | null = null

function browserStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** One engine per tab. */
export function demoEngine(): DemoEngine {
  if (!shared) {
    shared = new DemoEngine(browserStorage())
    window.addEventListener('pagehide', () => shared?.flush())
  }
  return shared
}
