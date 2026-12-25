import type { CSSProperties } from 'react'
import { IconButton, Tooltip, useTheme } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded'
import CenterFocusStrongRoundedIcon from '@mui/icons-material/CenterFocusStrongRounded'
import ViewInArRoundedIcon from '@mui/icons-material/ViewInArRounded'
import MapRoundedIcon from '@mui/icons-material/MapRounded'
import TagRoundedIcon from '@mui/icons-material/TagRounded'
import { LiveDot } from './Stark'
import type { HoloLotMode } from '../three/HoloLotTypes'

export interface HoloLotCounts {
  free: number
  occupied: number
  reserved: number
  offline: number
  proposed: number
}

/** What is over the lot: its name and live numbers on the left, view controls on the right. */
export default function HoloLotHud({
  zoneName, counts, total, mode, labels, canZoom, can3D, onZoom, onModeChange, onToggleLabels, onReset,
}: {
  zoneName?: string
  counts: HoloLotCounts
  total: number
  mode: HoloLotMode
  labels: boolean
  canZoom: boolean
  can3D: boolean
  onZoom: (by: number) => void
  onModeChange: (mode: HoloLotMode) => void
  onToggleLabels: () => void
  onReset: () => void
}) {
  const theme = useTheme()
  const { status } = theme.stark
  const numbers: Array<[string, number, string]> = [
    ['free', counts.free, status.free],
    ['occupied', counts.occupied, status.occupied],
    ['reserved', counts.reserved, status.reserved],
    ['closed', counts.offline, status.offline],
    ['to confirm', counts.proposed, status.proposed],
  ]
  const onlyProposed = counts.proposed > 0 && counts.proposed === total
  const control = (label: string, icon: JSX.Element, onClick: () => void, pressed?: boolean) => (
    <Tooltip title={label}>
      <IconButton size="small" aria-label={label} aria-pressed={pressed} onClick={onClick} sx={{ color: pressed ? theme.stark.holo : undefined }}>
        {icon}
      </IconButton>
    </Tooltip>
  )
  return (
    <div style={layer}>
      <div style={readout}>
        <span style={title}>
          <LiveDot />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{zoneName ?? 'Live'}</span>
        </span>
        <span style={counterRow} title={`${total} bays`}>
          {numbers.map(([name, value, color], index) =>
            (index < 2 && !onlyProposed) || value > 0 ? (
              <span key={name}>
                <span style={{ color, fontWeight: 600 }}>{value}</span> {name}
              </span>
            ) : null,
          )}
        </span>
      </div>
      <div style={controls(theme.stark.hairline)}>
        {canZoom ? control('Zoom in', <AddRoundedIcon fontSize="small" />, () => onZoom(0.78)) : null}
        {canZoom ? control('Zoom out', <RemoveRoundedIcon fontSize="small" />, () => onZoom(1.28)) : null}
        {canZoom ? control('Reset view', <CenterFocusStrongRoundedIcon fontSize="small" />, onReset) : null}
        {control(labels ? 'Hide bay numbers' : 'Show bay numbers', <TagRoundedIcon fontSize="small" />, onToggleLabels, labels)}
        {can3D
          ? mode === '3d'
            ? control('Plan view', <MapRoundedIcon fontSize="small" />, () => onModeChange('2d'))
            : control('3D view', <ViewInArRoundedIcon fontSize="small" />, () => onModeChange('3d'))
          : null}
      </div>
    </div>
  )
}

const layer: CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 3 }

const readout: CSSProperties = {
  position: 'absolute', top: 18, left: 20, right: 210, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0,
}

const title: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, fontWeight: 600, letterSpacing: '-0.01em', color: 'var(--color-text-primary)', whiteSpace: 'nowrap',
}

const counterRow: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', columnGap: 14, rowGap: 2, fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontSize: 12, color: 'var(--color-text-secondary)',
}

const controls = (hairline: string): CSSProperties => ({
  position: 'absolute', top: 12, right: 12, display: 'flex', alignItems: 'center', gap: 2, padding: 3, pointerEvents: 'auto', borderRadius: 12,
  border: `1px solid ${hairline}`, background: 'var(--color-surface-glass)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)',
})
