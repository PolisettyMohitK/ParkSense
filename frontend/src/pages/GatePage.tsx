import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, IconButton, MenuItem, TextField } from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import QrCodeScannerRoundedIcon from '@mui/icons-material/QrCodeScannerRounded'
import { useSnackbar } from 'notistack'
import { format, formatDistanceStrict } from 'date-fns'
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import PaymentDialog from '../components/PaymentDialog'
import { apiErrorMessage } from '../api/client'
import { occupancyApi } from '../api/occupancy'
import { spacesApi, zonesApi } from '../api/parking'
import { queryKeys } from '../api/queryKeys'
import { reservationsApi } from '../api/reservations'
import { sessionsApi } from '../api/sessions'
import { useNow } from '../hooks/useNow'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import { formatMoney, parsePositiveInt } from '../utils/format'
import { findBookings, findStays, passState, readCode, windowLabel, type PassState } from '../utils/pass'
import type { PaymentMethod, Reservation } from '../types'

const VERDICT: Record<PassState, { title: string; tone: 'go' | 'wait' | 'stop' }> = {
  ready: { title: 'Let them in', tone: 'go' },
  parked: { title: 'Already inside', tone: 'go' },
  over: { title: 'Stayed too long', tone: 'wait' },
  early: { title: 'Too early', tone: 'wait' },
  ended: { title: 'Booking is over', tone: 'stop' },
  cancelled: { title: 'Cancelled', tone: 'stop' },
}
const GATE_KEY = 'parksense.gate'

/** One question, asked all day: may this car come in, and where does it go? */
export default function GatePage() {
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const [params, setParams] = useSearchParams()
  const code = params.get('code') ?? ''
  const [text, setText] = useState(code)
  const [gate, setGate] = useState<number | ''>(() => parsePositiveInt(localStorage.getItem(GATE_KEY)) ?? '')
  const [sent, setSent] = useState<{ bay: string; where: string } | null>(null)
  const [due, setDue] = useState<{ id: number; amount: number; minutes?: number | null; detail: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const now = useNow()

  const bookingsQuery = useQuery({ queryKey: queryKeys.reservations.list(), queryFn: () => reservationsApi.list(), refetchInterval: 30_000 })
  const staysQuery = useQuery({ queryKey: queryKeys.sessions.list({ status: 'ACTIVE' }), queryFn: () => sessionsApi.list({ status: 'ACTIVE' }) })
  const zonesQuery = useQuery({ queryKey: queryKeys.zones.list(), queryFn: () => zonesApi.list() })
  const zones = useMemo(() => zonesQuery.data ?? [], [zonesQuery.data])
  const venues = useMemo(() => [...new Map(zones.map((zone) => [zone.siteId, zone.siteName]))], [zones])
  const venueZones = zones.filter((zone) => zone.siteId === gate)

  useEffect(() => setText(code), [code])

  const refresh = () => {
    for (const key of [queryKeys.reservations.all, queryKeys.sessions.all, queryKeys.zones.all, queryKeys.spaces.all, queryKeys.analytics.summary]) void queryClient.invalidateQueries({ queryKey: key })
  }
  useOccupancyStream(refresh, { debounceMs: 1500 })
  const failed = (error: unknown) => {
    enqueueSnackbar(apiErrorMessage(error), { variant: 'error' })
  }

  const checkIn = useMutation({
    mutationFn: (booking: Reservation) => reservationsApi.checkIn(booking.id),
    onSuccess: (booking) => {
      refresh()
      setSent({ bay: booking.assignedSpaceCode ?? '', where: `${booking.plateNumber}, ${booking.zoneName}` })
      clear()
    },
    onError: failed,
  })
  const checkOut = useMutation({
    mutationFn: (booking: Reservation) => reservationsApi.checkOut(booking.id),
    onSuccess: (stay) => {
      refresh()
      clear()
      if (stay.paymentStatus === 'PENDING') setDue({ id: stay.id, amount: stay.amount ?? 0, minutes: stay.durationMinutes, detail: `${stay.plateNumber ?? ''}, bay ${stay.spaceCode ?? ''}` })
      else enqueueSnackbar('Checked out, nothing to pay', { variant: 'success' })
    },
    onError: failed,
  })
  const leave = useMutation({
    mutationFn: async (stay: { id: number; spaceId: number }) => {
      await occupancyApi.record({ spaceId: stay.spaceId, state: 'VACANT', source: 'MANUAL' })
      return sessionsApi.get(stay.id)
    },
    onSuccess: (stay) => {
      refresh()
      clear()
      if (stay.paymentStatus === 'PENDING') setDue({ id: stay.id, amount: stay.amount ?? 0, minutes: stay.durationMinutes, detail: `${stay.zoneName}, bay ${stay.spaceCode ?? ''}` })
      else enqueueSnackbar('Car has left, nothing to pay', { variant: 'success' })
    },
    onError: failed,
  })
  const walkIn = useMutation({
    mutationFn: async () => {
      // Fill the emptiest level first, and never a bay that is held for a booking.
      for (const zone of [...venueZones].sort((a, b) => b.availableSpaces - a.availableSpaces)) {
        const bay = (await spacesApi.list(zone.id)).filter((space) => space.status === 'AVAILABLE').sort((a, b) => (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true }))[0]
        if (!bay) continue
        await occupancyApi.record({ spaceId: bay.id, state: 'OCCUPIED', source: 'MANUAL' })
        return { bay: bay.code ?? `#${bay.id}`, where: zone.name }
      }
      throw new Error('Every bay here is taken')
    },
    onSuccess: (bay) => {
      refresh()
      setSent(bay)
    },
    onError: (error) => (error instanceof Error && error.message.startsWith('Every bay') ? enqueueSnackbar(error.message, { variant: 'warning' }) : failed(error)),
  })
  const pay = useMutation({
    mutationFn: ({ id, method }: { id: number; method: PaymentMethod }) => sessionsApi.recordPayment(id, method),
    onSuccess: (session) => {
      refresh()
      setDue(null)
      enqueueSnackbar(`Paid, ${session.paymentRef}`, { variant: 'success' })
    },
    onError: failed,
  })

  function clear() {
    setText('')
    setParams({}, { replace: true })
    input.current?.focus()
  }

  if (bookingsQuery.isLoading || zonesQuery.isLoading) return <LoadingState minHeight={400} />
  if (bookingsQuery.isError) return <ErrorState subtitle={apiErrorMessage(bookingsQuery.error)} onRetry={() => bookingsQuery.refetch()} />

  const here = (item: Reservation) => gate === '' || item.siteId === gate
  const bookings = bookingsQuery.data ?? []
  const found = findBookings(text, bookings, now)
  const booking = found[0]
  const walkIns = findStays(text, staysQuery.data ?? []).filter((stay) => !stay.reservationId && (gate === '' || venueZones.some((zone) => zone.id === stay.zoneId)))
  const searching = readCode(text).length >= 2
  const arriving = bookings
    .filter((item) => here(item) && item.status === 'CONFIRMED' && passState(item, now) !== 'ended')
    .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
    .slice(0, 8)
  const inside = bookings
    .filter((item) => here(item) && item.status === 'ACTIVE')
    .sort((a, b) => Date.parse(a.endTime) - Date.parse(b.endTime))
    .slice(0, 8)
  const busy = checkIn.isPending || checkOut.isPending || leave.isPending || walkIn.isPending
  const open = (item: Reservation) => {
    setSent(null)
    setParams({ code: item.code }, { replace: true })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div>
      <PageHeader
        title="Gate"
        action={
          <TextField
            select
            label="This gate is at"
            value={venues.some(([id]) => id === gate) ? gate : ''}
            onChange={(event) => {
              const next = event.target.value === '' ? '' : Number(event.target.value)
              setGate(next)
              localStorage.setItem(GATE_KEY, String(next))
            }}
            SelectProps={{ displayEmpty: true }}
            InputLabelProps={{ shrink: true }}
            sx={{ minWidth: 240 }}
          >
            <MenuItem value="">Every place</MenuItem>
            {venues.map(([id, name]) => (
              <MenuItem key={id} value={id}>
                {name}
              </MenuItem>
            ))}
          </TextField>
        }
      />

      <form
        className="gate-search"
        onSubmit={(event) => {
          event.preventDefault()
          if (booking) setParams({ code: booking.code }, { replace: true })
        }}
      >
        <QrCodeScannerRoundedIcon />
        <input
          ref={input}
          value={text}
          onChange={(event) => {
            setSent(null)
            setText(event.target.value)
          }}
          placeholder="Scan a pass, or type the plate"
          aria-label="Booking code or number plate"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus
        />
        {text ? (
          <IconButton aria-label="Clear" onClick={clear}>
            <CloseRoundedIcon />
          </IconButton>
        ) : gate !== '' ? (
          <Button variant="outlined" disabled={busy} onClick={() => walkIn.mutate()}>
            No booking? Give a bay
          </Button>
        ) : null}
      </form>

      <div aria-live="polite">
        {sent ? (
          <section className="verdict" data-tone="go">
            <div className="verdict-bay">
              <span>Send to bay</span>
              <strong>{sent.bay}</strong>
            </div>
            <div className="verdict-text">
              <h2>Go ahead</h2>
              <p>{sent.where}</p>
            </div>
            <Button
              size="large"
              variant="contained"
              onClick={() => {
                setSent(null)
                input.current?.focus()
              }}
            >
              Next car
            </Button>
          </section>
        ) : searching && booking ? (
          <Verdict booking={booking} now={now} busy={busy} onIn={() => checkIn.mutate(booking)} onOut={() => checkOut.mutate(booking)} more={found.slice(1, 5)} onPick={open} />
        ) : searching && walkIns.length > 0 ? (
          <section className="verdict" data-tone="go">
            <div className="verdict-bay">
              <span>In bay</span>
              <strong>{walkIns[0].spaceCode}</strong>
            </div>
            <div className="verdict-text">
              <h2>Inside without a booking</h2>
              <p>
                {walkIns[0].zoneName}, for {formatDistanceStrict(now, new Date(walkIns[0].checkInAt))}
              </p>
            </div>
            <Button size="large" variant="contained" disabled={busy} onClick={() => leave.mutate(walkIns[0])}>
              Car is leaving
            </Button>
          </section>
        ) : searching ? (
          <section className="verdict" data-tone="stop">
            <div className="verdict-text">
              <h2>No booking found</h2>
              <p>Check the plate, or give them a free bay as a drive-in.</p>
            </div>
          </section>
        ) : null}
      </div>

      <div className="split" style={{ marginTop: 28 }}>
        <Panel title="Arriving next">
          <GateList items={arriving} empty="Nobody is due for now." onPick={open} side={(item) => (passState(item, now) === 'ready' ? 'can enter' : `in ${formatDistanceStrict(Date.parse(item.startTime), now)}`)} strong={(item) => passState(item, now) === 'ready'} />
        </Panel>
        <Panel title="Inside, leaving soonest">
          <GateList items={inside} empty="No booked cars inside." onPick={open} side={(item) => (passState(item, now) === 'over' ? `${formatDistanceStrict(now, Date.parse(item.endTime))} over` : `until ${format(new Date(item.endTime), 'HH:mm')}`)} strong={(item) => passState(item, now) === 'over'} />
        </Panel>
      </div>

      <PaymentDialog open={due !== null} title="Take payment" amount={due?.amount} description={due?.detail} durationMinutes={due?.minutes} loading={pay.isPending} onPay={(method) => due && pay.mutate({ id: due.id, method })} onClose={() => setDue(null)} />
    </div>
  )
}

function Verdict({ booking, now, busy, onIn, onOut, more, onPick }: { booking: Reservation; now: number; busy: boolean; onIn: () => void; onOut: () => void; more: Reservation[]; onPick: (item: Reservation) => void }) {
  const state = passState(booking, now)
  const { title, tone } = VERDICT[state]
  const reason =
    state === 'early' ? `Check-in opens ${format(Date.parse(booking.startTime) - 15 * 60_000, 'EEE HH:mm')}` : state === 'over' ? `${formatDistanceStrict(now, Date.parse(booking.endTime))} past the booking, priced at check-out` : windowLabel(booking, new Date(now))
  return (
    <section className="verdict" data-tone={tone}>
      <div className="verdict-bay">
        <span>Bay</span>
        <strong>{booking.assignedSpaceCode ?? '—'}</strong>
      </div>
      <div className="verdict-text">
        <h2>{title}</h2>
        <p>{reason}</p>
        <dl>
          <div>
            <dt>Car</dt>
            <dd className="mono">{booking.plateNumber}</dd>
          </div>
          <div>
            <dt>Driver</dt>
            <dd>{booking.userName}</dd>
          </div>
          <div>
            <dt>Place</dt>
            <dd>
              {booking.siteName}, {booking.zoneName}
            </dd>
          </div>
          <div>
            <dt>Price</dt>
            <dd>{booking.estimatedAmount ? formatMoney(booking.estimatedAmount) : 'Free'}</dd>
          </div>
        </dl>
      </div>
      {state === 'ready' ? (
        <Button size="large" variant="contained" disabled={busy} onClick={onIn}>
          Check in
        </Button>
      ) : state === 'parked' || state === 'over' ? (
        <Button size="large" variant="contained" disabled={busy} onClick={onOut}>
          Check out
        </Button>
      ) : null}
      {more.length > 0 ? (
        <footer>
          Also matches
          {more.map((item) => (
            <button key={item.id} type="button" onClick={() => onPick(item)}>
              {item.plateNumber}, {windowLabel(item, new Date(now))}
            </button>
          ))}
        </footer>
      ) : null}
    </section>
  )
}

function GateList({ items, empty, onPick, side, strong }: { items: Reservation[]; empty: string; onPick: (item: Reservation) => void; side: (item: Reservation) => string; strong: (item: Reservation) => boolean }) {
  if (items.length === 0) return <p className="quiet">{empty}</p>
  return (
    <ul className="rows rows-press">
      {items.map((item) => (
        <li key={item.id}>
          <button type="button" onClick={() => onPick(item)}>
            <b className="rows-bay">{item.assignedSpaceCode ?? '—'}</b>
            <span>
              <span className="mono">{item.plateNumber}</span>
              <small>
                {item.siteName}, {item.zoneName}
              </small>
            </span>
            <span className="rows-side" data-strong={strong(item) || undefined}>
              {side(item)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
