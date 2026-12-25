import { useEffect, useMemo, useState } from 'react'
import HoloLot, { type HoloLotProps } from './HoloLot'
import type { HoloLotBay } from '../three/HoloLotTypes'

const COUNT = 28

function firstLot(): HoloLotBay[] {
  return Array.from({ length: COUNT }, (_, i) => ({
    id: i + 1,
    code: `A${String(i + 1).padStart(2, '0')}`,
    status: (i * 7 + 3) % 11 < 6 ? 'OCCUPIED' : i === 9 ? 'RESERVED' : 'AVAILABLE',
  }))
}

/** The bay the home page tells its story with. It is left out of the random traffic. */
export const STORY_BAY = 26

/**
 * The lot as scenery, for the sign-in and home pages: nobody's data, but it keeps living. Every few
 * seconds one car arrives or leaves.
 */
export default function IdleLotScene({ height, view, shift, every = 3600, story }: Pick<HoloLotProps, 'height' | 'view' | 'shift'> & { every?: number; story?: HoloLotBay['status'] }) {
  const [traffic, setBays] = useState(firstLot)
  const bays = useMemo(() => (story ? traffic.map((bay) => (bay.id === STORY_BAY ? { ...bay, status: story } : bay)) : traffic), [traffic, story])

  useEffect(() => {
    let step = 0
    const timer = window.setInterval(() => {
      if (document.hidden) return
      step += 1
      setBays((current) => {
        const taken = current.filter((bay) => bay.status === 'OCCUPIED' && bay.id !== STORY_BAY)
        const free = current.filter((bay) => bay.status === 'AVAILABLE' && bay.id !== STORY_BAY)
        const arriving = free.length > 9 || (free.length > 5 && step % 2 === 0)
        const pool = arriving ? free : taken
        const pick = pool[(step * 13 + 5) % pool.length]
        return current.map((bay) => (bay === pick ? { ...bay, status: arriving ? 'OCCUPIED' : 'AVAILABLE' } : bay))
      })
    }, every)
    return () => window.clearInterval(timer)
  }, [every])

  return <HoloLot zoneId={0} bays={bays} height={height} idle hud={false} frame={false} view={view} shift={shift} activeBayId={story && story !== 'AVAILABLE' ? STORY_BAY : null} />
}
