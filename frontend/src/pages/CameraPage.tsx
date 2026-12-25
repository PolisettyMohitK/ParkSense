import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Button, IconButton, MenuItem, TextField } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import AddPhotoAlternateRoundedIcon from '@mui/icons-material/AddPhotoAlternateRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded'
import VideocamRoundedIcon from '@mui/icons-material/VideocamRounded'
import { useSnackbar } from 'notistack'
import BayPhoto, { type MarkedBay } from '../components/BayPhoto'
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import HoloLot from '../components/HoloLot'
import LoadingState from '../components/LoadingState'
import PageHeader from '../components/PageHeader'
import { apiErrorMessage } from '../api/client'
import { occupancyApi } from '../api/occupancy'
import { spacesApi, zonesApi } from '../api/parking'
import { queryKeys } from '../api/queryKeys'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import { parsePositiveInt } from '../utils/format'
import { readBays, type BayReading, type Quad } from '../vision/detect'
import { loadPhoto, pixelsOf } from '../vision/photo'
import { cutRow, planOf, type BayRow } from '../vision/rows'
import { SAMPLE_FRAMES, SAMPLE_RATIO, SAMPLE_ROWS } from '../vision/samples'
import type { HoloLotBay } from '../three/HoloLotTypes'
import type { ParkingSpace } from '../types'

type Source = { kind: 'sample'; key: string; src: string } | { kind: 'file'; src: string; name: string } | { kind: 'live'; stream: MediaStream }

const WATCH_EVERY_MS = 2500
const START_ROW: BayRow = { count: 5, corners: [[0.15, 0.35], [0.85, 0.35], [0.95, 0.75], [0.05, 0.75]] }
const viewKey = (zoneId: number) => `parksense.camera.${zoneId}`
const byCode = (a: ParkingSpace, b: ParkingSpace) => (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true })

function savedRows(zoneId: number): BayRow[] | null {
  try {
    const rows = JSON.parse(localStorage.getItem(viewKey(zoneId)) ?? 'null') as BayRow[] | null
    return Array.isArray(rows) && rows.length > 0 ? rows : null
  } catch {
    return null
  }
}

/** A14 → A15, and 7 → 8, for bays the picture shows but the area does not have yet. */
function nextCode(code: string, step: number): string {
  const match = /^(.*?)(\d+)$/.exec(code)
  return match ? `${match[1]}${String(Number(match[2]) + step).padStart(match[2].length, '0')}` : `${code || 'B'}${step}`
}

/** A picture on one side, the live lot on the other: what the camera sees becomes what drivers see. */
export default function CameraPage() {
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const [params, setParams] = useSearchParams()
  const [source, setSource] = useState<Source>({ kind: 'sample', key: SAMPLE_FRAMES[0].key, src: SAMPLE_FRAMES[0].src })
  const [ratio, setRatio] = useState(SAMPLE_RATIO)
  const [rows, setRows] = useState<BayRow[]>(SAMPLE_ROWS)
  const [marking, setMarking] = useState(false)
  const [reading, setReading] = useState<BayReading[] | null>(null)
  const [turn, setTurn] = useState(0)
  const [auto, setAuto] = useState(false)
  const picture = useRef<HTMLImageElement | null>(null)
  const video = useRef<HTMLVideoElement>(null)

  const zonesQuery = useQuery({ queryKey: queryKeys.zones.list(), queryFn: () => zonesApi.list() })
  const zones = useMemo(() => zonesQuery.data ?? [], [zonesQuery.data])
  // Start with an area the size of the sample picture, so it can be tried straight away.
  const zone = zones.find((item) => item.id === parsePositiveInt(params.get('area'))) ?? zones.find((item) => item.totalSpaces === 14) ?? zones[0]
  const zoneId = zone?.id
  const spacesQuery = useQuery({ queryKey: queryKeys.spaces.list(zoneId), queryFn: () => spacesApi.list(zoneId!), enabled: zoneId !== undefined })
  const spaces = useMemo(() => [...(spacesQuery.data ?? [])].filter((space) => space.code).sort(byCode), [spacesQuery.data])
  useOccupancyStream((event) => {
    if (event.zoneId === zoneId) void queryClient.invalidateQueries({ queryKey: queryKeys.spaces.list(zoneId) })
  })

  const bays = useMemo<MarkedBay[]>(
    () =>
      rows.flatMap(cutRow).map((polygon, i) => ({
        polygon,
        code: spaces[i]?.code ?? nextCode(spaces[spaces.length - 1]?.code ?? 'A00', i - spaces.length + 1),
        fresh: spaces.length > 0 && i >= spaces.length,
      })),
    [rows, spaces],
  )

  const read = useCallback(() => {
    const from = source.kind === 'live' ? video.current : picture.current
    if (!from || bays.length === 0 || (from instanceof HTMLVideoElement && from.videoWidth === 0)) return
    const pixels = pixelsOf(from)
    setReading(readBays(pixels, bays.map((bay) => ({ id: bay.code, corners: bay.polygon.map(([x, y]) => [x * pixels.width, y * pixels.height]) as Quad }))))
  }, [source.kind, bays])

  // Read again whenever the picture or the marked bays change.
  useEffect(() => {
    if (source.kind === 'live') return
    let current = true
    loadPhoto(source.src)
      .then((image) => {
        if (!current) return
        picture.current = image
        setRatio(image.naturalWidth / image.naturalHeight)
        setTurn((value) => value + 1)
      })
      .catch((error: Error) => enqueueSnackbar(error.message, { variant: 'error' }))
    return () => {
      current = false
      if (source.kind === 'file') URL.revokeObjectURL(source.src)
    }
  }, [source, enqueueSnackbar])
  useEffect(() => {
    if (source.kind !== 'live' && picture.current) read()
  }, [read, turn, source.kind])

  // A live camera is read again and again.
  useEffect(() => {
    if (source.kind !== 'live') return
    const element = video.current
    if (element) element.srcObject = source.stream
    const timer = window.setInterval(read, WATCH_EVERY_MS)
    return () => window.clearInterval(timer)
  }, [source, read])
  useEffect(() => () => (source.kind === 'live' ? source.stream.getTracks().forEach((track) => track.stop()) : undefined), [source])

  const readings = useMemo(() => new Map((reading ?? []).map((bay): [string, BayReading] => [bay.id, bay])), [reading])
  const changed = spaces.filter((space) => {
    const seen = readings.get(space.code ?? '')
    return seen && space.operationalState === 'IN_SERVICE' && seen.occupied !== (space.occupancyState === 'OCCUPIED')
  })
  // The live lot, laid out in the same rows as the picture.
  const lot = useMemo<HoloLotBay[]>(() => {
    const plan = planOf(rows)
    return bays.map((bay, i) => ({ id: spaces[i]?.id ?? -i, code: bay.code, status: spaces[i]?.status ?? 'AVAILABLE', proposed: bay.fresh || spaces[i]?.verificationStatus === 'PROPOSED', polygon: plan[i] }))
  }, [rows, bays, spaces])
  const fresh = bays.filter((bay) => bay.fresh)
  const taken = reading?.filter((bay) => bay.occupied).length ?? 0

  const push = useMutation({
    mutationFn: async (list: ParkingSpace[]) => {
      const stamp = Date.now()
      let failed = 0
      // One after the other, so the cars in the lot do not all move at once.
      for (const space of list) {
        const seen = readings.get(space.code ?? '')
        if (!seen) continue
        await occupancyApi
          .record({ spaceId: space.id, state: seen.occupied ? 'OCCUPIED' : 'VACANT', source: 'CAMERA', confidence: seen.confidence, externalId: `web:${stamp}:${space.id}` })
          .catch(() => (failed += 1))
      }
      return { done: list.length - failed, failed }
    },
    onSuccess: ({ done, failed }) => {
      for (const key of [queryKeys.spaces.all, queryKeys.zones.all, queryKeys.places.all, queryKeys.sessions.all]) void queryClient.invalidateQueries({ queryKey: key })
      if (failed > 0) enqueueSnackbar(`${done} bays updated, ${failed} could not be saved`, { variant: 'warning' })
      else if (!auto) enqueueSnackbar(`${done} ${done === 1 ? 'bay' : 'bays'} updated`, { variant: 'success' })
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })
  const { mutate: pushNow, isPending: pushing } = push
  useEffect(() => {
    if (auto && source.kind === 'live' && changed.length > 0 && !pushing) pushNow(changed)
    // Runs once per reading; `changed` follows from it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading, auto])

  const addBays = useMutation({
    mutationFn: async () => {
      const last = spaces[spaces.length - 1]
      for (const [i, bay] of fresh.entries()) {
        await spacesApi.create({ zoneId, code: bay.code, positionX: (last?.positionX ?? 0) + 80 * (i + 1), positionY: last?.positionY ?? 0, verificationStatus: 'PROPOSED', operationalState: 'IN_SERVICE' })
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.spaces.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.zones.all })
      enqueueSnackbar('Added. Confirm them on the zone page to open them for booking.', { variant: 'success' })
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  const show = (next: Source) => {
    setReading(null)
    setAuto(false)
    if (next.kind === 'sample') {
      setRows(SAMPLE_ROWS)
      setMarking(false)
    } else if (source.kind === 'sample') {
      const saved = zoneId ? savedRows(zoneId) : null
      setRows(saved ?? [START_ROW])
      setMarking(!saved)
    }
    setSource(next)
  }
  const mark = (next: BayRow[]) => {
    setRows(next)
    if (zoneId && source.kind !== 'sample') localStorage.setItem(viewKey(zoneId), JSON.stringify(next))
  }
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false })
      show({ kind: 'live', stream })
    } catch {
      enqueueSnackbar('The camera could not be opened. Allow it in the browser and try again.', { variant: 'warning' })
    }
  }

  if (zonesQuery.isLoading) return <LoadingState minHeight={420} />
  if (zonesQuery.isError) return <ErrorState subtitle={apiErrorMessage(zonesQuery.error)} onRetry={() => zonesQuery.refetch()} />
  if (!zone) return <EmptyState title="No areas yet" subtitle="Add a site and an area first, then teach a camera where its bays are." />

  return (
    <div>
      <PageHeader
        title="Camera check"
        action={
          <TextField
            select
            label="Area"
            value={zone.id}
            onChange={(event) => {
              setParams({ area: event.target.value }, { replace: true })
              if (source.kind !== 'sample') setRows(savedRows(Number(event.target.value)) ?? [START_ROW])
            }}
            sx={{ minWidth: 260 }}
          >
            {zones.map((item) => (
              <MenuItem key={item.id} value={item.id}>
                {item.siteName}, {item.name}
              </MenuItem>
            ))}
          </TextField>
        }
      />

      <div className="camera">
        <section aria-label="What the camera sees">
          <BayPhoto ratio={ratio} bays={bays} readings={marking ? new Map() : readings} rows={marking ? rows : undefined} onRows={mark} sweep={marking || source.kind === 'live' ? undefined : turn}>
            {source.kind === 'live' ? (
              <video ref={video} autoPlay playsInline muted onLoadedMetadata={(event) => setRatio(event.currentTarget.videoWidth / event.currentTarget.videoHeight)} />
            ) : (
              <img src={source.src} alt="" draggable={false} />
            )}
          </BayPhoto>
          <div className="camera-pick">
            {SAMPLE_FRAMES.map((frame) => (
              <button key={frame.key} type="button" aria-pressed={source.kind === 'sample' && source.key === frame.key} onClick={() => show({ kind: 'sample', key: frame.key, src: frame.src })}>
                <img src={frame.src} alt="" loading="lazy" />
                {frame.name}
              </button>
            ))}
            <span className="camera-own">
              <Button component="label" startIcon={<AddPhotoAlternateRoundedIcon />}>
                Your photo
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) show({ kind: 'file', src: URL.createObjectURL(file), name: file.name })
                  }}
                />
              </Button>
              {'mediaDevices' in navigator ? (
                <Button startIcon={<VideocamRoundedIcon />} onClick={() => void startCamera()}>
                  This device’s camera
                </Button>
              ) : null}
            </span>
          </div>
        </section>

        <section aria-label="What drivers see">
          <HoloLot zoneId={zone.id} zoneName={`${zone.siteName}, ${zone.name}`} bays={lot} selectableStatuses={[]} readout={null} loading={spacesQuery.isLoading} height={{ xs: 340, md: '100%' }} />
        </section>

        <div className="camera-bar">
          {marking ? (
            <>
              <p>
                <b>Mark each row of bays.</b> Drag the corners to the ends of the row, then set how many bays it has.
              </p>
              <div className="camera-rows">
                {rows.map((row, i) => (
                  <span key={i}>
                    Row {i + 1}
                    <IconButton size="small" aria-label={`Fewer bays in row ${i + 1}`} disabled={row.count <= 1} onClick={() => mark(rows.map((item, k) => (k === i ? { ...item, count: item.count - 1 } : item)))}>
                      <RemoveRoundedIcon fontSize="small" />
                    </IconButton>
                    <b>{row.count}</b>
                    <IconButton size="small" aria-label={`More bays in row ${i + 1}`} disabled={row.count >= 40} onClick={() => mark(rows.map((item, k) => (k === i ? { ...item, count: item.count + 1 } : item)))}>
                      <AddRoundedIcon fontSize="small" />
                    </IconButton>
                    {rows.length > 1 ? (
                      <IconButton size="small" aria-label={`Remove row ${i + 1}`} onClick={() => mark(rows.filter((_, k) => k !== i))}>
                        <DeleteOutlineRoundedIcon fontSize="small" />
                      </IconButton>
                    ) : null}
                  </span>
                ))}
                <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => mark([...rows, { count: rows[rows.length - 1].count, corners: [[0.2, 0.08], [0.8, 0.08], [0.85, 0.26], [0.15, 0.26]] }])}>
                  Add a row
                </Button>
              </div>
              <Button variant="contained" size="large" onClick={() => setMarking(false)}>
                Read the bays
              </Button>
            </>
          ) : (
            <>
              <p aria-live="polite">
                <b>{reading ? `${taken} taken, ${bays.length - taken} free.` : 'Reading the picture.'}</b>{' '}
                {!reading ? '' : changed.length === 0 ? 'The live map already shows this.' : `${changed.length} ${changed.length === 1 ? 'bay is' : 'bays are'} different on the live map.`}
              </p>
              <span className="camera-actions">
                <Button onClick={() => setMarking(true)}>Mark the bays</Button>
                {fresh.length > 0 ? (
                  <Button disabled={addBays.isPending} onClick={() => addBays.mutate()}>
                    Add {fresh.length} new {fresh.length === 1 ? 'bay' : 'bays'} to this area
                  </Button>
                ) : null}
                {source.kind === 'live' ? (
                  <Button variant="contained" size="large" onClick={() => setAuto(!auto)}>
                    {auto ? 'Stop updating' : 'Keep the map up to date'}
                  </Button>
                ) : (
                  <Button variant="contained" size="large" disabled={changed.length === 0 || pushing} onClick={() => push.mutate(changed)}>
                    Update the live map
                  </Button>
                )}
              </span>
            </>
          )}
        </div>
      </div>
      <p className="quiet camera-note">
        Pictures are read on this device and never uploaded.{source.kind === 'sample' ? ' The three samples are computer-made.' : ''}
      </p>
    </div>
  )
}
