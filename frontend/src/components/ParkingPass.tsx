import type { ReactNode } from 'react'
import { LogoMark } from './Logo'
import Qr from './Qr'
import { passLink } from '../utils/pass'

/** The ticket. The bay number is the one thing you need while driving, so it is the biggest thing here. */
export default function ParkingPass({
  venue, area, bay, facts, code, line, tone, action,
}: {
  venue: string
  area?: string | null
  bay?: string | null
  facts: Array<[label: string, value: ReactNode]>
  /** Booking code. Leave out for a walk-in stay, which has nothing to scan. */
  code?: string
  line: string
  tone: 'ready' | 'wait' | 'late'
  action?: ReactNode
}) {
  return (
    <article className="pass" aria-label={`Parking pass, ${venue}, bay ${bay ?? 'to be given'}`}>
      <div className="pass-top">
        <header>
          <LogoMark size={26} />
          <div>
            <h2>{venue}</h2>
            {area ? <p>{area}</p> : null}
          </div>
        </header>
        <div className="pass-bay">
          <span>Bay</span>
          <strong>{bay ?? '—'}</strong>
        </div>
        <dl>
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="pass-stub">
        {code ? (
          <figure>
            <Qr value={passLink(code)} label={`QR code for booking ${code}`} />
            <figcaption>{code}</figcaption>
          </figure>
        ) : null}
        <div className="pass-next">
          <p data-tone={tone}>{line}</p>
          {action}
        </div>
      </div>
    </article>
  )
}
