import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@mui/material'
import { useSnackbar } from 'notistack'
import { format, formatDistanceStrict } from 'date-fns'
import EmptyState from './EmptyState'
import ErrorState from './ErrorState'
import HoloLot from './HoloLot'
import LoadingState from './LoadingState'
import Panel from './Panel'
import ParkingPass from './ParkingPass'
import StatusChip from './StatusChip'
import { apiErrorMessage } from '../api/client'
import { placesApi } from '../api/places'
import { queryKeys } from '../api/queryKeys'
import { reservationsApi } from '../api/reservations'
import { mySessionsApi } from '../api/sessions'
import { useConfirm } from '../hooks/useConfirm'
import { useNow } from '../hooks/useNow'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import { useStayActions } from '../hooks/useStayActions'
import { useAppSelector } from '../store/hooks'
import { formatDuration, formatMoney } from '../utils/format'
import { toHoloLotBays } from '../utils/holoLotAdapter'
import { OPEN_STATUSES, passLine, passState, windowLabel } from '../utils/pass'
import type { Reservation } from '../types'

/** A driver's page: the pass for now (or next), the way to the bay, what is booked later, and what has been paid. */
export default function DriverParking() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const [confirm, confirmDialog] = useConfirm()
  const { checkIn, checkOut, openPayment, paymentDialog } = useStayActions()
  const now = useNow()
  const userId = useAppSelector((state) => state.auth.user?.id)

  const bookingsQuery = useQuery({ queryKey: queryKeys.reservations.list(), queryFn: () => reservationsApi.list() })
  const stayQuery = useQuery({ queryKey: queryKeys.mySessions.active, queryFn: mySessionsApi.active, refetchInterval: 30_000 })
  const historyQuery = useQuery({ queryKey: queryKeys.mySessions.all, queryFn: mySessionsApi.list })

  const open = useMemo(
    () =>
      (bookingsQuery.data ?? [])
        .filter((item) => item.userId === userId && OPEN_STATUSES.includes(item.status) && passState(item, now) !== 'ended')
        .sort((a, b) => Number(b.status === 'ACTIVE') - Number(a.status === 'ACTIVE') || Date.parse(a.startTime) - Date.parse(b.startTime)),
    [bookingsQuery.data, userId, now],
  )
  const stay = stayQuery.data ?? null
  // A walk-in stay has no booking of its own, so it takes the top spot by itself.
  const booking = stay && !stay.reservationId ? null : (open[0] ?? null)
  const later = open.filter((item) => item !== booking)
  const siteId = stay?.siteId ?? booking?.siteId ?? null
  const zoneId = stay?.zoneId ?? booking?.zoneId ?? null
  const bayId = stay?.spaceId ?? booking?.assignedSpaceId ?? null

  const spacesQuery = useQuery({
    queryKey: queryKeys.places.spaces(siteId ?? 0, zoneId ?? 0),
    queryFn: () => placesApi.spaces(siteId!, zoneId!),
    enabled: siteId !== null && zoneId !== null,
  })
  useOccupancyStream((event) => {
    if (event.zoneId === zoneId) void spacesQuery.refetch()
  })

  const cancel = useMutation({
    mutationFn: (id: number) => reservationsApi.cancel(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.reservations.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.places.all })
      enqueueSnackbar('Booking cancelled', { variant: 'success' })
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })
  const askCancel = async (item: Reservation) => {
    if (await confirm({ title: 'Cancel this booking?', message: `Bay ${item.assignedSpaceCode ?? ''} at ${item.siteName ?? item.zoneName} goes back to everyone else. Nothing is charged.`, confirmLabel: 'Cancel booking' })) cancel.mutate(item.id)
  }

  if (bookingsQuery.isLoading || stayQuery.isLoading) return <LoadingState minHeight={420} />
  if (bookingsQuery.isError) return <ErrorState subtitle={apiErrorMessage(bookingsQuery.error)} onRetry={() => bookingsQuery.refetch()} />

  const past = (historyQuery.data ?? []).filter((item) => item.status !== 'ACTIVE')
  const state = booking ? passState(booking, now) : null
  const price = (item: Reservation) => (item.estimatedAmount ? formatMoney(item.estimatedAmount) : 'Free')

  return (
    <>
      {booking || stay ? (
        <div className="parking-now">
          {stay ? (
            <ParkingPass
              venue={stay.siteName ?? stay.zoneName ?? 'Your parking'}
              area={stay.zoneName}
              bay={stay.spaceCode}
              code={stay.reservationCode ?? undefined}
              facts={[
                ['Parked for', formatDistanceStrict(now, new Date(stay.checkInAt))],
                // A booked bay costs at least the booked time; staying longer adds to it.
                [booking ? 'Price' : 'So far', stay.hourlyRate ? formatMoney(Math.max(stay.amount ?? 0, booking?.estimatedAmount ?? 0)) : 'Free'],
                ['Car', stay.plateNumber ?? '—'],
                ['Since', format(new Date(stay.checkInAt), 'HH:mm')],
              ]}
              line={booking ? passLine(booking, now) : 'Your stay ends when you drive out'}
              tone={state === 'over' ? 'late' : 'ready'}
              action={
                stay.reservationId ? (
                  <Button variant="contained" size="large" disabled={checkOut.isPending} onClick={() => checkOut.mutate(stay.reservationId!)}>
                    {checkOut.isPending ? 'Checking out' : 'Check out'}
                  </Button>
                ) : null
              }
            />
          ) : booking ? (
            <ParkingPass
              venue={booking.siteName ?? booking.zoneName}
              area={booking.zoneName}
              bay={booking.assignedSpaceCode}
              code={booking.code}
              facts={[
                ['When', windowLabel(booking, new Date(now))],
                ['Price', price(booking)],
                ['Car', booking.plateNumber],
              ]}
              line={passLine(booking, now)}
              tone={state === 'ready' ? 'ready' : 'wait'}
              action={
                <span className="pass-buttons">
                  <Button variant="contained" size="large" disabled={state !== 'ready' || checkIn.isPending} onClick={() => checkIn.mutate(booking.id)}>
                    Check in
                  </Button>
                  <Button size="large" sx={{ color: 'text.secondary' }} onClick={() => void askCancel(booking)}>
                    Cancel
                  </Button>
                </span>
              }
            />
          ) : null}
          <HoloLot
            zoneId={zoneId ?? 0}
            zoneName={`The way to ${stay?.spaceCode ?? booking?.assignedSpaceCode ?? 'your bay'}`}
            bays={toHoloLotBays(spacesQuery.data ?? [])}
            activeBayId={bayId}
            selectedBayId={bayId}
            selectableStatuses={[]}
            loading={spacesQuery.isLoading}
            readout={null}
            height={{ xs: 380, md: '100%' }}
          />
        </div>
      ) : (
        <EmptyState title="Nothing booked" subtitle="Find a place, pick a bay, and your pass shows up here." action={{ label: 'Find parking', onClick: () => navigate('/explore') }} />
      )}

      {later.length > 0 ? (
        <Panel title="Later" style={{ marginTop: 20 }}>
          <ul className="rows">
            {later.map((item) => (
              <li key={item.id}>
                <b className="rows-bay">{item.assignedSpaceCode ?? '—'}</b>
                <span>
                  {item.siteName ?? item.zoneName}
                  <small>
                    {item.zoneName}, {windowLabel(item, new Date(now))}
                  </small>
                </span>
                <span className="rows-side">{price(item)}</span>
                <Button size="small" sx={{ color: 'text.secondary' }} onClick={() => void askCancel(item)}>
                  Cancel
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel title="Past stays" style={{ marginTop: 20 }}>
        {past.length === 0 ? (
          <p className="quiet">Your finished stays and their receipts will be kept here.</p>
        ) : (
          <ul className="rows">
            {past.map((item) => (
              <li key={item.id}>
                <b className="rows-bay">{item.spaceCode ?? '—'}</b>
                <span>
                  {item.siteName ?? item.zoneName}
                  <small>
                    {format(new Date(item.checkInAt), 'EEE d MMM, HH:mm')}, {formatDuration(item.durationMinutes)}
                  </small>
                </span>
                <span className="rows-side">
                  {item.hourlyRate ? formatMoney(item.amount) : 'Free'}
                  {item.paymentStatus === 'PENDING' ? <StatusChip kind="payment" value="PENDING" /> : null}
                </span>
                {item.paymentStatus === 'PENDING' ? (
                  <Button size="small" variant="contained" onClick={() => openPayment(item)}>
                    Pay
                  </Button>
                ) : (
                  <Button size="small" component={Link} to={`/receipts/${item.id}`}>
                    Receipt
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {confirmDialog}
      {paymentDialog}
    </>
  )
}
