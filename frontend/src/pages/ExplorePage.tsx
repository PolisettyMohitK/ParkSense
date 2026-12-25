import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import MapRoundedIcon from '@mui/icons-material/MapRounded'
import ViewAgendaRoundedIcon from '@mui/icons-material/ViewAgendaRounded'
import { Button, IconButton, useMediaQuery, useTheme } from '@mui/material'
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import PlaceCard from '../components/PlaceCard'
import CategoryRow from '../components/CategoryRow'
import CityMap, { type MapPoint } from '../components/CityMap'
import { placesApi, CATEGORY_LABEL } from '../api/places'
import { queryKeys } from '../api/queryKeys'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useUserLocation } from '../hooks/useUserLocation'
import ActiveStay from '../components/ActiveStay'
import { apiErrorMessage, assetUrl } from '../api/client'
import { formatMoney } from '../utils/format'
import { PlaceGridSkeleton } from '../components/Skeletons'
import { NumericReadout } from '../components/Stark'
import type { PlaceCategory, PlaceSummary } from '../types'

const CATEGORIES: Array<{ value: PlaceCategory | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'CAFE', label: 'Cafés' },
  { value: 'RESTAURANT', label: 'Restaurants' },
  { value: 'MALL', label: 'Malls' },
  { value: 'OFFICE', label: 'Offices' },
  { value: 'HOTEL', label: 'Hotels' },
  { value: 'HOSPITAL', label: 'Hospitals' },
]

const SORT_OPTIONS = [
  { value: 'DISTANCE', label: 'Nearest' },
  { value: 'AVAILABILITY', label: 'Most free' },
  { value: 'RATE', label: 'Cheapest' },
] as const

type Sort = (typeof SORT_OPTIONS)[number]['value']

function summaryLine(place: PlaceSummary) {
  const isPaid = place.hourlyRate != null && Number(place.hourlyRate) > 0
  return [
    place.category ? CATEGORY_LABEL[place.category] : 'Parking',
    place.distanceKm != null ? `${place.distanceKm.toFixed(1)} km` : null,
    isPaid ? `${formatMoney(Number(place.hourlyRate))}/hr` : 'Free parking',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Find parking: the list and the city map are one view, side by side on a computer and one at a time on a phone. */
export default function ExplorePage() {
  const navigate = useNavigate()
  const theme = useTheme()
  const wide = useMediaQuery(theme.breakpoints.up('lg'))
  const queryClient = useQueryClient()
  const coords = useUserLocation()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<PlaceCategory | 'ALL'>('ALL')
  const [sort, setSort] = useState<Sort>('DISTANCE')
  const [hoveredSiteId, setHoveredSiteId] = useState<number | null>(null)
  const [selectedSiteId, setSelectedSiteId] = useState<number | null>(null)
  const [showMap, setShowMap] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  // Wait for a pause in typing before querying the server.
  const deferredQuery = useDebouncedValue(query, 300)

  const filters = {
    lat: coords.latitude,
    lng: coords.longitude,
    q: deferredQuery.trim() || undefined,
    category: category === 'ALL' ? undefined : category,
  }
  const placesQuery = useQuery({
    queryKey: queryKeys.places.list(filters),
    queryFn: () => placesApi.search(filters),
    placeholderData: (previous) => previous,
  })

  useOccupancyStream(
    () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.places.all })
    },
    { debounceMs: 400 },
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || (event.target as HTMLElement).closest('input, textarea, [contenteditable]')) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const places = useMemo(() => {
    const data = [...(placesQuery.data ?? [])]
    if (sort === 'AVAILABILITY') data.sort((a, b) => b.availableSpaces - a.availableSpaces)
    else if (sort === 'RATE') data.sort((a, b) => (a.hourlyRate ?? 0) - (b.hourlyRate ?? 0))
    return data
  }, [placesQuery.data, sort])

  const points = useMemo<MapPoint[]>(
    () =>
      places.flatMap((place) =>
        place.latitude == null || place.longitude == null
          ? []
          : [{ id: place.siteId, name: place.name, latitude: place.latitude, longitude: place.longitude, free: place.availableSpaces, total: place.totalSpaces }],
      ),
    [places],
  )
  const selected = places.find((place) => place.siteId === selectedSiteId) ?? null
  const freeNow = places.reduce((total, place) => total + place.availableSpaces, 0)
  const mapOnly = showMap && !wide

  const map = (
    <div className="explore-map">
      <CityMap
        points={points}
        selectedId={selectedSiteId}
        hoveredId={hoveredSiteId}
        me={coords}
        height="100%"
        onSelect={setSelectedSiteId}
        onHover={setHoveredSiteId}
        label="Map of places with free bays"
      />
      {selected ? (
        <div className="explore-peek">
          <img src={assetUrl(selected.photoUrls?.[0] ?? selected.coverImageUrl) ?? undefined} alt="" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="explore-peek-name">{selected.name}</div>
            <div className="explore-peek-meta">
              {selected.availableSpaces} of {selected.totalSpaces} free · {summaryLine(selected).split(' · ').slice(1).join(' · ')}
            </div>
          </div>
          <Button variant="contained" onClick={() => navigate(`/places/${selected.siteId}`)}>
            Open
          </Button>
        </div>
      ) : null}
    </div>
  )

  return (
    <div>
      <ActiveStay />

      <header style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px 16px', flexWrap: 'wrap', marginBottom: 20 }}>
          <h1 style={{ fontSize: 'clamp(26px, 3vw, 36px)', lineHeight: 1.1, letterSpacing: '-0.025em', fontWeight: 600, margin: 0 }}>
            {coords.precise ? 'Parking near you' : 'Parking in Hyderabad'}
          </h1>
          <NumericReadout value={freeNow} suffix=" bays free" size={16} weight={500} color={theme.stark.status.free} />
        </div>

        <label className="explore-search">
          <SearchRoundedIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
          <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search cafés, malls, areas" aria-label="Search places" />
          {query ? (
            <IconButton size="small" aria-label="Clear search" onClick={() => setQuery('')}>
              <CloseRoundedIcon fontSize="small" />
            </IconButton>
          ) : null}
        </label>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <CategoryRow options={CATEGORIES} value={category} onChange={setCategory} />
          {mapOnly ? null : (
            <label className="explore-sort">
              Sort by
              <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <span aria-live="polite" className="sr-only">
          {placesQuery.isFetching ? '' : `${places.length} places, ${freeNow} bays free`}
        </span>
      </header>

      {placesQuery.isLoading ? (
        <PlaceGridSkeleton count={6} />
      ) : placesQuery.isError ? (
        <ErrorState title="Could not load places" subtitle={apiErrorMessage(placesQuery.error)} onRetry={() => placesQuery.refetch()} />
      ) : (
        <div className="explore">
          {mapOnly ? null : places.length === 0 ? (
            <EmptyState
              title="Nothing here yet"
              subtitle={query ? `No place matches “${query}”.` : 'No places in this category yet.'}
              action={{
                label: 'Show all places',
                onClick: () => {
                  setQuery('')
                  setCategory('ALL')
                },
              }}
            />
          ) : (
            <div className="explore-list" style={{ opacity: deferredQuery !== query ? 0.6 : 1 }}>
              {places.map((place, index) => (
                <PlaceCard
                  key={place.siteId}
                  place={place}
                  index={index}
                  hovered={hoveredSiteId === place.siteId}
                  onHover={setHoveredSiteId}
                  onOpen={() => navigate(`/places/${place.siteId}`)}
                  summary={summaryLine(place)}
                />
              ))}
            </div>
          )}
          {wide || mapOnly ? map : null}
        </div>
      )}

      {!wide && placesQuery.data ? (
        <button type="button" className="explore-toggle" onClick={() => setShowMap((value) => !value)}>
          {showMap ? <ViewAgendaRoundedIcon fontSize="small" /> : <MapRoundedIcon fontSize="small" />}
          {showMap ? 'List' : 'Map'}
        </button>
      ) : null}
    </div>
  )
}
