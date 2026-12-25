import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, IconButton, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material'
import FileDownloadRoundedIcon from '@mui/icons-material/FileDownloadRounded'
import MoreHorizRoundedIcon from '@mui/icons-material/MoreHorizRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import { useSnackbar } from 'notistack'
import { format } from 'date-fns'
import EmptyState from './EmptyState'
import ErrorState from './ErrorState'
import LoadingState from './LoadingState'
import PaymentDialog from './PaymentDialog'
import StatusChip from './StatusChip'
import { Popover, PopoverItem } from './Popover'
import { apiErrorMessage } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { reservationsApi } from '../api/reservations'
import { sessionsApi } from '../api/sessions'
import { useConfirm } from '../hooks/useConfirm'
import { downloadCsv } from '../utils/csv'
import { formatDuration, formatMoney } from '../utils/format'
import { OPEN_STATUSES, windowLabel } from '../utils/pass'
import type { ParkingSession, PaymentMethod, Reservation } from '../types'

const PAGE = 25
const contains = (needle: string, ...texts: Array<string | null | undefined>) => texts.some((text) => text?.toLowerCase().includes(needle))
const stamp = () => format(new Date(), 'yyyy-MM-dd')

/** Every booking and every stay, one searchable table at a time. */
export default function StaffBookings() {
  const [view, setView] = useState<'open' | 'closed' | 'stays'>('open')
  const [search, setSearch] = useState('')
  const needle = search.trim().toLowerCase()
  return (
    <>
      <div className="filters">
        <div className="segments" role="group" aria-label="Show">
          {(
            [
              ['open', 'Open bookings'],
              ['closed', 'Past bookings'],
              ['stays', 'Stays'],
            ] as const
          ).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>
              {label}
            </button>
          ))}
        </div>
        <label className="search">
          <SearchRoundedIcon fontSize="small" />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Code, plate, driver or place" aria-label="Search" />
        </label>
      </div>
      {view === 'stays' ? <Stays needle={needle} /> : <Bookings needle={needle} open={view === 'open'} />}
    </>
  )
}

function Bookings({ needle, open }: { needle: string; open: boolean }) {
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const [confirm, confirmDialog] = useConfirm()
  const [menu, setMenu] = useState<{ anchor: HTMLElement; booking: Reservation } | null>(null)
  const [shown, setShown] = useState(PAGE)
  const query = useQuery({ queryKey: queryKeys.reservations.list(), queryFn: () => reservationsApi.list() })

  const rows = useMemo(
    () =>
      (query.data ?? [])
        .filter((item) => OPEN_STATUSES.includes(item.status) === open)
        .filter((item) => !needle || contains(needle, item.code, item.plateNumber, item.userName, item.siteName, item.assignedSpaceCode))
        .sort((a, b) => (open ? 1 : -1) * (Date.parse(a.startTime) - Date.parse(b.startTime))),
    [query.data, open, needle],
  )

  const action = useMutation({
    mutationFn: async ({ id, kind }: { id: number; kind: 'cancel' | 'complete' | 'delete' }) => {
      if (kind === 'cancel') await reservationsApi.cancel(id)
      else if (kind === 'complete') await reservationsApi.complete(id)
      else await reservationsApi.remove(id)
    },
    onSuccess: (_, { kind }) => {
      for (const key of [queryKeys.reservations.all, queryKeys.sessions.all, queryKeys.spaces.all, queryKeys.zones.all]) void queryClient.invalidateQueries({ queryKey: key })
      enqueueSnackbar({ cancel: 'Booking cancelled', complete: 'Booking closed', delete: 'Booking deleted' }[kind], { variant: 'success' })
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  const ask = async (booking: Reservation, kind: 'cancel' | 'complete' | 'delete') => {
    setMenu(null)
    const copy = {
      cancel: { title: `Cancel ${booking.code}?`, label: 'Cancel booking', message: `${booking.userName} loses bay ${booking.assignedSpaceCode ?? ''} and it opens up for others.` },
      complete: { title: `Close ${booking.code}?`, label: 'Close booking', message: 'If the car is still inside, its stay ends now and is priced.' },
      delete: { title: `Delete ${booking.code}?`, label: 'Delete', message: 'It is removed for good, also from the reports.' },
    }[kind]
    if (await confirm({ title: copy.title, message: copy.message, confirmLabel: copy.label, destructive: kind !== 'complete' })) action.mutate({ id: booking.id, kind })
  }

  if (query.isLoading) return <LoadingState />
  if (query.isError) return <ErrorState subtitle={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />
  if (rows.length === 0) return <EmptyState title={needle ? 'Nothing matches' : open ? 'No open bookings' : 'No past bookings'} subtitle={needle ? 'Try part of the plate or the code.' : undefined} />

  return (
    <>
      <TableContainer>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Bay</TableCell>
              <TableCell>Place</TableCell>
              <TableCell>Driver</TableCell>
              <TableCell>When</TableCell>
              <TableCell align="right">Price</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">
                <span className="sr-only">Actions</span>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.slice(0, shown).map((booking) => (
              <TableRow key={booking.id} hover>
                <TableCell>
                  <b className="rows-bay">{booking.assignedSpaceCode ?? '—'}</b>
                </TableCell>
                <TableCell>
                  <span className="two-line">
                    {booking.siteName ?? '—'}
                    <small>{booking.zoneName}</small>
                  </span>
                </TableCell>
                <TableCell>
                  <span className="two-line">
                    {booking.userName}
                    <small className="mono">{booking.plateNumber}</small>
                  </span>
                </TableCell>
                <TableCell>
                  <span className="two-line">
                    {windowLabel(booking)}
                    <small className="mono">{booking.code}</small>
                  </span>
                </TableCell>
                <TableCell align="right">{booking.estimatedAmount ? formatMoney(booking.estimatedAmount) : 'Free'}</TableCell>
                <TableCell>
                  <StatusChip kind="reservation" value={booking.status} />
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {open ? (
                    <Button size="small" component={Link} to={`/gate?code=${booking.code}`}>
                      Open at gate
                    </Button>
                  ) : null}
                  <IconButton size="small" aria-label={`More for ${booking.code}`} onClick={(event) => setMenu({ anchor: event.currentTarget, booking })}>
                    <MoreHorizRoundedIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Foot
        shown={shown}
        total={rows.length}
        onMore={() => setShown(shown + PAGE)}
        onExport={() =>
          downloadCsv(
            `parksense-bookings-${stamp()}`,
            ['Code', 'Status', 'Place', 'Area', 'Bay', 'Driver', 'Plate', 'From', 'Until', 'Price (INR)'],
            rows.map((item) => [item.code, item.status, item.siteName, item.zoneName, item.assignedSpaceCode, item.userName, item.plateNumber, format(new Date(item.startTime), 'yyyy-MM-dd HH:mm'), format(new Date(item.endTime), 'yyyy-MM-dd HH:mm'), item.estimatedAmount ?? 0]),
          )
        }
      />
      <Popover open={menu !== null} anchor={menu?.anchor ?? null} onClose={() => setMenu(null)} label="Booking actions">
        {menu && OPEN_STATUSES.includes(menu.booking.status) ? <PopoverItem onClick={() => void ask(menu.booking, 'complete')}>Close booking</PopoverItem> : null}
        {menu && OPEN_STATUSES.includes(menu.booking.status) && menu.booking.status !== 'ACTIVE' ? <PopoverItem onClick={() => void ask(menu.booking, 'cancel')}>Cancel booking</PopoverItem> : null}
        {menu && menu.booking.status !== 'ACTIVE' ? (
          <PopoverItem danger onClick={() => void ask(menu.booking, 'delete')}>
            Delete
          </PopoverItem>
        ) : null}
      </Popover>
      {confirmDialog}
    </>
  )
}

function Stays({ needle }: { needle: string }) {
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const [collectFor, setCollectFor] = useState<ParkingSession | null>(null)
  const [shown, setShown] = useState(PAGE)
  const query = useQuery({ queryKey: queryKeys.sessions.list(), queryFn: () => sessionsApi.list() })
  const rows = useMemo(
    () => (query.data ?? []).filter((item) => !needle || contains(needle, item.code, item.plateNumber, item.userName, item.zoneName, item.spaceCode)).sort((a, b) => Date.parse(b.checkInAt) - Date.parse(a.checkInAt)),
    [query.data, needle],
  )

  const collect = useMutation({
    mutationFn: ({ id, method }: { id: number; method: PaymentMethod }) => sessionsApi.recordPayment(id, method),
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.all })
      setCollectFor(null)
      enqueueSnackbar(`Payment recorded, ${session.paymentRef}`, { variant: 'success' })
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  if (query.isLoading) return <LoadingState />
  if (query.isError) return <ErrorState subtitle={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />
  if (rows.length === 0) return <EmptyState title={needle ? 'Nothing matches' : 'No stays yet'} subtitle={needle ? undefined : 'A stay starts when a car takes a bay and ends when it leaves.'} />

  return (
    <>
      <TableContainer>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Bay</TableCell>
              <TableCell>Car</TableCell>
              <TableCell>Arrived</TableCell>
              <TableCell>Left</TableCell>
              <TableCell>Stayed</TableCell>
              <TableCell align="right">Price</TableCell>
              <TableCell>Payment</TableCell>
              <TableCell align="right">
                <span className="sr-only">Actions</span>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.slice(0, shown).map((stay) => (
              <TableRow key={stay.id} hover>
                <TableCell>
                  <b className="rows-bay">{stay.spaceCode ?? '—'}</b>
                </TableCell>
                <TableCell>
                  <span className="two-line">
                    {stay.userName ?? 'Drove in without booking'}
                    <small className="mono">{stay.plateNumber ?? stay.code}</small>
                  </span>
                </TableCell>
                <TableCell>{format(new Date(stay.checkInAt), 'd MMM, HH:mm')}</TableCell>
                <TableCell>{stay.checkOutAt ? format(new Date(stay.checkOutAt), 'd MMM, HH:mm') : '—'}</TableCell>
                <TableCell>{stay.status === 'ACTIVE' ? <StatusChip kind="session" value="ACTIVE" /> : formatDuration(stay.durationMinutes)}</TableCell>
                <TableCell align="right">{stay.amount ? formatMoney(stay.amount) : stay.status === 'ACTIVE' ? '—' : 'Free'}</TableCell>
                <TableCell>{stay.paymentStatus ? <StatusChip kind="payment" value={stay.paymentStatus} /> : '—'}</TableCell>
                <TableCell align="right">
                  {stay.paymentStatus === 'PENDING' ? (
                    <Button size="small" onClick={() => setCollectFor(stay)}>
                      Take payment
                    </Button>
                  ) : stay.status === 'COMPLETED' ? (
                    <Button size="small" component={Link} to={`/receipts/${stay.id}`}>
                      Receipt
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Foot
        shown={shown}
        total={rows.length}
        onMore={() => setShown(shown + PAGE)}
        onExport={() =>
          downloadCsv(
            `parksense-stays-${stamp()}`,
            ['Code', 'Area', 'Bay', 'Driver', 'Plate', 'Arrived', 'Left', 'Minutes', 'Price (INR)', 'Payment', 'Paid by', 'Reference'],
            rows.map((item) => [item.code, item.zoneName, item.spaceCode, item.userName, item.plateNumber, format(new Date(item.checkInAt), 'yyyy-MM-dd HH:mm'), item.checkOutAt ? format(new Date(item.checkOutAt), 'yyyy-MM-dd HH:mm') : '', item.durationMinutes, item.amount, item.paymentStatus, item.paymentMethod, item.paymentRef]),
          )
        }
      />
      <PaymentDialog
        open={collectFor !== null}
        title="Take payment"
        amount={collectFor?.amount}
        description={collectFor ? `${collectFor.zoneName}, bay ${collectFor.spaceCode ?? ''}` : undefined}
        durationMinutes={collectFor?.durationMinutes}
        loading={collect.isPending}
        onPay={(method) => collectFor && collect.mutate({ id: collectFor.id, method })}
        onClose={() => setCollectFor(null)}
      />
    </>
  )
}

function Foot({ shown, total, onMore, onExport }: { shown: number; total: number; onMore: () => void; onExport: () => void }) {
  return (
    <div className="table-foot">
      <span>
        {Math.min(shown, total)} of {total}
      </span>
      {shown < total ? (
        <Button size="small" onClick={onMore}>
          Show more
        </Button>
      ) : null}
      <span style={{ flex: 1 }} />
      <Button size="small" startIcon={<FileDownloadRoundedIcon />} onClick={onExport}>
        Export CSV
      </Button>
    </div>
  )
}
