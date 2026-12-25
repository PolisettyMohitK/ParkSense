import type { CSSProperties, ReactNode } from 'react'
import { useTheme } from '@mui/material'
import { LiveDot } from './Stark'
import { radius, statusKeyFor } from '../theme'
import type { HoloLotBay } from '../three/HoloLotTypes'

/** Strip at the bottom of the lot for the chosen bay: number, state (dot and word), and what to do next. */
export default function BayReadout({ bay, children }: { bay: HoloLotBay; children?: ReactNode }) {
  const theme = useTheme()
  const key = bay.proposed ? 'proposed' : statusKeyFor(bay.status)

  return (
    <div style={sheet}>
      <span style={leftGroup}>
        <span style={code}>{bay.code}</span>
        <span style={statusRow}>
          <LiveDot live={false} pulse={false} size={7} color={theme.stark.status[key]} />
          <span style={{ color: theme.palette.text.secondary }}>{theme.stark.statusLabel[key]}</span>
        </span>
      </span>
      {children ?? (bay.status === 'AVAILABLE' ? null : <span style={hint}>Not available</span>)}
    </div>
  )
}

const sheet: CSSProperties = {
  position: 'absolute',
  left: 12,
  right: 12,
  bottom: 12,
  zIndex: 4,
  maxWidth: 620,
  marginInline: 'auto',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px 16px',
  padding: '10px 10px 10px 18px',
  minHeight: 60,
  borderRadius: radius.panel,
  backgroundColor: 'var(--color-surface-glass)',
  backdropFilter: 'blur(20px) saturate(160%)',
  WebkitBackdropFilter: 'blur(20px) saturate(160%)',
  border: '1px solid var(--color-hairline-strong)',
}

const leftGroup: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 14 }

const code: CSSProperties = {
  fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 600, letterSpacing: '0.02em', color: 'var(--color-text-primary)',
}

const statusRow: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }

const hint: CSSProperties = { fontSize: 13, color: 'var(--color-text-secondary)', paddingRight: 8 }
