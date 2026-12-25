import * as THREE from 'three'
import { CAR_KINDS, buildCar } from './carModel'
import { AISLE_WIDTH, bayAt, drivePath, parkedPose, planLot, type DrivePath, type LotBay, type LotPlan, type Pose } from './lotLayout'
import type { HoloLotBay, HoloLotPalette } from './HoloLotTypes'

/**
 * The live 3D car park, in plain three.js (no React), so any page - or any other site - can show it.
 *
 * One quiet rule for the whole picture: free bays glow, taken bays go dark, and movement only ever
 * means a real change. Cars drive in along the aisle when a bay fills and reverse out when it empties.
 */

const PAINTS = ['#eef1f4', '#c3c9d0', '#8d959f', '#4b525c', '#1c2026', '#e4e7ea', '#1f3550', '#6b737d', '#aab2bb', '#2a2f37', '#d9dde1', '#7a2a2c', '#59616b']

const PARTS_VERTEX = /* glsl */ `
  attribute float aPart;
  attribute vec2 aDrive;
  varying float vPart;
  varying vec2 vDrive;
  varying float vGateX;
`
const PARTS_FRAGMENT = /* glsl */ `
  uniform float uGate;
  uniform vec3 uGateColor;
  varying float vPart;
  varying vec2 vDrive;
  varying float vGateX;
`

/** Car paint, glass, tyres and lamps in one material, plus the entry gate that draws the car in as it passes. */
function carMaterial(uniforms: { uGate: { value: number }; uGateColor: { value: THREE.Color } }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.36, metalness: 0.32 })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = PARTS_VERTEX + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vPart = aPart;
       vDrive = aDrive;
       vGateX = (instanceMatrix * vec4(position, 1.0)).x;`,
    )
    shader.fragmentShader = PARTS_FRAGMENT + shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float beyond = abs(vGateX) - uGate;
         if (beyond > 0.0) discard;
         int part = int(vPart + 0.5);
         if (part == 1) diffuseColor.rgb = vec3(0.018, 0.024, 0.032);
         else if (part == 2) diffuseColor.rgb = vec3(0.014, 0.015, 0.018);
         else if (part == 3) diffuseColor.rgb = vec3(0.75, 0.8, 0.85);
         else if (part == 4) diffuseColor.rgb = vec3(0.32, 0.015, 0.02);
         else if (part == 5) diffuseColor.rgb = vec3(0.42, 0.45, 0.48);
         else if (part == 6) diffuseColor.rgb = vec3(0.8, 0.8, 0.76);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         if (part == 1) roughnessFactor = 0.07;
         else if (part == 2) roughnessFactor = 0.9;`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         if (part == 1 || part == 2 || part == 6) metalnessFactor = 0.0;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (part == 3) totalEmissiveRadiance += vec3(1.0, 0.97, 0.9) * vDrive.x * 3.0;
         if (part == 4) totalEmissiveRadiance += vec3(1.0, 0.06, 0.05) * (vDrive.x * 0.7 + vDrive.y * 2.6);
         totalEmissiveRadiance += uGateColor * smoothstep(-0.42, 0.0, beyond) * 2.4;`,
      )
  }
  return material
}

const BAY_VERTEX = /* glsl */ `
  attribute vec3 aTint;
  attribute vec4 aLook; // fill, lamp, focus, hatch
  attribute vec2 aSize;
  varying vec2 vPos;
  varying vec2 vSize;
  varying vec3 vTint;
  varying vec4 vLook;
  void main() {
    vSize = aSize;
    vPos = vec2(position.x * aSize.x, position.z * aSize.y);
    vTint = aTint;
    vLook = aLook;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position.x * aSize.x, 0.0, position.z * aSize.y, 1.0);
  }
`
/** Drawn in the ground: a soft fill for free bays, a lamp at the mouth of every bay, hatching when closed. */
const BAY_FRAGMENT = /* glsl */ `
  uniform vec3 uHolo;
  uniform float uLight;
  uniform float uTime;
  varying vec2 vPos;
  varying vec2 vSize;
  varying vec3 vTint;
  varying vec4 vLook;
  float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  void main() {
    vec2 half_ = vSize * 0.5;
    float t = vPos.y / vSize.y + 0.5; // 0 at the back, 1 at the near end
    float inside = box(vPos, half_ - 0.13, 0.12);
    float px = max(fwidth(inside), 0.001);
    float mask = 1.0 - smoothstep(-px, px, inside);
    float fill = vLook.x * mix(0.16, 1.0, pow(t, 1.35)) * mask;

    float stripe = smoothstep(0.42, 0.5, abs(fract((vPos.x + vPos.y) * 0.72) - 0.5) * 2.0 - 0.02);
    fill += vLook.w * stripe * mask * 0.5;

    float lamp = box(vPos - vec2(0.0, half_.y - 0.24), vec2(min(0.62, half_.x * 0.5), 0.055), 0.055);
    float lpx = max(fwidth(lamp), 0.001);
    float core = (1.0 - smoothstep(-lpx, lpx, lamp)) * vLook.y;
    float halo = exp(-max(lamp, 0.0) * 5.5) * vLook.y * mix(0.5, 0.22, uLight);

    float edge = (1.0 - smoothstep(0.0, 0.035 + px, abs(inside + 0.05))) * vLook.z;
    float sweep = smoothstep(0.75, 1.0, fract(t * 0.8 + uTime * 0.35)) * vLook.z * mask * 0.16;

    vec3 color = mix(vTint, uHolo, clamp(edge + sweep, 0.0, 1.0));
    color = mix(color, mix(vTint * 1.25 + 0.12, vTint, uLight), core);
    float alpha = clamp(fill + core + halo + edge + sweep + vLook.z * mask * 0.1, 0.0, 1.0);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`

const QUAD_VERTEX = /* glsl */ `
  attribute float aFade;
  varying vec2 vPos;
  varying float vFade;
  varying vec2 vGround;
  void main() {
    vPos = position.xz;
    vFade = aFade;
    vec4 local = instanceMatrix * vec4(position, 1.0);
    vGround = local.xz;
    gl_Position = projectionMatrix * modelViewMatrix * local;
  }
`
const SHADOW_FRAGMENT = /* glsl */ `
  uniform float uStrength;
  uniform vec2 uEdge;
  varying vec2 vPos;
  varying float vFade;
  varying vec2 vGround;
  void main() {
    if (abs(vGround.x) > uEdge.x || abs(vGround.y) > uEdge.y) discard;
    vec2 q = abs(vPos) - vec2(0.72, 1.95);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float a = (1.0 - smoothstep(-0.3, 0.6, d)) * uStrength * vFade;
    if (a < 0.004) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
  }
`
const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec2 uEdge;
  varying vec2 vPos;
  varying float vFade;
  varying vec2 vGround;
  void main() {
    if (abs(vGround.x) > uEdge.x || abs(vGround.y) > uEdge.y) discard;
    float along = clamp((-vPos.y - 2.1) / 6.5, 0.0, 1.0);
    float spread = 0.42 + along * 1.5;
    float l = exp(-pow((vPos.x + 0.55 + along * 0.25) / (spread * 0.72), 2.0)) + exp(-pow((vPos.x - 0.55 - along * 0.25) / (spread * 0.72), 2.0));
    float a = l * pow(1.0 - along, 1.7) * smoothstep(0.0, 0.05, along) * vFade * 0.42;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor, a);
  }
`
const ROUTE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uLength;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float d = vUv.y * uLength;
    float side = abs(vUv.x - 0.5) * 2.0;
    float chevron = fract((d - uTime * 3.2 + side * 0.55) / 1.7);
    float dash = smoothstep(0.0, 0.08, chevron) * (1.0 - smoothstep(0.42, 0.5, chevron));
    float body = 1.0 - smoothstep(0.8, 1.0, side);
    float ends = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.965, 1.0, vUv.y));
    float a = (dash * 0.95 + 0.14) * body * ends * uOpacity;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`
const GLOW_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float d = length((vUv - 0.5) * 2.0);
    float a = pow(1.0 - clamp(d, 0.0, 1.0), 2.2) * uOpacity;
    if (a < 0.002) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`
const UV_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`

type Phase = 'gone' | 'parked' | 'in' | 'out' | 'rise' | 'sink'

interface Car {
  bay: LotBay
  path: DrivePath | null
  phase: Phase
  /** Seconds into the current phase. */
  time: number
  /** Waiting for the aisle to clear. */
  queued: boolean
  kind: number
  slot: number
  lights: number
  brake: number
}

export interface LotFocus {
  selectedId: number | null
  hoveredId: number | null
  /** The visitor's own bay: an amber marker floats over it. */
  activeId: number | null
  labels: boolean
}

const STATUS_KEY: Record<string, 'free' | 'occupied' | 'reserved' | 'proposed'> = {
  AVAILABLE: 'free', OCCUPIED: 'occupied', RESERVED: 'reserved', PROPOSED: 'proposed',
}

const BLANK_FOCUS: LotFocus = { selectedId: null, hoveredId: null, activeId: null, labels: true }

function hash(value: number): number {
  let h = Math.imul(value ^ 0x9e3779b9, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** Seconds to reverse out, then to pause before pulling away. */
const LEAVE = { back: 1.9, pull: 0.35 }
const arrivalTime = (path: DrivePath) => 1.7 + path.length / 10.5

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

export class LotStage {
  readonly group = new THREE.Group()
  plan: LotPlan = planLot([])
  /** Turn off to make cars appear and vanish without driving (reduced motion). */
  motion = true

  private bays: HoloLotBay[] = []
  private index = new Map<number, number>()
  private status: string[] = []
  private cars: Car[] = []
  private focus: LotFocus = BLANK_FOCUS
  private visits = 0
  private key = ''
  private disposables: Array<{ dispose: () => void }> = []
  private static cars: THREE.BufferGeometry[] | null = null

  private shared = {
    uGate: { value: 100 }, uGateColor: { value: new THREE.Color() }, uTime: { value: 0 }, uHolo: { value: new THREE.Color() }, uLight: { value: 0 },
  }
  private paint: THREE.InstancedMesh[] = []
  private shadow!: THREE.InstancedMesh
  private beam!: THREE.InstancedMesh
  private floor!: THREE.InstancedMesh
  private labels: THREE.Mesh | null = null
  private route: THREE.Mesh | null = null
  private routeFor: number | null = null
  private marker!: THREE.Group
  private target!: { tint: Float32Array; look: Float32Array }

  constructor(private palette: HoloLotPalette) {
    this.group.name = 'lot'
  }

  /** Give it the bays as they are now. Cheap to call often: only real changes move anything. */
  setBays(bays: HoloLotBay[], aspect = 2.2) {
    const shape = aspect > 1.7 ? 2.4 : aspect > 1.15 ? 1.4 : 0.85
    const key = `${shape}|${this.palette.light}|${this.palette.holo}|${bays.map((bay) => `${bay.id}:${bay.code}:${bay.positionX}:${bay.positionY}:${bay.polygon ?? ''}`).join(';')}`
    if (key !== this.key) {
      this.key = key
      this.build(bays, shape)
      return
    }
    this.bays = bays
    for (const bay of bays) {
      const i = this.index.get(bay.id)
      if (i === undefined) continue
      const next = bay.proposed ? 'PROPOSED' : bay.status
      const before = this.status[i]
      if (before === next) continue
      this.status[i] = next
      this.paintBay(i)
      if (next === 'OCCUPIED') this.arrive(i)
      else if (before === 'OCCUPIED') this.leave(i)
    }
  }

  setPalette(palette: HoloLotPalette) {
    if (palette === this.palette) return
    this.palette = palette
    const bays = this.bays
    this.key = ''
    if (bays.length) this.setBays(bays, this.lastAspect)
  }

  private lastAspect = 2.2

  setFocus(focus: LotFocus) {
    this.focus = focus
    for (let i = 0; i < this.plan.bays.length; i += 1) this.paintBay(i)
    if (this.labels) this.labels.visible = focus.labels
    this.drawRoute()
    const own = this.plan.bays.find((bay) => bay.id === focus.activeId)
    this.marker.visible = Boolean(own)
    if (own) this.marker.position.set(own.x, 0, parkedPose(own).z)
  }

  /** Bay hit by a ray given in the stage's own coordinates. */
  pick(ray: THREE.Ray): number | null {
    // Cars stand above the ground, so aim at roughly door height first.
    for (const height of [0.7, 0]) {
      const t = (height - ray.origin.y) / ray.direction.y
      if (!(t > 0)) continue
      const bay = bayAt(this.plan, ray.origin.x + ray.direction.x * t, ray.origin.z + ray.direction.z * t)
      if (bay && (height === 0 || this.status[this.index.get(bay.id) ?? -1] === 'OCCUPIED')) return bay.id
    }
    return null
  }

  /** Where a bay is, for pinning things to it. */
  positionOf(id: number): THREE.Vector3 | null {
    const bay = this.plan.bays.find((item) => item.id === id)
    return bay ? new THREE.Vector3(bay.x, 0, bay.z) : null
  }

  /* ---------------------------------------------------------------- *
   * Building
   * ---------------------------------------------------------------- */

  private build(bays: HoloLotBay[], aspect: number) {
    this.clear()
    this.bays = bays
    this.lastAspect = aspect
    this.plan = planLot(bays, aspect)
    const { plan, palette } = this
    this.index = new Map(plan.bays.map((bay, i) => [bay.id, i]))
    const byId = new Map(bays.map((bay) => [bay.id, bay]))
    this.status = plan.bays.map((bay) => {
      const row = byId.get(bay.id)
      return row?.proposed ? 'PROPOSED' : (row?.status ?? 'OUT_OF_SERVICE')
    })
    this.shared.uGate.value = plan.width / 2 - 0.05
    this.shared.uGateColor.value.set(palette.holo)
    this.shared.uHolo.value.set(palette.holo)
    this.shared.uLight.value = palette.light ? 1 : 0

    this.buildSlab()
    this.buildPaint()
    this.buildFloor()
    this.buildCars()
    this.buildLabels()
    this.buildMarker()
    this.setFocus(this.focus)
    this.settle()
  }

  private own<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item)
    return item
  }

  private buildSlab() {
    const { width, depth } = this.plan
    const { palette } = this
    const r = 1.1
    const outline = (w: number, d: number, radius: number) => {
      const shape = new THREE.Shape()
      shape.moveTo(-w / 2 + radius, -d / 2)
      shape.lineTo(w / 2 - radius, -d / 2).absarc(w / 2 - radius, -d / 2 + radius, radius, -Math.PI / 2, 0, false)
      shape.lineTo(w / 2, d / 2 - radius).absarc(w / 2 - radius, d / 2 - radius, radius, 0, Math.PI / 2, false)
      shape.lineTo(-w / 2 + radius, d / 2).absarc(-w / 2 + radius, d / 2 - radius, radius, Math.PI / 2, Math.PI, false)
      shape.lineTo(-w / 2, -d / 2 + radius).absarc(-w / 2 + radius, -d / 2 + radius, radius, Math.PI, Math.PI * 1.5, false)
      return shape
    }
    const geometry = this.own(new THREE.ExtrudeGeometry(outline(width, depth, r), { depth: 0.34, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10 }))
    geometry.rotateX(Math.PI / 2)
    geometry.translate(0, -0.05, 0)
    const material = this.own(new THREE.MeshStandardMaterial({ color: palette.light ? '#dfe5ec' : '#151a21', roughness: 0.93, metalness: 0, map: this.own(asphalt(palette.light)) }))
    const slab = new THREE.Mesh(geometry, material)
    slab.name = 'slab'
    this.group.add(slab)

    // A hairline around the edge, and a pool of light below it: the slab floats.
    const rim = this.own(new THREE.BufferGeometry().setFromPoints(outline(width + 0.1, depth + 0.1, r + 0.05).getPoints(10).map((p) => new THREE.Vector3(p.x, -0.06, p.y))))
    this.group.add(new THREE.LineLoop(rim, this.own(new THREE.LineBasicMaterial({ color: palette.holo, transparent: true, opacity: palette.light ? 0.35 : 0.42 }))))
    const glow = new THREE.Mesh(
      this.own(new THREE.PlaneGeometry(width * 1.7, depth * 1.9)),
      this.own(new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX, fragmentShader: GLOW_FRAGMENT, transparent: true, depthWrite: false,
        uniforms: { uColor: { value: new THREE.Color(palette.light ? '#0b1220' : palette.holo) }, uOpacity: { value: palette.light ? 0.16 : 0.15 } },
      })),
    )
    glow.rotation.x = -Math.PI / 2
    glow.position.y = -1.6
    glow.renderOrder = -2
    this.group.add(glow)
  }

  /** Bay lines, wheel stops and aisle arrows. */
  private buildPaint() {
    const { plan, palette } = this
    const lines: number[] = []
    const faint: number[] = []
    const quad = (out: number[], cx: number, cz: number, w: number, l: number, angle: number) => {
      const c = Math.cos(angle)
      const s = Math.sin(angle)
      const at = (x: number, z: number) => [cx + x * c - z * s, 0.006, cz + x * s + z * c]
      const [a, b, d, e] = [at(-w / 2, -l / 2), at(w / 2, -l / 2), at(w / 2, l / 2), at(-w / 2, l / 2)]
      out.push(...a, ...e, ...b, ...b, ...e, ...d)
    }
    const seen = new Set<string>()
    for (const bay of plan.bays) {
      for (const side of [-1, 1]) {
        const x = bay.x + Math.cos(bay.angle) * (side * bay.width) / 2
        const z = bay.z + Math.sin(bay.angle) * (side * bay.width) / 2
        const id = `${x.toFixed(1)}:${z.toFixed(1)}`
        if (seen.has(id)) continue
        seen.add(id)
        quad(lines, x, z, 0.09, bay.length - 0.1, bay.angle)
      }
    }
    for (const z of plan.aisles) {
      const count = Math.max(1, Math.round(plan.width / 13))
      for (let i = 0; i < count; i += 1) {
        const x = -plan.width / 2 + (plan.width / count) * (i + 0.5)
        quad(faint, x - 0.35, z, 1.5, 0.12, 0)
        // Arrow head
        faint.push(x + 1.15, 0.006, z, x + 0.4, 0.006, z - 0.36, x + 0.4, 0.006, z + 0.36)
      }
    }
    const mesh = (points: number[], opacity: number) => {
      const geometry = this.own(new THREE.BufferGeometry())
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      const material = this.own(new THREE.MeshBasicMaterial({
        color: palette.light ? '#ffffff' : '#aebccb', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      }))
      const item = new THREE.Mesh(geometry, material)
      item.renderOrder = 1
      this.group.add(item)
    }
    mesh(lines, palette.light ? 1 : 0.5)
    mesh(faint, palette.light ? 0.9 : 0.16)

    const stops = plan.bays.filter((bay) => bay.mouth !== 0)
    if (stops.length === 0) return
    const stop = new THREE.InstancedMesh(
      this.own(new THREE.BoxGeometry(1.5, 0.11, 0.15)),
      this.own(new THREE.MeshStandardMaterial({ color: palette.light ? '#b9c3cf' : '#39424e', roughness: 0.85 })),
      stops.length,
    )
    const matrix = new THREE.Matrix4()
    stops.forEach((bay, i) => stop.setMatrixAt(i, matrix.makeTranslation(bay.x, 0.055, bay.z + (bay.mouth === 1 ? -(bay.length / 2 - 0.36) : bay.length / 2 - 1.12))))
    this.group.add(stop)
  }

  private buildFloor() {
    const { plan } = this
    const count = Math.max(1, plan.bays.length)
    const geometry = this.own(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
    const tint = new Float32Array(count * 3)
    const look = new Float32Array(count * 4)
    const size = new Float32Array(count * 2)
    plan.bays.forEach((bay, i) => {
      size[i * 2] = bay.width
      size[i * 2 + 1] = bay.length
    })
    geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3))
    geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4))
    geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 2))
    this.target = { tint: new Float32Array(count * 3), look: new Float32Array(count * 4) }
    const material = this.own(new THREE.ShaderMaterial({
      vertexShader: BAY_VERTEX, fragmentShader: BAY_FRAGMENT, transparent: true, depthWrite: false,
      uniforms: { uHolo: this.shared.uHolo, uLight: this.shared.uLight, uTime: this.shared.uTime },
    }))
    this.floor = new THREE.InstancedMesh(geometry, material, count)
    this.floor.count = plan.bays.length
    this.floor.renderOrder = 2
    this.floor.frustumCulled = false
    const matrix = new THREE.Matrix4()
    const turn = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const one = new THREE.Vector3(1, 1, 1)
    // Lamp and number are always on the near side, so they are never hidden behind the car.
    plan.bays.forEach((bay, i) => {
      turn.setFromAxisAngle(up, bay.mouth === 0 ? -bay.angle : 0)
      this.floor.setMatrixAt(i, matrix.compose(new THREE.Vector3(bay.x, 0.012, bay.z), turn, one))
    })
    this.group.add(this.floor)
  }

  private buildCars() {
    const { plan, palette } = this
    const count = Math.max(1, plan.bays.length)
    LotStage.cars ??= CAR_KINDS.map(buildCar)
    const material = this.own(carMaterial(this.shared))
    this.paint = LotStage.cars.map((source) => {
      // The shape is shared between lots; the per-car data is not.
      const geometry = this.own(new THREE.BufferGeometry())
      for (const name of ['position', 'normal', 'aPart']) geometry.setAttribute(name, source.getAttribute(name))
      geometry.setAttribute('aDrive', new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2))
      const mesh = new THREE.InstancedMesh(geometry, material, count)
      mesh.setColorAt(0, new THREE.Color('#fff'))
      mesh.frustumCulled = false
      mesh.castShadow = true
      this.group.add(mesh)
      return mesh
    })

    const layer = (w: number, l: number, shift: number, fragment: string, uniforms: Record<string, { value: unknown }>, additive: boolean, order: number) => {
      const geometry = this.own(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(0, 0, shift))
      geometry.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(count), 1))
      const mesh = new THREE.InstancedMesh(
        geometry,
        this.own(new THREE.ShaderMaterial({
          vertexShader: QUAD_VERTEX, fragmentShader: fragment, transparent: true, depthWrite: false,
          blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { ...uniforms, uEdge: { value: new THREE.Vector2(plan.width / 2, plan.depth / 2) } },
        })),
        count,
      )
      mesh.frustumCulled = false
      mesh.renderOrder = order
      this.group.add(mesh)
      return mesh
    }
    this.shadow = layer(3.2, 5.8, 0, SHADOW_FRAGMENT, { uStrength: { value: palette.light ? 0.5 : 0.8 } }, false, 3)
    this.beam = layer(7, 7, -5.4, BEAM_FRAGMENT, { uColor: { value: new THREE.Color(palette.light ? '#ffd98a' : '#dfeaff') } }, !palette.light, 4)

    const startX = -plan.width / 2 - 3.2
    this.cars = plan.bays.map((bay, i) => ({
      bay, path: drivePath(bay, startX), phase: this.status[i] === 'OCCUPIED' ? 'parked' : 'gone', time: 0, queued: false, kind: 0, slot: i, lights: 0, brake: 0,
    }))
    this.cars.forEach((car) => this.dress(car))
  }

  /** A different car each time a bay fills. */
  private dress(car: Car) {
    const seed = hash(car.bay.id * 31 + this.visits)
    this.visits += 1
    car.kind = seed % 100 < 42 ? 0 : seed % 100 < 68 ? 1 : 2
    this.paint[car.kind].setColorAt(car.slot, new THREE.Color(PAINTS[(seed >>> 8) % PAINTS.length]))
    const colors = this.paint[car.kind].instanceColor
    if (colors) colors.needsUpdate = true
  }

  /** Bay numbers painted on the ground at the near end of each bay, readable from the front. */
  private buildLabels() {
    const { plan, palette } = this
    if (typeof document === 'undefined' || plan.bays.length === 0) return
    const columns = 8
    const cell = { w: 160, h: 80 }
    const rows = Math.ceil(plan.bays.length / columns)
    const canvas = document.createElement('canvas')
    canvas.width = columns * cell.w
    canvas.height = rows * cell.h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = palette.light ? '#334155' : '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const position: number[] = []
    const uv: number[] = []
    plan.bays.forEach((bay, i) => {
      const cx = (i % columns) * cell.w
      const cy = Math.floor(i / columns) * cell.h
      const text = bay.code.slice(0, 7)
      ctx.font = `600 ${text.length > 4 ? 38 : 58}px "JetBrains Mono", ui-monospace, Consolas, monospace`
      ctx.fillText(text, cx + cell.w / 2, cy + cell.h / 2 + 3, cell.w - 10)
      const w = 1.36
      const h = 0.68
      const x = bay.x
      const z = bay.mouth === 0 ? bay.z : bay.z + bay.length / 2 - 0.68
      const [u0, u1] = [cx / canvas.width, (cx + cell.w) / canvas.width]
      const [v0, v1] = [1 - (cy + cell.h) / canvas.height, 1 - cy / canvas.height]
      const y = 0.016
      position.push(x - w / 2, y, z - h / 2, x - w / 2, y, z + h / 2, x + w / 2, y, z - h / 2, x + w / 2, y, z - h / 2, x - w / 2, y, z + h / 2, x + w / 2, y, z + h / 2)
      uv.push(u0, v1, u0, v0, u1, v1, u1, v1, u0, v0, u1, v0)
    })
    const texture = this.own(new THREE.CanvasTexture(canvas))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    const geometry = this.own(new THREE.BufferGeometry())
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    this.labels = new THREE.Mesh(geometry, this.own(new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: palette.light ? 0.9 : 0.82, depthWrite: false, toneMapped: false })))
    this.labels.renderOrder = 3
    this.group.add(this.labels)
  }

  /** The visitor's own car: an amber ring on the ground and a small pin above. */
  private buildMarker() {
    const { palette } = this
    this.marker = new THREE.Group()
    const color = palette.arc
    const pin = new THREE.Mesh(this.own(new THREE.OctahedronGeometry(0.34, 0)), this.own(new THREE.MeshBasicMaterial({ color, toneMapped: false })))
    pin.scale.y = 1.35
    pin.position.y = 3.1
    pin.name = 'pin'
    const stem = new THREE.Mesh(this.own(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 6)), this.own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, toneMapped: false })))
    stem.position.y = 2.1
    const ring = new THREE.Mesh(this.own(new THREE.RingGeometry(2.5, 2.62, 48)), this.own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, toneMapped: false, side: THREE.DoubleSide, depthWrite: false })))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.03
    ring.name = 'ring'
    ring.renderOrder = 5
    this.marker.add(pin, stem, ring)
    this.marker.visible = false
    this.group.add(this.marker)
  }

  /** Glowing way from the entrance to the chosen free bay. */
  private drawRoute() {
    const id = this.focus.selectedId
    const i = id === null ? undefined : this.index.get(id)
    const wanted = i !== undefined && (this.status[i] === 'AVAILABLE' || this.status[i] === 'RESERVED') && this.cars[i]?.path ? id : null
    if (wanted === this.routeFor) return
    this.routeFor = wanted
    if (this.route) {
      this.group.remove(this.route)
      this.route.geometry.dispose()
      ;(this.route.material as THREE.Material).dispose()
      this.route = null
    }
    if (wanted === null || i === undefined) return
    const path = this.cars[i].path as DrivePath
    const from = 3.4
    const steps = 64
    const position: number[] = []
    const uv: number[] = []
    const index: number[] = []
    for (let k = 0; k <= steps; k += 1) {
      const pose = path.at(from + ((path.length - from) * k) / steps)
      const nx = Math.cos(pose.heading)
      const nz = -Math.sin(pose.heading)
      position.push(pose.x - nx * 0.42, 0.02, pose.z - nz * 0.42, pose.x + nx * 0.42, 0.02, pose.z + nz * 0.42)
      uv.push(0, k / steps, 1, k / steps)
      if (k < steps) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geometry.setIndex(index)
    this.route = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX, fragmentShader: ROUTE_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { uColor: this.shared.uHolo, uTime: this.shared.uTime, uLength: { value: path.length - from }, uOpacity: { value: 0 } },
      }),
    )
    this.route.renderOrder = 4
    this.group.add(this.route)
  }

  /* ---------------------------------------------------------------- *
   * Changes
   * ---------------------------------------------------------------- */

  private paintBay(i: number) {
    const { palette, focus, target } = this
    const id = this.plan.bays[i].id
    const status = this.status[i]
    const light = palette.light
    const key = (STATUS_KEY[status] ?? 'offline') as keyof HoloLotPalette['status']
    const color = new THREE.Color(palette.status[key])
    color.toArray(target.tint, i * 3)
    const fill = { free: light ? 0.38 : 0.42, occupied: 0, reserved: light ? 0.3 : 0.24, proposed: 0.26, offline: 0.04 }[key]
    const lamp = { free: 1, occupied: 0.85, reserved: 1, proposed: 1, offline: 0.25 }[key]
    const selected = id === focus.selectedId ? 1 : 0
    const hovered = id === focus.hoveredId ? 0.55 : 0
    target.look.set([fill, lamp, Math.max(selected, hovered), key === 'offline' ? 1 : 0], i * 4)
  }

  private arrive(i: number) {
    const car = this.cars[i]
    this.dress(car)
    Object.assign(car, { phase: !this.motion ? 'parked' : car.path ? 'in' : 'rise', time: 0, queued: car.path !== null })
  }

  private leave(i: number) {
    const car = this.cars[i]
    if (car.phase === 'gone') return
    if (car.phase === 'in' && car.queued) {
      Object.assign(car, { phase: 'gone', queued: false })
      return
    }
    Object.assign(car, { phase: !this.motion ? 'gone' : car.path ? 'out' : 'sink', time: 0, queued: car.path !== null })
  }

  /** Jump straight to the end state. */
  private settle() {
    const { tint, look } = this.target
    ;(this.floor.geometry.getAttribute('aTint') as THREE.BufferAttribute).copyArray(tint).needsUpdate = true
    ;(this.floor.geometry.getAttribute('aLook') as THREE.BufferAttribute).copyArray(look).needsUpdate = true
    this.placeCars(0)
  }

  /**
   * Advance the scene. Returns true while anything is still moving, so the caller can stop drawing
   * when the picture is at rest.
   */
  update(delta: number): boolean {
    if (!this.floor) return false
    const dt = Math.min(delta, 0.08)
    this.shared.uTime.value += dt
    let busy = false

    const tint = this.floor.geometry.getAttribute('aTint') as THREE.BufferAttribute
    const look = this.floor.geometry.getAttribute('aLook') as THREE.BufferAttribute
    const k = this.motion ? 1 - Math.exp(-dt * 7) : 1
    const glide = (attribute: THREE.BufferAttribute, goal: Float32Array) => {
      const array = attribute.array as Float32Array
      let moved = false
      for (let i = 0; i < goal.length; i += 1) {
        const gap = goal[i] - array[i]
        if (Math.abs(gap) < 0.002) continue
        array[i] += gap * k
        moved = true
      }
      if (moved) attribute.needsUpdate = true
      return moved
    }
    busy = glide(tint, this.target.tint) || busy
    busy = glide(look, this.target.look) || busy
    busy = this.placeCars(dt) || busy

    if (this.route) {
      const opacity = (this.route.material as THREE.ShaderMaterial).uniforms.uOpacity
      opacity.value += (1 - opacity.value) * k
      busy = true
    }
    if (this.marker.visible) {
      const t = this.shared.uTime.value
      const pin = this.marker.getObjectByName('pin')
      const ring = this.marker.getObjectByName('ring')
      if (pin && ring && this.motion) {
        pin.position.y = 3.1 + Math.sin(t * 2.1) * 0.14
        pin.rotation.y = t * 0.9
        ring.scale.setScalar(1 + Math.sin(t * 2.1) * 0.03)
      }
      busy = busy || this.motion
    }
    if (this.focus.selectedId !== null) busy = busy || this.motion
    return busy
  }

  /** Cars take turns: nobody sets off while another car is still crossing the same aisle. */
  private aisleClear(car: Car): boolean {
    return this.cars.every((other) => {
      if (other === car || other.queued || other.bay.aisleZ !== car.bay.aisleZ || !other.path) return true
      if (other.phase === 'in') return other.time > arrivalTime(other.path) * 0.84
      if (other.phase === 'out') return other.time > LEAVE.back + LEAVE.pull + 0.9
      return true
    })
  }

  private placeCars(dt: number): boolean {
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    const turn = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
    const shade = this.shadow.geometry.getAttribute('aFade') as THREE.BufferAttribute
    const beam = this.beam.geometry.getAttribute('aFade') as THREE.BufferAttribute
    let moving = false

    for (const car of this.cars) {
      const parked = parkedPose(car.bay)
      let pose: Pose = parked
      let size = 1
      let lights = 0
      let brake = 0
      if (car.phase === 'in' || car.phase === 'out' || car.phase === 'rise' || car.phase === 'sink') {
        moving = true
        if (car.queued) car.queued = !this.aisleClear(car)
        else car.time += dt
      }
      if (car.phase === 'in' && car.path) {
        // Fast along the aisle, slowing all the way into the bay.
        const duration = arrivalTime(car.path)
        const t = Math.min(1, car.time / duration)
        pose = car.path.at(car.path.length * (1 - (1 - t) ** 2.15))
        lights = t < 1 ? 1 : 0
        brake = t > 0.5 ? 1 : 0
        if (t >= 1) Object.assign(car, { phase: 'parked', time: 0 })
      } else if (car.phase === 'out' && car.path) {
        const { back, pull } = LEAVE
        const ahead = this.plan.width / 2 + 3.4 - car.path.at(car.path.turn).x
        const go = 1 + ahead / 9.5
        if (car.time < back + pull) {
          const t = ease(Math.min(1, car.time / back))
          pose = car.path.at(car.path.length - (car.path.length - car.path.turn) * t)
          brake = 1
        } else {
          const t = Math.min(1, (car.time - back - pull) / go)
          const start = car.path.at(car.path.turn)
          pose = { x: start.x + ahead * t ** 1.7, z: start.z, heading: -Math.PI / 2 }
          if (t >= 1) Object.assign(car, { phase: 'gone', time: 0 })
        }
        lights = car.queued ? 0 : 1
        if (car.queued) brake = 0
      } else if (car.phase === 'rise') {
        size = ease(Math.min(1, car.time / 0.6))
        if (car.time >= 0.6) car.phase = 'parked'
      } else if (car.phase === 'sink') {
        size = 1 - ease(Math.min(1, car.time / 0.5))
        if (car.time >= 0.5) car.phase = 'gone'
      }
      const fade = dt === 0 ? 1 : 1 - Math.exp(-dt * 6)
      const settling = Math.abs(lights - car.lights) + Math.abs(brake - car.brake) > 0.01
      car.lights += (lights - car.lights) * fade
      car.brake += (brake - car.brake) * fade
      moving = moving || settling

      const visible = car.phase !== 'gone' && !(car.phase === 'in' && car.queued)
      if (visible) {
        position.set(pose.x, 0, pose.z)
        turn.setFromAxisAngle(up, pose.heading)
        matrix.compose(position, turn, scale.setScalar(size))
      }
      this.paint.forEach((mesh, kind) => {
        const on = visible && kind === car.kind
        mesh.setMatrixAt(car.slot, on ? matrix : hidden)
        if (on) (mesh.geometry.getAttribute('aDrive') as THREE.BufferAttribute).setXY(car.slot, car.lights, car.brake)
      })
      shade.setX(car.slot, visible ? size : 0)
      beam.setX(car.slot, visible ? car.lights : 0)
      const flat = visible ? matrix.clone().setPosition(pose.x, 0.02, pose.z) : hidden
      this.shadow.setMatrixAt(car.slot, flat)
      this.beam.setMatrixAt(car.slot, visible && car.lights > 0.02 ? flat.clone().setPosition(pose.x, 0.03, pose.z) : hidden)
    }
    for (const mesh of [...this.paint, this.shadow, this.beam]) mesh.instanceMatrix.needsUpdate = true
    for (const mesh of this.paint) (mesh.geometry.getAttribute('aDrive') as THREE.BufferAttribute).needsUpdate = true
    shade.needsUpdate = true
    beam.needsUpdate = true
    return moving
  }

  private clear() {
    if (this.route) {
      this.route.geometry.dispose()
      ;(this.route.material as THREE.Material).dispose()
      this.route = null
      this.routeFor = null
    }
    this.group.traverse((item) => {
      if (item instanceof THREE.InstancedMesh) item.dispose()
    })
    this.group.clear()
    this.disposables.forEach((item) => item.dispose())
    this.disposables = []
    this.labels = null
    this.cars = []
  }

  dispose() {
    this.clear()
    this.key = ''
  }
}

/** Fine speckle, so the ground reads as asphalt (or pale concrete in the light theme) and not as plastic. */
function asphalt(light: boolean): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const image = ctx.createImageData(size, size)
    let seed = 7
    for (let i = 0; i < size * size; i += 1) {
      seed = (seed * 16807) % 2147483647
      const v = (light ? 238 : 205) + ((seed % 1000) / 1000 - 0.5) * (light ? 16 : 74)
      image.data.set([v, v, v, 255], i * 4)
    }
    ctx.putImageData(image, 0, 0)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(0.16, 0.16)
  texture.anisotropy = 4
  return texture
}

export { AISLE_WIDTH }
