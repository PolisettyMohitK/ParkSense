import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link as RouterLink, useParams } from 'react-router-dom'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, MenuItem, TextField } from '@mui/material'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded'
import { format } from 'date-fns'
import { useSnackbar } from 'notistack'
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import HoloLot from '../components/HoloLot'
import LoadingState from '../components/LoadingState'
import PageHeader from '../components/PageHeader'
import StatStrip from '../components/StatStrip'
import { apiErrorMessage } from '../api/client'
import { sitesApi, spacesApi, surveysApi, zonesApi } from '../api/parking'
import { queryKeys } from '../api/queryKeys'
import { surveyVisionApi, type SurveyJob } from '../api/vision'
import { freshNames } from '../utils/bayNames'
import { parsePositiveInt } from '../utils/format'
import type { HoloLotBay } from '../three/HoloLotTypes'

/** What the vision service measured on one walk around a plot. */
interface SurveyReport {
  dimensions: { lengthM: number; breadthM: number; usableAreaM2: number }
  terrain: { slope_pct_mean?: number; slope_pct_p95?: number }
  layout: { bays: Array<{ code: string; polygon: Array<[number, number]> }> }
  confidence: { grade: 'high' | 'medium' | 'low'; manualFallbackRecommended: boolean; reasons: string[] }
  reconstruction?: { framesUsed: number; loopErrorM?: number | null; points: number }
}

const VEHICLES = [
  { key: 'CAR', name: 'Cars' },
  { key: 'BIKE', name: 'Two-wheelers' },
  { key: 'MIXED', name: 'Mixed' },
  { key: 'BUS', name: 'Buses' },
]
const TRUST = { high: 'High', medium: 'Good', low: 'Low' } as const

function parse<T>(json: string | null | undefined): T | null {
  try {
    return json ? (JSON.parse(json) as T) : null
  } catch {
    return null
  }
}

/** A walk around an empty plot becomes a measured plan with bays, ready to add to the car park. */
export default function SurveyReviewPage() {
  const params = useParams()
  const siteId = parsePositiveInt(params.siteId)
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const [chosenId, setChosenId] = useState(parsePositiveInt(params.surveyId))
  const [adding, setAdding] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [vehicle, setVehicle] = useState('CAR')

  const surveysKey = ['surveys', siteId]
  const sitesQuery = useQuery({ queryKey: queryKeys.sites.list(), queryFn: () => sitesApi.list() })
  const surveysQuery = useQuery({ queryKey: surveysKey, queryFn: () => surveysApi.listBySite(siteId!), enabled: siteId !== undefined })
  const surveys = surveysQuery.data ?? []
  const survey = surveys.find((item) => item.id === chosenId) ?? surveys[0]
  const report = useMemo(() => parse<SurveyReport>(survey?.reportJson), [survey?.reportJson])
  const bays = useMemo<HoloLotBay[]>(() => {
    const layout = parse<SurveyReport['layout']>(survey?.layoutJson) ?? report?.layout
    return (layout?.bays ?? []).map((bay, i) => ({ id: i + 1, code: bay.code, status: 'AVAILABLE', proposed: true, polygon: JSON.stringify(bay.polygon) }))
  }, [survey?.layoutJson, report])
  const site = (sitesQuery.data ?? []).find((item) => item.id === siteId)
  const failed = (error: unknown) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' })

  /** Saves a measured plan, with rows named after the ones the car park already has. */
  const save = async (job: SurveyJob, profile: string) => {
    const [zone] = (await zonesApi.list()).filter((item) => item.siteId === siteId)
    const used = zone ? (await spacesApi.list(zone.id)).map((space) => space.code ?? '') : []
    const layout = (job.result?.layout ?? { bays: [] }) as SurveyReport['layout']
    const names = freshNames(layout.bays.map((bay) => bay.code), used)
    const named = { ...layout, bays: layout.bays.map((bay, i) => ({ ...bay, code: names[i] })) }
    return surveysApi.create(siteId!, { surveyJobId: job.id, profile, layoutJson: JSON.stringify(named), reportJson: JSON.stringify({ ...job.result, layout: named }) })
  }

  const upload = useMutation({
    mutationFn: async () => {
      const job = await surveyVisionApi.uploadBundle(file!, vehicle)
      if (job.status === 'failed') throw new Error(job.error || 'This walk could not be measured. Walk the edge of the plot again, slowly.')
      return save(job, vehicle)
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: surveysKey })
      setChosenId(saved.id)
      setAdding(false)
      setFile(null)
    },
    onError: failed,
  })

  const arrange = useMutation({
    mutationFn: async (profile: string) => {
      const known = surveys.find((item) => item.surveyJobId === survey!.surveyJobId && item.profile === profile && !item.imported)
      if (known) return known
      return save(await surveyVisionApi.relayout(survey!.surveyJobId, profile), profile)
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: surveysKey })
      setChosenId(saved.id)
    },
    onError: failed,
  })

  const addBays = useMutation({
    mutationFn: () => surveysApi.importSpaces(siteId!, survey!.id),
    onSuccess: ({ spacesCreated, zoneName }) => {
      for (const queryKey of [surveysKey, queryKeys.spaces.all, queryKeys.zones.all, queryKeys.places.all]) void queryClient.invalidateQueries({ queryKey })
      enqueueSnackbar(`${spacesCreated} bays added to ${zoneName}. Confirm them on the zone page to open them for booking.`, { variant: 'success' })
    },
    onError: failed,
  })

  const measure = (
    <Button variant={survey ? 'outlined' : 'contained'} startIcon={<UploadFileRoundedIcon />} onClick={() => setAdding(true)}>
      Add a walk
    </Button>
  )

  return (
    <div>
      <Button component={RouterLink} to="/admin/sites" size="small" startIcon={<ArrowBackRoundedIcon />} sx={{ mb: 3, ml: -2 }}>
        All sites
      </Button>
      <PageHeader title={site ? `Survey of ${site.name}` : 'Survey'} action={survey ? measure : undefined} />

      {surveysQuery.isLoading ? (
        <LoadingState minHeight={420} />
      ) : surveysQuery.isError ? (
        <ErrorState subtitle={apiErrorMessage(surveysQuery.error)} onRetry={() => surveysQuery.refetch()} />
      ) : !survey || !report ? (
        <EmptyState
          title="This plot has not been measured yet"
          subtitle="Walk around it with the ParkSense phone app, then add the file here. You get the size, the slope and a plan with bays."
          action={{ label: 'Add a walk', onClick: () => setAdding(true) }}
        />
      ) : (
        <div className="survey">
          <StatStrip
            stats={[
              { label: 'Plot', value: `${+report.dimensions.lengthM.toFixed(1)} × ${+report.dimensions.breadthM.toFixed(1)} m` },
              { label: 'Bays that fit', value: bays.length },
              { label: 'Slope', value: report.terrain.slope_pct_mean ?? 0, decimals: 1, suffix: '%', hint: (report.terrain.slope_pct_mean ?? 0) <= 5 ? 'Fine for parking' : 'Steep for parking' },
              { label: 'Trust in the measurement', value: TRUST[report.confidence.grade] },
            ]}
          />

          {report.confidence.manualFallbackRecommended ? (
            <Alert severity="warning">Measure one edge of the plot with a tape before you build on these numbers: {report.confidence.reasons.join(', ')}.</Alert>
          ) : null}

          <div className="place-bar">
            <div className="segments" role="group" aria-label="Lay the plot out for">
              {VEHICLES.map((item) => (
                <button key={item.key} type="button" aria-pressed={survey.profile === item.key} disabled={arrange.isPending} onClick={() => survey.profile !== item.key && arrange.mutate(item.key)}>
                  {item.name}
                </button>
              ))}
            </div>
            {survey.imported ? (
              <span className="quiet">{survey.importedSpaceCount} bays added</span>
            ) : (
              <Button variant="contained" size="large" disabled={bays.length === 0 || addBays.isPending} onClick={() => addBays.mutate()}>
                Add these {bays.length} bays
              </Button>
            )}
          </div>

          <HoloLot zoneId={-survey.id} zoneName="Proposed plan" bays={bays} selectableStatuses={[]} readout={null} height={{ xs: 420, md: 'max(460px, 58vh)' }} loading={arrange.isPending} />

          <p className="quiet">
            Measured on {format(new Date(survey.createdAt), 'd MMM yyyy')}
            {report.reconstruction ? ` from ${report.reconstruction.framesUsed} depth pictures and ${report.reconstruction.points.toLocaleString('en-IN')} points on the ground` : ''}. Trees and walls are left clear.
          </p>
        </div>
      )}

      <Dialog open={adding} onClose={() => !upload.isPending && setAdding(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Add a walk</DialogTitle>
        <DialogContent>
          <p className="quiet" style={{ marginTop: 0 }}>The phone app saves each walk as one .zip file.</p>
          <Button component="label" variant="outlined" fullWidth startIcon={<UploadFileRoundedIcon />} disabled={upload.isPending} sx={{ my: 4 }}>
            {file ? file.name : 'Choose the file'}
            <input type="file" accept=".zip" hidden onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </Button>
          <TextField select label="Lay it out for" value={vehicle} onChange={(event) => setVehicle(event.target.value)} disabled={upload.isPending} fullWidth>
            {VEHICLES.map((item) => (
              <MenuItem key={item.key} value={item.key}>
                {item.name}
              </MenuItem>
            ))}
          </TextField>
          {upload.isPending ? <LinearProgress sx={{ mt: 5 }} /> : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAdding(false)} disabled={upload.isPending}>
            Cancel
          </Button>
          <Button variant="contained" disabled={!file || upload.isPending} onClick={() => upload.mutate()}>
            {upload.isPending ? 'Measuring…' : 'Measure it'}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  )
}
