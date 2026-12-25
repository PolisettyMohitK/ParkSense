import { useCallback, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { LotStage } from './LotStage'
import type { HoloLotBay, HoloLotPalette } from './HoloLotTypes'

export interface HoloLotSceneProps {
  bays: HoloLotBay[]
  palette: HoloLotPalette
  selectedBayId: number | null
  hoveredBayId: number | null
  activeBayId: number | null
  selectableIds: Set<number>
  showLabels: boolean
  reducedMotion: boolean
  /** Ambient scenery: no hover or selection, and a slow drifting camera. */
  idle?: boolean
  /** Where the lot sits in the frame: 0,0 is the middle; 0.3 moves it right by about a third. */
  shift?: [number, number]
  /** Camera direction: turn around the lot, and height above the horizon, both in degrees. */
  view?: { yaw: number; pitch: number; zoom?: number; /** Look at this bay instead of the whole lot. */ bay?: number }
  /** Goes up by one for every press of a zoom button; `by` is the change in distance. */
  zoom: { count: number; by: number }
  resetSignal: number
  onCameraChange?: (yaw: number) => void
  onHover: (id: number | null) => void
  onSelect: (id: number) => void
}

const DEFAULT_VIEW = { yaw: 13, pitch: 38 }

/** Everything that decides the picture, as plain numbers, so one view can glide into the next. */
interface CameraPose { yaw: number; pitch: number; distance: number; x: number; y: number; atX: number; atZ: number }
const toward = (from: CameraPose, to: CameraPose, share: number): CameraPose => ({
  yaw: from.yaw + (to.yaw - from.yaw) * share, pitch: from.pitch + (to.pitch - from.pitch) * share, distance: from.distance + (to.distance - from.distance) * share,
  x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, atX: from.atX + (to.atX - from.atX) * share, atZ: from.atZ + (to.atZ - from.atZ) * share,
})

/** Puts a LotStage on screen: lights, framing, pointer handling, and drawing only while something moves. */
export default function HoloLotScene({
  bays, palette, selectedBayId, hoveredBayId, activeBayId, selectableIds, showLabels, reducedMotion, idle = false, shift, view = DEFAULT_VIEW, zoom, resetSignal,
  onCameraChange, onHover, onSelect,
}: HoloLotSceneProps) {
  const { scene, camera, gl, size, invalidate } = useThree()
  const controls = useThree((state) => state.controls) as unknown as { target: THREE.Vector3; update: () => void } | null
  const aspect = size.width / Math.max(1, size.height)
  // Scenery shares its window with a headline, so on wide windows the lot stays compact beside it.
  const planned = idle ? Math.min(aspect, 1.6) : aspect

  const stage = useMemo(() => new LotStage(palette), []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stage.dispose(), [stage])
  stage.motion = !reducedMotion

  useMemo(() => {
    stage.setPalette(palette)
    stage.setBays(bays, planned)
  }, [stage, palette, bays, planned])
  useEffect(() => {
    stage.setFocus({ selectedId: selectedBayId, hoveredId: hoveredBayId, activeId: activeBayId, labels: showLabels })
    invalidate()
  }, [stage, selectedBayId, hoveredBayId, activeBayId, showLabels, bays, palette, invalidate])
  useEffect(() => invalidate(), [bays, invalidate])

  // Soft studio reflections for paint and glass, one key light, one cool fill.
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const environment = generator.fromScene(room, 0.04).texture
    scene.environment = environment
    scene.environmentIntensity = palette.light ? 0.75 : 0.42
    const key = new THREE.DirectionalLight('#ffffff', palette.light ? 1.6 : 1.5)
    key.position.set(-14, 26, 12)
    const fill = new THREE.DirectionalLight(palette.holo, palette.light ? 0.25 : 0.55)
    fill.position.set(18, 10, -16)
    scene.add(key, fill)
    invalidate()
    return () => {
      scene.remove(key, fill)
      scene.environment = null
      environment.dispose()
      generator.dispose()
      room.dispose()
    }
  }, [scene, gl, palette, invalidate])

  /* --- framing: the whole slab fits, whatever the shape of the panel --- */
  const { width, depth } = stage.plan
  const viewYaw = view.yaw
  const viewPitch = view.pitch
  const viewZoom = view.zoom ?? 1
  const target = view.bay === undefined ? undefined : stage.plan.bays.find((bay) => bay.id === view.bay)
  const atX = target?.x ?? 0
  const atZ = target?.z ?? 0
  const [shiftX, shiftY] = shift ?? [0, 0]
  const home = useMemo<CameraPose>(() => {
    const lens = camera as THREE.PerspectiveCamera
    const yaw = (viewYaw * Math.PI) / 180
    const pitch = ((aspect < 1.1 ? viewPitch + 7 : viewPitch) * Math.PI) / 180
    const direction = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
    const probe = new THREE.PerspectiveCamera(lens.fov, aspect, 0.1, 1000)
    const corners = [-1, 1].flatMap((x) => [-1, 1].map((z) => new THREE.Vector3((x * width) / 2, 0, (z * depth) / 2)))
    let box = [0, 0, 0, 0]
    let near = 4
    let far = 400
    for (let i = 0; i < 26; i += 1) {
      const distance = (near + far) / 2
      probe.position.copy(direction).multiplyScalar(distance)
      probe.lookAt(0, 0, 0)
      probe.updateMatrixWorld()
      const seen = corners.map((corner) => corner.clone().project(probe))
      const xs = seen.map((p) => p.x)
      const ys = seen.map((p) => p.y)
      box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      if (box[1] - box[0] < 1.9 && box[3] - box[2] < 1.66) far = distance
      else near = distance
    }
    // Perspective makes the near half look bigger, so centre what is seen (a touch low, below the title).
    const middle = atX === 0 && atZ === 0 ? [-(box[0] + box[1]) / 2, -0.09 - (box[2] + box[3]) / 2] : [0, 0]
    return { distance: far / viewZoom, yaw, pitch, x: middle[0] / 2 + shiftX, y: middle[1] / 2 + shiftY, atX, atZ }
  }, [camera, aspect, width, depth, viewYaw, viewPitch, viewZoom, atX, atZ, shiftX, shiftY])

  const place = useCallback(
    (pose: CameraPose) => {
      const lens = camera as THREE.PerspectiveCamera
      const flat = Math.cos(pose.pitch) * pose.distance
      lens.position.set(pose.atX + Math.sin(pose.yaw) * flat, Math.sin(pose.pitch) * pose.distance, pose.atZ + Math.cos(pose.yaw) * flat)
      lens.near = Math.max(0.5, pose.distance * 0.05)
      lens.far = pose.distance * 6 + 60
      lens.lookAt(pose.atX, 0, pose.atZ)
      lens.setViewOffset(size.width, size.height, -pose.x * size.width, pose.y * size.height, size.width, size.height)
      lens.updateProjectionMatrix()
    },
    [camera, size.width, size.height],
  )
  /** Scenery glides from view to view: `lead` follows the goal and `pose` follows `lead`, which gives a soft start and a soft stop. */
  const pose = useRef<CameraPose | null>(null)
  const lead = useRef<CameraPose | null>(null)
  useEffect(() => {
    if (idle && !reducedMotion && pose.current) {
      invalidate()
      return
    }
    pose.current = home
    lead.current = home
    place(home)
    controls?.target.set(0, 0, 0)
    controls?.update()
    onCameraChange?.(home.yaw)
    invalidate()
  }, [place, home, idle, reducedMotion, controls, resetSignal, onCameraChange, invalidate])

  useEffect(() => {
    if (zoom.count === 0) return
    const target = controls?.target ?? new THREE.Vector3()
    const offset = camera.position.clone().sub(target)
    const distance = THREE.MathUtils.clamp(offset.length() * zoom.by, 9, home.distance * 1.6)
    camera.position.copy(target).add(offset.setLength(distance))
    controls?.update()
    invalidate()
  }, [zoom, controls, camera, home.distance, invalidate])

  const clock = useRef(0)
  const lastYaw = useRef(0)
  useFrame((_, delta) => {
    const busy = stage.update(delta)
    if (idle && !reducedMotion) {
      const step = Math.min(delta, 0.05)
      clock.current += step
      const share = 1 - Math.exp(-step * 3.4)
      lead.current = toward(lead.current ?? home, home, share)
      pose.current = toward(pose.current ?? home, lead.current, share)
      place({ ...pose.current, yaw: pose.current.yaw + Math.sin(clock.current * 0.11) * 0.1 })
    }
    const yaw = Math.atan2(camera.position.x - (controls?.target.x ?? 0), camera.position.z - (controls?.target.z ?? 0))
    if (Math.abs(yaw - lastYaw.current) > 0.01) {
      lastYaw.current = yaw
      onCameraChange?.(yaw)
    }
    if (busy || (idle && !reducedMotion)) invalidate()
  })

  const hit = (event: ThreeEvent<PointerEvent | MouseEvent>) => {
    const inverse = stage.group.matrixWorld.clone().invert()
    return stage.pick(event.ray.clone().applyMatrix4(inverse))
  }
  const down = useRef<[number, number]>([0, 0])

  return (
    <>
      <primitive object={stage.group} />
      {idle ? null : (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.7, 0]}
          onPointerMove={(event) => {
            const id = hit(event)
            onHover(id)
            gl.domElement.style.cursor = id !== null && selectableIds.has(id) ? 'pointer' : ''
          }}
          onPointerOut={() => {
            onHover(null)
            gl.domElement.style.cursor = ''
          }}
          onPointerDown={(event) => {
            down.current = [event.clientX, event.clientY]
          }}
          onClick={(event) => {
            // Turning the view must not select a bay.
            if (Math.hypot(event.clientX - down.current[0], event.clientY - down.current[1]) > 6) return
            const id = hit(event)
            if (id === null || !selectableIds.has(id)) return
            event.stopPropagation()
            onSelect(id)
          }}
        >
          <planeGeometry args={[width + 6, depth + 6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </>
  )
}
