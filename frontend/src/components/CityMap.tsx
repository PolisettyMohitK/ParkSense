import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { IconButton, Tooltip, useTheme } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded'
import CenterFocusStrongRoundedIcon from '@mui/icons-material/CenterFocusStrongRounded'
import { useReducedMotion } from './StarkHooks'
import { fit, project, spread, toScreen, type MapData, type MapViewState, type Size } from './mapView'

export interface MapPoint {
  id: number
  name: string
  latitude: number
  longitude: number
  free: number
  total: number
}

/** Neighbourhood names, so the map reads as the city and not as a pattern. */
const AREAS: Array<[string, number, number]> = [
  ['HITEC City', 17.4468, 78.3745], ['Madhapur', 17.4483, 78.3932], ['Gachibowli', 17.4372, 78.3475], ['Kondapur', 17.4655, 78.3655], ['Jubilee Hills', 17.4262, 78.4122],
  ['Banjara Hills', 17.4115, 78.4345], ['Punjagutta', 17.4275, 78.4515], ['Ameerpet', 17.4382, 78.4482], ['Hussain Sagar', 17.4239, 78.4738], ['Raidurgam', 17.4205, 78.383],
  ['Khairatabad', 17.4105, 78.4625], ['Borabanda', 17.4525, 78.415], ['Film Nagar', 17.4125, 78.4065], ['Manikonda', 17.4035, 78.372],
]

let loaded: MapData | null = null

/**
 * Hyderabad from OpenStreetMap, drawn in the app's own colours: no map service, no key, no tracking.
 * Each pin carries the number of free bays right now, inside a ring that empties as the place fills.
 */
export default function CityMap({
  points, selectedId = null, hoveredId = null, me, height = 420, pan = true, padding = 56, onSelect, onHover, label = 'Map of places', frame = true,
}: {
  points: MapPoint[]
  selectedId?: number | null
  hoveredId?: number | null
  me?: { latitude: number; longitude: number } | null
  height?: number | string
  /** Dragging and zooming. Off for small overview maps, so a swipe still scrolls the page. */
  pan?: boolean
  padding?: number
  onSelect?: (id: number | null) => void
  onHover?: (id: number | null) => void
  label?: string
  frame?: boolean
}) {
  const theme = useTheme()
  const reduced = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<MapData | null>(loaded)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [view, setView] = useState<MapViewState | null>(null)
  const viewRef = useRef(view)
  viewRef.current = view

  useEffect(() => {
    if (loaded) return
    let left = false
    void import('../data/hyderabad.json').then((module) => {
      loaded = module.default as MapData
      if (!left) setData(loaded)
    })
    return () => {
      left = true
    }
  }, [])

  useLayoutEffect(() => {
    const node = box.current
    if (!node) return
    const measure = () => setSize({ width: node.clientWidth, height: node.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const placed = useMemo(() => (data ? points.map((point) => project(data, point.latitude, point.longitude)) : []), [data, points])
  const shape = placed.map((p) => p.map(Math.round).join()).join(';')

  const home = useMemo(() => {
    if (!data || size.width === 0 || placed.length === 0) return null
    return fit(placed, size, { top: padding + 16, right: padding, bottom: padding, left: padding })
    // The frame follows where the places are, not their live numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, size, shape, padding])

  const flight = useRef(0)
  const flyTo = useCallback(
    (target: MapViewState) => {
      cancelAnimationFrame(flight.current)
      const from = viewRef.current
      if (!from || reduced) {
        setView(target)
        return
      }
      const start = performance.now()
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 520)
        const e = 1 - (1 - t) ** 3
        setView({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, k: from.k * (target.k / from.k) ** e })
        if (t < 1) flight.current = requestAnimationFrame(step)
      }
      flight.current = requestAnimationFrame(step)
    },
    [reduced],
  )
  useEffect(() => () => cancelAnimationFrame(flight.current), [])
  useEffect(() => {
    if (home) flyTo(home)
  }, [home, flyTo])

  const zoomBy = useCallback(
    (factor: number, at?: [number, number]) => {
      const now = viewRef.current
      if (!now || !home) return
      const k = Math.min(1.1, Math.max(home.k * 0.7, now.k * factor))
      const [px, py] = at ?? [size.width / 2, size.height / 2]
      const mx = now.x + (px - size.width / 2) / now.k
      const my = now.y + (py - size.height / 2) / now.k
      const next = { x: mx - (px - size.width / 2) / k, y: my - (py - size.height / 2) / k, k }
      if (at) setView(next)
      else flyTo(next)
    },
    [flyTo, home, size],
  )

  /* --- drag and pinch --- */
  const fingers = useRef(new Map<number, [number, number]>())
  const travelled = useRef(0)
  const local = (event: ReactPointerEvent): [number, number] => {
    const rect = box.current!.getBoundingClientRect()
    return [event.clientX - rect.left, event.clientY - rect.top]
  }
  const onDown = (event: ReactPointerEvent) => {
    if ((event.target as HTMLElement).closest('button, a')) return
    cancelAnimationFrame(flight.current)
    fingers.current.set(event.pointerId, local(event))
    travelled.current = 0
    if (pan) box.current?.setPointerCapture(event.pointerId)
  }
  const onMove = (event: ReactPointerEvent) => {
    const before = fingers.current.get(event.pointerId)
    if (!before || !pan) return
    const now = local(event)
    travelled.current += Math.hypot(now[0] - before[0], now[1] - before[1])
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1]
    if (other) {
      const was = Math.hypot(before[0] - other[0], before[1] - other[1])
      const is = Math.hypot(now[0] - other[0], now[1] - other[1])
      if (was > 0) zoomBy(is / was, [(now[0] + other[0]) / 2, (now[1] + other[1]) / 2])
    } else {
      setView((v) => (v ? { ...v, x: v.x - (now[0] - before[0]) / v.k, y: v.y - (now[1] - before[1]) / v.k } : v))
    }
    fingers.current.set(event.pointerId, now)
  }
  const onUp = (event: ReactPointerEvent) => {
    if (fingers.current.delete(event.pointerId) && travelled.current < 5) onSelect?.(null)
  }
  useEffect(() => {
    const node = box.current
    if (!node || !pan) return
    const onWheel = (event: WheelEvent) => {
      // A plain scroll keeps scrolling the page; Ctrl or a trackpad pinch zooms the map.
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const rect = node.getBoundingClientRect()
      zoomBy(Math.exp(-event.deltaY * 0.006), [event.clientX - rect.left, event.clientY - rect.top])
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [pan, zoomBy])

  const light = theme.palette.mode === 'light'
  const inks = light
    ? { land: '#eef2f6', water: '#cfe3f0', park: '#e0ebe2', tertiary: '#ffffff', secondary: '#ffffff', primary: '#ffffff', trunk: '#ffffff', motorway: '#ffffff', edge: '#d5dde6', rail: '#d3dae2', text: '#7c8a9a' }
    : { land: '#0b0e13', water: '#0c1f2b', park: '#0d1512', tertiary: '#151a21', secondary: '#1a2029', primary: '#222a34', trunk: '#2a333f', motorway: '#303b48', edge: 'none', rail: '#171c24', text: '#5d6b7a' }

  const real = view ? placed.map((p) => toScreen(view, size, p)) : []
  const pins = spread(real, 46)
  const grow = view && home ? Math.min(2.4, Math.max(0.85, Math.sqrt(view.k / 0.075))) : 1
  const road = (kind: 'tertiary' | 'secondary' | 'primary' | 'trunk' | 'motorway', width: number) =>
    data ? <path key={kind} d={data.layers[kind]} stroke={inks[kind]} strokeWidth={width * grow} /> : null

  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      style={{
        position: 'relative', overflow: 'hidden', height, width: '100%', background: inks.land, touchAction: pan ? 'none' : 'auto', cursor: pan ? 'grab' : 'default', userSelect: 'none',
        ...(frame ? { borderRadius: 'var(--radius-panel)', border: '1px solid var(--color-hairline)' } : null),
      }}
    >
      {view && data ? (
        <svg width={size.width} height={size.height} style={{ position: 'absolute', inset: 0, display: 'block' }} aria-hidden>
          <g transform={`translate(${size.width / 2 - view.x * view.k} ${size.height / 2 - view.y * view.k}) scale(${view.k})`} fill="none" strokeLinejoin="round" strokeLinecap="round" className="map-roads">
            <path d={data.layers.park} fill={inks.park} />
            <path d={data.layers.water} fill={inks.water} fillRule="evenodd" />
            <path d={data.layers.rail} stroke={inks.rail} strokeWidth={1.2} strokeDasharray="5 4" />
            {light ? <path d={data.layers.secondary + data.layers.primary + data.layers.trunk + data.layers.motorway} stroke={inks.edge} strokeWidth={4.2 * grow} /> : null}
            {road('tertiary', 1.1)}
            {road('secondary', 1.9)}
            {road('primary', 2.6)}
            {road('trunk', 3)}
            {road('motorway', 3.4)}
          </g>
          {AREAS.map(([name, lat, lng]) => {
            const [x, y] = toScreen(view, size, project(data, lat, lng))
            if (x < 30 || y < 16 || x > size.width - 30 || y > size.height - 16) return null
            if (pins.some((pin) => Math.abs(pin[0] - x) < 58 && Math.abs(pin[1] - y) < 26)) return null
            return (
              <text key={name} x={x} y={y} textAnchor="middle" fontSize={11.5} fontWeight={500} letterSpacing=".02em" fill={inks.text}>
                {name}
              </text>
            )
          })}
          {pins.map(([x, y], i) =>
            Math.hypot(x - real[i][0], y - real[i][1]) > 6 ? (
              <g key={points[i].id} stroke={light ? '#94a3b8' : '#4a5665'} fill={light ? '#64748b' : '#8b98a8'}>
                <line x1={x} y1={y} x2={real[i][0]} y2={real[i][1]} />
                <circle cx={real[i][0]} cy={real[i][1]} r={2} stroke="none" />
              </g>
            ) : null,
          )}
        </svg>
      ) : null}

      {view && data && me ? <Me at={toScreen(view, size, project(data, me.latitude, me.longitude))} /> : null}

      {pins.map(([x, y], i) => (
        <Pin
          key={points[i].id}
          point={points[i]}
          x={x}
          y={y}
          selected={points[i].id === selectedId}
          hovered={points[i].id === hoveredId}
          onSelect={onSelect}
          onHover={onHover}
        />
      ))}

      {pan ? (
        <div style={controls}>
          <Tooltip title="Zoom in" placement="left">
            <IconButton size="small" aria-label="Zoom in" onClick={() => zoomBy(1.6)}>
              <AddRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Zoom out" placement="left">
            <IconButton size="small" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.6)}>
              <RemoveRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Show all places" placement="left">
            <IconButton size="small" aria-label="Show all places" onClick={() => home && flyTo(home)}>
              <CenterFocusStrongRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </div>
      ) : null}
      <a className="map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap contributors
      </a>
    </div>
  )
}

function Pin({
  point, x, y, selected, hovered, onSelect, onHover,
}: {
  point: MapPoint
  x: number
  y: number
  selected: boolean
  hovered: boolean
  onSelect?: (id: number | null) => void
  onHover?: (id: number | null) => void
}) {
  const theme = useTheme()
  const share = point.total > 0 ? point.free / point.total : 0
  const tone = point.free === 0 ? 'occupied' : share < 0.2 ? 'reserved' : 'free'
  const color = theme.stark.status[tone]
  const round = 2 * Math.PI * 17
  return (
    <button
      type="button"
      className="map-pin"
      data-on={hovered || undefined}
      data-selected={selected || undefined}
      aria-pressed={selected}
      aria-label={`${point.name}, ${point.free === 0 ? 'full' : `${point.free} of ${point.total} bays free`}`}
      style={{ transform: `translate(${x}px, ${y}px)`, zIndex: selected ? 4 : hovered ? 3 : 2 }}
      onClick={() => onSelect?.(selected ? null : point.id)}
      onPointerEnter={() => onHover?.(point.id)}
      onPointerLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(point.id)}
      onBlur={() => onHover?.(null)}
    >
      <svg width={40} height={40} viewBox="-20 -20 40 40" aria-hidden>
        <circle r={17} fill={selected ? theme.palette.text.primary : theme.stark.surfaceRaised} stroke={theme.stark.hairlineStrong} strokeWidth={3} />
        <circle r={17} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeDasharray={`${Math.max(0.01, share) * round} ${round}`} transform="rotate(-90)" style={{ transition: 'stroke-dasharray 420ms' }} />
        <text textAnchor="middle" dy="0.36em" fontSize={13} fontWeight={600} fontFamily="var(--font-mono)" fill={selected ? theme.palette.background.default : theme.palette.text.primary}>
          {point.free}
        </text>
      </svg>
      <span className="map-pin-name">{point.name}</span>
    </button>
  )
}

function Me({ at: [x, y] }: { at: [number, number] }) {
  return <span className="map-me" style={{ transform: `translate(${x}px, ${y}px)` }} title="You are here" />
}

const controls: CSSProperties = {
  position: 'absolute', top: 12, right: 12, zIndex: 6, display: 'grid', gap: 2, padding: 3, borderRadius: 12, border: '1px solid var(--color-hairline)',
  background: 'var(--color-surface-glass)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)',
}
