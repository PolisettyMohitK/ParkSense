import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Alert, Button, MenuItem, TextField, useMediaQuery } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import FileDownloadRoundedIcon from '@mui/icons-material/FileDownloadRounded'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts'
import { format } from 'date-fns'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import StatStrip from '../components/StatStrip'
import LoadingState from '../components/LoadingState'
import BusyHours from '../components/BusyHours'
import ZoneCapacityList from '../components/ZoneCapacityList'
import { analyticsApi } from '../api/analytics'
import { zonesApi } from '../api/parking'
import { queryKeys } from '../api/queryKeys'
import { apiErrorMessage } from '../api/client'
import { downloadCsv } from '../utils/csv'
import { busiest, byDay, hourName } from '../utils/traffic'

const PERIODS = [
  { days: 1, label: '24 hours' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
]

/** How the car parks are used over time. Every number and chart follows the two choices at the top. */
export default function AnalyticsPage() {
  const theme = useTheme()
  const narrow = useMediaQuery(theme.breakpoints.down('sm'))
  const [zoneId, setZoneId] = useState<number | ''>('')
  const [days, setDays] = useState(7)

  // Stable for the life of the selection so the queries do not refetch every render.
  const params = useMemo(() => {
    const to = new Date()
    return { ...(zoneId === '' ? {} : { zoneId }), from: new Date(to.getTime() - days * 24 * 3_600_000).toISOString(), to: to.toISOString() }
  }, [zoneId, days])

  const zonesQuery = useQuery({ queryKey: queryKeys.zones.list(), queryFn: () => zonesApi.list() })
  const summaryQuery = useQuery({ queryKey: queryKeys.analytics.summary, queryFn: () => analyticsApi.summary() })
  const trafficQuery = useQuery({
    queryKey: queryKeys.analytics.utilization({ zoneId: params.zoneId, from: String(days) }),
    queryFn: () => analyticsApi.utilization(params),
    placeholderData: keepPreviousData,
  })
  const hoursQuery = useQuery({
    queryKey: queryKeys.analytics.heatmap({ zoneId: params.zoneId, from: String(days) }),
    queryFn: () => analyticsApi.heatmap(params),
    placeholderData: keepPreviousData,
  })

  const traffic = useMemo(() => trafficQuery.data ?? [], [trafficQuery.data])
  const cells = useMemo(() => hoursQuery.data ?? [], [hoursQuery.data])
  const daily = days >= 30
  const chart = useMemo(
    () =>
      daily
        ? byDay(traffic).map((row) => ({ label: format(row.at, 'd MMM'), full: format(row.at, 'EEEE, d MMMM'), arrivals: row.arrivals, departures: row.departures }))
        : traffic.map((point) => {
            const at = new Date(point.bucket)
            return { label: format(at, days === 1 ? 'HH:mm' : 'EEE HH:mm'), full: format(at, 'EEEE, HH:mm'), arrivals: point.occupiedEvents, departures: point.vacantEvents }
          }),
    [traffic, daily, days],
  )
  const zone = zonesQuery.data?.find((item) => item.id === zoneId)
  const scope = zone ? [zone] : (zonesQuery.data ?? [])
  const spaces = scope.reduce((sum, item) => sum + item.totalSpaces, 0)
  const occupied = scope.reduce((sum, item) => sum + item.occupiedSpaces, 0)
  const arrivals = traffic.reduce((sum, point) => sum + point.occupiedEvents, 0)
  const peak = busiest(cells)
  const failed = summaryQuery.error ?? trafficQuery.error ?? hoursQuery.error
  const loading = trafficQuery.isPlaceholderData || hoursQuery.isPlaceholderData
  const name = `${zone ? `${zone.siteName}, ${zone.name}` : 'All areas'}, last ${PERIODS.find((item) => item.days === days)?.label}`

  const grid = theme.stark.hairline
  const axis = { stroke: theme.palette.text.tertiary, fontSize: 12, tickLine: false, axisLine: false } as const
  const tooltip = <ChartTooltip content={<Readout />} cursor={daily ? { fill: theme.palette.action.hover } : { stroke: theme.stark.controlBorder, strokeWidth: 1 }} isAnimationActive={false} />

  return (
    <div>
      <PageHeader
        title="Analytics"
        action={
          <Button
            variant="outlined"
            startIcon={<FileDownloadRoundedIcon />}
            disabled={chart.length === 0}
            onClick={() =>
              downloadCsv(`parksense ${name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'), ['Hour (IST)', 'Cars in', 'Cars out'], traffic.map((point) => [format(new Date(point.bucket), 'yyyy-MM-dd HH:mm'), point.occupiedEvents, point.vacantEvents]))
            }
          >
            Download CSV
          </Button>
        }
      />

      <div className="filters">
        <div className="segments" role="group" aria-label="Period">
          {PERIODS.map((item) => (
            <button key={item.days} type="button" aria-pressed={days === item.days} onClick={() => setDays(item.days)}>
              {item.label}
            </button>
          ))}
        </div>
        <TextField select label="Area" value={zoneId} onChange={(event) => setZoneId(event.target.value === '' ? '' : Number(event.target.value))} sx={{ width: { xs: '100%', sm: 300 } }} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}>
          <MenuItem value="">All areas</MenuItem>
          {(zonesQuery.data ?? []).map((item) => (
            <MenuItem key={item.id} value={item.id}>
              {item.siteName}, {item.name}
            </MenuItem>
          ))}
        </TextField>
      </div>

      {failed ? (
        <Alert
          severity="error"
          sx={{ mb: 5 }}
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => {
                summaryQuery.refetch()
                trafficQuery.refetch()
                hoursQuery.refetch()
              }}
            >
              Try again
            </Button>
          }
        >
          {apiErrorMessage(failed)}
        </Alert>
      ) : null}

      <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity 160ms' }}>
        <StatStrip
          stats={[
            { label: 'Cars in', value: arrivals, hint: `last ${PERIODS.find((item) => item.days === days)?.label}` },
            { label: 'Busiest hour', value: peak ? `${peak.day} ${hourName(peak.hour)}` : '—', hint: peak ? 'plan staff around this' : 'not enough data yet' },
            { label: 'Turnover', value: spaces ? arrivals / spaces / days : 0, decimals: 1, hint: 'cars per bay, per day' },
            { label: 'In use now', value: spaces ? Math.round((occupied / spaces) * 100) : 0, suffix: '%', hint: `${occupied} of ${spaces} bays` },
          ]}
        />

        <Panel title={daily ? 'Cars in, per day' : 'Cars in, per hour'}>
          {trafficQuery.isLoading ? (
            <LoadingState minHeight={280} />
          ) : chart.length === 0 ? (
            <p className="quiet">No cars came or went in this period.</p>
          ) : (
            <div style={{ height: 280, marginLeft: -8 }}>
              <ResponsiveContainer width="100%" height="100%">
                {daily ? (
                  <BarChart data={chart} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke={grid} />
                    <XAxis dataKey="label" {...axis} minTickGap={narrow ? 40 : 56} />
                    <YAxis {...axis} width={44} allowDecimals={false} />
                    {tooltip}
                    <Bar dataKey="arrivals" fill={theme.stark.holo} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                  </BarChart>
                ) : (
                  <AreaChart data={chart} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke={grid} />
                    <XAxis dataKey="label" {...axis} minTickGap={narrow ? 40 : 64} />
                    <YAxis {...axis} width={44} allowDecimals={false} />
                    {tooltip}
                    <Area type="monotone" dataKey="arrivals" stroke={theme.stark.holo} strokeWidth={2} fill={theme.stark.holo} fillOpacity={0.1} activeDot={{ r: 5, stroke: theme.palette.background.paper, strokeWidth: 2 }} isAnimationActive={false} />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <div className="split split-wide">
          <Panel title="Busy hours" note="Cars in and out, by day and hour, Hyderabad time">
            <BusyHours cells={cells} />
          </Panel>
          <Panel title="How full right now">
            <ZoneCapacityList zones={scope} limit={6} />
          </Panel>
        </div>
      </div>
    </div>
  )
}

/** Tooltip: the number first, its name after it. */
function Readout({ active, payload }: { active?: boolean; payload?: Array<{ payload: { full: string; arrivals: number; departures: number } }> }) {
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  return (
    <div className="readout">
      <span>{row.full}</span>
      <div>
        <b>{row.arrivals.toLocaleString('en-IN')}</b> in
      </div>
      <div>
        <b>{row.departures.toLocaleString('en-IN')}</b> out
      </div>
    </div>
  )
}
