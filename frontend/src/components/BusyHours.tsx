import { useMemo, useState } from 'react'
import { DAYS, hourName, hourRange } from '../utils/traffic'
import type { HeatmapCell } from '../types'

/** Week by hour. A real table underneath, so the numbers are there for screen readers too. */
export default function BusyHours({ cells }: { cells: HeatmapCell[] }) {
  const grid = useMemo(() => {
    const out = DAYS.map(() => new Array<number>(24).fill(0))
    for (const cell of cells) if (out[cell.dayOfWeek - 1]) out[cell.dayOfWeek - 1][cell.hour] = cell.events
    return out
  }, [cells])
  const max = Math.max(1, ...grid.flat())
  const [at, setAt] = useState<{ day: number; hour: number } | null>(null)

  return (
    <div>
      <table className="hours" onPointerLeave={() => setAt(null)}>
        <thead>
          <tr>
            <td />
            {Array.from({ length: 24 }, (_, hour) => (
              <th key={hour} scope="col">
                <span className={hour % 6 === 0 ? undefined : 'sr-only'}>{hourName(hour)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((row, day) => (
            <tr key={DAYS[day]}>
              <th scope="row">{DAYS[day]}</th>
              {row.map((value, hour) => (
                <td
                  key={hour}
                  data-on={(at?.day === day && at.hour === hour) || undefined}
                  onPointerEnter={() => setAt({ day, hour })}
                  onPointerDown={() => setAt({ day, hour })}
                  style={{ '--heat': value === 0 ? 0 : (0.1 + (value / max) ** 0.85 * 0.9).toFixed(3) } as React.CSSProperties}
                >
                  <span className="sr-only">{value}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="hours-foot">
        <span className="hours-now" aria-hidden>
          {at ? (
            <>
              <b>{grid[at.day][at.hour].toLocaleString('en-IN')}</b> cars, {DAYS[at.day]} {hourRange(at.hour)}
            </>
          ) : (
            'Point at an hour to see its count'
          )}
        </span>
        <span className="hours-key" aria-hidden>
          Quiet
          <i />
          Busy
        </span>
      </div>
    </div>
  )
}
