import { useEffect, useMemo, useRef, useState } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import { Button, IconButton, useMediaQuery, useTheme } from '@mui/material'
import DarkModeRoundedIcon from '@mui/icons-material/DarkModeRounded'
import LightModeRoundedIcon from '@mui/icons-material/LightModeRounded'
import BayPhoto, { type MarkedBay } from '../components/BayPhoto'
import CityMap from '../components/CityMap'
import DemoEntry from '../components/DemoEntry'
import IdleLotScene, { STORY_BAY } from '../components/IdleLotScene'
import { Logo } from '../components/Logo'
import { VENUES } from '../demo/venues'
import { useColorMode } from '../theme/ColorModeProvider'
import { readBays, type BayReading, type Quad } from '../vision/detect'
import { loadPhoto, pixelsOf } from '../vision/photo'
import { cutRow } from '../vision/rows'
import { SAMPLE_FRAMES, SAMPLE_RATIO, SAMPLE_ROWS } from '../vision/samples'

const NEXT_PHOTO_MS = 5200

/** Three moments of one visit, told by the same car park while the camera moves. */
const VISIT = [
  { view: { yaw: -22, pitch: 33, zoom: 1.12 }, story: 'AVAILABLE' },
  { view: { yaw: -30, pitch: 30, zoom: 2.7, bay: STORY_BAY }, story: 'RESERVED' },
  { view: { yaw: 22, pitch: 21, zoom: 3, bay: STORY_BAY }, story: 'OCCUPIED' },
] as const

const PLACES = VENUES.map((venue, i) => {
  const total = venue.zones * venue.baysPerZone
  return { id: i + 1, name: venue.name, latitude: venue.latitude, longitude: venue.longitude, total, free: Math.round(total * (1 - venue.occupancy)) }
})

const SAMPLE_BAYS: MarkedBay[] = SAMPLE_ROWS.flatMap(cutRow).map((polygon, i) => ({ polygon, code: `A${String(i + 1).padStart(2, '0')}` }))

/** Adds `data-seen` once an element has scrolled into view. */
function useSeen<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (!ref.current) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { threshold: 0.25 })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return { ref, seen }
}

/** The camera demo of the home page: real pictures, read here and now by the same code the app uses. */
function PhotoReading() {
  const { ref, seen } = useSeen<HTMLDivElement>()
  const [index, setIndex] = useState(0)
  const [held, setHeld] = useState(false)
  const [reading, setReading] = useState<{ index: number; bays: BayReading[] } | null>(null)
  const frame = SAMPLE_FRAMES[index]

  useEffect(() => {
    if (!seen) return
    let current = true
    void loadPhoto(frame.src).then((image) => {
      if (!current) return
      const pixels = pixelsOf(image)
      setReading({ index, bays: readBays(pixels, SAMPLE_BAYS.map((bay) => ({ id: bay.code, corners: bay.polygon.map(([x, y]) => [x * pixels.width, y * pixels.height]) as Quad }))) })
    })
    return () => {
      current = false
    }
  }, [seen, frame.src, index])
  useEffect(() => {
    if (!seen || held) return
    const timer = window.setInterval(() => !document.hidden && setIndex((i) => (i + 1) % SAMPLE_FRAMES.length), NEXT_PHOTO_MS)
    return () => window.clearInterval(timer)
  }, [seen, held])

  const shown = useMemo(() => (reading?.index === index ? reading.bays : []), [reading, index])
  const readings = useMemo(() => new Map(shown.map((bay) => [bay.id, bay])), [shown])
  const taken = shown.filter((bay) => bay.occupied).length
  return (
    <div ref={ref} className="home-photo">
      <BayPhoto ratio={SAMPLE_RATIO} bays={SAMPLE_BAYS} readings={readings} sweep={seen ? index : undefined}>
        <img src={frame.src} alt="" />
      </BayPhoto>
      <div className="home-photo-bar">
        <span role="group" aria-label="Time of day">
          {SAMPLE_FRAMES.map((item, i) => (
            <button key={item.key} type="button" aria-pressed={i === index} onClick={() => { setHeld(true); setIndex(i) }}>
              {item.name}
            </button>
          ))}
        </span>
        <b>{shown.length ? `${taken} taken, ${shown.length - taken} free` : 'Reading…'}</b>
      </div>
    </div>
  )
}

/** What a visitor sees before signing in. One car park fills the screen; scrolling takes you through a visit. */
export default function HomePage() {
  const theme = useTheme()
  const { setPreference } = useColorMode()
  const small = useMediaQuery('(max-width: 899px)')
  const light = theme.palette.mode === 'light'
  const visit = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)

  useEffect(() => {
    document.title = 'ParkSense: every bay, live'
    const node = visit.current
    if (!node) return
    const panels = [...node.querySelectorAll<HTMLElement>('.home-step')]
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => entry.isIntersecting && setStep(panels.indexOf(entry.target as HTMLElement))), { rootMargin: '-50% 0px -49% 0px' })
    panels.forEach((panel) => observer.observe(panel))
    return () => observer.disconnect()
  }, [])

  const { view, story } = VISIT[step]
  return (
    <div className="home">
      <header className="home-top">
        <Logo size={26} />
        <span>
          <IconButton aria-label={light ? 'Use dark colours' : 'Use light colours'} onClick={() => setPreference(light ? 'dark' : 'light')}>
            {light ? <DarkModeRoundedIcon /> : <LightModeRoundedIcon />}
          </IconButton>
          <Button component={RouterLink} to="/login" variant="outlined">
            Sign in
          </Button>
        </span>
      </header>

      <main>
        <div ref={visit} className="home-visit">
          <div className="home-track" aria-hidden>
            <div className="home-stage" data-step={step}>
              <IdleLotScene height="100%" story={story} view={small ? { ...view, zoom: step === 0 ? 1 : view.zoom * 0.86 } : view} shift={small ? [0, 0.16] : step === 0 ? [0.2, -0.02] : [0.25, 0]} />
            </div>
          </div>
          <section className="home-step" data-on={step === 0 || undefined}>
            <div>
              <h1>Every bay, live.</h1>
              <p>See which parking bays are free, book one, and drive straight in.</p>
              <DemoEntry size="large" />
            </div>
          </section>
          <section className="home-step" data-on={step === 1 || undefined}>
            <div>
              <h2>Book the exact bay.</h2>
              <p>Pick it on the 3D plan, choose your hours and see the price. It is held until you arrive.</p>
            </div>
          </section>
          <section className="home-step" data-on={step === 2 || undefined}>
            <div>
              <h2>Drive in. Park. Done.</h2>
              <p>Show your pass at the gate. Pay for your stay when you leave.</p>
            </div>
          </section>
        </div>

        <section className="home-wide">
          <h2>Every car park on one map.</h2>
          <CityMap points={PLACES} height={small ? 440 : 620} pan={false} padding={small ? 40 : 90} label="Sample car parks across Hyderabad" />
        </section>

        <section className="home-wide">
          <h2>It reads a photo.</h2>
          <p>Mark the bays once. From then on, one picture tells ParkSense which are taken. The reading below is happening in your browser right now.</p>
          <PhotoReading />
        </section>

        <section className="home-wide">
          <h2>Run the whole site from one screen.</h2>
          <p>Live map, gate, bookings, takings and busy hours, on a computer or a phone.</p>
          <img className="home-screen" src={`/home/${small ? 'phone' : 'desk'}-${light ? 'light' : 'dark'}.webp`} alt="The operator dashboard with live occupancy, today’s takings and venues filling up" loading="lazy" width={small ? 780 : 2400} height={small ? 1688 : 1500} />
        </section>

        <section className="home-wide home-last">
          <h2>Have a look around.</h2>
          <DemoEntry size="large" />
          <p className="quiet">No account needed. The demo runs in your browser with sample data.</p>
        </section>
      </main>

      <footer className="home-foot">
        <span>Designed and built by Mohit Polisetty</span>
        <a href="https://github.com/PolisettyMohitK/ParkSense" target="_blank" rel="noreferrer">
          Code on GitHub
        </a>
        <span className="quiet">Map data © OpenStreetMap contributors</span>
      </footer>
    </div>
  )
}
