import type { ReactNode } from 'react'
import { NumericReadout } from './Stark'

export interface Stat {
  label: string
  value: number | string
  suffix?: string
  decimals?: number
  /** Colour of the small mark beside the label. The number itself stays in ink. */
  tone?: string
  hint?: ReactNode
}

/** Headline numbers in one row, separated by hairlines instead of four more boxes. */
export default function StatStrip({ stats }: { stats: Stat[] }) {
  return (
    <dl className="stats">
      {stats.map((stat) => (
        <div key={stat.label}>
          <dt>
            {stat.tone ? <span aria-hidden style={{ background: stat.tone }} /> : null}
            {stat.label}
          </dt>
          <dd>
            {typeof stat.value === 'number' ? <NumericReadout value={stat.value} suffix={stat.suffix} decimals={stat.decimals} size={30} /> : <span className="stat-text">{stat.value}</span>}
            {stat.hint ? <small>{stat.hint}</small> : null}
          </dd>
        </div>
      ))}
    </dl>
  )
}
