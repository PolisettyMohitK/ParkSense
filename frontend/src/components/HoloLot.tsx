import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { styled, useTheme } from '@mui/material'
import HoloLotHud from './HoloLotHud'
import BayReadout from './HoloLotBayReadout'
import { useReducedMotion, useRovingGrid } from './StarkHooks'
import HoloLot2D from './HoloLot2D'
import { STATUS_LABEL, radius, statusKeyFor } from '../theme'
import { isDemoSession } from '../demo/session'
import type { HoloLotBay, HoloLotMode, HoloLotPalette } from '../three/HoloLotTypes'
import type { HoloLotSceneProps } from '../three/HoloLotScene'

const loadScene = () => import('../three/HoloLotScene')

export interface HoloLotProps {
  zoneId: number
  zoneName?: string
  bays: HoloLotBay[]
  /** Bay holding the driver's current stay or booking - gets the amber marker. */
  activeBayId?: number | null
  selectedBayId?: number | null
  onSelectBay?: (bay: HoloLotBay | null) => void
  /** Drivers may only act on these statuses. */
  selectableStatuses?: HoloLotBay['status'][]
  loading?: boolean
  /** Pixels, any CSS length, or one value per breakpoint. */
  height?: number | string | Partial<Record<'xs' | 'sm' | 'md', number | string>>
  /** Scenery for the home and sign-in pages: slow camera, nothing to press. */
  idle?: boolean
  /** Extra DOM overlay content, e.g. the area switcher. */
  overlay?: ReactNode
  hud?: boolean
  /** Text in the strip that appears when a bay is selected. Pass null to hide the strip. */
  readout?: ((bay: HoloLotBay) => ReactNode) | null
  frame?: boolean
  view?: HoloLotSceneProps['view']
  shift?: HoloLotSceneProps['shift']
}

const css = (value: number | string) => (typeof value === 'number' ? `${value}px` : value)

const Shell = styled('div', { shouldForwardProp: (prop) => prop !== 'sizes' })<{ sizes: Partial<Record<'xs' | 'sm' | 'md', number | string>> }>(({ theme, sizes }) => ({
  position: 'relative',
  width: '100%',
  overflow: 'hidden',
  contain: 'paint',
  transition: 'opacity 220ms',
  height: css(sizes.xs ?? 440),
  ...(sizes.sm !== undefined ? { [theme.breakpoints.up('sm')]: { height: css(sizes.sm) } } : null),
  ...(sizes.md !== undefined ? { [theme.breakpoints.up('md')]: { height: css(sizes.md) } } : null),
}))

let webglWorks: boolean | null = null
function detectWebGL(): boolean {
  if (webglWorks !== null) return webglWorks
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2')
    webglWorks = Boolean(gl)
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    webglWorks = false
  }
  return webglWorks
}

export function useLotPalette(): HoloLotPalette {
  const theme = useTheme()
  return useMemo(
    () => ({
      holo: theme.stark.holo,
      holoSoft: theme.stark.holoSoft,
      arc: theme.stark.arc,
      hairline: theme.stark.hairline,
      hairlineStrong: theme.stark.hairlineStrong,
      canvas: theme.palette.background.default,
      surface: theme.palette.background.paper,
      surfaceRaised: theme.stark.surfaceRaised,
      textPrimary: theme.palette.text.primary,
      textSecondary: theme.palette.text.secondary,
      status: theme.stark.status,
      light: theme.palette.mode === 'light',
    }),
    [theme],
  )
}

/**
 * The live car park used by every place and every area. three.js loads as its own chunk the first time
 * a lot scrolls into view; without WebGL the same lot is drawn as a flat plan instead.
 */
export default function HoloLot({
  zoneId, zoneName, bays, activeBayId = null, selectedBayId = null, onSelectBay, selectableStatuses, loading = false, height = 440, idle = false, overlay, hud = true,
  readout, frame = true, view, shift,
}: HoloLotProps) {
  const theme = useTheme()
  const reducedMotion = useReducedMotion()
  const palette = useLotPalette()
  const containerRef = useRef<HTMLDivElement>(null)

  const [visible, setVisible] = useState(false)
  const [webgl, setWebgl] = useState(detectWebGL)
  const [Scene, setScene] = useState<React.ComponentType<HoloLotSceneProps> | null>(null)
  const [hoveredBayId, setHoveredBayId] = useState<number | null>(null)
  const [mode, setMode] = useState<HoloLotMode>('3d')
  const [labels, setLabels] = useState(true)
  const [resetSignal, setResetSignal] = useState(0)
  const [zoom, setZoom] = useState({ count: 0, by: 1 })
  const [size, setSize] = useState({ width: 960, height: 440 })

  useEffect(() => {
    const node = containerRef.current
    if (!node) return
    const observer = new IntersectionObserver((entries) => setVisible(entries.some((entry) => entry.isIntersecting)), { rootMargin: '160px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const node = containerRef.current
    if (!node) return
    const measure = () => {
      const rect = node.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) setSize({ width: rect.width, height: rect.height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!webgl || mode === '2d' || !visible) return
    let cancelled = false
    loadScene()
      .then((module) => {
        if (!cancelled) setScene(() => module.default)
      })
      .catch(() => setWebgl(false))
    return () => {
      cancelled = true
    }
  }, [webgl, mode, visible])

  // In the demo, let most of the made-up traffic happen where someone is looking.
  useEffect(() => {
    if (idle || !visible || !isDemoSession()) return
    let left = false
    void import('../demo/engine').then(({ demoEngine }) => {
      if (!left) demoEngine().focusZoneId = zoneId
    })
    return () => {
      left = true
      void import('../demo/engine').then(({ demoEngine }) => {
        if (demoEngine().focusZoneId === zoneId) demoEngine().focusZoneId = null
      })
    }
  }, [zoneId, visible, idle])
  useEffect(() => {
    if (idle || selectedBayId == null || !isDemoSession()) return
    void import('../demo/engine').then(({ demoEngine }) => (demoEngine().pickedBayId = selectedBayId))
    return () => void import('../demo/engine').then(({ demoEngine }) => (demoEngine().pickedBayId = null))
  }, [selectedBayId, idle])

  const show3D = webgl && mode === '3d'

  const selectableIds = useMemo(() => {
    const allowed = new Set(selectableStatuses ?? (['AVAILABLE'] as HoloLotBay['status'][]))
    return new Set(bays.filter((bay) => allowed.has(bay.status)).map((bay) => bay.id))
  }, [bays, selectableStatuses])

  const counts = useMemo(() => {
    const acc = { free: 0, occupied: 0, reserved: 0, offline: 0, proposed: 0 }
    for (const bay of bays) {
      if (bay.proposed) {
        acc.proposed += 1
        continue
      }
      const key = statusKeyFor(bay.status)
      if (key !== 'proposed') acc[key] += 1
    }
    return acc
  }, [bays])

  /* --- keyboard + screen-reader parity --- */
  const [activeIndex, setActiveIndex] = useState(0)
  const columnCount = Math.max(1, Math.ceil(Math.sqrt(bays.length)))
  const rowCount = Math.max(1, Math.ceil(bays.length / columnCount))
  const sorted = useMemo(() => [...bays].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })), [bays])
  const roving = useRovingGrid({
    rowCount,
    columnCount,
    activeIndex: Math.min(activeIndex, Math.max(0, sorted.length - 1)),
    onChange: (index) => {
      setActiveIndex(index)
      const bay = sorted[index]
      if (bay && selectableIds.has(bay.id)) onSelectBay?.(bay)
    },
    onActivate: (index) => {
      const bay = sorted[index]
      if (bay && selectableIds.has(bay.id)) onSelectBay?.(bay)
    },
  })

  // Tell screen readers what changed, at most about once a second.
  const announcement = useRef<HTMLDivElement>(null)
  const previous = useRef(new Map<number, string>())
  const lastAnnounce = useRef(0)
  useEffect(() => {
    const changed = bays.filter((bay) => previous.current.has(bay.id) && previous.current.get(bay.id) !== bay.status)
    previous.current = new Map(bays.map((bay) => [bay.id, bay.status]))
    const now = performance.now()
    if (idle || changed.length === 0 || now - lastAnnounce.current < 1200 || !announcement.current) return
    lastAnnounce.current = now
    announcement.current.textContent =
      changed.length === 1
        ? `Bay ${changed[0].code} is now ${STATUS_LABEL[statusKeyFor(changed[0].status)].toLowerCase()}.`
        : `Occupancy updated. ${counts.free} free, ${counts.occupied} occupied.`
  }, [bays, counts, idle])

  const handleSelect = useCallback(
    (id: number) => {
      const bay = bays.find((item) => item.id === id)
      if (bay) onSelectBay?.(bay)
    },
    [bays, onSelectBay],
  )
  const handleDeselect = useCallback(() => {
    if (selectedBayId !== null) onSelectBay?.(null)
  }, [selectedBayId, onSelectBay])

  useEffect(() => {
    if (selectedBayId === null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleDeselect()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedBayId, handleDeselect])

  const selectedBay = bays.find((bay) => bay.id === selectedBayId) ?? null

  return (
    <Shell
      ref={containerRef}
      data-hololit="true"
      sizes={typeof height === 'object' ? height : { xs: height }}
      style={{
        opacity: loading ? 0.6 : 1,
        ...(frame
          ? {
              borderRadius: radius.panel,
              border: `1px solid ${theme.stark.hairline}`,
              background:
                theme.palette.mode === 'dark'
                  ? 'radial-gradient(120% 100% at 50% 0%, #0f141b 0%, #090c10 70%)'
                  : 'radial-gradient(120% 100% at 50% 0%, #ffffff 0%, #e9eff5 100%)',
            }
          : null),
      }}
    >
      {show3D && Scene ? (
        <Canvas
          frameloop={visible ? 'demand' : 'never'}
          dpr={[1, 2]}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          camera={{ fov: 30, position: [12, 20, 26] }}
          onPointerMissed={handleDeselect}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener('webglcontextlost', () => setWebgl(false), { once: true })
          }}
          style={{ position: 'absolute', inset: 0, pointerEvents: idle ? 'none' : 'auto', animation: reducedMotion ? undefined : 'lotIn 700ms cubic-bezier(0.2,0.8,0.2,1) both' }}
        >
          <Scene
            bays={bays}
            palette={palette}
            selectedBayId={selectedBayId}
            hoveredBayId={hoveredBayId}
            activeBayId={activeBayId}
            selectableIds={selectableIds}
            showLabels={labels}
            reducedMotion={reducedMotion}
            idle={idle}
            view={view}
            shift={shift}
            zoom={zoom}
            resetSignal={resetSignal}
            onHover={setHoveredBayId}
            onSelect={handleSelect}
          />
          {idle ? null : <LotControls />}
        </Canvas>
      ) : null}

      {!show3D && !(idle && webgl) ? (
        <div style={{ position: 'absolute', inset: hud && !idle ? '56px 12px 40px' : 0 }}>
          <HoloLot2D
            bays={bays}
            palette={palette}
            selectedBayId={selectedBayId}
            hoveredBayId={hoveredBayId}
            activeBayId={activeBayId}
            selectableIds={selectableIds}
            width={size.width}
            height={Math.max(120, size.height - 96)}
            showLabels={labels}
            onSelect={(bay) => onSelectBay?.(bay)}
            onHover={(bay) => setHoveredBayId(bay?.id ?? null)}
            onBackgroundClick={handleDeselect}
          />
        </div>
      ) : null}

      {overlay ? <div style={overlaySlot}>{overlay}</div> : null}

      {hud && !idle ? (
        <HoloLotHud
          zoneName={zoneName}
          counts={counts}
          total={bays.length}
          mode={mode}
          labels={labels}
          canZoom={show3D}
          can3D={webgl}
          onZoom={(by) => setZoom((value) => ({ count: value.count + 1, by }))}
          onModeChange={setMode}
          onToggleLabels={() => setLabels((value) => !value)}
          onReset={() => setResetSignal((value) => value + 1)}
        />
      ) : null}

      {selectedBay && !idle && readout !== null ? <BayReadout bay={selectedBay}>{readout?.(selectedBay)}</BayReadout> : null}

      {/* The same bays as a list, for keyboards and screen readers. */}
      {!idle ? (
        <div style={visuallyHidden}>
          <p>
            {zoneName ?? 'Parking area'} map. {counts.free} of {bays.length} bays free.
          </p>
          <ul role="listbox" aria-label="Parking bays" onKeyDown={roving.onKeyDown}>
            {sorted.map((bay, index) => {
              const interactive = selectableIds.has(bay.id)
              return (
                <li
                  key={bay.id}
                  role="option"
                  aria-selected={bay.id === selectedBayId}
                  aria-label={`Bay ${bay.code}, ${STATUS_LABEL[statusKeyFor(bay.status)].toLowerCase()}${interactive ? '' : ', not selectable'}`}
                  tabIndex={index === roving.activeIndex ? 0 : -1}
                  onClick={() => {
                    setActiveIndex(index)
                    if (interactive) onSelectBay?.(bay)
                  }}
                >
                  {bay.code}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
      <div ref={announcement} aria-live="polite" aria-atomic="true" style={visuallyHidden} />
    </Shell>
  )
}

/** Drag to turn. On touch screens an up-down swipe still scrolls the page. */
function LotControls() {
  return (
    <OrbitControls
      ref={(controls) => {
        const element = (controls as unknown as { domElement?: HTMLElement } | null)?.domElement
        if (element && window.matchMedia('(pointer: coarse)').matches) element.style.touchAction = 'pan-y'
      }}
      makeDefault
      enablePan={false}
      enableZoom={false}
      enableDamping
      dampingFactor={0.09}
      rotateSpeed={0.7}
      minPolarAngle={0.2}
      maxPolarAngle={1.32}
    />
  )
}

const overlaySlot: CSSProperties = { position: 'absolute', top: 14, left: 14, zIndex: 3 }

const visuallyHidden: CSSProperties = {
  position: 'absolute', width: 1, height: 1, margin: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap',
}
