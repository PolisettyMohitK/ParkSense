import { Link } from 'react-router-dom'
import EventAvailableRoundedIcon from '@mui/icons-material/EventAvailableRounded'
import EventBusyRoundedIcon from '@mui/icons-material/EventBusyRounded'
import LocalParkingRoundedIcon from '@mui/icons-material/LocalParkingRounded'
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded'
import TaskAltRoundedIcon from '@mui/icons-material/TaskAltRounded'
import VideocamOffRoundedIcon from '@mui/icons-material/VideocamOffRounded'
import type { Notice } from '../utils/notices'

const ICON: Record<Notice['kind'], JSX.Element> = {
  full: <LocalParkingRoundedIcon fontSize="small" />,
  closed: <LocalParkingRoundedIcon fontSize="small" />,
  device: <VideocamOffRoundedIcon fontSize="small" />,
  late: <EventBusyRoundedIcon fontSize="small" />,
  pay: <PaymentsRoundedIcon fontSize="small" />,
  booking: <EventAvailableRoundedIcon fontSize="small" />,
}

export default function NoticeList({ notices, empty, limit = 6, onPick }: { notices: Notice[]; empty: string; limit?: number; onPick?: () => void }) {
  if (notices.length === 0) {
    return (
      <p className="quiet" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <TaskAltRoundedIcon fontSize="small" sx={{ color: 'var(--color-status-free)' }} /> {empty}
      </p>
    )
  }
  return (
    <ul className="attention">
      {notices.slice(0, limit).map((notice) => (
        <li key={notice.key}>
          <Link to={notice.to} onClick={onPick}>
            {ICON[notice.kind]}
            <span>
              {notice.title}
              <small>{notice.detail}</small>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
