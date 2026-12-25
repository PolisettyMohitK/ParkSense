import { useEffect, useMemo, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { format } from 'date-fns'
import { occupancyApi } from '../api/occupancy'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import type { EventSource, OccupancyState } from '../types'

interface Line {
  key: string
  at: string
  bay: string
  zoneId: number
  zone: string
  state: OccupancyState
  source: EventSource
}

/** Cameras and sensors are the normal case, so only the other ways are worth a word. */
const BY: Partial<Record<EventSource, string>> = { MANUAL: 'by hand', QR: 'pass scan', PHOTO: 'photo check' }

/** The last arrivals and departures, newest first. Starts with recent history, then follows live. */
export default function ActivityFeed({ zoneIds, venues, limit = 9 }: { zoneIds: number[]; venues: Record<number, string>; limit?: number }) {
  const [live, setLive] = useState<Line[]>([])
  const [from] = useState(() => new Date(Date.now() - 2 * 3_600_000).toISOString())

  useOccupancyStream((event) => {
    setLive((lines) =>
      [{ key: `${event.spaceId}:${event.occurredAt}`, at: event.occurredAt, bay: event.spaceCode ?? `#${event.spaceId}`, zoneId: event.zoneId, zone: event.zoneName, state: event.state, source: event.source }, ...lines].slice(0, 30),
    )
  })

  const history = useQueries({
    queries: zoneIds.slice(0, 5).map((id) => ({ queryKey: ['occupancy', 'recent', id], queryFn: () => occupancyApi.zoneEvents(id, from), staleTime: Infinity })),
    combine: (results) => ({ rows: results.flatMap((result) => result.data ?? []), loading: results.some((result) => result.isLoading) }),
  })

  const lines = useMemo(() => {
    const past = history.rows.map<Line>((event) => ({
      key: `${event.spaceId}:${event.occurredAt}`, at: event.occurredAt, bay: event.spaceCode ?? `#${event.spaceId}`, zoneId: event.zoneId, zone: event.zoneName, state: event.state, source: event.source,
    }))
    const seen = new Set<string>()
    return [...live, ...past].filter((line) => !seen.has(line.key) && seen.add(line.key)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
  }, [live, history.rows, limit])

  const [, tick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  if (lines.length === 0) return <p className="quiet">{history.loading ? 'Loading recent activity' : 'Nothing has moved in the last two hours. Arrivals and departures appear here as they happen.'}</p>
  return (
    <ol className="feed" aria-live="off">
      {lines.map((line) => (
        <li key={line.key}>
          <span className="feed-mark" style={{ background: line.state === 'OCCUPIED' ? 'var(--color-status-occupied)' : 'var(--color-status-free)' }} />
          <span className="feed-text">
            <b>{line.bay}</b> {line.state === 'OCCUPIED' ? 'taken' : 'free again'}
            <small>
              {[venues[line.zoneId], line.zone].filter(Boolean).join(', ')}
              {BY[line.source] ? ` · ${BY[line.source]}` : ''}
            </small>
          </span>
          <time dateTime={line.at}>{format(new Date(line.at), 'HH:mm:ss')}</time>
        </li>
      ))}
    </ol>
  )
}
