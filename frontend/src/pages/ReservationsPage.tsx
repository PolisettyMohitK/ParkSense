import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import PageHeader from '../components/PageHeader'
import BookingDialog, { type BookingTarget } from '../components/BookingDialog'
import DriverParking from '../components/DriverParking'
import StaffBookings from '../components/StaffBookings'
import { useAppSelector } from '../store/hooks'
import { parsePositiveInt } from '../utils/format'

export default function ReservationsPage() {
  const driver = useAppSelector((state) => state.auth.user?.role === 'USER')
  const [target, setTarget] = useState<BookingTarget | null>(null)
  const [params, setParams] = useSearchParams()

  // Deep link: /reservations?siteId=..&zoneId=..&spaceId=..
  useEffect(() => {
    const siteId = parsePositiveInt(params.get('siteId'))
    if (!siteId) return
    setTarget({ siteId, zoneId: parsePositiveInt(params.get('zoneId')), spaceId: parsePositiveInt(params.get('spaceId')) })
    setParams({}, { replace: true })
  }, [params, setParams])

  return (
    <div>
      <PageHeader
        title={driver ? 'My parking' : 'Reservations'}
        action={
          <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setTarget({})}>
            Book parking
          </Button>
        }
      />
      {driver ? <DriverParking /> : <StaffBookings />}
      <BookingDialog open={target !== null} initial={target ?? undefined} onClose={() => setTarget(null)} />
    </div>
  )
}
