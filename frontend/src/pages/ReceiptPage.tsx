import { useParams, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@mui/material'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import PrintRoundedIcon from '@mui/icons-material/PrintRounded'
import { format } from 'date-fns'
import LoadingState from '../components/LoadingState'
import ErrorState from '../components/ErrorState'
import { LogoMark } from '../components/Logo'
import NotFoundPage from './NotFoundPage'
import { apiErrorMessage, apiErrorStatus } from '../api/client'
import { mySessionsApi, sessionsApi } from '../api/sessions'
import { isDemoSession } from '../demo/session'
import { useAppSelector } from '../store/hooks'
import { formatDuration, formatMoney, parsePositiveInt } from '../utils/format'
import type { MySession, ParkingSession } from '../types'

const METHOD: Record<string, string> = { UPI: 'UPI', CARD: 'Card', WALLET: 'Wallet', CASH: 'Cash' }

/** A receipt that prints on one sheet, or saves as a PDF from the print window. */
export default function ReceiptPage() {
  const id = parsePositiveInt(useParams().sessionId)
  const navigate = useNavigate()
  const driver = useAppSelector((state) => state.auth.user?.role === 'USER')
  const query = useQuery({
    queryKey: ['receipt', id, driver],
    queryFn: async (): Promise<Partial<MySession> & ParkingSession | MySession | null> =>
      driver ? ((await mySessionsApi.list()).find((item) => item.id === id) ?? null) : sessionsApi.get(id!),
    enabled: id !== null,
  })

  if (id === null || apiErrorStatus(query.error) === 404 || (query.isSuccess && !query.data)) return <NotFoundPage />
  if (query.isLoading) return <LoadingState minHeight={400} />
  if (query.isError || !query.data) return <ErrorState subtitle={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />

  const stay = query.data
  const paid = stay.paymentStatus === 'PAID'
  const amount = stay.amount ?? 0
  const time = (value?: string | null) => (value ? format(new Date(value), 'd MMM yyyy, HH:mm') : '—')
  const rows: Array<[string, string | null | undefined]> = [
    ['Bay', [stay.spaceCode, stay.zoneName].filter(Boolean).join(', ')],
    ['Car', stay.plateNumber],
    ['Arrived', time(stay.checkInAt)],
    ['Left', time(stay.checkOutAt)],
    ['Time parked', formatDuration(stay.durationMinutes)],
    ['Rate', stay.hourlyRate ? `${formatMoney(stay.hourlyRate)} for each started hour` : null],
    ['Booking', stay.reservationCode],
    ['Paid by', paid ? METHOD[stay.paymentMethod ?? ''] : null],
    ['Payment reference', stay.paymentRef],
    ['Paid on', paid ? time(stay.paidAt) : null],
  ]

  return (
    <div className="receipt-page">
      <div className="receipt-bar">
        <Button startIcon={<ArrowBackRoundedIcon />} onClick={() => navigate(-1)} sx={{ color: 'text.secondary' }}>
          Back
        </Button>
        <Button variant="contained" startIcon={<PrintRoundedIcon />} onClick={() => window.print()}>
          Print or save as PDF
        </Button>
      </div>
      <article className="receipt">
        <header>
          <LogoMark size={28} />
          <span>{stay.code}</span>
        </header>
        <p>{stay.siteName ?? 'Parking receipt'}</p>
        <h1>{amount > 0 ? formatMoney(amount) : 'Free'}</h1>
        <p>{paid ? 'Paid in full' : amount > 0 ? 'Payment due' : 'Free for visitors'}</p>
        <dl>
          {rows
            .filter((row): row is [string, string] => Boolean(row[1]))
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
        {isDemoSession() ? <footer>Sample receipt from the ParkSense demo. No money changed hands.</footer> : null}
      </article>
    </div>
  )
}
