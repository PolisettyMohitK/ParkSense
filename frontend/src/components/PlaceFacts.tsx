import { Button } from '@mui/material'
import DirectionsRoundedIcon from '@mui/icons-material/DirectionsRounded'

/** Name, price, and the few facts that decide whether to go. */
export default function PlaceFacts({
  name, category, rateLabel, isPaid, address, distanceKm, openingHours, amenities, mapsUrl,
}: {
  name: string
  category?: string
  rateLabel: string
  isPaid: boolean
  address?: string
  distanceKm?: number | null
  openingHours?: string | null
  amenities: string[]
  mapsUrl?: string | null
}) {
  return (
    <header className="place-facts">
      <h1>{name}</h1>
      <p>{[category, address].filter(Boolean).join(' · ')}</p>
      <dl>
        <div>
          <dt>Price</dt>
          <dd style={isPaid ? undefined : { color: 'var(--color-status-free)' }}>{rateLabel}</dd>
        </div>
        {openingHours ? (
          <div>
            <dt>Open</dt>
            <dd>{openingHours.replace(/^Open 24 hours$/, '24 hours')}</dd>
          </div>
        ) : null}
        {distanceKm != null ? (
          <div>
            <dt>Distance</dt>
            <dd>{distanceKm.toFixed(1)} km</dd>
          </div>
        ) : null}
        {amenities.length > 0 ? (
          <div>
            <dt>Has</dt>
            <dd>{amenities.join(', ')}</dd>
          </div>
        ) : null}
      </dl>
      {mapsUrl ? (
        <Button variant="outlined" startIcon={<DirectionsRoundedIcon />} href={mapsUrl} target="_blank" rel="noreferrer">
          Directions
        </Button>
      ) : null}
    </header>
  )
}
