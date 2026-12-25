import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { MenuItem, TextField, useMediaQuery, useTheme } from '@mui/material'
import PageHeader from '../components/PageHeader'
import OperatorLot from '../components/OperatorLot'
import LoadingState from '../components/LoadingState'
import ErrorState from '../components/ErrorState'
import EmptyState from '../components/EmptyState'
import { spacesApi, zonesApi } from '../api/parking'
import { apiErrorMessage } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import { parsePositiveInt } from '../utils/format'
import type { ParkingZone } from '../types'

/** Every area on the left, the chosen one live in 3D on the right. */
export default function ParkingMapPage() {
  const theme = useTheme()
  const wide = useMediaQuery(theme.breakpoints.up('lg'))
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const zonesQuery = useQuery({ queryKey: queryKeys.zones.list(), queryFn: () => zonesApi.list() })
  const zones = useMemo(() => zonesQuery.data ?? [], [zonesQuery.data])
  const wanted = parsePositiveInt(params.get('area'))
  // Start with the area where most is going on.
  const fallback = useMemo(() => [...zones].sort((a, b) => b.totalSpaces - a.totalSpaces || a.id - b.id)[0], [zones])
  const zone = zones.find((item) => item.id === wanted) ?? fallback
  const venues = useMemo(() => {
    const map = new Map<string, ParkingZone[]>()
    for (const item of zones) map.set(item.siteName, [...(map.get(item.siteName) ?? []), item])
    return [...map]
  }, [zones])

  const spacesQuery = useQuery({ queryKey: queryKeys.spaces.list(zone?.id), queryFn: () => spacesApi.list(zone!.id), enabled: Boolean(zone) })

  useOccupancyStream((event) => {
    if (event.zoneId === zone?.id) queryClient.invalidateQueries({ queryKey: queryKeys.spaces.list(zone.id) })
  })
  useOccupancyStream(() => queryClient.invalidateQueries({ queryKey: queryKeys.zones.list() }), { debounceMs: 900 })

  const choose = (id: number) => {
    setSelectedId(null)
    setParams({ area: String(id) }, { replace: true })
  }

  if (zonesQuery.isLoading) return <LoadingState minHeight={400} />
  if (zonesQuery.isError || spacesQuery.isError) {
    return (
      <ErrorState
        subtitle={apiErrorMessage(zonesQuery.error ?? spacesQuery.error)}
        onRetry={() => {
          zonesQuery.refetch()
          spacesQuery.refetch()
        }}
      />
    )
  }
  if (!zone) return <EmptyState title="No areas yet" subtitle="Add a site and an area, and it will show up here." />

  return (
    <div>
      <PageHeader
        title="Live map"
        action={
          wide ? undefined : (
            <TextField select label="Area" value={zone.id} onChange={(event) => choose(Number(event.target.value))} sx={{ width: 'min(100%, 320px)', minWidth: 260 }}>
              {zones.map((item) => (
                <MenuItem key={item.id} value={item.id}>
                  {item.siteName}, {item.name}
                </MenuItem>
              ))}
            </TextField>
          )
        }
      />
      <div className="live">
        {wide ? (
          <nav className="live-list" aria-label="Areas">
            {venues.map(([venue, items]) => (
              <div key={venue}>
                <h2>{venue}</h2>
                {items.map((item) => (
                  <button key={item.id} type="button" aria-current={item.id === zone.id || undefined} onClick={() => choose(item.id)}>
                    <span>{item.name}</span>
                    <span data-full={item.availableSpaces === 0 || undefined}>{item.availableSpaces === 0 ? 'Full' : `${item.availableSpaces} free`}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
        ) : null}
        <OperatorLot
          zoneId={zone.id}
          zoneName={`${zone.siteName}, ${zone.name}`}
          spaces={spacesQuery.data ?? []}
          selectedId={selectedId}
          onSelect={setSelectedId}
          height={{ xs: 'calc(100dvh - 250px)', md: 'calc(100dvh - 190px)' }}
          loading={spacesQuery.isLoading}
        />
      </div>
    </div>
  )
}
