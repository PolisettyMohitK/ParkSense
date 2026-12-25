import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { ParkingZone } from '../types'

const share = (zone: ParkingZone) => (zone.totalSpaces ? zone.occupiedSpaces / zone.totalSpaces : 0)

/** Areas, fullest first: venue and level, a bar, and how many bays are left. */
export default function ZoneCapacityList({ zones, limit = 7 }: { zones: ParkingZone[]; limit?: number }) {
  const [all, setAll] = useState(false)
  const sorted = [...zones].sort((a, b) => share(b) - share(a))
  if (sorted.length === 0) return <p className="quiet">No areas set up yet.</p>
  return (
    <>
      <ul className="capacity">
        {(all ? sorted : sorted.slice(0, limit)).map((zone) => {
          const rate = share(zone)
          const tone = rate >= 0.9 ? 'occupied' : rate >= 0.7 ? 'reserved' : 'free'
          return (
            <li key={zone.id}>
              <Link to={`/zones/${zone.id}`}>
                <span className="capacity-name">
                  <span>{zone.siteName}</span>
                  <small>{zone.name}</small>
                </span>
                <span className="capacity-track" style={{ background: `var(--color-status-${tone}-dim, var(--color-hairline))` }}>
                  <span style={{ width: `${Math.min(100, rate * 100)}%`, background: `var(--color-status-${tone})` }} />
                </span>
                <span className="capacity-left">
                  <b>{zone.availableSpaces}</b> of {zone.totalSpaces} free
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
      {sorted.length > limit ? (
        <button type="button" className="text-button" onClick={() => setAll((value) => !value)}>
          {all ? 'Show fewer' : `Show all ${sorted.length} areas`}
        </button>
      ) : null}
    </>
  )
}
