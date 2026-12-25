import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import MoreVertRoundedIcon from '@mui/icons-material/MoreVertRounded'
import VerifiedRoundedIcon from '@mui/icons-material/VerifiedRounded'
import BlockRoundedIcon from '@mui/icons-material/BlockRounded'
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded'
import CancelRoundedIcon from '@mui/icons-material/CancelRounded'
import { useSnackbar } from 'notistack'
import PageHeader from '../components/PageHeader'
import LoadingState from '../components/LoadingState'
import EmptyState from '../components/EmptyState'
import OperatorLot from '../components/OperatorLot'
import { STATUS_LABEL, statusKeyFor } from '../theme'
import { spacesApi, zonesApi } from '../api/parking'
import { apiErrorMessage, apiErrorStatus } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { useConfirm } from '../hooks/useConfirm'
import { parsePositiveInt } from '../utils/format'
import ErrorState from '../components/ErrorState'
import NotFoundPage from './NotFoundPage'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import { useAppSelector } from '../store/hooks'
import type { OperationalState, ParkingSpace, VerificationStatus } from '../types'

interface SpaceFormState {
  id?: number
  code: string
  label: string
  positionX: string
  positionY: string
  polygon: string
  operationalState: OperationalState
  verificationStatus: VerificationStatus
}

const STATE_CHOICES: Array<[OperationalState, string]> = [['IN_SERVICE', 'Open'], ['OUT_OF_SERVICE', 'Closed'], ['MAINTENANCE', 'Under repair']]
const CHECK_CHOICES: Array<[VerificationStatus, string]> = [['VERIFIED', 'Confirmed'], ['PROPOSED', 'To confirm'], ['REJECTED', 'Rejected']]

const EMPTY_SPACE: SpaceFormState = {
  code: '',
  label: '',
  positionX: '',
  positionY: '',
  polygon: '',
  operationalState: 'IN_SERVICE',
  verificationStatus: 'VERIFIED',
}

export default function ZoneDetailPage() {
  const { zoneId } = useParams()
  const parsedId = parsePositiveInt(zoneId)
  const id = parsedId ?? 0
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const user = useAppSelector((state) => state.auth.user)
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER'

  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState<SpaceFormState>(EMPTY_SPACE)
  const [byHand, setByHand] = useState(false)
  const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null)
  const [menuSpace, setMenuSpace] = useState<ParkingSpace | null>(null)
  const [confirm, confirmDialog] = useConfirm()
  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(null)

  const enabled = parsedId !== null
  const zoneQuery = useQuery({ queryKey: queryKeys.zones.detail(id), queryFn: () => zonesApi.get(id), enabled })
  const spacesQuery = useQuery({ queryKey: queryKeys.spaces.list(id), queryFn: () => spacesApi.list(id), enabled })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.spaces.list(id) })
    queryClient.invalidateQueries({ queryKey: queryKeys.zones.all })
    queryClient.invalidateQueries({ queryKey: queryKeys.places.all })
  }

  useOccupancyStream((event) => {
    if (event.zoneId !== id) return
    invalidate()
  })

  const saveMutation = useMutation({
    mutationFn: (payload: SpaceFormState) => {
      const body = {
        zoneId: id,
        code: payload.code || null,
        label: payload.label || null,
        positionX: payload.positionX ? Number(payload.positionX) : null,
        positionY: payload.positionY ? Number(payload.positionY) : null,
        polygon: payload.polygon || null,
        operationalState: payload.operationalState,
        verificationStatus: payload.verificationStatus,
      }
      return payload.id ? spacesApi.update(payload.id, body) : spacesApi.create(body)
    },
    onSuccess: () => {
      invalidate()
      enqueueSnackbar('Bay saved', { variant: 'success' })
      setDialogOpen(false)
      setForm(EMPTY_SPACE)
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  const verifyMutation = useMutation({
    mutationFn: ({ spaceId, status }: { spaceId: number; status: VerificationStatus }) =>
      spacesApi.verify(spaceId, status),
    onSuccess: () => {
      invalidate()
      enqueueSnackbar('Bay updated', { variant: 'success' })
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  /** Opens a whole measured plan at once, a few bays at a time so a small server keeps up. */
  const confirmAllMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      for (let at = 0; at < ids.length; at += 6) await Promise.all(ids.slice(at, at + 6).map((spaceId) => spacesApi.verify(spaceId, 'VERIFIED')))
      return ids.length
    },
    onSuccess: (count) => enqueueSnackbar(`${count} bays are open for booking`, { variant: 'success' }),
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
    onSettled: invalidate,
  })

  const operationalStateMutation = useMutation({
    mutationFn: ({ spaceId, state }: { spaceId: number; state: OperationalState }) =>
      spacesApi.changeOperationalState(spaceId, state),
    onSuccess: () => {
      invalidate()
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (spaceId: number) => spacesApi.remove(spaceId),
    onSuccess: () => {
      invalidate()
      enqueueSnackbar('Bay deleted', { variant: 'success' })
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  if (parsedId === null || apiErrorStatus(zoneQuery.error) === 404) {
    return <NotFoundPage />
  }

  if (zoneQuery.isLoading || spacesQuery.isLoading) {
    return <LoadingState minHeight={400} />
  }

  if (zoneQuery.isError || spacesQuery.isError) {
    return (
      <ErrorState
        subtitle={apiErrorMessage(zoneQuery.error ?? spacesQuery.error)}
        onRetry={() => {
          zoneQuery.refetch()
          spacesQuery.refetch()
        }}
      />
    )
  }

  const zone = zoneQuery.data
  const spaces = spacesQuery.data ?? []
  const proposed = spaces.filter((space) => space.verificationStatus === 'PROPOSED')

  const openEdit = (space: ParkingSpace) => {
    setForm({
      id: space.id,
      code: space.code ?? '',
      label: space.label ?? '',
      positionX: space.positionX != null ? String(space.positionX) : '',
      positionY: space.positionY != null ? String(space.positionY) : '',
      polygon: space.polygon ?? '',
      operationalState: space.operationalState,
      verificationStatus: space.verificationStatus,
    })
    setByHand(false)
    setDialogOpen(true)
    setMenuAnchor(null)
  }

  return (
    <div>
      <Button startIcon={<ArrowBackRoundedIcon />} onClick={() => navigate('/zones')} sx={{ mb: 2, ml: -1, color: 'text.secondary' }}>
        Zones
      </Button>

      <PageHeader
        title={[zone?.siteName, zone?.name].filter(Boolean).join(', ') || 'Zone'}
        subtitle={[zone?.floor === zone?.name ? null : zone?.floor, zone?.type === 'UNSTRUCTURED' ? 'mapped from a photo' : null].filter(Boolean).join(', ') || undefined}
        action={
          canManage ? (
            <Button
              variant="contained"
              startIcon={<AddRoundedIcon />}
              onClick={() => {
                setForm(EMPTY_SPACE)
                setByHand(false)
                setDialogOpen(true)
              }}
            >
              Add bay
            </Button>
          ) : undefined
        }
      />

      {canManage && proposed.length > 0 ? (
        <div className="place-bar">
          <span className="quiet">{proposed.length === 1 ? '1 new bay is' : `${proposed.length} new bays are`} waiting to be confirmed.</span>
          <Button variant="outlined" startIcon={<VerifiedRoundedIcon />} disabled={confirmAllMutation.isPending} onClick={() => confirmAllMutation.mutate(proposed.map((space) => space.id))}>
            {confirmAllMutation.isPending ? 'Confirming…' : proposed.length === 1 ? 'Confirm it' : `Confirm all ${proposed.length}`}
          </Button>
        </div>
      ) : null}

      {spaces.length > 0 ? (
        <OperatorLot
          zoneId={id}
          zoneName={zone?.name}
          spaces={spaces}
          selectedId={selectedSpaceId}
          onSelect={setSelectedSpaceId}
          height={{ xs: 460, md: 520 }}
          extra={
            canManage
              ? (space) => (
                  <IconButton
                    size="small"
                    aria-label={`More for bay ${space.code ?? space.id}`}
                    onClick={(event) => {
                      setMenuAnchor(event.currentTarget)
                      setMenuSpace(space)
                    }}
                  >
                    <MoreVertRoundedIcon fontSize="small" />
                  </IconButton>
                )
              : undefined
          }
        />
      ) : (
        <EmptyState title="No bays here yet" subtitle="Add them one by one, or bring them in from a photo with Camera check." />
      )}

      {spaces.length > 0 ? (
        <div className="bay-list" role="group" aria-label="All bays">
          {[...spaces]
            .sort((a, b) => (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true }))
            .map((space) => {
              const key = space.verificationStatus === 'PROPOSED' ? 'proposed' : statusKeyFor(space.status)
              return (
                <button key={space.id} type="button" aria-pressed={space.id === selectedSpaceId} title={STATUS_LABEL[key]} onClick={() => setSelectedSpaceId(space.id === selectedSpaceId ? null : space.id)}>
                  <span style={{ background: `var(--color-status-${key})` }} />
                  {space.code ?? `#${space.id}`}
                  <span className="sr-only">, {STATUS_LABEL[key]}</span>
                </button>
              )
            })}
        </div>
      ) : null}

      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
        <MenuItem onClick={() => menuSpace && openEdit(menuSpace)}>Edit bay</MenuItem>
        {menuSpace?.verificationStatus === 'PROPOSED' ? (
          <>
            <MenuItem
              onClick={() => {
                if (menuSpace) verifyMutation.mutate({ spaceId: menuSpace.id, status: 'VERIFIED' })
                setMenuAnchor(null)
              }}
            >
              <VerifiedRoundedIcon fontSize="small" sx={{ mr: 1 }} />
              Confirm bay
            </MenuItem>
            <MenuItem
              onClick={() => {
                if (menuSpace) verifyMutation.mutate({ spaceId: menuSpace.id, status: 'REJECTED' })
                setMenuAnchor(null)
              }}
            >
              <CancelRoundedIcon fontSize="small" sx={{ mr: 1 }} />
              Reject bay
            </MenuItem>
          </>
        ) : (
          <MenuItem
            onClick={() => {
              if (menuSpace)
                operationalStateMutation.mutate({
                  spaceId: menuSpace.id,
                  state: menuSpace.operationalState === 'IN_SERVICE' ? 'OUT_OF_SERVICE' : 'IN_SERVICE',
                })
              setMenuAnchor(null)
            }}
          >
            {menuSpace?.operationalState !== 'IN_SERVICE' ? (
              <>
                <CheckCircleRoundedIcon fontSize="small" sx={{ mr: 1 }} />
                Open bay
              </>
            ) : (
              <>
                <BlockRoundedIcon fontSize="small" sx={{ mr: 1 }} />
                Close bay
              </>
            )}
          </MenuItem>
        )}
        <MenuItem
          onClick={async () => {
            const target = menuSpace
            setMenuAnchor(null)
            if (
              target &&
              (await confirm({
                title: `Delete bay ${target.code ?? ''}?`,
                message:
                  'It is removed for good. A bay with past stays or bookings cannot be deleted; close it instead.',
                confirmLabel: 'Delete',
              }))
            ) {
              deleteMutation.mutate(target.id)
            }
          }}
          sx={{ color: 'error.main' }}
        >
          Delete
        </MenuItem>
      </Menu>

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{form.id ? 'Edit bay' : 'New bay'}</DialogTitle>
        <DialogContent>
          <Stack spacing={5} sx={{ mt: 2 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 5, sm: 3 }}>
              <TextField label="Bay number" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} helperText={form.id ? undefined : 'Leave it empty to number it for you'} fullWidth />
              <TextField label="Note" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} helperText="For example: near the lift" fullWidth />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 5, sm: 3 }}>
              <TextField select label="This bay is" value={form.operationalState} onChange={(event) => setForm({ ...form, operationalState: event.target.value as OperationalState })} fullWidth>
                {STATE_CHOICES.map(([value, name]) => (
                  <MenuItem key={value} value={value}>{name}</MenuItem>
                ))}
              </TextField>
              <TextField select label="Checked on site" value={form.verificationStatus} onChange={(event) => setForm({ ...form, verificationStatus: event.target.value as VerificationStatus })} fullWidth>
                {CHECK_CHOICES.map(([value, name]) => (
                  <MenuItem key={value} value={value}>{name}</MenuItem>
                ))}
              </TextField>
            </Stack>
            {byHand ? (
              <>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 5, sm: 3 }}>
                  <TextField label="Across" type="number" value={form.positionX} onChange={(event) => setForm({ ...form, positionX: event.target.value })} fullWidth />
                  <TextField label="Down" type="number" value={form.positionY} onChange={(event) => setForm({ ...form, positionY: event.target.value })} fullWidth />
                </Stack>
                <TextField label="Corners" value={form.polygon} onChange={(event) => setForm({ ...form, polygon: event.target.value })} helperText="For example: 40,80 125,80 125,180 40,180" fullWidth />
              </>
            ) : (
              <Button size="small" onClick={() => setByHand(true)} sx={{ alignSelf: 'flex-start', ml: -2 }}>
                Set its position by hand
              </Button>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDialogOpen(false)} color="inherit">
            Cancel
          </Button>
          <Button variant="contained" onClick={() => saveMutation.mutate(form)} disabled={saveMutation.isPending}>
            Save
          </Button>
        </DialogActions>
      </Dialog>
      {confirmDialog}
    </div>
  )
}
