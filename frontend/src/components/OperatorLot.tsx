import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button, IconButton, Tooltip } from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import { useSnackbar } from 'notistack'
import HoloLot, { type HoloLotProps } from './HoloLot'
import { spacesApi } from '../api/parking'
import { occupancyApi } from '../api/occupancy'
import { apiErrorMessage } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { useConfirm } from '../hooks/useConfirm'
import { toHoloLotBays } from '../utils/holoLotAdapter'
import type { OperationalState, ParkingSpace } from '../types'

const EVERY_STATUS: HoloLotProps['selectableStatuses'] = ['AVAILABLE', 'OCCUPIED', 'RESERVED', 'OUT_OF_SERVICE']

/** The live lot with an operator's controls: pick a bay, then record a car, close the bay or open it again. */
export default function OperatorLot({
  zoneId, zoneName, spaces, selectedId, onSelect, height, loading, extra,
}: {
  zoneId: number
  zoneName?: string
  spaces: ParkingSpace[]
  selectedId: number | null
  onSelect: (id: number | null) => void
  height?: HoloLotProps['height']
  loading?: boolean
  /** More actions for the chosen bay, after the standard ones. */
  extra?: (space: ParkingSpace) => ReactNode
}) {
  const queryClient = useQueryClient()
  const { enqueueSnackbar } = useSnackbar()
  const [confirm, dialog] = useConfirm()
  const [busy, setBusy] = useState(false)

  const settle = {
    onSuccess: () => {
      for (const key of [queryKeys.spaces.all, queryKeys.zones.all, queryKeys.places.all, queryKeys.sessions.all, queryKeys.analytics.summary]) {
        void queryClient.invalidateQueries({ queryKey: key })
      }
    },
    onError: (error: unknown) => {
      enqueueSnackbar(apiErrorMessage(error), { variant: 'error' })
    },
    onSettled: () => setBusy(false),
  }
  const occupancy = useMutation({
    mutationFn: ({ id, state }: { id: number; state: 'OCCUPIED' | 'VACANT' }) => occupancyApi.record({ spaceId: id, state, source: 'MANUAL' }),
    ...settle,
  })
  const service = useMutation({
    mutationFn: ({ id, state }: { id: number; state: OperationalState }) => spacesApi.changeOperationalState(id, state),
    ...settle,
  })

  const record = async (space: ParkingSpace, state: 'OCCUPIED' | 'VACANT') => {
    if (state === 'VACANT' && !(await confirm({ title: `Has the car left bay ${space.code ?? ''}?`, message: 'This ends the stay and works out what it costs.', confirmLabel: 'Car left', destructive: false }))) return
    setBusy(true)
    occupancy.mutate({ id: space.id, state })
  }
  const setService = async (space: ParkingSpace, state: OperationalState) => {
    if (state !== 'IN_SERVICE' && !(await confirm({ title: `Close bay ${space.code ?? ''}?`, message: 'Nobody can book or be sent to it until you open it again.', confirmLabel: 'Close bay' }))) return
    setBusy(true)
    service.mutate({ id: space.id, state })
  }

  return (
    <>
      <HoloLot
        zoneId={zoneId}
        zoneName={zoneName}
        bays={toHoloLotBays(spaces)}
        selectedBayId={selectedId}
        onSelectBay={(bay) => onSelect(bay ? bay.id : null)}
        selectableStatuses={EVERY_STATUS}
        height={height}
        loading={loading}
        readout={(bay) => {
          const space = spaces.find((item) => item.id === bay.id)
          if (!space) return null
          const open = space.operationalState === 'IN_SERVICE'
          return (
            <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              {!open ? (
                <Button size="small" variant="contained" disabled={busy} onClick={() => void setService(space, 'IN_SERVICE')}>
                  Open bay
                </Button>
              ) : space.occupancyState === 'OCCUPIED' ? (
                <Button size="small" variant="contained" disabled={busy} onClick={() => void record(space, 'VACANT')}>
                  Car left
                </Button>
              ) : (
                <>
                  <Button size="small" variant="contained" disabled={busy} onClick={() => void record(space, 'OCCUPIED')}>
                    Car arrived
                  </Button>
                  <Button size="small" disabled={busy} onClick={() => void setService(space, 'OUT_OF_SERVICE')}>
                    Close bay
                  </Button>
                </>
              )}
              {extra?.(space)}
              <Tooltip title="Deselect">
                <IconButton size="small" aria-label="Deselect bay" onClick={() => onSelect(null)}>
                  <CloseRoundedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </span>
          )
        }}
      />
      {dialog}
    </>
  )
}
