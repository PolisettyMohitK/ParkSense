import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import { useSnackbar } from 'notistack'
import RowActions from '../components/RowActions'
import PageHeader from '../components/PageHeader'
import LoadingState from '../components/LoadingState'
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import { useConfirm } from '../hooks/useConfirm'
import { isEmail } from '../utils/validation'
import { organizationsApi } from '../api/parking'
import { apiErrorMessage } from '../api/client'
import type { Organization } from '../types'

interface OrgForm {
  id?: number
  name: string
  code: string
  contactEmail: string
  contactPhone: string
  address: string
  active: boolean
}

const EMPTY: OrgForm = { name: '', code: '', contactEmail: '', contactPhone: '', address: '', active: true }

export default function OrganizationsPage() {
  const queryClient = useQueryClient()
  const [confirm, confirmDialog] = useConfirm()
  const { enqueueSnackbar } = useSnackbar()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<OrgForm>(EMPTY)

  const orgsQuery = useQuery({ queryKey: ['organizations'], queryFn: () => organizationsApi.list() })

  const saveMutation = useMutation({
    mutationFn: (payload: OrgForm) => {
      const body = {
        name: payload.name,
        code: payload.code,
        contactEmail: payload.contactEmail || null,
        contactPhone: payload.contactPhone || null,
        address: payload.address || null,
        active: payload.active,
      }
      return payload.id ? organizationsApi.update(payload.id, body) : organizationsApi.create(body)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organizations'] })
      enqueueSnackbar('Organization saved', { variant: 'success' })
      setOpen(false)
      setForm(EMPTY)
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => organizationsApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organizations'] })
      enqueueSnackbar('Organization deleted', { variant: 'success' })
    },
    onError: (error) => enqueueSnackbar(apiErrorMessage(error), { variant: 'error' }),
  })

  const edit = (org: Organization) => {
    setForm({
      id: org.id,
      name: org.name,
      code: org.code,
      contactEmail: org.contactEmail ?? '',
      contactPhone: org.contactPhone ?? '',
      address: org.address ?? '',
      active: org.active,
    })
    setOpen(true)
  }

  const orgs = orgsQuery.data ?? []

  return (
    <div>
      <PageHeader
        title="Organizations"
        action={
          <Button
            variant="contained"
            startIcon={<AddRoundedIcon />}
            onClick={() => {
              setForm(EMPTY)
              setOpen(true)
            }}
          >
            New organization
          </Button>
        }
      />

      {orgsQuery.isLoading ? (
        <LoadingState />
      ) : orgsQuery.isError ? (
        <ErrorState subtitle={apiErrorMessage(orgsQuery.error)} onRetry={() => orgsQuery.refetch()} />
      ) : orgs.length === 0 ? (
        <EmptyState title="No organizations" />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Code</TableCell>
                <TableCell>Contact</TableCell>
                <TableCell>Address</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {orgs.map((org) => (
                <TableRow key={org.id} hover>
                  <TableCell sx={{ fontWeight: 600 }}>{org.name}</TableCell>
                  <TableCell>{org.code}</TableCell>
                  <TableCell>{org.contactEmail ?? '—'}</TableCell>
                  <TableCell>{org.address ?? '—'}</TableCell>
                  <TableCell>
                    {org.active ? 'Active' : <Chip size="small" label="Inactive" variant="outlined" />}
                  </TableCell>
                  <TableCell align="right">
                    <RowActions
                      name={org.name}
                      onEdit={() => edit(org)}
                      onDelete={async () => {
                      if (await confirm({ title: 'Delete organization?', message: `${org.name} will be removed. Organizations that still have sites or users cannot be deleted - deactivate them instead.`, confirmLabel: 'Delete' })) {
                        deleteMutation.mutate(org.id)
                      }
                      }}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{form.id ? 'Edit organization' : 'New organization'}</DialogTitle>
        <DialogContent>
          <Stack spacing={5} sx={{ mt: 2 }}>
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
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 5, sm: 3 }}>
              <TextField
                label="Contact email"
                value={form.contactEmail}
                onChange={(event) => setForm({ ...form, contactEmail: event.target.value })}
                fullWidth
              />
              <TextField
                label="Contact phone"
                value={form.contactPhone}
                onChange={(event) => setForm({ ...form, contactPhone: event.target.value })}
                fullWidth
              />
            </Stack>
            <TextField
              label="Address"
              value={form.address}
              onChange={(event) => setForm({ ...form, address: event.target.value })}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setOpen(false)} color="inherit">
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => saveMutation.mutate(form)}
            disabled={
              !form.name || !form.code || (form.contactEmail !== '' && !isEmail(form.contactEmail)) || saveMutation.isPending
            }
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>
      {confirmDialog}
    </div>
  )
}
