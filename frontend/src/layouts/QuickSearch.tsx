import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Dialog, IconButton } from '@mui/material'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import { zonesApi } from '../api/parking'
import { placesApi } from '../api/places'
import { queryKeys } from '../api/queryKeys'
import { reservationsApi } from '../api/reservations'
import { windowLabel } from '../utils/pass'
import type { RailItem } from './RailSidebar'

interface Hit {
  key: string
  group: string
  title: string
  hint?: string
  to: string
}

const MAC = /mac|iphone|ipad/i.test(navigator.platform)

/** Ctrl+K: jump to any page, place, level or booking without leaving the keyboard. */
export default function QuickSearch({ items, driver, compact }: { items: RailItem[]; driver: boolean; compact: boolean }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setText('')
        setOpen((value) => !value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const places = useQuery({ queryKey: queryKeys.places.list({}), queryFn: () => placesApi.search({}), enabled: open && driver }).data
  const zones = useQuery({ queryKey: queryKeys.zones.list(), queryFn: () => zonesApi.list(), enabled: open && !driver }).data
  const bookings = useQuery({ queryKey: queryKeys.reservations.list(), queryFn: () => reservationsApi.list(), enabled: open && !driver }).data

  const hits = useMemo<Hit[]>(() => {
    const all: Hit[] = [
      ...items.map((item): Hit => ({ key: item.to, group: 'Pages', title: item.label, to: item.to })),
      ...(places ?? []).map((place): Hit => ({ key: `p${place.siteId}`, group: 'Places', title: place.name, hint: place.availableSpaces === 0 ? 'Full' : `${place.availableSpaces} free`, to: `/places/${place.siteId}` })),
      ...(zones ?? []).map((zone): Hit => ({ key: `z${zone.id}`, group: 'Levels', title: `${zone.siteName}, ${zone.name}`, hint: zone.availableSpaces === 0 ? 'Full' : `${zone.availableSpaces} free`, to: `/map?area=${zone.id}` })),
      ...(bookings ?? []).map((item): Hit => ({ key: `r${item.id}`, group: 'Bookings', title: `${item.plateNumber}, ${item.userName}`, hint: `${windowLabel(item)} ${item.code}`, to: `/gate?code=${item.code}` })),
    ]
    const words = text.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = all.filter((hit) => words.every((word) => `${hit.title} ${hit.hint ?? ''} ${hit.group}`.toLowerCase().includes(word)))
    // Without a query, bookings would drown everything else.
    const limit = words.length > 0 ? 6 : 5
    const seen: Record<string, number> = {}
    return matches.filter((hit) => (words.length > 0 || hit.group !== 'Bookings') && (seen[hit.group] = (seen[hit.group] ?? 0) + 1) <= limit)
  }, [items, places, zones, bookings, text])

  useEffect(() => setAt(0), [text, open])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const go = (hit: Hit | undefined) => {
    if (!hit) return
    setOpen(false)
    navigate(hit.to)
  }

  return (
    <>
      {compact ? (
        <IconButton size="small" aria-label="Search" onClick={() => setOpen(true)}>
          <SearchRoundedIcon fontSize="small" />
        </IconButton>
      ) : (
        <button type="button" className="quick-open" onClick={() => setOpen(true)}>
          <SearchRoundedIcon fontSize="small" />
          Search
          <kbd>{MAC ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        maxWidth="sm"
        fullWidth
        aria-label="Search"
        sx={{ '& .MuiDialog-container': { alignItems: 'flex-start', pt: { xs: 2, sm: '12vh' } } }}
        TransitionProps={{ onExited: () => setText('') }}
      >
        <div className="quick">
          <label>
            <SearchRoundedIcon />
            <input
              autoFocus
              value={text}
              placeholder={driver ? 'A place or a page' : 'A plate, a level or a page'}
              role="combobox"
              aria-expanded
              aria-controls="quick-hits"
              aria-activedescendant={hits[at] ? `quick-${hits[at].key}` : undefined}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  setAt((value) => (hits.length ? (value + (event.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length : 0))
                } else if (event.key === 'Enter') {
                  event.preventDefault()
                  go(hits[at])
                }
              }}
            />
          </label>
          <ul id="quick-hits" role="listbox" ref={list}>
            {hits.length === 0 ? <li className="quick-none">Nothing found for “{text}”.</li> : null}
            {hits.map((hit, index) => (
              <li key={hit.key} id={`quick-${hit.key}`} role="option" aria-selected={index === at} onPointerMove={() => setAt(index)} onClick={() => go(hit)}>
                {index === 0 || hits[index - 1].group !== hit.group ? <h3>{hit.group}</h3> : null}
                <div>
                  <span>{hit.title}</span>
                  {hit.hint ? <small>{hit.hint}</small> : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Dialog>
    </>
  )
}
