import { useMemo } from 'react'
import { planLot, parkedPose, BAY_LENGTH, type LotBay } from '../three/lotLayout'
import { statusKeyFor } from '../theme'
import type { HoloLotBay, HoloLotPalette } from '../three/HoloLotTypes'

interface HoloLot2DProps {
  bays: HoloLotBay[]
  palette: HoloLotPalette
  selectedBayId: number | null
  hoveredBayId: number | null
  activeBayId?: number | null
  selectableIds: Set<number>
  width: number
  height: number
  showLabels: boolean
  onSelect?: (bay: HoloLotBay) => void
  onHover?: (bay: HoloLotBay | null) => void
  onBackgroundClick?: () => void
}

/**
 * The same lot from straight above, as crisp vector art. Used for the plan view, and wherever the
 * browser has no 3D. Both views read one layout, so a bay is always in the same place.
 */
export default function HoloLot2D({
  bays, palette, selectedBayId, hoveredBayId, activeBayId, selectableIds, width, height, showLabels, onSelect, onHover, onBackgroundClick,
}: HoloLot2DProps) {
  const plan = useMemo(() => planLot(bays, width / Math.max(1, height)), [bays, width, height])
  const byId = useMemo(() => new Map(bays.map((bay) => [bay.id, bay])), [bays])
  const pad = { x: 1.2, top: 3, bottom: 1.4 }
  const box = [-plan.width / 2 - pad.x, -plan.depth / 2 - pad.top, plan.width + pad.x * 2, plan.depth + pad.top + pad.bottom]
  const line = palette.light ? '#ffffff' : 'rgba(174,188,203,0.45)'

  return (
    <svg viewBox={box.join(' ')} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style={{ display: 'block' }} onClick={onBackgroundClick} role="presentation">
      <rect
        x={-plan.width / 2} y={-plan.depth / 2} width={plan.width} height={plan.depth} rx={1.1}
        fill={palette.light ? '#dde4eb' : '#12161c'} stroke={palette.holo} strokeOpacity={0.4} strokeWidth={0.05}
      />
      {plan.aisles.map((z) =>
        Array.from({ length: Math.max(1, Math.round(plan.width / 13)) }, (_, i, all = Math.max(1, Math.round(plan.width / 13))) => {
          const x = -plan.width / 2 + (plan.width / all) * (i + 0.5)
          return <path key={`${z}:${i}`} d={`M${x - 1.1},${z}h1.6m-.5,-.36l.75,.36l-.75,.36`} fill="none" stroke={line} strokeWidth={0.1} />
        }),
      )}
      {plan.bays.map((bay) => {
        const meta = byId.get(bay.id)
        if (!meta) return null
        return (
          <Bay
            key={bay.id} bay={bay} meta={meta} palette={palette} line={line} label={showLabels}
            selected={bay.id === selectedBayId} hovered={bay.id === hoveredBayId} own={bay.id === activeBayId} interactive={selectableIds.has(bay.id)}
            onSelect={onSelect} onHover={onHover}
          />
        )
      })}
    </svg>
  )
}

function Bay({
  bay, meta, palette, line, label, selected, hovered, own, interactive, onSelect, onHover,
}: {
  bay: LotBay
  meta: HoloLotBay
  palette: HoloLotPalette
  line: string
  label: boolean
  selected: boolean
  hovered: boolean
  own: boolean
  interactive: boolean
  onSelect?: (bay: HoloLotBay) => void
  onHover?: (bay: HoloLotBay | null) => void
}) {
  const key = meta.proposed ? 'proposed' : statusKeyFor(meta.status)
  const tint = palette.status[key]
  const mouth = bay.mouth || 1
  const parked = parkedPose(bay)
  const [w, l] = [bay.width, bay.length]
  return (
    <g
      transform={`translate(${bay.x} ${bay.z}) rotate(${bay.mouth === 0 ? (bay.angle * 180) / Math.PI : 0})`}
      onClick={(event) => {
        if (!interactive) return
        event.stopPropagation()
        onSelect?.(meta)
      }}
      onPointerEnter={() => onHover?.(meta)}
      onPointerLeave={() => onHover?.(null)}
      style={{ cursor: interactive ? 'pointer' : 'default' }}
    >
      <rect
        x={-w / 2 + 0.12} y={-l / 2 + 0.1} width={w - 0.24} height={l - 0.2} rx={0.14}
        fill={selected ? palette.holo : tint} fillOpacity={selected ? 0.26 : key === 'occupied' ? 0.03 : key === 'offline' ? 0.1 : hovered ? 0.34 : 0.2}
        stroke={selected ? palette.holo : own ? palette.arc : 'none'} strokeWidth={0.09}
      />
      <path d={`M${-w / 2},${-l / 2}v${l}M${w / 2},${-l / 2}v${l}`} stroke={line} strokeWidth={0.08} />
      {meta.status === 'OCCUPIED' ? <CarTop z={parked.z - bay.z} flip={mouth === -1} light={palette.light} own={own ? palette.arc : null} /> : null}
      <rect x={-0.6} y={l / 2 - 0.24 - 0.055} width={1.2} height={0.11} rx={0.055} fill={tint} />
      {label ? (
        <text
          x={0} y={l / 2 - (l < BAY_LENGTH * 0.8 ? 0.6 : 0.72) + 0.2} textAnchor="middle" fontSize={0.56} fontWeight={600} fontFamily="var(--font-mono, monospace)"
          fill={palette.textPrimary} fillOpacity={0.88} style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          {bay.code}
        </text>
      ) : null}
    </g>
  )
}

/** Car seen from above, nose toward -Z. */
function CarTop({ z, flip, light, own }: { z: number; flip: boolean; light: boolean; own: string | null }) {
  const paint = own ?? (light ? '#6b7684' : '#7f8a97')
  return (
    <g transform={`translate(0 ${z})${flip ? ' rotate(180)' : ''}`} pointerEvents="none">
      <path d="M-.62,-2.1Q0,-2.22 .62,-2.1Q.86,-1.95 .88,-1.4L.9,1.5Q.88,2 .66,2.1Q0,2.2 -.66,2.1Q-.88,2 -.9,1.5L-.88,-1.4Q-.86,-1.95 -.62,-2.1Z" fill={paint} />
      <path d="M-.72,-.82Q0,-1.08 .72,-.82L.6,-.16Q0,-.3 -.6,-.16ZM-.6,1.06Q0,1.16 .6,1.06L.68,1.62Q0,1.8 -.68,1.62Z" fill={light ? '#1e293b' : '#0b0e13'} />
      <path d="M-.66,-.1L-.6,.98M.66,-.1L.6,.98" stroke={light ? '#1e293b' : '#0b0e13'} strokeWidth=".1" />
    </g>
  )
}
