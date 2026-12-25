import { useEffect, useMemo, useState } from 'react'
import { Link as RouterLink, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Dialog, IconButton, MenuItem, TextField, useMediaQuery, useTheme } from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import { useSnackbar } from 'notistack'
import { format } from 'date-fns'
import { NumericReadout } from './Stark'
import { placesApi } from '../api/places'
import { reservationsApi } from '../api/reservations'
import { usersApi, vehiclesApi } from '../api/resources'
import { apiErrorMessage } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { useAppSelector } from '../store/hooks'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { nearestFree } from '../utils/bayNames'
import { windowLabel } from '../utils/pass'
import { bookingWindowProblem } from '../utils/validation'
import { defaultBookingWindow, formatMoney, toLocalInputValue } from '../utils/format'
import type { Reservation } from '../types'

export interface BookingTarget {
  siteId?: number | null
  zoneId?: number | null
  spaceId?: number | null
}

const HOUR = 3_600_000
const HOLD_WINDOW_MS = 15 * 60_000
const LENGTHS = [1, 2, 3, 4, 8]

/** One screen: which bay, which car, when, and the price as it changes. The server sets the price. */
export default function BookingDialog({ open, onClose, initial, onBooked }: { open: boolean; onClose: () => void; initial?: BookingTarget; onBooked?: (reservation: Reservation) => void }) {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('sm'))
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const me = useAppSelector((state) => state.auth.user)
  const staff = me?.role === 'ADMIN' || me?.role === 'MANAGER'

  const [siteId, setSiteId] = useState<number | ''>('')
  const [zoneId, setZoneId] = useState<number | ''>('')
  const [spaceId, setSpaceId] = useState<number | ''>('')
  const [driverId, setDriverId] = useState<number | ''>('')
  const [vehicleId, setVehicleId] = useState<number | ''>('')
  const [arriveNow, setArriveNow] = useState(true)
  const [start, setStart] = useState('')
  const [hours, setHours] = useState(2)

  const sitesQuery = useQuery({ queryKey: queryKeys.places.list({}), queryFn: () => placesApi.search({}), enabled: open })
  const zonesQuery = useQuery({ queryKey: queryKeys.places.zones(Number(siteId)), queryFn: () => placesApi.zones(Number(siteId)), enabled: open && siteId !== '' })
  const spacesQuery = useQuery({ queryKey: queryKeys.places.spaces(Number(siteId), Number(zoneId)), queryFn: () => placesApi.spaces(Number(siteId), Number(zoneId)), enabled: open && siteId !== '' && zoneId !== '', refetchInterval: 5000 })
  const usersQuery = useQuery({ queryKey: queryKeys.users.all, queryFn: () => usersApi.list(), enabled: open && staff })
  const ownerId = staff ? (driverId === '' ? undefined : Number(driverId)) : undefined
  const vehiclesQuery = useQuery({ queryKey: queryKeys.vehicles.list(ownerId), queryFn: () => vehiclesApi.list(ownerId), enabled: open && (!staff || driverId !== '') })
  const vehicles = useMemo(() => (vehiclesQuery.data ?? []).filter((vehicle) => vehicle.active), [vehiclesQuery.data])

  // A place with one area needs no second question.
  useEffect(() => {
    if (open && zoneId === '' && zonesQuery.data?.length) setZoneId([...zonesQuery.data].sort((a, b) => b.availableSpaces - a.availableSpaces)[0].id)
  }, [open, zoneId, zonesQuery.data])

  const window_ = useMemo(() => {
    const from = arriveNow ? new Date() : new Date(start)
    return { from, to: new Date(from.getTime() + hours * HOUR) }
  }, [arriveNow, start, hours])
  const bookingsQuery = useQuery({ queryKey: queryKeys.reservations.list(), queryFn: () => reservationsApi.list(), enabled: open })
  // A car can only be in one place: find the booking that is in the way, if any.
  const clashes = useMemo(() => {
    const open_ = (bookingsQuery.data ?? []).filter((item) => ['PENDING', 'CONFIRMED', 'ACTIVE'].includes(item.status))
    return new Map(open_.filter((item) => Date.parse(item.startTime) < window_.to.getTime() && Date.parse(item.endTime) > window_.from.getTime()).map((item) => [item.vehicleId, item]))
  }, [bookingsQuery.data, window_])
  const clash = vehicleId === '' ? undefined : clashes.get(Number(vehicleId))
  useEffect(() => {
    if (open && vehicleId === '' && vehicles.length > 0 && !bookingsQuery.isLoading) setVehicleId((vehicles.find((vehicle) => !clashes.has(vehicle.id)) ?? vehicles[0]).id)
  }, [open, vehicleId, vehicles, clashes, bookingsQuery.isLoading])
  const problem = bookingWindowProblem({ start: window_.from, end: window_.to })
  const soon = window_.from.getTime() <= Date.now() + HOLD_WINDOW_MS

  const quoteKey = useDebouncedValue(open && !problem && siteId !== '' ? `${siteId}|${window_.from.toISOString()}|${window_.to.toISOString()}` : '', 250)
  const quoteQuery = useQuery({
    queryKey: ['quote', quoteKey],
    queryFn: () => {
      const [site, from, to] = quoteKey.split('|')
      return placesApi.quote(Number(site), from, to)
    },
    enabled: open && quoteKey !== '',
    placeholderData: (previous) => previous,
  })
  const quote = quoteQuery.data

  const place = sitesQuery.data?.find((item) => item.siteId === siteId)
  const zone = zonesQuery.data?.find((item) => item.id === zoneId)
  const bay = spacesQuery.data?.find((item) => item.id === spaceId)
  const placeFixed = Boolean(initial?.siteId)
  // Someone else can park in the chosen bay while this window is open.
  const taken = Boolean(soon && bay && bay.status !== 'AVAILABLE')
  const instead = taken && bay ? nearestFree(spacesQuery.data ?? [], bay) : undefined

  const create = useMutation({
    mutationFn: () => {
      const from = arriveNow ? new Date() : window_.from
      return reservationsApi.create({
        userId: staff && driverId !== '' ? Number(driverId) : undefined,
        vehicleId: Number(vehicleId),
        zoneId: Number(zoneId),
        assignedSpaceId: spaceId === '' ? null : Number(spaceId),
        startTime: from.toISOString(),
        endTime: new Date(from.getTime() + hours * HOUR).toISOString(),
      })
    },
    onSuccess: (reservation) => {
      for (const key of [queryKeys.reservations.all, queryKeys.places.all, queryKeys.zones.all, queryKeys.spaces.all]) void queryClient.invalidateQueries({ queryKey: key })
      enqueueSnackbar(`Bay ${reservation.assignedSpaceCode ?? ''} is yours`, { variant: 'success' })
      onBooked?.(reservation)
      onClose()
    },
    onError: () => {
      void spacesQuery.refetch()
      void bookingsQuery.refetch()
    },
  })
  const { reset: resetCreate } = create

  // Fresh every time it opens, so "now" is never stale.
  useEffect(() => {
    if (!open) return
    setSiteId(initial?.siteId ?? '')
    setZoneId(initial?.zoneId ?? '')
    setSpaceId(initial?.spaceId ?? '')
    setDriverId(staff ? '' : (me?.id ?? ''))
    setVehicleId('')
    setArriveNow(true)
    setStart(defaultBookingWindow().start)
    setHours(2)
    resetCreate()
  }, [open, initial?.siteId, initial?.zoneId, initial?.spaceId, me?.id, staff, resetCreate])

  const ready = siteId !== '' && zoneId !== '' && vehicleId !== '' && !problem && !taken && !clash && !create.isPending
  const noCar = !vehiclesQuery.isLoading && vehicles.length === 0 && (!staff || driverId !== '')

  return (
    <Dialog open={open} onClose={create.isPending ? undefined : onClose} maxWidth="xs" fullWidth fullScreen={phone} aria-labelledby="book-title">
      <form
        className="book"
        onSubmit={(event) => {
          event.preventDefault()
          if (ready) create.mutate()
        }}
      >
        <header>
          <div>
            <h2 id="book-title">{bay ? `Bay ${bay.code}` : 'Book a bay'}</h2>
            {placeFixed && place ? <p>{[place.name, zone?.name].filter(Boolean).join(', ')}</p> : null}
          </div>
          <IconButton aria-label="Close" onClick={onClose} disabled={create.isPending}>
            <CloseRoundedIcon />
          </IconButton>
        </header>

        {taken && bay ? (
          <Alert
            severity="warning"
            action={
              instead ? (
                <Button size="small" color="inherit" onClick={() => setSpaceId(instead.id)}>
                  Take {instead.code}
                </Button>
              ) : undefined
            }
          >
            {instead ? `Bay ${bay.code} was just taken.` : `Bay ${bay.code} was just taken, and this level is full now.`}
          </Alert>
        ) : null}

        {staff ? (
          <TextField
            select
            label="Driver"
            value={driverId}
            onChange={(event) => {
              setDriverId(Number(event.target.value))
              setVehicleId('')
            }}
            fullWidth
          >
            {(usersQuery.data ?? []).map((user) => (
              <MenuItem key={user.id} value={user.id}>
                {user.fullName}
              </MenuItem>
            ))}
          </TextField>
        ) : null}

        {!placeFixed ? (
          <TextField
            select
            label="Place"
            value={sitesQuery.data ? siteId : ''}
            onChange={(event) => {
              setSiteId(Number(event.target.value))
              setZoneId('')
              setSpaceId('')
            }}
            error={sitesQuery.isError}
            helperText={sitesQuery.isError ? apiErrorMessage(sitesQuery.error) : undefined}
            fullWidth
          >
            {(sitesQuery.data ?? []).map((item) => (
              <MenuItem key={item.siteId} value={item.siteId} disabled={item.availableSpaces === 0}>
                <span className="book-option">
                  {item.name} <small>{item.availableSpaces === 0 ? 'full' : `${item.availableSpaces} free`}</small>
                </span>
              </MenuItem>
            ))}
          </TextField>
        ) : null}

        {!initial?.spaceId ? (
          <div className="book-pair">
            {(zonesQuery.data?.length ?? 0) > 1 ? (
              <TextField
                select
                label="Level"
                value={zoneId}
                onChange={(event) => {
                  setZoneId(Number(event.target.value))
                  setSpaceId('')
                }}
                fullWidth
              >
                {(zonesQuery.data ?? []).map((item) => (
                  <MenuItem key={item.id} value={item.id}>
                    <span className="book-option">
                      {item.name} <small>{item.availableSpaces} free</small>
                    </span>
                  </MenuItem>
                ))}
              </TextField>
            ) : null}
            <TextField select label="Bay" value={spacesQuery.data ? spaceId : ''} onChange={(event) => setSpaceId(event.target.value === '' ? '' : Number(event.target.value))} disabled={zoneId === ''} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }} fullWidth>
              <MenuItem value="">Any free bay</MenuItem>
              {(spacesQuery.data ?? [])
                .filter((space) => space.status !== 'OUT_OF_SERVICE' && (!soon || space.status === 'AVAILABLE'))
                .map((space) => (
                  <MenuItem key={space.id} value={space.id}>
                    {space.code}
                  </MenuItem>
                ))}
            </TextField>
          </div>
        ) : null}

        <TextField select label="Car" value={vehicles.some((vehicle) => vehicle.id === vehicleId) ? vehicleId : ''} onChange={(event) => setVehicleId(Number(event.target.value))} disabled={vehicles.length === 0} fullWidth>
          {vehicles.map((vehicle) => (
            <MenuItem key={vehicle.id} value={vehicle.id}>
              <span className="book-option">
                <span className="mono">{vehicle.plateNumber}</span> <small>{clashes.has(vehicle.id) ? `booked ${windowLabel(clashes.get(vehicle.id)!)}` : [vehicle.make, vehicle.model].filter(Boolean).join(' ')}</small>
              </span>
            </MenuItem>
          ))}
        </TextField>
        {clash ? (
          <Alert severity="info">
            This car is booked at {clash.siteName}, {windowLabel(clash)}. Choose another car or time.
          </Alert>
        ) : null}
        {noCar ? (
          <Alert
            severity="info"
            action={
              !staff || driverId === me?.id ? (
                <Button component={RouterLink} to="/vehicles" size="small" onClick={onClose}>
                  Add a car
                </Button>
              ) : undefined
            }
          >
            {staff && driverId !== me?.id ? 'This driver has no car on file.' : 'Add your car first, so the gate knows it.'}
          </Alert>
        ) : null}

        <fieldset>
          <legend>Arriving</legend>
          <div className="book-pair">
            <div className="segments">
              <button type="button" aria-pressed={arriveNow} onClick={() => setArriveNow(true)}>
                Now
              </button>
              <button type="button" aria-pressed={!arriveNow} onClick={() => setArriveNow(false)}>
                Later
              </button>
            </div>
            {!arriveNow ? <TextField type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} inputProps={{ min: toLocalInputValue(new Date()), 'aria-label': 'Arriving at' }} fullWidth /> : null}
          </div>
        </fieldset>
        <fieldset>
          <legend>Staying</legend>
          <div className="segments">
            {LENGTHS.map((length) => (
              <button key={length} type="button" aria-pressed={hours === length} onClick={() => setHours(length)}>
                {length} h
              </button>
            ))}
          </div>
        </fieldset>

        {create.isError ? <Alert severity="error">{apiErrorMessage(create.error)}</Alert> : null}

        <footer>
          <div aria-live="polite">
            {problem ? (
              <p style={{ color: 'var(--color-status-occupied)' }}>{problem}</p>
            ) : (
              <>
                <span className="book-price">{quote ? quote.complimentary ? 'Free' : <NumericReadout value={quote.amount} prefix="₹" size={28} duration={250} /> : '—'}</span>
                <p>
                  until {format(window_.to, window_.to.toDateString() === new Date().toDateString() ? 'HH:mm' : 'EEE HH:mm')}
                  {quote && !quote.complimentary && place?.hourlyRate ? `, ${formatMoney(place.hourlyRate)} an hour` : ''}
                </p>
              </>
            )}
          </div>
          <Button type="submit" variant="contained" size="large" disabled={!ready}>
            {create.isPending ? 'Booking' : 'Book'}
          </Button>
        </footer>
        <p className="quiet" style={{ fontSize: 13 }}>
          Pay when you leave. We hold the bay for 15 minutes after your start time.{' '}
          {!placeFixed && siteId !== '' ? (
            <button
              type="button"
              className="text-button"
              style={{ margin: 0, padding: 0, fontSize: 13, textDecoration: 'underline', textUnderlineOffset: 3 }}
              onClick={() => {
                onClose()
                navigate(`/places/${siteId}`)
              }}
            >
              See the bays in 3D
            </button>
          ) : null}
        </p>
      </form>
    </Dialog>
  )
}
