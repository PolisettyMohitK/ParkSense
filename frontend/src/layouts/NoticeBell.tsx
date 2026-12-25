import { useState } from 'react'
import { IconButton, Tooltip } from '@mui/material'
import NotificationsNoneRoundedIcon from '@mui/icons-material/NotificationsNoneRounded'
import { Popover } from '../components/Popover'
import NoticeList from '../components/NoticeList'
import { useNotices } from '../hooks/useNotices'

const SEEN_KEY = 'parksense.seen'
const readSeen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}

/** A dot when something new needs you. Opening the list counts as having read it. */
export default function NoticeBell() {
  const notices = useNotices()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [seen, setSeen] = useState(readSeen)
  const fresh = notices.filter((notice) => !seen.includes(notice.key)).length

  const open = (target: HTMLElement) => {
    setAnchor(target)
    const next = notices.map((notice) => notice.key)
    setSeen(next)
    localStorage.setItem(SEEN_KEY, JSON.stringify(next))
  }

  return (
    <>
      <Tooltip title="Notices">
        <IconButton size="small" className="bell" aria-label={fresh > 0 ? `Notices, ${fresh} new` : 'Notices'} aria-haspopup="menu" onClick={(event) => (anchor ? setAnchor(null) : open(event.currentTarget))}>
          <NotificationsNoneRoundedIcon fontSize="small" />
          {fresh > 0 ? <i aria-hidden /> : null}
        </IconButton>
      </Tooltip>
      <Popover open={Boolean(anchor)} anchor={anchor} onClose={() => setAnchor(null)} label="Notices" width={320}>
        <div className="bell-panel">
          <NoticeList notices={notices} empty="Nothing needs you right now." limit={8} onPick={() => setAnchor(null)} />
        </div>
      </Popover>
    </>
  )
}
