import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useSnackbar } from 'notistack'
import { Button } from '@mui/material'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import { PlaceDetailSkeleton } from '../components/Skeletons'
import PlacePhotoSlideshow from '../components/PlacePhotoSlideshow'
import HoloLot from '../components/HoloLot'
import PlaceFacts from '../components/PlaceFacts'
import { AMENITY_LABEL, CATEGORY_LABEL, placesApi } from '../api/places'
import { queryKeys } from '../api/queryKeys'
import { useOccupancyStream } from '../hooks/useOccupancyStream'
import BookingDialog, { type BookingTarget } from '../components/BookingDialog'
import NotFoundPage from './NotFoundPage'
import { apiErrorMessage, apiErrorStatus } from '../api/client'
import { useUserLocation } from '../hooks/useUserLocation'
import { formatMoney, parsePositiveInt } from '../utils/format'
import { toHoloLotBays } from '../utils/holoLotAdapter'
import { mySessionsApi } from '../api/sessions'
import { reservationsApi } from '../api/reservations'
import { useAppSelector } from '../store/hooks'
import type { OccupancyChangedEvent, PublicSpace } from '../types'

export default function PlaceDetailPage() {
  const params = useParams()
  const siteId = parsePositiveInt(params.siteId)
  const navigate = useNavigate()
  const location = useUserLocation()
  const [activeZoneId, setActiveZoneId] = useState<number | null>(null)
  const [selectedSpace, setSelectedSpace] = useState<PublicSpace | null>(null)
  const { enqueueSnackbar } = useSnackbar()
  const [booking, setBooking] = useState<BookingTarget | null>(null)
  const userId = useAppSelector((state) => state.auth.user?.id)
  const coords = { lat: location.latitude, lng: location.longitude }

  const placeQuery = useQuery({
    queryKey: queryKeys.places.detail(siteId ?? 0, coords),
    queryFn: () => placesApi.get(siteId!, coords),
    enabled: siteId !== null,
    placeholderData: (previous) => previous,
  })

  const { zones = [] } = placeQuery.data ?? {}
  const currentZone = zones.find((z) => z.id === activeZoneId) ?? zones[0] ?? null

  const spacesQuery = useQuery({
    queryKey: queryKeys.places.spaces(siteId ?? 0, currentZone?.id ?? 0),
    queryFn: () => placesApi.spaces(siteId!, currentZone!.id),
    enabled: siteId !== null && currentZone != null,
  })

  // The visitor's own bay, parked in or booked, gets a marker of its own.
  const stayQuery = useQuery({ queryKey: queryKeys.mySessions.active, queryFn: mySessionsApi.active })
  const bookingsQuery = useQuery({ queryKey: queryKeys.reservations.list(), queryFn: () => reservationsApi.list() })
  const activeBayId =
    (stayQuery.data?.zoneId === currentZone?.id ? stayQuery.data?.spaceId : null) ??
    bookingsQuery.data?.find((item) => item.userId === userId && item.status === 'CONFIRMED' && item.zoneId === currentZone?.id)?.assignedSpaceId ??
    null

  // Only react to changes in this venue's areas.
  const zoneIds = new Set(zones.map((zone) => zone.id))
  useOccupancyStream(
    (event: OccupancyChangedEvent) => {
      if (!zoneIds.has(event.zoneId)) return
      placeQuery.refetch()
      if (currentZone != null && event.zoneId === currentZone.id) {
        spacesQuery.refetch()
      }
    },
    { debounceMs: 400 },
  )

  // A bay that gets taken while it is picked is let go. The booking window says so itself.
  const pickedNow = spacesQuery.data?.find((space) => space.id === selectedSpace?.id)
  const lost = booking === null && pickedNow !== undefined && pickedNow.status !== 'AVAILABLE' ? pickedNow.code : null
  useEffect(() => {
    if (!lost) return
    setSelectedSpace(null)
    enqueueSnackbar(`Bay ${lost} was just taken`, { variant: 'info' })
  }, [lost, enqueueSnackbar])

  if (siteId === null || apiErrorStatus(placeQuery.error) === 404) {
    return <NotFoundPage />
  }

  if (placeQuery.isLoading) {
    return <PlaceDetailSkeleton />
  }

  if (placeQuery.isError) {
    return (
      <ErrorState
        title="Failed to load place"
        subtitle={apiErrorMessage(placeQuery.error)}
        onRetry={() => placeQuery.refetch()}
      />
    )
  }

  if (!placeQuery.data) {
    return (
      <EmptyState
        title="Place not found"
        subtitle="The requested parking place could not be found."
        action={{ label: 'Back to explore', onClick: () => navigate('/explore') }}
      />
    )
  }

  const { summary } = placeQuery.data
  const isPaid = summary.hourlyRate != null && Number(summary.hourlyRate) > 0
  const mapsUrl =
    summary.latitude != null && summary.longitude != null
      ? `https://www.google.com/maps?q=${summary.latitude},${summary.longitude}`
      : null
  const spaces = spacesQuery.data ?? []
  const bays = toHoloLotBays(spaces)

  const reserve = (spaceId?: number) => setBooking({ siteId: siteId!, zoneId: currentZone?.id ?? null, spaceId: spaceId ?? null })

  return (
    <div>
      <Button startIcon={<ArrowBackRoundedIcon />} onClick={() => navigate('/explore')} sx={{ mb: 3, ml: -3, color: 'text.secondary' }}>
        All places
      </Button>

      <div className="place-head">
        <PlaceFacts
          name={summary.name}
          category={summary.category ? CATEGORY_LABEL[summary.category] : undefined}
          rateLabel={isPaid ? `${formatMoney(Number(summary.hourlyRate))} an hour` : 'Free for visitors'}
          isPaid={isPaid}
          address={[summary.address, summary.city].filter(Boolean).join(', ')}
          distanceKm={summary.distanceKm}
          openingHours={summary.openingHours}
          amenities={summary.amenities.map((amenity) => AMENITY_LABEL[amenity] ?? amenity)}
          mapsUrl={mapsUrl}
        />
        <div className="place-photo">
          <PlacePhotoSlideshow photos={summary.photoUrls} alt={`Photos of ${summary.name}`} coverImageUrl={summary.coverImageUrl} height="100%" autoPlayIntervalMs={5000} />
        </div>
      </div>

      {zones.length === 0 ? (
        <EmptyState title="No parking here yet" subtitle="This place has not added its parking areas." />
      ) : (
        <>
          <div className="place-bar">
            {zones.length > 1 ? (
              <div className="segments" role="group" aria-label="Level">
                {zones.map((zone) => (
                  <button
                    key={zone.id}
                    type="button"
                    aria-pressed={zone.id === currentZone?.id}
                    onClick={() => {
                      setActiveZoneId(zone.id)
                      setSelectedSpace(null)
                    }}
                  >
                    {zone.name} <span style={{ opacity: 0.65, marginLeft: 4 }}>{zone.availableSpaces === 0 ? 'full' : `${zone.availableSpaces} free`}</span>
                  </button>
                ))}
              </div>
            ) : (
              <h2>Pick a green bay</h2>
            )}
            <Button variant="contained" size="large" disabled={bays.length === 0} onClick={() => reserve(selectedSpace?.id)}>
              {selectedSpace ? `Book bay ${selectedSpace.code}` : 'Book any free bay'}
            </Button>
          </div>

          <HoloLot
            zoneId={currentZone?.id ?? 0}
            zoneName={currentZone?.name}
            bays={bays}
            activeBayId={activeBayId}
            selectedBayId={selectedSpace?.id ?? null}
            onSelectBay={(bay) => setSelectedSpace(bay ? (spaces.find((space) => space.id === bay.id) ?? null) : null)}
            height={{ xs: 480, sm: 460, md: 'max(460px, 60vh)' }}
            loading={spacesQuery.isLoading}
            readout={(bay) => (
              <Button variant="contained" onClick={() => reserve(bay.id)}>
                Book this bay
              </Button>
            )}
          />

          <ol className="steps">
            <li>
              <b>Pick a bay</b> on the map, or let us choose a free one for your time.
            </li>
            <li>
              <b>See the price first.</b> {isPaid ? `${formatMoney(Number(summary.hourlyRate))} for every hour you start.` : 'Parking here is free for visitors.'}
            </li>
            <li>
              <b>Show your pass at the gate,</b> up to 15 minutes early. Check out when you leave.
            </li>
          </ol>
        </>
      )}

      <BookingDialog
        open={booking !== null}
        initial={booking ?? undefined}
        onClose={() => setBooking(null)}
        onBooked={() => {
          setSelectedSpace(null)
          navigate('/reservations')
        }}
      />
    </div>
  )
}
