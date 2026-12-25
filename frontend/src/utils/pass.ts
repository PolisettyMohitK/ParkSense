import { format, formatDistanceStrict } from 'date-fns'
import type { ParkingSession, Reservation } from '../types'

/** The server opens check-in this long before a booking starts. */
export const CHECK_IN_EARLY_MS = 15 * 60_000
export const OPEN_STATUSES: ReadonlyArray<Reservation['status']> = ['PENDING', 'CONFIRMED', 'ACTIVE']

export type PassState = 'early' | 'ready' | 'parked' | 'over' | 'ended' | 'cancelled'

/** Where a booking stands right now, in the terms a driver or a gate attendant thinks in. */
export function passState(booking: Pick<Reservation, 'status' | 'startTime' | 'endTime'>, now = Date.now()): PassState {
  const start = Date.parse(booking.startTime)
  const end = Date.parse(booking.endTime)
  if (booking.status === 'ACTIVE') return now > end ? 'over' : 'parked'
  if (booking.status === 'CANCELLED') return 'cancelled'
  if (booking.status !== 'CONFIRMED' && booking.status !== 'PENDING') return 'ended'
  if (now >= end) return 'ended'
  return now >= start - CHECK_IN_EARLY_MS ? 'ready' : 'early'
}

/** One line that says what happens next. */
export function passLine(booking: Reservation, now = Date.now()): string {
  const start = Date.parse(booking.startTime)
  const end = Date.parse(booking.endTime)
  switch (passState(booking, now)) {
    case 'early':
      return `Check-in opens in ${formatDistanceStrict(start - CHECK_IN_EARLY_MS, now)}`
    case 'ready':
      return now < start ? 'You can check in now' : `Your bay is waiting, until ${format(end, 'HH:mm')}`
    case 'parked':
      return `${formatDistanceStrict(end, now)} left on your booking`
    case 'over':
      return `${formatDistanceStrict(now, end)} past your booking`
    case 'cancelled':
      return 'Cancelled'
    default:
      return 'This booking has ended'
  }
}

export function windowLabel({ startTime, endTime }: Pick<Reservation, 'startTime' | 'endTime'>, now = new Date()): string {
  const start = new Date(startTime)
  const end = new Date(endTime)
  const day = start.toDateString() === now.toDateString() ? 'Today' : format(start, 'EEE d MMM')
  const sameDay = start.toDateString() === end.toDateString()
  return `${day}, ${format(start, 'HH:mm')} to ${format(end, sameDay ? 'HH:mm' : 'EEE HH:mm')}`
}

/** What the QR code on a pass holds: a link, so any phone camera opens the gate screen on the right booking. */
export function passLink(code: string, origin = window.location.origin): string {
  return `${origin}/gate?code=${encodeURIComponent(code)}`
}

const plain = (text: string | null | undefined) => (text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Reads what a person typed, a scanner sent, or a pass link holds. */
export function readCode(input: string): string {
  const link = /[?&]code=([^&#]+)/.exec(input)
  return (link ? decodeURIComponent(link[1]) : input).trim()
}

/** Finds bookings by code or number plate. Spaces and dashes never matter; an exact match wins alone. */
export function findBookings(input: string, bookings: Reservation[], now = Date.now()): Reservation[] {
  const wanted = plain(readCode(input))
  if (wanted.length < 2) return []
  const exact = bookings.filter((item) => plain(item.code) === wanted)
  if (exact.length > 0) return exact
  const order: PassState[] = ['ready', 'over', 'parked', 'early', 'ended', 'cancelled']
  return bookings
    .filter((item) => plain(item.code).includes(wanted) || plain(item.plateNumber).includes(wanted))
    .sort(
      (a, b) =>
        order.indexOf(passState(a, now)) - order.indexOf(passState(b, now)) ||
        Math.abs(Date.parse(a.startTime) - now) - Math.abs(Date.parse(b.startTime) - now),
    )
}

/** Cars inside without a booking, by plate, bay or stay code. */
export function findStays(input: string, stays: ParkingSession[]): ParkingSession[] {
  const wanted = plain(readCode(input))
  if (wanted.length < 2) return []
  return stays.filter((item) => item.status === 'ACTIVE' && [item.code, item.plateNumber, item.spaceCode].some((text) => plain(text).includes(wanted)))
}
