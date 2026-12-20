// WebGL renderer: real 3D with instanced meshes so a 60-soldier squad and a 300-zombie horde cost a few draw calls.
// Engine coords (x, z forward, y up) map to three as (x, y, -z): the camera looks down -z.
import * as THREE from 'three'
import { GRENADE, SQUAD_SPEED, squadHalfWidth, type Boss, type BossKind, type GameEvent, type GameState } from '../engine/game'
import { WEAPONS } from '../engine/weapons'
import { drawBossBars } from './hud'
import * as M from './models'
import { Label, endGrainTexture, plankTexture, softDot, staveTexture } from './textures'

const VIEW_DIST = 64
const CAM_BACK = 4
const CAM_HEIGHT = 3.5
const MAX_SOLDIERS = 70
const MAX_ZOMBIES = 420
const MAX_FX = 700
const MAX_DEBRIS = 500
const MAX_BULLETS = 400
const MAX_SHADOWS = MAX_SOLDIERS + MAX_ZOMBIES + 40

const ZOMBIE_SKINS = ['#9cb487', '#a7b98e', '#8eaa7c', '#b0bf95', '#93a985', '#a2b48a'].map((c) => new THREE.Color(c))
const ZOMBIE_SHIRTS = ['#5d6f8a', '#8a5a4a', '#c9c2a8', '#4f7a6a', '#7b4f6e', '#b08b4f', '#4a5568', '#9b3f3f', '#d0d4da', '#6a7b3c'].map(
  (c) => new THREE.Color(c),
)

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

interface Fx { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; grow: number; life: number; max: number; color: THREE.Color }
interface Debris { x: number; y: number; z: number; vx: number; vy: number; vz: number; sx: number; sy: number; sz: number; rx: number; ry: number; spin: number; life: number; max: number; color: THREE.Color }
interface Corpse { x: number; z: number; t: number; look: number; skin: number; dir: number }
interface Floater { x: number; y: number; z: number; text: string; color: string; life: number; size: number; follow?: boolean }
interface GateView { group: THREE.Group; panel: THREE.Mesh; panelMat: THREE.MeshBasicMaterial; label: Label; sign: number }
interface BossView {
  group: THREE.Group
  body: THREE.Group
  armL: THREE.Object3D
  armR: THREE.Object3D
  legL: THREE.Object3D
  legR: THREE.Object3D
  mats: THREE.MeshLambertMaterial[]
  death: number
}
const BOSS_LOOK: Record<BossKind, { skin: string; shirt: string; belly: [number, number, number] }> = {
  brute: { skin: '#86a070', shirt: '#6a3d7e', belly: [1.45, 1.1, 1.3] },
  charger: { skin: '#9aa06a', shirt: '#a8322c', belly: [1.15, 1.2, 1.1] },
  brood: { skin: '#a6a874', shirt: '#8c9a3a', belly: [1.9, 1.25, 1.9] },
  tank: { skin: '#7d8f6c', shirt: '#4f5660', belly: [1.6, 1.15, 1.5] },
}
interface BarrelView { group: THREE.Group; body: THREE.Group; label: Label; reward: THREE.Object3D; ring: THREE.Mesh; hpShown: number }

// Scratch objects, reused every frame to avoid garbage.
const _m = new THREE.Matrix4()
const _m2 = new THREE.Matrix4()
const _p = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const _e = new THREE.Euler()
const _c = new THREE.Color()
const _v = new THREE.Vector3()

function compose(m: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy = sx, sz = sx) {
  _p.set(x, y, z)
  _e.set(rx, ry, rz)
  _q.setFromEuler(_e)
  _s.set(sx, sy, sz)
  return m.compose(_p, _q, _s)
}

export class Renderer3D {
  private gl: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(58, 0.5, 0.1, 140)
  private octx: CanvasRenderingContext2D
  private W = 1
  private H = 1
  private pixelRatio: number
  private maxPixelRatio: number
  private slowTime = 0
  private time = 0
  private camX = 0
  private shake = 0
  private disposables: { dispose(): void }[] = []

  // Instanced meshes.
  private soldierBody!: THREE.InstancedMesh
  private soldierLegs!: THREE.InstancedMesh
  private soldierGun!: THREE.InstancedMesh
  private gunMat!: THREE.MeshLambertMaterial
  private zSkin!: THREE.InstancedMesh
  private zShirt!: THREE.InstancedMesh
  private zLegs!: THREE.InstancedMesh
  private shadows!: THREE.InstancedMesh
  private bullets!: THREE.InstancedMesh
  private bulletMat!: THREE.MeshBasicMaterial
  private fxMesh!: THREE.InstancedMesh
  private debrisMesh!: THREE.InstancedMesh
  private grenadeMesh!: THREE.InstancedMesh
  private bosses = new Map<number, BossView>()
  private bossRes!: {
    legGeo: THREE.BufferGeometry
    legMat: THREE.Material
    fist: THREE.BufferGeometry
    eye: THREE.BufferGeometry
    eyeMat: THREE.Material
    horn: THREE.BufferGeometry
    boneMat: THREE.Material
    pad: THREE.BufferGeometry
    helm: THREE.BufferGeometry
    metalMat: THREE.Material
    pustule: THREE.BufferGeometry
    pustuleMat: THREE.Material
  }
  private sky!: THREE.Mesh
  private mountains!: THREE.Group

  // Shared resources for gates and barrels.
  private res!: {
    post: THREE.BufferGeometry
    postMat: THREE.Material
    bar: THREE.BufferGeometry
    plane: THREE.PlaneGeometry
    barrel: THREE.BufferGeometry
    barrelMats: THREE.Material[]
    hoops: THREE.BufferGeometry
    hoopMat: THREE.Material
    pickup: THREE.BufferGeometry
    dot: THREE.Texture
  }

  // Per-frame state.
  private squadSlots: { x: number; z: number; scale: number }[] = []
  private lastCount = 0
  private lastWeapon = 0
  private sinceShot = 1
  private volley = false
  private squadVz = SQUAD_SPEED
  private lastSquadZ = 0
  private fx: Fx[] = []
  private debris: Debris[] = []
  private corpses: Corpse[] = []
  private floaters: Floater[] = []
  private gates = new Map<number, GateView>()
  private barrels = new Map<number, BarrelView>()

  constructor(
    glCanvas: HTMLCanvasElement,
    private overlay: HTMLCanvasElement,
    s: GameState,
  ) {
    const dpr = window.devicePixelRatio || 1
    this.pixelRatio = Math.min(dpr, 2)
    this.maxPixelRatio = this.pixelRatio
    this.gl = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: dpr < 2, powerPreference: 'high-performance' })
    this.gl.setPixelRatio(this.pixelRatio)
    this.gl.outputColorSpace = THREE.SRGBColorSpace
    this.gl.toneMapping = THREE.ACESFilmicToneMapping
    this.gl.toneMappingExposure = 1.05
    this.octx = overlay.getContext('2d')!
    this.buildWorld(s)
    this.buildActors()
    this.lastCount = s.squad.count
  }

  static supported() {
    try {
      const c = document.createElement('canvas')
      return !!(c.getContext('webgl2') || c.getContext('webgl'))
    } catch {
      return false
    }
  }

  resize(width: number, height: number) {
    this.W = width
    this.H = height
    this.gl.setSize(width, height, false)
    const glc = this.gl.domElement
    glc.style.width = width + 'px'
    glc.style.height = height + 'px'
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    this.overlay.width = Math.round(width * dpr)
    this.overlay.height = Math.round(height * dpr)
    this.overlay.style.width = width + 'px'
    this.overlay.style.height = height + 'px'
    this.octx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.camera.aspect = width / height
    // Keep the deck filling the width on narrow phones and not tiny on wider windows.
    this.camera.fov = width / height < 0.5 ? 62 : 56
    this.camera.updateProjectionMatrix()
  }

  private keep<T extends { dispose(): void }>(x: T) {
    this.disposables.push(x)
    return x
  }

  // ---- static world ------------------------------------------------------------

  private buildWorld(s: GameState) {
    const { scene } = this
    const fogColor = new THREE.Color('#bcd8d2')
    scene.fog = new THREE.Fog(fogColor, 24, VIEW_DIST)
    scene.background = fogColor

    const hemi = new THREE.HemisphereLight('#eef7ff', '#5a7a5e', 2.5)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight('#fff1d6', 2.2)
    sun.position.set(-3, 6, 4)
    scene.add(sun)

    // Sky dome with a vertical gradient; follows the camera.
    const skyGeo = this.keep(new THREE.SphereGeometry(120, 16, 10))
    const cols: number[] = []
    const top = new THREE.Color('#7fb3cf')
    const pos = skyGeo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, pos.getY(i) / 60))
      _c.copy(fogColor).lerp(top, t)
      cols.push(_c.r, _c.g, _c.b)
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
    this.sky = new THREE.Mesh(skyGeo, this.keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })))
    this.sky.renderOrder = -10
    scene.add(this.sky)

    // Hazy mountains on the horizon, also following the camera.
    this.mountains = new THREE.Group()
    const mGeo = this.keep(new THREE.ConeGeometry(1, 1, 6))
    for (let i = 0; i < 9; i++) {
      const shade = ['#9dbdb4', '#8fb1a6', '#a9c6bd'][i % 3]
      const m = new THREE.Mesh(mGeo, this.keep(new THREE.MeshBasicMaterial({ color: shade, fog: false })))
      const w = 14 + hash(i) * 16
      m.scale.set(w, 6 + hash(i + 9) * 9, w * 0.5)
      m.position.set((i - 4) * 16 + hash(i + 3) * 8, -4, -(95 + hash(i + 5) * 10))
      this.mountains.add(m)
    }
    scene.add(this.mountains)

    const len = s.length + VIEW_DIST + 20
    const zMid = -(len / 2 - 10)

    // Valley floor far below.
    const floor = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(220, len + 120)), this.keep(new THREE.MeshLambertMaterial({ color: '#2f5c3e' })))
    floor.rotation.x = -Math.PI / 2
    floor.position.set(0, -7, zMid)
    scene.add(floor)

    // Pines in the valley, rising up beside the bridge.
    const rows = Math.ceil(len / 1.3)
    const perRow = 7
    const trees = new THREE.InstancedMesh(this.keep(M.pine()), this.keep(new THREE.MeshLambertMaterial({ vertexColors: true })), rows * perRow)
    let n = 0
    for (let r = 0; r < rows; r++) {
      for (let j = 0; j < perRow; j++) {
        const seed = r * 13 + j
        if (hash(seed) < 0.2) continue
        const side = j % 2 ? 1 : -1
        const lane = Math.floor(j / 2)
        const x = side * (1.9 + lane * 2.2 + hash(seed + 1) * 1.8)
        const z = r * 1.3 - 10 + hash(seed + 2) * 1.3
        const h = 5 + hash(seed + 3) * 4 + lane * 0.6
        compose(_m, x, -7 + hash(seed + 4) * 1.5, -z, 0, hash(seed + 5) * 6, 0, h * 0.75, h, h * 0.75)
        trees.setMatrixAt(n, _m)
        const g = 0.75 + hash(seed + 6) * 0.35
        trees.setColorAt(n, _c.setRGB(0.16 * g, 0.4 * g, 0.26 * g))
        n++
      }
    }
    trees.count = n
    trees.instanceMatrix.needsUpdate = true
    if (trees.instanceColor) trees.instanceColor.needsUpdate = true
    scene.add(trees)

    // The deck.
    const planks = this.keep(plankTexture())
    planks.repeat.set(1, len / (8 * 0.38))
    planks.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy())
    const deckMat = this.keep(new THREE.MeshLambertMaterial({ map: planks }))
    const sideMat = this.keep(new THREE.MeshLambertMaterial({ color: '#5c3d24' }))
    const deck = new THREE.Mesh(this.keep(new THREE.BoxGeometry(2.24, 0.16, len)), [sideMat, sideMat, deckMat, sideMat, sideMat, sideMat])
    deck.position.set(0, -0.08, zMid)
    scene.add(deck)
    const beamGeo = this.keep(new THREE.BoxGeometry(0.14, 0.34, len))
    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(beamGeo, sideMat)
      beam.position.set(side * 1.15, -0.14, zMid)
      scene.add(beam)
    }

    // Railings: posts, top rail, rope; plus support legs down into the valley.
    const railMat = this.keep(new THREE.MeshLambertMaterial({ color: '#7a5233' }))
    const postCount = Math.ceil(len / 1.4) * 2
    const posts = new THREE.InstancedMesh(this.keep(new THREE.BoxGeometry(0.09, 0.82, 0.09)), railMat, postCount)
    let p = 0
    for (let z = -10; z < len - 10; z += 1.4)
      for (const side of [-1, 1]) {
        compose(_m, side * 1.13, 0.33, -z, 0, 0, 0, 1)
        posts.setMatrixAt(p++, _m)
      }
    posts.count = p
    scene.add(posts)
    const railGeo = this.keep(new THREE.BoxGeometry(0.08, 0.07, len))
    const ropeGeo = this.keep(new THREE.BoxGeometry(0.035, 0.035, len))
    const ropeMat = this.keep(new THREE.MeshLambertMaterial({ color: '#4d3a28' }))
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, railMat)
      rail.position.set(side * 1.13, 0.75, zMid)
      scene.add(rail)
      const rope = new THREE.Mesh(ropeGeo, ropeMat)
      rope.position.set(side * 1.13, 0.4, zMid)
      scene.add(rope)
    }
    const legCount = Math.ceil(len / 9) * 2
    const legs = new THREE.InstancedMesh(this.keep(new THREE.BoxGeometry(0.18, 7, 0.18)), sideMat, legCount)
    let l = 0
    for (let z = -6; z < len - 10; z += 9)
      for (const side of [-1, 1]) {
        compose(_m, side * 1.05, -3.6, -z, 0, 0, side * 0.04, 1)
        legs.setMatrixAt(l++, _m)
      }
    legs.count = l
    scene.add(legs)
  }

  // ---- actors ------------------------------------------------------------------

  private buildActors() {
    const { scene } = this
    const vc = this.keep(new THREE.MeshLambertMaterial({ vertexColors: true }))

    this.soldierBody = new THREE.InstancedMesh(this.keep(M.soldierBody()), vc, MAX_SOLDIERS)
    this.soldierLegs = new THREE.InstancedMesh(this.keep(M.leg(M.SOLDIER.pants, M.SOLDIER.boot)), vc, MAX_SOLDIERS * 2)
    this.gunMat = this.keep(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(0x000000) }))
    this.soldierGun = new THREE.InstancedMesh(this.keep(M.rifle()), this.gunMat, MAX_SOLDIERS)

    this.zSkin = new THREE.InstancedMesh(this.keep(M.zombieSkin()), vc, MAX_ZOMBIES)
    this.zShirt = new THREE.InstancedMesh(this.keep(M.zombieShirt()), vc, MAX_ZOMBIES)
    this.zLegs = new THREE.InstancedMesh(this.keep(M.leg('#3d3c48', '#26252b')), vc, MAX_ZOMBIES * 2)
    this.zSkin.setColorAt(0, _c.set('#fff'))
    this.zShirt.setColorAt(0, _c.set('#fff'))
    this.zLegs.setColorAt(0, _c.set('#fff'))

    // Grenades: an olive egg with a lever, a handful at most in the air.
    const egg = this.keep(new THREE.SphereGeometry(0.075, 10, 8))
    egg.scale(1, 1.25, 1)
    this.grenadeMesh = new THREE.InstancedMesh(egg, this.keep(new THREE.MeshLambertMaterial({ color: '#56612f' })), 8)
    this.grenadeMesh.frustumCulled = false
    this.grenadeMesh.count = 0
    scene.add(this.grenadeMesh)

    const dot = this.keep(softDot(0.15))
    const shadowGeo = this.keep(new THREE.PlaneGeometry(1, 1))
    shadowGeo.rotateX(-Math.PI / 2)
    this.shadows = new THREE.InstancedMesh(
      shadowGeo,
      this.keep(new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: dot, transparent: true, opacity: 0.38, depthWrite: false })),
      MAX_SHADOWS,
    )
    this.shadows.renderOrder = 1

    const bulletGeo = this.keep(new THREE.BoxGeometry(0.045, 0.045, 1))
    this.bulletMat = this.keep(new THREE.MeshBasicMaterial({ color: '#ffd36a', toneMapped: false, fog: false }))
    this.bullets = new THREE.InstancedMesh(bulletGeo, this.bulletMat, MAX_BULLETS)
    this.bullets.renderOrder = 3

    this.fxMesh = new THREE.InstancedMesh(
      this.keep(new THREE.PlaneGeometry(1, 1)),
      this.keep(new THREE.MeshBasicMaterial({ map: this.keep(softDot(0.1)), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })),
      MAX_FX,
    )
    this.fxMesh.setColorAt(0, _c.set('#fff'))
    this.fxMesh.renderOrder = 4
    this.debrisMesh = new THREE.InstancedMesh(this.keep(new THREE.BoxGeometry(1, 1, 1)), this.keep(new THREE.MeshLambertMaterial()), MAX_DEBRIS)
    this.debrisMesh.setColorAt(0, _c.set('#fff'))

    for (const mesh of [this.soldierBody, this.soldierLegs, this.soldierGun, this.zSkin, this.zShirt, this.zLegs, this.shadows, this.bullets, this.fxMesh, this.debrisMesh]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.count = 0
      scene.add(mesh)
    }

    // Bosses are built per boss (see makeBoss) from these shared parts.
    this.bossRes = {
      legGeo: this.keep(M.leg('#6b5240', '#2e2620')),
      legMat: vc,
      fist: this.keep(new THREE.SphereGeometry(0.11, 10, 8)),
      eye: this.keep(new THREE.SphereGeometry(0.035, 8, 6)),
      eyeMat: this.keep(new THREE.MeshBasicMaterial({ color: '#ffe45a', fog: false })),
      horn: this.keep(new THREE.ConeGeometry(0.05, 0.22, 8)),
      boneMat: this.keep(new THREE.MeshLambertMaterial({ color: '#efe6cf' })),
      pad: this.keep(new THREE.BoxGeometry(0.2, 0.1, 0.24)),
      helm: this.keep(new THREE.SphereGeometry(0.23, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2)),
      metalMat: this.keep(new THREE.MeshLambertMaterial({ color: '#8d949e', emissive: '#111418' })),
      pustule: this.keep(new THREE.SphereGeometry(0.05, 8, 6)),
      pustuleMat: this.keep(new THREE.MeshBasicMaterial({ color: '#c8ff5a', fog: false })),
    }

    // Shared bits for gates and barrels.
    const staves = this.keep(staveTexture())
    const ends = this.keep(endGrainTexture())
    const sideMat = this.keep(new THREE.MeshLambertMaterial({ map: staves }))
    const endMat = this.keep(new THREE.MeshLambertMaterial({ map: ends }))
    this.res = {
      post: this.keep(new THREE.CylinderGeometry(0.055, 0.055, 1.15, 10)),
      postMat: this.keep(new THREE.MeshLambertMaterial({ color: '#eef3f8' })),
      bar: this.keep(new THREE.BoxGeometry(1, 0.08, 0.08)),
      plane: this.keep(new THREE.PlaneGeometry(1, 1)),
      barrel: this.keep(M.barrelGeometry()),
      barrelMats: [sideMat, endMat, endMat],
      hoops: this.keep(M.barrelHoops()),
      hoopMat: vc,
      pickup: this.keep(M.pickupGun()),
      dot,
    }
  }

  // ---- events → effects -----------------------------------------------------------

  consume(events: GameEvent[], s: GameState) {
    for (const e of events) {
      switch (e.type) {
        case 'shot':
          this.sinceShot = 0
          this.volley = true
          break
        case 'hit': {
          const c = WEAPONS[s.squad.weapon].color
          this.glow(e.x, e.target === 'boss' ? 0.9 : 0.25, e.z, 0.28, 0.18, c)
          if (e.target === 'barrel') this.chips(e.x, 0.35, e.z, 2, '#c98b4a', 0.04)
          break
        }
        case 'zombieDie':
          this.corpses.push({ x: e.x, z: e.z, t: 0, look: Math.floor(Math.random() * 10), skin: Math.floor(Math.random() * 6), dir: Math.random() < 0.5 ? -1 : 1 })
          this.chips(e.x, 0.3, e.z, 5, '#6fbf4a', 0.05)
          break
        case 'barrelBreak':
          this.chips(e.x, 0.3, e.z, 16, '#b97a40', 0.09, true)
          this.glow(e.x, 0.5, e.z, 1.4, 0.4, '#ffe27a')
          for (let i = 0; i < 10; i++) this.spark(e.x, 0.5, e.z, '#ffd36a')
          this.floaters.push({ x: e.x, y: 1.2, z: e.z, text: e.text, color: '#ffe27a', life: 1.5, size: 34 })
          break
        case 'barrelCrash':
          this.chips(e.x, 0.3, e.z, 16, '#b97a40', 0.09, true)
          this.floaters.push({ x: e.x, y: 1, z: e.z, text: `-${e.lost}`, color: '#ff6a5a', life: 1.3, size: 34 })
          this.shake = Math.max(this.shake, 0.6)
          break
        case 'gate':
          this.floaters.push({ x: e.x, y: 1, z: e.z, text: e.text, color: e.good ? '#8fe0ff' : '#ff6a5a', life: 1.4, size: 40 })
          for (let i = 0; i < 14; i++) this.spark(e.x + (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.5, e.z, e.good ? '#7fd0ff' : '#ff6a5a')
          if (!e.good) this.shake = Math.max(this.shake, 0.4)
          break
        case 'soldierLost':
          this.shake = Math.max(this.shake, 0.25)
          break
        case 'bossStomp':
          this.shake = Math.max(this.shake, 0.45)
          break
        case 'bossDie': {
          this.shake = e.final ? 1 : 0.7
          const k = e.size
          for (let i = 0; i < 8; i++) this.glow(e.x + (Math.random() - 0.5) * 1.5 * k, (0.5 + Math.random() * 1.5) * k, e.z, (2 + Math.random() * 2) * k, 0.7, i % 2 ? '#ffd36a' : '#ff8a3a')
          this.chips(e.x, k, e.z, Math.round(40 * k), '#6fbf4a', 0.1)
          if (!e.final) this.floaters.push({ x: e.x, y: 1.6, z: e.z, text: 'MINI-BOSS DOWN!', color: '#ffe27a', life: 1.6, size: 30 })
          break
        }
        case 'bossCharge':
          this.shake = Math.max(this.shake, 0.3)
          for (let i = 0; i < 6; i++) this.glow(e.x + (Math.random() - 0.5), 0.3, e.z, 0.8, 0.5, '#c9b28a', 1.5, 0.5)
          break
        case 'bossSpawn':
          this.chips(e.x, 0.8, e.z - 0.5, 10, '#8fbf3a', 0.07)
          this.glow(e.x, 0.8, e.z - 0.5, 1.2, 0.4, '#b8ff5a')
          break
        case 'bossAwake':
          if (e.final) this.shake = Math.max(this.shake, 0.5)
          break
        case 'grenadeBoom': {
          const r = GRENADE.radius
          this.shake = Math.max(this.shake, 0.85)
          this.glow(e.x, 0.4, e.z, r * 1.6, 0.18, '#ffd890', 1.3)
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2
            this.glow(e.x + Math.cos(a) * r * 0.6, 0.3 + Math.random() * 0.5, e.z + Math.sin(a) * r * 0.6, 0.5 + Math.random() * 0.35, 0.5, i % 2 ? '#c8781e' : '#b8401a', 1.7, 0.8)
          }
          for (let i = 0; i < 16; i++) this.spark(e.x, 0.4, e.z, '#ffd36a')
          this.chips(e.x, 0.2, e.z, 18, '#6a5a44', 0.06, true)
          if (e.kills >= 3) this.floaters.push({ x: e.x, y: 1.4, z: e.z, text: `BOOM! ×${e.kills}`, color: '#ffb43a', life: 1.4, size: 38 })
          break
        }
        case 'combo': {
          const hot = e.count >= 50
          // Anchored just ahead of the squad, so it reads in the middle of the screen, not up in the HUD.
          this.floaters.push({ x: s.squad.x * 0.5, y: 1.4, z: s.squad.z + 3.2, text: `×${e.count} COMBO!`, color: hot ? '#ff7a2a' : '#ffd36a', life: 1.6, size: hot ? 44 : 36, follow: true })
          this.glow(e.x, 0.8, e.z, 1.6, 0.45, hot ? '#ff7a2a' : '#ffd36a')
          break
        }
      }
    }
  }

  private glow(x: number, y: number, z: number, size: number, life: number, color: string, grow = 1.5, vy = 0, vz = 0) {
    if (this.fx.length >= MAX_FX) this.fx.shift()
    this.fx.push({ x, y, z, vx: 0, vy, vz, size, grow, life, max: life, color: new THREE.Color(color) })
  }

  private spark(x: number, y: number, z: number, color: string) {
    if (this.fx.length >= MAX_FX) this.fx.shift()
    const a = Math.random() * Math.PI * 2
    const sp = 1 + Math.random() * 2
    this.fx.push({ x, y, z, vx: Math.cos(a) * sp, vy: 1.5 + Math.random() * 2, vz: Math.sin(a) * sp, size: 0.1, grow: 0, life: 0.6, max: 0.6, color: new THREE.Color(color) })
  }

  private chips(x: number, y: number, z: number, n: number, color: string, size: number, planks = false) {
    for (let i = 0; i < n; i++) {
      if (this.debris.length >= MAX_DEBRIS) this.debris.shift()
      const a = Math.random() * Math.PI * 2
      const sp = 0.8 + Math.random() * 2.2
      const c = new THREE.Color(color).multiplyScalar(0.8 + Math.random() * 0.4)
      this.debris.push({
        x, y, z,
        vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 1.5 + Math.random() * 3,
        sx: size, sy: size, sz: planks ? size * 3.5 : size,
        rx: Math.random() * 6, ry: Math.random() * 6, spin: (Math.random() - 0.5) * 14,
        life: 0.9 + Math.random() * 0.4, max: 1.3, color: c,
      })
    }
  }

  // ---- per frame ----------------------------------------------------------------

  draw(s: GameState, dt: number) {
    this.time += dt
    this.sinceShot += dt
    this.adaptResolution(dt)
    const { squad } = s

    // Camera: behind and above the squad, drifting with it sideways.
    this.camX += (squad.x * 0.4 - this.camX) * Math.min(1, dt * 4)
    this.shake = Math.max(0, this.shake - dt * 2.2)
    const sh = this.shake * this.shake * 0.12
    const cz = -(squad.z - CAM_BACK)
    this.camera.position.set(this.camX + (Math.random() - 0.5) * sh, CAM_HEIGHT + (Math.random() - 0.5) * sh, cz)
    this.camera.lookAt(this.camX * 0.7, 0, -(squad.z + 3.8))
    this.sky.position.copy(this.camera.position)
    this.mountains.position.set(this.camera.position.x * 0.8, 0, cz)

    let shadows = 0
    const shadow = (x: number, z: number, size: number) => {
      if (shadows >= MAX_SHADOWS) return
      compose(_m, x, 0.012, -z, 0, 0, 0, size, 1, size * 0.8)
      this.shadows.setMatrixAt(shadows++, _m)
    }

    this.drawSquad(s, dt, shadow)
    this.volley = false
    this.drawZombies(s, dt, shadow)
    this.drawBosses(s, dt, shadow)
    this.drawGates(s)
    this.drawBarrels(s, shadow)
    this.drawBullets(s)
    this.drawGrenades(s, shadow)
    this.drawFx(dt)
    this.drawDebris(dt)

    this.shadows.count = shadows
    this.shadows.instanceMatrix.needsUpdate = true

    this.gl.render(this.scene, this.camera)
    this.drawOverlay(s, dt)
  }

  /**
   * Drop resolution only if the device is genuinely struggling: under ~24fps for a few seconds, after the first
   * seconds of shader warm-up. A phone in Low Power Mode runs at a steady 30fps, which is fine and must not blur.
   */
  private adaptResolution(dt: number) {
    if (dt <= 0 || this.time < 3) return
    if (dt > 1 / 24) this.slowTime += dt
    else this.slowTime = Math.max(0, this.slowTime - dt)
    const floor = Math.min(1.5, this.maxPixelRatio)
    if (this.slowTime > 3 && this.pixelRatio > floor) {
      this.pixelRatio = Math.max(floor, this.pixelRatio - 0.25)
      this.gl.setPixelRatio(this.pixelRatio)
      this.gl.setSize(this.W, this.H, false)
      this.slowTime = 0
    }
  }

  private drawSquad(s: GameState, dt: number, shadow: (x: number, z: number, size: number) => void) {
    const { squad } = s
    // Effects attached to the squad move with it, so they don't drift back toward the camera and bloom.
    this.squadVz = dt > 0 ? (squad.z - this.lastSquadZ) / dt : 0
    this.lastSquadZ = squad.z
    const n = Math.min(squad.count, MAX_SOLDIERS)
    const half = squadHalfWidth(squad.count)
    const scale = 0.44 - Math.min(1, n / 60) * 0.12

    // Soldiers who just fell: puff where they stood.
    if (n < this.squadSlots.length) {
      for (let i = n; i < this.squadSlots.length; i++) {
        const sl = this.squadSlots[i]
        this.glow(sl.x, 0.25, sl.z, 0.32, 0.5, '#6c7a8c', 1.2, 0.8, this.squadVz)
        this.chips(sl.x, 0.2, sl.z, 3, '#2f78e6', 0.045)
      }
      this.squadSlots.length = n
    }
    if (squad.weapon !== this.lastWeapon) {
      this.lastWeapon = squad.weapon
      this.squadSlots.forEach((sl, i) => i % 4 === 0 && this.glow(sl.x, 0.3, sl.z, 0.45, 0.45, WEAPONS[squad.weapon].color, 1.5, 0, this.squadVz))
    }
    const gained = squad.count > this.lastCount
    this.lastCount = squad.count

    const gunColor = _c.set(WEAPONS[squad.weapon].color)
    this.gunMat.color.copy(gunColor)
    this.gunMat.emissive.copy(gunColor).multiplyScalar(0.25 + Math.max(0, 0.6 - this.sinceShot * 6))
    const recoil = Math.max(0, 1 - this.sinceShot * 14)
    const steer = Math.max(-1, Math.min(1, (squad.targetX - squad.x) * 2))

    for (let i = 0; i < n; i++) {
      const r = half * Math.sqrt((i + 0.5) / n)
      const th = i * 2.39996
      const tx = squad.x + r * Math.cos(th)
      const tz = squad.z + r * Math.sin(th) * 0.75
      let sl = this.squadSlots[i]
      if (!sl) {
        sl = { x: tx, z: tz, scale: gained ? 0 : 1 }
        this.squadSlots[i] = sl
        if (gained && i % 3 === 0) this.glow(tx, 0.2, tz, 0.4, 0.35, '#9fe8ff', 1.5, 0, this.squadVz)
      }
      const k = Math.min(1, dt * 10)
      sl.x += (tx - sl.x) * k
      sl.z += (tz - sl.z) * k
      sl.z = Math.max(sl.z, squad.z - 1) // never trail far behind
      sl.scale = Math.min(1, sl.scale + dt * 5)
      // Pop in with a little overshoot.
      const pop = sl.scale < 1 ? Math.sin(sl.scale * Math.PI * 0.75) * 1.25 : 1
      const sc = scale * pop
      const ph = this.time * 13 + i * 1.7
      const bob = Math.abs(Math.sin(ph)) * 0.025
      compose(_m, sl.x, bob, -sl.z, -0.12, -steer * 0.25, steer * 0.06, sc)
      this.soldierBody.setMatrixAt(i, _m)
      // Gun, with recoil kick back toward the camera.
      _m2.makeTranslation(0.055, 0.56, -0.3 + recoil * 0.07)
      this.soldierGun.setMatrixAt(i, _m2.premultiply(_m))
      for (let side = 0; side < 2; side++) {
        const sw = Math.sin(ph + side * Math.PI) * 0.7
        compose(_m2, side ? 0.1 : -0.1, 0.37, 0, sw, 0, 0, 1)
        this.soldierLegs.setMatrixAt(i * 2 + side, _m2.premultiply(_m))
      }
      shadow(sl.x, sl.z, sc * 0.9)
      // Muzzle flash on the front rank.
      if (this.volley && i < 8) {
        _v.set(0.055, 0.6, -0.62).applyMatrix4(_m)
        this.glow(_v.x, _v.y, -_v.z, 0.16 + Math.random() * 0.08, 0.06, WEAPONS[squad.weapon].color, 0.5)
      }
    }
    this.soldierBody.count = n
    this.soldierGun.count = n
    this.soldierLegs.count = n * 2
    this.soldierBody.instanceMatrix.needsUpdate = true
    this.soldierGun.instanceMatrix.needsUpdate = true
    this.soldierLegs.instanceMatrix.needsUpdate = true
  }

  private drawZombies(s: GameState, dt: number, shadow: (x: number, z: number, size: number) => void) {
    const camZ = s.squad.z - CAM_BACK
    let n = 0
    const put = (x: number, z: number, look: number, skin: number, flash: number, ph: number, awake: boolean, fall: number, sink: number, size: number) => {
      if (n >= MAX_ZOMBIES) return
      const sway = awake ? Math.sin(ph) * 0.13 : Math.sin(ph * 0.3) * 0.05
      compose(_m, x, -sink, -z, -fall, Math.sin(ph * 0.5) * 0.15, sway, size)
      this.zSkin.setMatrixAt(n, _m)
      this.zShirt.setMatrixAt(n, _m)
      const bright = 1 + flash * 2.2
      this.zSkin.setColorAt(n, _c.copy(ZOMBIE_SKINS[skin % ZOMBIE_SKINS.length]).multiplyScalar(bright))
      this.zShirt.setColorAt(n, _c.copy(ZOMBIE_SHIRTS[look % ZOMBIE_SHIRTS.length]).multiplyScalar(bright))
      for (let side = 0; side < 2; side++) {
        const sw = awake && fall === 0 ? Math.sin(ph + side * Math.PI) * 0.55 : 0
        compose(_m2, side ? 0.1 : -0.1, 0.37, 0, sw, 0, 0, 1)
        this.zLegs.setMatrixAt(n * 2 + side, _m2.premultiply(_m))
        this.zLegs.setColorAt(n * 2 + side, _c.setScalar(bright))
      }
      if (sink < 0.1) shadow(x, z, size * 0.9)
      n++
    }
    for (const zb of s.zombies) {
      if (zb.dead) continue
      const dz = zb.z - camZ
      if (dz < 0 || dz > VIEW_DIST) continue
      const size = 0.38 + hash(zb.id) * 0.06
      put(zb.x, zb.z, zb.look + zb.id, zb.id, zb.flash, this.time * 7 + zb.id, zb.awake, 0, 0, size)
    }
    // Falling corpses, then a ghost puff as they sink away.
    for (const c of this.corpses) {
      c.t += dt
      const fall = Math.min(1, c.t / 0.3) * (Math.PI / 2) * 0.95
      const sink = Math.max(0, c.t - 0.45) * 0.9
      if (c.t > 0.3 && c.t - dt <= 0.3) {
        this.glow(c.x, 0.25, c.z, 0.55, 0.7, '#9aa8b8', 1.4, 0.9)
        this.glow(c.x, 0.15, c.z, 0.35, 0.35, '#c8d2de', 1)
      }
      put(c.x + c.dir * c.t * 0.1, c.z + Math.min(c.t, 0.3) * 0.8, c.look, c.skin, Math.max(0, 1 - c.t * 5), 0, false, fall, sink, 0.4)
    }
    this.corpses = this.corpses.filter((c) => c.t < 0.85)
    for (const mesh of [this.zSkin, this.zShirt]) {
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    this.zLegs.count = n * 2
    this.zLegs.instanceMatrix.needsUpdate = true
    if (this.zLegs.instanceColor) this.zLegs.instanceColor.needsUpdate = true
  }

  private makeBoss(b: Boss): BossView {
    const R = this.bossRes
    const look = BOSS_LOOK[b.kind]
    const skin = new THREE.MeshLambertMaterial({ vertexColors: true, color: look.skin })
    const shirtMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: look.shirt })
    const fistMat = new THREE.MeshLambertMaterial({ color: look.skin })
    const group = new THREE.Group()
    const body = new THREE.Group()
    const shirt = new THREE.Mesh(this.zShirt.geometry, shirtMat)
    shirt.scale.set(...look.belly)
    shirt.position.y = -0.06
    body.add(new THREE.Mesh(this.zSkin.geometry, skin), shirt)
    const armL = new THREE.Group()
    const armR = new THREE.Group()
    for (const [arm, x] of [[armL, -0.27], [armR, 0.27]] as const) {
      const fist = new THREE.Mesh(R.fist, fistMat)
      fist.position.set(0, -0.05, 0.36)
      if (b.kind === 'tank') fist.scale.setScalar(1.4)
      arm.add(fist)
      arm.position.set(x, 0.64, 0)
      body.add(arm)
    }
    for (const x of [-0.075, 0.075]) {
      const eye = new THREE.Mesh(R.eye, R.eyeMat)
      eye.position.set(x, 0.93, 0.19)
      body.add(eye)
    }
    if (b.kind === 'charger')
      for (const side of [-1, 1]) {
        const horn = new THREE.Mesh(R.horn, R.boneMat)
        horn.position.set(side * 0.13, 1.08, 0.04)
        horn.rotation.z = -side * 0.6
        body.add(horn)
      }
    if (b.kind === 'tank') {
      const helm = new THREE.Mesh(R.helm, R.metalMat)
      helm.position.y = 0.92
      body.add(helm)
      for (const side of [-1, 1]) {
        const pad = new THREE.Mesh(R.pad, R.metalMat)
        pad.position.set(side * 0.27, 0.74, 0)
        pad.rotation.z = -side * 0.35
        body.add(pad)
      }
    }
    if (b.kind === 'brood')
      for (let i = 0; i < 7; i++) {
        const p = new THREE.Mesh(R.pustule, R.pustuleMat)
        const a = (i / 7) * Math.PI * 1.6 - Math.PI * 0.3
        p.position.set(Math.sin(a) * 0.36, 0.42 + (i % 3) * 0.09, Math.cos(a) * 0.3)
        p.scale.setScalar(0.8 + (i % 3) * 0.3)
        body.add(p)
      }
    const legL = new THREE.Mesh(R.legGeo, R.legMat)
    const legR = new THREE.Mesh(R.legGeo, R.legMat)
    legL.position.set(-0.1, 0.36, 0)
    legR.position.set(0.1, 0.36, 0)
    const legW = b.kind === 'tank' || b.kind === 'brood' ? 1.7 : 1.4
    legL.scale.set(legW, 1, legW)
    legR.scale.set(legW, 1, legW)
    group.add(body, legL, legR)
    this.scene.add(group)
    const view: BossView = { group, body, armL, armR, legL, legR, mats: [skin, shirtMat, fistMat], death: -1 }
    this.bosses.set(b.id, view)
    return view
  }

  private removeBoss(id: number, v: BossView) {
    this.scene.remove(v.group)
    for (const m of v.mats) m.dispose()
    this.bosses.delete(id)
  }

  private drawBosses(s: GameState, dt: number, shadow: (x: number, z: number, size: number) => void) {
    const camZ = s.squad.z - CAM_BACK
    for (const b of s.bosses) {
      const dz = b.z - camZ
      let v = this.bosses.get(b.id)
      if (!v) {
        if (b.dead || dz > VIEW_DIST + 4) continue
        v = this.makeBoss(b)
      }
      if (b.dead && v.death < 0) v.death = 0
      const size = 2.3 * b.size
      let fall = 0
      let sink = 0
      if (v.death >= 0) {
        v.death += dt
        fall = Math.min(1, v.death / 0.8) * (Math.PI / 2) * 0.9
        sink = Math.max(0, v.death - 1) * 1.2
        if (sink > 3 * b.size) {
          this.removeBoss(b.id, v)
          continue
        }
      }
      const alive = v.death < 0
      const walk = b.awake && !b.attacking && alive
      const charging = b.charging > 0 && alive
      const ph = this.time * (charging ? 12 : 4.5) + b.id
      v.group.position.set(b.x, -sink, -b.z)
      // Chargers lean into the run; everyone else sways.
      v.group.rotation.set(-fall + (charging ? 0.35 : 0), 0, walk ? Math.sin(ph) * 0.06 : 0)
      v.group.scale.setScalar(size)
      const stride = charging ? 0.8 : 0.45
      v.legL.rotation.x = walk ? Math.sin(ph) * stride : 0
      v.legR.rotation.x = walk ? -Math.sin(ph) * stride : 0
      const smash = b.attacking && alive ? Math.max(0, Math.sin(this.time * 9 + b.id)) : 0
      v.armL.rotation.x = -smash * 1.1
      v.armR.rotation.x = -smash * 1.1
      v.body.position.y = walk ? Math.abs(Math.sin(ph)) * 0.04 : 0
      // The Broodmother pulses before she spawns.
      if (b.kind === 'brood' && alive) v.body.scale.setScalar(1 + Math.max(0, b.timer - 1.7) * 0.15)
      for (const m of v.mats) m.emissive.setRGB(b.flash * 0.22, b.flash * 0.1, b.flash * 0.06) // warm, faint: it is hit constantly
      if (sink < 0.2) shadow(b.x, b.z, size * 0.8)
      if (charging && Math.random() < 0.3) this.glow(b.x + (Math.random() - 0.5) * 0.6, 0.1, b.z + 0.3, 0.5, 0.4, '#c9b28a', 1.5, 0.4)
    }
  }

  private drawGrenades(s: GameState, shadow: (x: number, z: number, size: number) => void) {
    let n = 0
    for (const g of s.thrown) {
      if (n >= 8) break
      const t = Math.min(1, g.t)
      const x = g.x0 + (g.x - g.x0) * t
      const z = g.z0 + (g.z - g.z0) * t
      const y = 0.45 + 2.4 * t * (1 - t) - 0.35 * t
      compose(_m, x, y, -z, t * 14, t * 9, 0, 1, 1, 1)
      this.grenadeMesh.setMatrixAt(n++, _m)
      shadow(x, z, 0.14)
      if (t > 0.2 && Math.random() < 0.25) this.glow(x, y, z, 0.1, 0.22, '#8a8270', 1.6, 0.2)
    }
    this.grenadeMesh.count = n
    this.grenadeMesh.instanceMatrix.needsUpdate = true
  }

  private drawGates(s: GameState) {
    const camZ = s.squad.z - CAM_BACK
    for (const g of s.gates) {
      const dz = g.z - camZ
      let view = this.gates.get(g.id)
      if (g.passed || dz < -1) {
        if (view) {
          this.scene.remove(view.group)
          view.label.dispose()
          view.panelMat.dispose()
          this.gates.delete(g.id)
        }
        continue
      }
      if (dz > VIEW_DIST + 4) continue
      if (!view) view = this.makeGate(g)
      view.group.position.x = (g.x0 + g.x1) / 2
      const v = Math.round(g.value)
      const sign = g.op === 'mul' ? 2 : v >= 0 ? 1 : -1
      if (sign !== view.sign) {
        view.sign = sign
        view.panelMat.color.set(sign === 2 ? '#ffb81c' : sign === 1 ? '#1f8bff' : '#ff3324')
      }
      view.label.draw(g.op === 'mul' ? `×${v}` : v >= 0 ? `+${v}` : `${v}`)
      view.panelMat.opacity = 0.6 + g.flash * 0.25
      const pulse = 1 + g.flash * 0.04
      view.panel.scale.set((g.x1 - g.x0 - 0.06) * pulse, 1.0 * pulse, 1)
    }
  }

  private makeGate(g: GameState['gates'][number]) {
    const r = this.res
    const group = new THREE.Group()
    const w = g.x1 - g.x0
    group.position.set((g.x0 + g.x1) / 2, 0, -g.z)
    for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) {
      const post = new THREE.Mesh(r.post, r.postMat)
      post.position.set(x, 0.575, 0)
      group.add(post)
    }
    const bar = new THREE.Mesh(r.bar, r.postMat)
    bar.scale.x = w
    bar.position.y = 1.13
    group.add(bar)
    const panelMat = new THREE.MeshBasicMaterial({ color: '#3d9bff', transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
    const panel = new THREE.Mesh(r.plane, panelMat)
    panel.position.y = 0.58
    group.add(panel)
    const label = new Label(512, 256)
    const lw = Math.min(w * 0.85, 1.4)
    const text = new THREE.Mesh(r.plane, new THREE.MeshBasicMaterial({ map: label.texture, transparent: true, depthWrite: false }))
    text.scale.set(lw, lw / 2, 1)
    text.position.set(0, 0.62, 0.02)
    text.renderOrder = 2
    group.add(text)
    this.scene.add(group)
    const view: GateView = { group, panel, panelMat, label, sign: 0 }
    this.gates.set(g.id, view)
    // The label material holds the texture; dispose both with the label.
    const origDispose = label.dispose.bind(label)
    label.dispose = () => {
      origDispose()
      ;(text.material as THREE.Material).dispose()
    }
    return view
  }

  private drawBarrels(s: GameState, shadow: (x: number, z: number, size: number) => void) {
    const camZ = s.squad.z - CAM_BACK
    const next = WEAPONS[Math.min(WEAPONS.length - 1, s.squad.weapon + 1)]
    for (const b of s.barrels) {
      const dz = b.z - camZ
      let view = this.barrels.get(b.id)
      if (b.broken || dz < -1) {
        if (view) {
          this.scene.remove(view.group)
          view.label.dispose()
          view.group.traverse((o) => {
            if (o instanceof THREE.Mesh && o.userData.own) (o.material as THREE.Material).dispose()
          })
          this.barrels.delete(b.id)
        }
        continue
      }
      if (dz > VIEW_DIST + 4) continue
      if (!view) view = this.makeBarrel(b)
      const hp = Math.ceil(b.hp)
      if (hp !== view.hpShown) {
        view.hpShown = hp
        view.label.draw(String(hp))
      }
      // Wobble when hit.
      const punch = 1 + b.flash * 0.1
      view.body.scale.set(1.2 * punch, 1.2 / punch, 1.2 * punch)
      view.body.rotation.z = Math.sin(this.time * 40) * b.flash * 0.05
      view.reward.position.y = 1.1 + Math.sin(this.time * 3 + b.id) * 0.06
      if (b.reward.kind === 'weapon') {
        view.reward.rotation.y = Math.sin(this.time * 1.6 + b.id) * 0.5
        const m = (view.reward as THREE.Mesh).material as THREE.MeshLambertMaterial
        m.color.set(next.color)
        m.emissive.set(next.color).multiplyScalar(0.35)
      }
      ;(view.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(this.time * 5) * 0.15
      shadow(b.x, b.z, 0.8)
    }
  }

  private makeBarrel(b: GameState['barrels'][number]) {
    const r = this.res
    const group = new THREE.Group()
    group.position.set(b.x, 0, -b.z)
    const body = new THREE.Group()
    body.add(new THREE.Mesh(r.barrel, r.barrelMats), new THREE.Mesh(r.hoops, r.hoopMat))
    body.scale.setScalar(1.2)
    group.add(body)
    const label = new Label(512, 256)
    const lm = new THREE.MeshBasicMaterial({ map: label.texture, transparent: true, depthWrite: false })
    const text = new THREE.Mesh(r.plane, lm)
    text.userData.own = true
    text.scale.set(0.62, 0.31, 1)
    text.position.set(0, 0.36, 0.37)
    text.renderOrder = 2
    group.add(text)
    let reward: THREE.Object3D
    if (b.reward.kind === 'weapon') {
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, color: '#ffffff' })
      reward = new THREE.Mesh(r.pickup, mat)
      reward.userData.own = true
      reward.scale.setScalar(0.85)
    } else {
      const tl = new Label(512, 256)
      tl.draw(`+${b.reward.n}`, '#8dff7a')
      const tm = new THREE.MeshBasicMaterial({ map: tl.texture, transparent: true, depthWrite: false })
      reward = new THREE.Mesh(r.plane, tm)
      reward.userData.own = true
      reward.scale.set(0.7, 0.35, 1)
      const orig = label.dispose.bind(label)
      label.dispose = () => {
        orig()
        tl.dispose()
      }
    }
    reward.position.y = 1.1
    group.add(reward)
    const ringMat = new THREE.MeshBasicMaterial({
      map: r.dot,
      color: b.reward.kind === 'weapon' ? '#ffd36a' : '#7dff8a',
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(r.plane, ringMat)
    ring.userData.own = true
    ring.scale.setScalar(1.1)
    ring.position.set(0, 1.05, -0.05)
    ring.renderOrder = 1
    group.add(ring)
    this.scene.add(group)
    const view: BarrelView = { group, body, label, reward, ring, hpShown: -1 }
    this.barrels.set(b.id, view)
    return view
  }

  private drawBullets(s: GameState) {
    this.bulletMat.color.set(WEAPONS[s.squad.weapon].color).multiplyScalar(1.4)
    let n = 0
    for (const b of s.bullets) {
      if (n >= MAX_BULLETS) break
      const len = Math.min(0.9, b.z - b.z0 + 0.1)
      compose(_m, b.x, 0.22, -(b.z - len / 2), 0, 0, 0, 1, 1, len)
      this.bullets.setMatrixAt(n++, _m)
    }
    this.bullets.count = n
    this.bullets.instanceMatrix.needsUpdate = true
  }

  private drawFx(dt: number) {
    const q = this.camera.quaternion
    let n = 0
    for (const f of this.fx) {
      f.life -= dt
      if (f.life <= 0) continue
      f.x += f.vx * dt
      f.y += f.vy * dt
      f.z += f.vz * dt
      if (f.grow === 0) f.vy -= 9 * dt
      const t = 1 - f.life / f.max
      const size = f.size * (1 + t * f.grow)
      _p.set(f.x, f.y, -f.z)
      _s.set(size, size, size)
      _m.compose(_p, q, _s)
      this.fxMesh.setMatrixAt(n, _m)
      this.fxMesh.setColorAt(n, _c.copy(f.color).multiplyScalar(1 - t))
      n++
    }
    this.fx = this.fx.filter((f) => f.life > 0)
    this.fxMesh.count = n
    this.fxMesh.instanceMatrix.needsUpdate = true
    if (this.fxMesh.instanceColor) this.fxMesh.instanceColor.needsUpdate = true
  }

  private drawDebris(dt: number) {
    let n = 0
    for (const d of this.debris) {
      d.life -= dt
      if (d.life <= 0) continue
      d.vy -= 11 * dt
      d.x += d.vx * dt
      d.y += d.vy * dt
      d.z += d.vz * dt
      d.rx += d.spin * dt
      if (d.y < d.sy / 2) {
        d.y = d.sy / 2
        d.vy *= -0.3
        d.vx *= 0.6
        d.vz *= 0.6
        d.spin *= 0.6
      }
      const k = Math.min(1, d.life / 0.3)
      compose(_m, d.x, d.y, -d.z, d.rx, d.ry, 0, d.sx * k, d.sy * k, d.sz * k)
      this.debrisMesh.setMatrixAt(n, _m)
      this.debrisMesh.setColorAt(n, d.color)
      n++
    }
    this.debris = this.debris.filter((d) => d.life > 0)
    this.debrisMesh.count = n
    this.debrisMesh.instanceMatrix.needsUpdate = true
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true
  }

  // ---- 2D overlay: squad count, floating text, boss bar ---------------------------------

  private toScreen(x: number, y: number, z: number) {
    _v.set(x, y, -z).project(this.camera)
    return { sx: ((_v.x + 1) / 2) * this.W, sy: ((1 - _v.y) / 2) * this.H, behind: _v.z > 1 }
  }

  private drawOverlay(s: GameState, dt: number) {
    const g = this.octx
    g.clearRect(0, 0, this.W, this.H)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'

    if (s.squad.count > 0) {
      const half = squadHalfWidth(s.squad.count)
      const p = this.toScreen(s.squad.x, 0.62, s.squad.z + half * 0.8)
      const text = String(s.squad.count)
      g.font = '900 22px Inter, system-ui, sans-serif'
      const w = Math.max(46, g.measureText(text).width + 24)
      const h = 32
      const y = p.sy - 22
      roundRect(g, p.sx - w / 2, y - h / 2, w, h, 16)
      g.fillStyle = 'rgba(28,86,200,0.94)'
      g.fill()
      g.lineWidth = 2.5
      g.strokeStyle = '#fff'
      g.stroke()
      g.fillStyle = '#fff'
      g.fillText(text, p.sx, y + 1)
    }

    for (const f of this.floaters) {
      f.life -= dt
      f.y += dt * 0.9
      if (f.follow) f.z += this.squadVz * dt
      const p = this.toScreen(f.x, f.y, f.z)
      if (p.behind) continue
      const age = 1.5 - f.life
      const pop = age < 0.15 ? 0.6 + (age / 0.15) * 0.6 : age < 0.25 ? 1.2 - ((age - 0.15) / 0.1) * 0.2 : 1
      const size = f.size * pop
      g.globalAlpha = Math.min(1, f.life * 2.5)
      g.font = `900 ${size}px Inter, system-ui, sans-serif`
      g.lineWidth = size * 0.18
      g.strokeStyle = 'rgba(0,0,0,0.75)'
      g.strokeText(f.text, p.sx, p.sy)
      g.fillStyle = f.color
      g.fillText(f.text, p.sx, p.sy)
    }
    g.globalAlpha = 1
    this.floaters = this.floaters.filter((f) => f.life > 0)

    drawBossBars(g, s, this.W)
  }

  dispose() {
    for (const v of this.gates.values()) v.label.dispose()
    for (const v of this.barrels.values()) v.label.dispose()
    for (const d of this.disposables) d.dispose()
    this.gl.dispose()
    this.gl.forceContextLoss()
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}
