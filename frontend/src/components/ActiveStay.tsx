import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import { formatDistanceStrict } from 'date-fns'
import { mySessionsApi } from '../api/sessions'
import { queryKeys } from '../api/queryKeys'
import { formatMoney } from '../utils/format'
import { useNow } from '../hooks/useNow'

/** One line on top of other pages while the driver is parked. The full pass lives on My parking. */
export default function ActiveStay() {
  const now = useNow()
  const { data: stay } = useQuery({ queryKey: queryKeys.mySessions.active, queryFn: mySessionsApi.active, refetchInterval: 30_000 })
  if (!stay) return null
  return (
    <Link to="/reservations" className="stay-line">
      <b>{stay.spaceCode}</b>
      <span>
        Parked at {stay.siteName ?? stay.zoneName}
        <small>
          {formatDistanceStrict(now, new Date(stay.checkInAt))}
          {stay.hourlyRate ? `, ${formatMoney(stay.amount)} so far` : ', free'}
        </small>
      </span>
      <ChevronRightRoundedIcon fontSize="small" />
    </Link>
  )
}
