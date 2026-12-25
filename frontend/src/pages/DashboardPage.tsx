import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, IconButton, useMediaQuery, useTheme } from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import StatStrip from '../components/StatStrip'
import LoadingState from '../components/LoadingState'
import ErrorState from '../components/ErrorState'
import CityMap, { type MapPoint } from '../components/CityMap'
import ZoneCapacityList from '../components/ZoneCapacityList'
import NoticeList from '../components/NoticeList'
import ActivityFeed from '../components/ActivityFeed'
import { zonesApi, sitesApi } from '../api/parking'
import { analyticsApi } from '../api/analytics'
import { apiErrorMessage } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { useNotices } from '../hooks/useNotices'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import type { ParkingZone } from '../types'

/** What an operator needs at a glance: how full the city is, where, what just moved, what needs a person. */
export default function DashboardPage() {
  const theme = useTheme()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const wide = useMediaQuery(theme.breakpoints.up('md'))
  const [siteId, setSiteId] = useState<number | null>(null)
  const [hoverId, setHoverId] = useState<number | null>(null)

  const zonesQuery = useQuery({ queryKey: queryKeys.zones.list(), queryFn: () => zonesApi.list() })
  const summaryQuery = useQuery({ queryKey: queryKeys.analytics.summary, queryFn: analyticsApi.summary })
  const sitesQuery = useQuery({ queryKey: queryKeys.sites.list(), queryFn: () => sitesApi.list() })
  const notices = useNotices()

  // Counts refresh at most every couple of seconds even during bursts of camera events.
  useOccupancyStream(
    () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.analytics.summary })
      queryClient.invalidateQueries({ queryKey: queryKeys.zones.list() })
    },
    { debounceMs: 1200 },
  )

  const zones = useMemo(() => zonesQuery.data ?? [], [zonesQuery.data])
  const summary = summaryQuery.data
  const venueOf = useMemo(() => Object.fromEntries(zones.map((zone) => [zone.id, zone.siteName])), [zones])
  const bySite = useMemo(() => {
    const map = new Map<number, ParkingZone[]>()
    for (const zone of zones) map.set(zone.siteId, [...(map.get(zone.siteId) ?? []), zone])
    return map
  }, [zones])
  const points = useMemo<MapPoint[]>(
    () =>
      (sitesQuery.data ?? []).flatMap((site) => {
        const own = bySite.get(site.id)
        if (!own || site.latitude == null || site.longitude == null) return []
        return [{
          id: site.id, name: site.name, latitude: site.latitude, longitude: site.longitude,
          free: own.reduce((sum, zone) => sum + zone.availableSpaces, 0), total: own.reduce((sum, zone) => sum + zone.totalSpaces, 0),
        }]
      }),
    [sitesQuery.data, bySite],
  )
  const busiest = useMemo(() => [...zones].sort((a, b) => b.occupiedSpaces - a.occupiedSpaces).slice(0, 5).map((zone) => zone.id), [zones])

  if (zonesQuery.isLoading || summaryQuery.isLoading) return <LoadingState minHeight={400} />
  if (zonesQuery.isError || summaryQuery.isError) {
    return (
      <ErrorState
        subtitle={apiErrorMessage(zonesQuery.error ?? summaryQuery.error)}
        onRetry={() => {
          zonesQuery.refetch()
          summaryQuery.refetch()
        }}
      />
    )
  }

  const { status } = theme.stark
  const site = points.find((point) => point.id === siteId)

  return (
    <div>
      <PageHeader title="Dashboard" />
      <StatStrip
        stats={[
          { label: 'Free now', value: summary?.available ?? 0, tone: status.free, hint: `of ${summary?.spaces ?? 0} bays` },
          { label: 'In use', value: Math.round((summary?.utilizationRate ?? 0) * 100), suffix: '%', tone: status.occupied, hint: `${summary?.occupied ?? 0} cars parked` },
          { label: 'Held for bookings', value: summary?.reserved ?? 0, tone: status.reserved, hint: `${summary?.activeReservations ?? 0} bookings open` },
          { label: 'Average stay', value: formatStay(summary?.averageSessionMinutes ?? 0), hint: 'from check-in to check-out' },
        ]}
      />

      <div className="split split-map">
        <div style={{ position: 'relative', minWidth: 0 }}>
          <CityMap points={points} selectedId={siteId} hoveredId={hoverId} onSelect={setSiteId} onHover={setHoverId} height={wide ? 520 : 380} pan={wide} label="Venues on the map of Hyderabad" />
          {site ? (
            <div className="venue-card">
              <header>
                <div style={{ minWidth: 0 }}>
                  <h3>{site.name}</h3>
                  <p>
                    {site.free} of {site.total} free
                  </p>
                </div>
                <IconButton size="small" aria-label="Close" onClick={() => setSiteId(null)}>
                  <CloseRoundedIcon fontSize="small" />
                </IconButton>
              </header>
              {(bySite.get(site.id) ?? []).map((zone) => (
                <Button key={zone.id} fullWidth onClick={() => navigate(`/zones/${zone.id}`)} sx={{ justifyContent: 'space-between', px: 3 }}>
                  <span>{zone.name}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13 }}>{zone.availableSpaces} free</span>
                </Button>
              ))}
            </div>
          ) : null}
        </div>
        <Panel title="Happening now">
          <ActivityFeed zoneIds={busiest} venues={venueOf} />
        </Panel>
      </div>

      <div className="split">
        <Panel title="Fullest areas">
          <ZoneCapacityList zones={zones} />
        </Panel>
        <Panel title="Needs a look">
          <NoticeList notices={notices} empty="Everything is running as it should." />
        </Panel>
      </div>
    </div>
  )
}

function formatStay(minutes: number) {
  const whole = Math.round(minutes)
  if (whole <= 0) return '—'
  return whole < 60 ? `${whole} min` : `${Math.floor(whole / 60)} h ${String(whole % 60).padStart(2, '0')}`
}
