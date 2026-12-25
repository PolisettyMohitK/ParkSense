import type { CSSProperties } from 'react'
import { useTheme } from '@mui/material'
import type { Theme } from '@mui/material/styles'
import { motion as framer } from 'framer-motion'
import PlacePhotoSlideshow from './PlacePhotoSlideshow'
import { radius } from '../theme'
import type { PlaceSummary } from '../types'

/** Photo, how many bays are free, name, one line of facts. The rest is on the place's own page. */
export default function PlaceCard({
  place, index, hovered, onHover, onOpen, summary,
}: {
  place: PlaceSummary
  index: number
  hovered: boolean
  onHover: (siteId: number | null) => void
  onOpen: () => void
  summary: string
}) {
  const theme = useTheme()
  const full = place.availableSpaces === 0
  const share = place.totalSpaces > 0 ? place.availableSpaces / place.totalSpaces : 0
  const tone = theme.stark.status[full ? 'occupied' : share < 0.2 ? 'reserved' : 'free']

  return (
    <framer.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, delay: Math.min(index * 0.03, 0.2), ease: [0.2, 0.8, 0.2, 1] }}
      onMouseEnter={() => onHover(place.siteId)}
      onMouseLeave={() => onHover(null)}
      style={{ height: '100%' }}
    >
      <a
        href={`/places/${place.siteId}`}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          onOpen()
        }}
        onFocus={() => onHover(place.siteId)}
        onBlur={() => onHover(null)}
        aria-label={`${place.name}, ${full ? 'full right now' : `${place.availableSpaces} of ${place.totalSpaces} bays free`}, ${summary}`}
        style={card(theme, hovered)}
      >
        <span style={{ position: 'relative', display: 'block', aspectRatio: '16 / 10', overflow: 'hidden' }}>
          <PlacePhotoSlideshow photos={place.photoUrls} coverImageUrl={place.coverImageUrl} height="100%" autoPlay={false} isHovered={hovered} />
          <span style={capsule}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: tone }} />
            {full ? 'Full' : `${place.availableSpaces} free`}
          </span>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '14px 16px 16px', flex: 1 }}>
          <span style={{ ...oneLine, fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em', color: 'var(--color-text-primary)' }}>{place.name}</span>
          <span style={{ ...oneLine, fontSize: 13.5, color: theme.palette.text.secondary }}>{summary}</span>
        </span>
      </a>
    </framer.div>
  )
}

const card = (theme: Theme, hovered: boolean): CSSProperties => ({
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  overflow: 'hidden',
  borderRadius: radius.panel,
  border: `1px solid ${hovered ? theme.stark.controlBorder : theme.stark.hairline}`,
  backgroundColor: theme.stark.surface,
  textDecoration: 'none',
  transition: 'border-color 120ms cubic-bezier(0.2,0.8,0.2,1)',
})

const capsule: CSSProperties = {
  position: 'absolute', left: 12, bottom: 12, display: 'inline-flex', alignItems: 'center', gap: 8, padding: '5px 11px', borderRadius: 999,
  background: 'rgba(7, 9, 12, 0.72)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', color: '#fff', fontSize: 12.5, fontWeight: 500, fontVariantNumeric: 'tabular-nums',
}

const oneLine: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
