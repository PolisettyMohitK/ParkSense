import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import { useSnackbar } from 'notistack'
import PageHeader from '../components/PageHeader'
import RowActions from '../components/RowActions'
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import ConfirmDialog from '../components/ConfirmDialog'
import { sitesApi, zonesApi } from '../api/parking'
import { apiErrorMessage } from '../api/client'
import { useAppSelector } from '../store/hooks'
import type { ParkingZone, ZoneType } from '../types'

interface ZoneFormState {
  id?: number
  siteId: number | ''
  name: string
  code: string
  type: ZoneType
  floor: string
  capacity: string
  mapImageUrl: string
  description: string
  active: boolean
}

const EMPTY_FORM: ZoneFormState = {
  siteId: '',
  name: '',
  code: '',
  type: 'STRUCTURED',
  floor: '',
  capacity: '',
  mapImageUrl: '',
  description: '',
  active: true,
}

export default function ZonesPage() {
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const user = useAppSelector((state) => state.auth.user)
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER'
  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState<ZoneFormState>(EMPTY_FORM)
  const [deleteTarget, setDeleteTarget] = useState<ParkingZone | null>(null)

  const zonesQuery = useQuery({ queryKey: ['zones'], queryFn: () => zonesApi.list() })
  const sitesQuery = useQuery({ queryKey: ['sites'], queryFn: () => sitesApi.list() })

  const saveMutation = useMutation({
    mutationFn: async (payload: ZoneFormState) => {
      const body = {
        siteId: Number(payload.siteId),
        name: payload.name,
        code: payload.code,
        type: payload.type,
        floor: payload.floor || null,
        capacity: payload.capacity ? Number(payload.capacity) : null,
        mapImageUrl: payload.mapImageUrl || null,
        description: payload.description || null,
        active: payload.active,
      }
      return payload.id ? zonesApi.update(payload.id, body) : zonesApi.create(body)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zones'] })
      enqueueSnackbar('Zone saved', { variant: 'success' })
      setDialogOpen(false)
      setForm(EMPTY_FORM)
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => zonesApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zones'] })
      enqueueSnackbar('Zone deleted', { variant: 'success' })
      setDeleteTarget(null)
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  const openCreate = () => {
    setForm({ ...EMPTY_FORM, siteId: sitesQuery.data?.[0]?.id ?? '' })
    setDialogOpen(true)
  }

  const openEdit = (zone: ParkingZone) => {
    setForm({
      id: zone.id,
      siteId: zone.siteId,
      name: zone.name,
      code: zone.code,
      type: zone.type,
      floor: zone.floor ?? '',
      capacity: zone.capacity ? String(zone.capacity) : '',
      mapImageUrl: zone.mapImageUrl ?? '',
      description: zone.description ?? '',
      active: zone.active,
    })
    setDialogOpen(true)
  }

  const zones = zonesQuery.data ?? []
  const venues = [...new Map(zones.map((zone) => [zone.siteName, zones.filter((item) => item.siteName === zone.siteName)]))]

  return (
    <div>
      <PageHeader
        title="Zones"
        action={
          canManage ? (
            <Button
              variant="contained"
              startIcon={<AddRoundedIcon />}
              onClick={openCreate}
              disabled={!sitesQuery.data?.length}
            >
              New zone
            </Button>
          ) : undefined
        }
      />

      {zonesQuery.isLoading ? (
        <LoadingState />
      ) : zonesQuery.isError ? (
        <ErrorState subtitle={apiErrorMessage(zonesQuery.error)} onRetry={() => zonesQuery.refetch()} />
      ) : zones.length === 0 ? (
        <EmptyState
          title="No parking zones yet"
          subtitle="Create your first structured or unstructured zone to start tracking occupancy."
          action={
            canManage && sitesQuery.data?.length ? { label: 'Create zone', onClick: openCreate } : undefined
          }
        />
      ) : (
        <div className="zones">
          {venues.map(([venue, items]) => (
            <section key={venue} className="panel">
              <header className="panel-head">
                <h2>{venue}</h2>
                <p>{items.reduce((sum, zone) => sum + zone.availableSpaces, 0)} free</p>
              </header>
              <ul className="rows">
                {items.map((zone) => {
                  const share = zone.totalSpaces === 0 ? 0 : zone.occupiedSpaces / zone.totalSpaces
                  const tone = share >= 0.95 ? 'occupied' : share >= 0.8 ? 'reserved' : 'free'
                  return (
                    <li key={zone.id}>
                      <Link to={`/zones/${zone.id}`} className="zone-link">
                        <span>
                          {zone.name}
                          <small>
                            {zone.availableSpaces} of {zone.totalSpaces} free{zone.type === 'UNSTRUCTURED' ? ', mapped from a photo' : ''}
                          </small>
                        </span>
                        <span className="capacity-track" style={{ background: `var(--color-status-${tone}-dim)` }} aria-hidden>
                          <span style={{ width: `${share * 100}%`, background: `var(--color-status-${tone})` }} />
                        </span>
                      </Link>
                      {canManage ? <RowActions name={`${venue}, ${zone.name}`} onEdit={() => openEdit(zone)} onDelete={() => setDeleteTarget(zone)} /> : null}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{form.id ? 'Edit zone' : 'New parking zone'}</DialogTitle>
        <DialogContent>
          <Stack spacing={5} sx={{ mt: 2 }}>
            <TextField
              select
              label="Site"
              value={form.siteId}
              onChange={(event) => setForm({ ...form, siteId: Number(event.target.value) })}
              fullWidth
              required
            >
              {(sitesQuery.data ?? []).map((site) => (
                <MenuItem key={site.id} value={site.id}>
                  {site.name} ({site.code})
                </MenuItem>
              ))}
            </TextField>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 5, sm: 3 }}>
              <TextField
                label="Name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                fullWidth
                required
              />
              <TextField
                label="Code"
                value={form.code}
                onChange={(event) => setForm({ ...form, code: event.target.value })}
                fullWidth
                required
              />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 5, sm: 3 }}>
              <TextField
                select
                label="Type"
                value={form.type}
                onChange={(event) => setForm({ ...form, type: event.target.value as ZoneType })}
                fullWidth
              >
                <MenuItem value="STRUCTURED">Structured</MenuItem>
                <MenuItem value="UNSTRUCTURED">Unstructured (image-mapped)</MenuItem>
              </TextField>
              <TextField
                label="Capacity"
                type="number"
                value={form.capacity}
                onChange={(event) => setForm({ ...form, capacity: event.target.value })}
                fullWidth
              />
            </Stack>
            <TextField
              label="Floor / level"
              value={form.floor}
              onChange={(event) => setForm({ ...form, floor: event.target.value })}
              fullWidth
            />
            <TextField
              label="Map image URL"
              value={form.mapImageUrl}
              onChange={(event) => setForm({ ...form, mapImageUrl: event.target.value })}
              fullWidth
              helperText="Used for image-assisted mapping of unstructured areas"
            />
            <TextField
              label="Description"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              fullWidth
              multiline
              minRows={2}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDialogOpen(false)} color="inherit">
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => saveMutation.mutate(form)}
            disabled={!form.name || !form.code || !form.siteId || saveMutation.isPending}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete zone"
        message={`Delete ${deleteTarget?.name}? Spaces and history in this zone will be affected.`}
        confirmLabel="Delete"
        loading={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}
