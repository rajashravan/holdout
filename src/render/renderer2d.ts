// Draws a GameState onto a 2D canvas with a simple perspective camera behind the squad.
import { squadHalfWidth, type Boss, type GameEvent, type GameState, type Zombie } from '../engine/game'
import { WEAPONS } from '../engine/weapons'
import { drawBossBars, roundRect } from './hud'

const CAM_BACK = 4.6 // camera sits this far behind the squad
const DRAW_DIST = 60
const FADE_DIST = 12 // things fade in over the last stretch before DRAW_DIST

interface Particle { x: number; z: number; y: number; vx: number; vy: number; vz: number; life: number; max: number; color: string; size: number }
interface Floater { x: number; z: number; y: number; text: string; color: string; life: number; big: boolean }

const ZOMBIE_LOOKS = [
  { skin: '#8fa57c', shirt: '#5d6f8a', pants: '#3b3a45' },
  { skin: '#9aaa83', shirt: '#8a5a4a', pants: '#2f3b4a' },
  { skin: '#7d9670', shirt: '#c9c2a8', pants: '#4a3c30' },
  { skin: '#a3b08a', shirt: '#4f7a6a', pants: '#36323a' },
  { skin: '#8a9c78', shirt: '#7b4f6e', pants: '#2c2c34' },
  { skin: '#95a785', shirt: '#b08b4f', pants: '#3e4652' },
  { skin: '#83977a', shirt: '#4a5568', pants: '#57463a' },
  { skin: '#9fb091', shirt: '#9b3f3f', pants: '#30343c' },
]

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

export class Renderer2D {
  private ctx: CanvasRenderingContext2D
  private W = 0
  private H = 0
  private dpr = 1
  private F = 1
  private horizon = 0
  private camH = 1
  private camX = 0
  private camZ = 0
  private particles: Particle[] = []
  private floaters: Floater[] = []
  private shake = 0
  private sky?: HTMLCanvasElement
  private time = 0

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
  }

  dispose() {
    this.particles = []
  }

  resize(width: number, height: number) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.W = width
    this.H = height
    this.canvas.width = Math.round(width * this.dpr)
    this.canvas.height = Math.round(height * this.dpr)
    this.canvas.style.width = width + 'px'
    this.canvas.style.height = height + 'px'
    // At the squad's depth the deck's half-width fills ~42% of the screen width (capped on wide screens).
    const deckHalfPx = Math.min(width * 0.42, height * 0.3)
    this.F = deckHalfPx * CAM_BACK
    this.horizon = height * 0.17
    this.camH = ((height * 0.8 - this.horizon) * CAM_BACK) / this.F
    this.sky = undefined
  }

  /** Pixels per world unit at this depth ahead of the camera. */
  private k(dz: number) {
    return this.F / dz
  }

  private project(x: number, z: number, y = 0) {
    const dz = Math.max(0.2, z - this.camZ)
    const k = this.F / dz
    return { sx: this.W / 2 + (x - this.camX) * k, sy: this.horizon + (this.camH - y) * k, k, dz }
  }

  private fade(dz: number) {
    return Math.max(0, Math.min(1, (DRAW_DIST - dz) / FADE_DIST))
  }

  consume(events: GameEvent[], s: GameState) {
    for (const e of events) {
      switch (e.type) {
        case 'hit':
          this.burst(e.x, e.z, 0.2, 2, WEAPONS[s.squad.weapon].color, 0.06, 0.25)
          break
        case 'zombieDie':
          this.burst(e.x, e.z, 0.15, 7, '#6fbf4a', 0.07, 0.5)
          break
        case 'barrelBreak':
          this.burst(e.x, e.z, 0.3, 26, '#c98b4a', 0.1, 0.8)
          this.burst(e.x, e.z, 0.4, 16, '#ffe27a', 0.06, 0.6)
          this.floaters.push({ x: e.x, z: e.z, y: 0.9, text: e.text, color: '#ffe27a', life: 1.6, big: true })
          break
        case 'barrelCrash':
          this.burst(e.x, e.z, 0.3, 20, '#c98b4a', 0.1, 0.8)
          this.floaters.push({ x: e.x, z: e.z, y: 0.8, text: `-${e.lost}`, color: '#ff6a5a', life: 1.4, big: true })
          this.shake = Math.max(this.shake, 0.5)
          break
        case 'gate':
          this.floaters.push({ x: e.x, z: e.z + 0.5, y: 0.7, text: e.text, color: e.good ? '#7fe3ff' : '#ff6a5a', life: 1.4, big: true })
          this.burst(e.x, e.z, 0.4, 18, e.good ? '#7fe3ff' : '#ff6a5a', 0.07, 0.6)
          break
        case 'soldierLost':
          this.burst(e.x + (Math.random() - 0.5) * 0.3, e.z, 0.15, 5, '#e2463a', 0.06, 0.5)
          this.shake = Math.max(this.shake, 0.25)
          break
        case 'grenadeBoom':
          this.burst(e.x, e.z, 0.3, 50, '#ff8a2a', 0.12, 0.8)
          this.burst(e.x, e.z, 0.5, 24, '#ffe27a', 0.09, 0.6)
          this.burst(e.x, e.z, 0.6, 14, '#5b5650', 0.16, 1.2)
          this.shake = Math.max(this.shake, 0.8)
          if (e.kills >= 3) this.floaters.push({ x: e.x, z: e.z, y: 1, text: `BOOM! ×${e.kills}`, color: '#ffb43a', life: 1.4, big: true })
          break
        case 'bossDie':
          this.burst(e.x, e.z, 1, 80, '#6fbf4a', 0.14, 1.4)
          this.burst(e.x, e.z, 1.2, 40, '#ffe27a', 0.1, 1.2)
          this.shake = 1
          break
      }
    }
  }

  private burst(x: number, z: number, y: number, n: number, color: string, size: number, life: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const sp = 0.6 + Math.random() * 1.8
      this.particles.push({ x, z, y, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 1 + Math.random() * 2.5, life: life * (0.6 + Math.random() * 0.4), max: life, color, size })
    }
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900)
  }

  draw(s: GameState, dt: number) {
    const { ctx } = this
    this.time += dt
    this.camX += (s.squad.x * 0.35 - this.camX) * Math.min(1, dt * 4)
    this.camZ = s.squad.z - CAM_BACK
    this.shake = Math.max(0, this.shake - dt * 2.5)

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    const sh = this.shake * 7
    if (sh > 0) ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh)

    this.drawBackdrop()
    this.drawForest()
    this.drawDeck()
    this.drawRails(-1)
    this.drawRails(1)

    // Painter's algorithm: everything on the deck, far to near.
    const items: { dz: number; draw: () => void }[] = []
    const near = 0.4
    for (const g of s.gates) {
      const dz = g.z - this.camZ
      if (!g.passed && dz > near && dz < DRAW_DIST) items.push({ dz, draw: () => this.drawGate(g, dz) })
    }
    for (const b of s.barrels) {
      const dz = b.z - this.camZ
      if (!b.broken && dz > near && dz < DRAW_DIST) items.push({ dz, draw: () => this.drawBarrel(b, s) })
    }
    for (const zb of s.zombies) {
      const dz = zb.z - this.camZ
      if (!zb.dead && dz > near && dz < DRAW_DIST) items.push({ dz, draw: () => this.drawZombie(zb) })
    }
    for (const b of s.bosses) {
      const dz = b.z - this.camZ
      if (!b.dead && dz > near && dz < DRAW_DIST) items.push({ dz, draw: () => this.drawBoss(b) })
    }
    for (const p of this.squadPositions(s)) items.push({ dz: p.z - this.camZ, draw: () => this.drawSoldier(p.x, p.z, p.i, s) })
    items.sort((a, b) => b.dz - a.dz)
    for (const it of items) it.draw()

    this.drawBullets(s)
    for (const g of s.thrown) {
      const t = Math.min(1, g.t)
      const p = this.project(g.x0 + (g.x - g.x0) * t, g.z0 + (g.z - g.z0) * t, 0.45 + 2.4 * t * (1 - t) - 0.35 * t)
      this.ctx.fillStyle = '#56612f'
      this.ctx.beginPath()
      this.ctx.arc(p.sx, p.sy, Math.max(2.5, 0.08 * p.k), 0, Math.PI * 2)
      this.ctx.fill()
    }
    this.drawParticles(dt)
    this.drawSquadBadge(s)
    this.drawFloaters(dt)
    drawBossBars(this.ctx, s, this.W)
  }

  // ---- scenery ---------------------------------------------------------------

  private drawBackdrop() {
    const { ctx, W, H } = this
    if (!this.sky) {
      const c = document.createElement('canvas')
      c.width = Math.round(W * this.dpr)
      c.height = Math.round(H * this.dpr)
      const g = c.getContext('2d')!
      g.scale(this.dpr, this.dpr)
      const sky = g.createLinearGradient(0, 0, 0, this.horizon + 40)
      sky.addColorStop(0, '#9cc7c9')
      sky.addColorStop(1, '#d9e8dc')
      g.fillStyle = sky
      g.fillRect(0, 0, W, H)
      // Misty ridges on the horizon.
      for (let layer = 0; layer < 3; layer++) {
        g.fillStyle = ['#a9c4b8', '#86a898', '#5f8572'][layer]
        g.beginPath()
        g.moveTo(0, this.horizon + 10)
        for (let x = 0; x <= W; x += 6) {
          const y = this.horizon - 8 - layer * -6 - 16 * Math.sin(x * 0.013 + layer * 2) - 10 * Math.sin(x * 0.041 + layer)
          g.lineTo(x, y + layer * 8)
        }
        g.lineTo(W, this.horizon + 10)
        g.closePath()
        g.fill()
      }
      // The valley far below the bridge.
      const v = g.createLinearGradient(0, this.horizon, 0, H)
      v.addColorStop(0, '#4f7a5f')
      v.addColorStop(0.4, '#2c5a3c')
      v.addColorStop(1, '#173a26')
      g.fillStyle = v
      g.fillRect(0, this.horizon, W, H - this.horizon)
      this.sky = c
    }
    ctx.drawImage(this.sky, 0, 0, W, H)
  }

  private drawForest() {
    // Pines rising from the valley on both sides, at fixed world spots so they scroll past.
    const { ctx } = this
    const spacing = 1.6
    const startRow = Math.floor((this.camZ + 1) / spacing)
    const endRow = Math.floor((this.camZ + DRAW_DIST) / spacing)
    for (let row = endRow; row >= startRow; row--) {
      for (const side of [-1, 1]) {
        for (let j = 0; j < 3; j++) {
          const seed = row * 7 + j * 3 + (side > 0 ? 1000 : 0)
          if (hash(seed) < 0.25) continue
          const z = row * spacing + hash(seed + 1) * spacing
          const x = side * (1.6 + j * 1.5 + hash(seed + 2) * 1.2)
          const dz = z - this.camZ
          if (dz < 0.8) continue
          const height = 3.2 + hash(seed + 3) * 2.2
          const base = this.project(x, z, -3.2)
          const top = this.project(x, z, -3.2 + height)
          const w = (0.45 + hash(seed + 4) * 0.3) * base.k
          const a = this.fade(dz)
          if (a <= 0) continue
          ctx.globalAlpha = a
          const shade = 0.7 + hash(seed + 5) * 0.3
          ctx.fillStyle = `rgb(${Math.round(30 * shade)},${Math.round(78 * shade)},${Math.round(52 * shade)})`
          // Three stacked triangles.
          for (let t = 0; t < 3; t++) {
            const ty = top.sy + (base.sy - top.sy) * (t * 0.25)
            const by = top.sy + (base.sy - top.sy) * (0.45 + t * 0.22)
            const hw = w * (0.55 + t * 0.25)
            ctx.beginPath()
            ctx.moveTo(top.sx, ty)
            ctx.lineTo(top.sx - hw, by)
            ctx.lineTo(top.sx + hw, by)
            ctx.closePath()
            ctx.fill()
          }
          ctx.fillStyle = 'rgba(255,255,255,0.06)'
          ctx.beginPath()
          ctx.moveTo(top.sx, top.sy)
          ctx.lineTo(top.sx - w * 0.6, top.sy + (base.sy - top.sy) * 0.6)
          ctx.lineTo(top.sx, top.sy + (base.sy - top.sy) * 0.5)
          ctx.closePath()
          ctx.fill()
        }
      }
    }
    ctx.globalAlpha = 1
  }

  private drawDeck() {
    const { ctx } = this
    const nearZ = this.camZ + 0.25
    const farZ = this.camZ + DRAW_DIST
    const nl = this.project(-1.08, nearZ)
    const nr = this.project(1.08, nearZ)
    const fl = this.project(-1.08, farZ)
    const fr = this.project(1.08, farZ)
    // Underside beam, so the deck reads as a bridge in the air.
    const bl = this.project(-1.08, nearZ, -0.25)
    const br = this.project(1.08, nearZ, -0.25)
    ctx.fillStyle = '#3a2615'
    ctx.beginPath()
    ctx.moveTo(fl.sx, fl.sy)
    ctx.lineTo(bl.sx, bl.sy)
    ctx.lineTo(br.sx, br.sy)
    ctx.lineTo(fr.sx, fr.sy)
    ctx.closePath()
    ctx.fill()

    const g = ctx.createLinearGradient(0, fl.sy, 0, nl.sy)
    g.addColorStop(0, '#8a6a4c')
    g.addColorStop(1, '#6e4f33')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(fl.sx, fl.sy)
    ctx.lineTo(fr.sx, fr.sy)
    ctx.lineTo(nr.sx, nr.sy)
    ctx.lineTo(nl.sx, nl.sy)
    ctx.closePath()
    ctx.fill()

    // Planks: alternate tones, with dark seams.
    const plank = 0.38
    const first = Math.ceil(nearZ / plank)
    const last = Math.floor((this.camZ + 40) / plank)
    for (let i = first; i <= last; i++) {
      const z0 = i * plank
      const a = this.project(-1.05, z0)
      const b = this.project(1.05, z0)
      const c = this.project(-1.05, z0 + plank)
      const d = this.project(1.05, z0 + plank)
      const tone = hash(i)
      ctx.fillStyle = `rgba(${tone > 0.5 ? '255,230,190' : '40,22,8'},${0.05 + tone * 0.07})`
      ctx.beginPath()
      ctx.moveTo(a.sx, a.sy)
      ctx.lineTo(b.sx, b.sy)
      ctx.lineTo(d.sx, d.sy)
      ctx.lineTo(c.sx, c.sy)
      ctx.closePath()
      ctx.fill()
      if (a.k > 6) {
        ctx.strokeStyle = 'rgba(30,16,6,0.45)'
        ctx.lineWidth = Math.max(0.5, a.k * 0.012)
        ctx.beginPath()
        ctx.moveTo(a.sx, a.sy)
        ctx.lineTo(b.sx, b.sy)
        ctx.stroke()
      }
    }
    // Wet sheen down the middle.
    const sheen = ctx.createLinearGradient(nl.sx, 0, nr.sx, 0)
    sheen.addColorStop(0.3, 'rgba(255,255,255,0)')
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.07)')
    sheen.addColorStop(0.7, 'rgba(255,255,255,0)')
    ctx.fillStyle = sheen
    ctx.beginPath()
    ctx.moveTo(fl.sx, fl.sy)
    ctx.lineTo(fr.sx, fr.sy)
    ctx.lineTo(nr.sx, nr.sy)
    ctx.lineTo(nl.sx, nl.sy)
    ctx.closePath()
    ctx.fill()
  }

  private drawRails(side: number) {
    const { ctx } = this
    const x = side * 1.1
    const spacing = 1.4
    const first = Math.ceil((this.camZ + 0.6) / spacing)
    const last = Math.floor((this.camZ + DRAW_DIST - 4) / spacing)
    // Top rail and rope, as polylines.
    for (const [y, color, width] of [
      [0.62, '#5a3b22', 0.05],
      [0.32, '#4a301b', 0.03],
    ] as const) {
      ctx.strokeStyle = color
      ctx.beginPath()
      let started = false
      for (let i = last; i >= first; i--) {
        const p = this.project(x, i * spacing, y)
        if (!started) ctx.moveTo(p.sx, p.sy)
        else ctx.lineTo(p.sx, p.sy)
        started = true
      }
      const near = this.project(x, this.camZ + 0.3, y)
      ctx.lineTo(near.sx, near.sy)
      ctx.lineWidth = Math.max(1, width * this.k(3))
      ctx.stroke()
    }
    for (let i = last; i >= first; i--) {
      const z = i * spacing
      const b = this.project(x, z, -0.1)
      const t = this.project(x, z, 0.7)
      const w = Math.max(1.5, 0.07 * b.k)
      ctx.globalAlpha = this.fade(b.dz)
      ctx.fillStyle = '#6b4627'
      ctx.fillRect(b.sx - w / 2, t.sy, w, b.sy - t.sy)
      ctx.fillStyle = '#8a5e36'
      ctx.fillRect(b.sx - w / 2, t.sy, w * 0.4, b.sy - t.sy)
      ctx.fillStyle = '#4a2f18'
      ctx.fillRect(b.sx - w * 0.65, t.sy - w * 0.25, w * 1.3, w * 0.45)
    }
    ctx.globalAlpha = 1
  }

  // ---- things on the deck ------------------------------------------------------

  private squadPositions(s: GameState) {
    const n = Math.min(s.squad.count, 60)
    const half = squadHalfWidth(s.squad.count)
    const out: { x: number; z: number; i: number }[] = []
    for (let i = 0; i < n; i++) {
      // Sunflower spiral packing, squashed in depth.
      const r = half * Math.sqrt((i + 0.5) / n)
      const th = i * 2.39996
      out.push({ x: s.squad.x + r * Math.cos(th), z: s.squad.z + r * Math.sin(th) * 0.7, i })
    }
    return out
  }

  private drawSoldier(x: number, z: number, i: number, s: GameState) {
    const p = this.project(x, z)
    const { ctx } = this
    const h = 0.27 * p.k
    // Glowing ring under each soldier.
    ctx.strokeStyle = 'rgba(120,255,110,0.85)'
    ctx.lineWidth = Math.max(1, h * 0.05)
    ctx.beginPath()
    ctx.ellipse(p.sx, p.sy, h * 0.32, h * 0.12, 0, 0, Math.PI * 2)
    ctx.stroke()
    const walk = Math.sin(this.time * 12 + i * 1.7)
    const w = WEAPONS[s.squad.weapon]
    this.figure(p.sx, p.sy, h, { skin: '#e0b48a', shirt: '#2c62c9', pants: '#c8362e', accent: '#f2c230', helmet: '#1f3f8a' }, walk, 'away', 0)
    // Rifle pointing up-screen (forward).
    ctx.strokeStyle = '#1b1d22'
    ctx.lineWidth = Math.max(1.2, h * 0.07)
    ctx.beginPath()
    ctx.moveTo(p.sx + h * 0.12, p.sy - h * 0.62)
    ctx.lineTo(p.sx + h * 0.14, p.sy - h * 0.98)
    ctx.stroke()
    // Muzzle flash right after a volley.
    const sinceShot = 1 / w.rate - s.squad.fireTimer
    if (sinceShot < 0.05 && i < 10) {
      ctx.fillStyle = w.color
      ctx.globalAlpha = 0.9
      ctx.beginPath()
      ctx.arc(p.sx + h * 0.14, p.sy - h * 1.02, h * 0.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }

  private drawZombie(zb: Zombie) {
    const p = this.project(zb.x, zb.z)
    const a = this.fade(p.dz)
    if (a <= 0) return
    const { ctx } = this
    ctx.globalAlpha = a
    const h = 0.3 * p.k
    const look = ZOMBIE_LOOKS[zb.look % ZOMBIE_LOOKS.length]
    const walk = zb.awake ? Math.sin(this.time * 7 + zb.id) : 0
    this.figure(p.sx, p.sy, h, { skin: look.skin, shirt: look.shirt, pants: look.pants, hair: '#2a2620' }, walk, 'toward', zb.flash)
    ctx.globalAlpha = 1
  }

  private drawBoss(b: Boss) {
    const p = this.project(b.x, b.z)
    const a = this.fade(p.dz)
    const { ctx } = this
    ctx.globalAlpha = a
    const h = 1.9 * p.k * b.size
    const stomp = b.attacking ? Math.sin(this.time * 9) : Math.sin(this.time * 4)
    const shirt = { brute: '#5a3a6e', charger: '#a8322c', brood: '#8c9a3a', tank: '#4f5660' }[b.kind]
    this.figure(p.sx, p.sy, h, { skin: '#7f9a6b', shirt, pants: '#2a2530', hair: '#1c1a17', accent: '#d64b3b' }, stomp, 'toward', b.flash, b.kind === 'brood' || b.kind === 'tank' ? 1.85 : 1.55)
    // Glowing eyes.
    ctx.fillStyle = '#ffde4a'
    for (const dx of [-0.045, 0.045]) {
      ctx.beginPath()
      ctx.arc(p.sx + dx * h, p.sy - h * 0.9, h * 0.014, 0, Math.PI * 2)
      ctx.fill()
    }
    // Health bar over its head.
    const bw = h * 0.6
    const by = p.sy - h * 1.08
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(p.sx - bw / 2, by, bw, h * 0.035)
    ctx.fillStyle = '#e2463a'
    ctx.fillRect(p.sx - bw / 2, by, (bw * b.hp) / b.maxHp, h * 0.035)
    ctx.globalAlpha = 1
  }

  /** A chunky little person. `facing` 'away' shows the back (our squad), 'toward' shows the front with arms out (zombies). */
  private figure(
    x: number,
    y: number,
    h: number,
    c: { skin: string; shirt: string; pants: string; hair?: string; accent?: string; helmet?: string },
    walk: number,
    facing: 'away' | 'toward',
    flash: number,
    bulk = 1,
  ) {
    const { ctx } = this
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
    ctx.beginPath()
    ctx.ellipse(x, y, h * 0.2 * bulk, h * 0.06 * bulk, 0, 0, Math.PI * 2)
    ctx.fill()
    const legW = h * 0.09 * bulk
    const hip = y - h * 0.46
    // Legs.
    ctx.fillStyle = c.pants
    for (const side of [-1, 1]) {
      const lift = Math.max(0, walk * side) * h * 0.06
      ctx.fillRect(x + side * h * 0.06 * bulk - legW / 2, hip, legW, h * 0.46 - lift)
    }
    // Torso.
    const tw = h * 0.3 * bulk
    const top = y - h * 0.8
    ctx.fillStyle = c.shirt
    roundRect(ctx, x - tw / 2, top, tw, hip - top + h * 0.04, h * 0.06)
    ctx.fill()
    if (c.accent) {
      ctx.fillStyle = c.accent
      ctx.fillRect(x - tw / 2, hip - h * 0.04, tw, h * 0.045)
    }
    // Arms.
    ctx.fillStyle = facing === 'toward' ? c.skin : c.shirt
    const armW = h * 0.075 * bulk
    for (const side of [-1, 1]) {
      const ax = x + side * (tw / 2 + armW * 0.3)
      if (facing === 'toward') {
        // Arms reaching out at the viewer: short and low, swinging.
        const reach = h * (0.22 + 0.04 * walk * side)
        ctx.fillRect(ax - armW / 2, top + h * 0.05, armW, reach)
        ctx.beginPath()
        ctx.arc(ax, top + h * 0.05 + reach, armW * 0.7, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.fillRect(ax - armW / 2, top + h * 0.03, armW, h * 0.28)
      }
    }
    // Head.
    const hr = h * 0.1 * Math.sqrt(bulk)
    const hy = top - hr * 0.85
    ctx.fillStyle = c.skin
    ctx.beginPath()
    ctx.arc(x, hy, hr, 0, Math.PI * 2)
    ctx.fill()
    if (facing === 'away') {
      ctx.fillStyle = c.helmet ?? c.hair ?? '#222'
      ctx.beginPath()
      ctx.arc(x, hy - hr * 0.1, hr * 1.05, Math.PI * 1.0, Math.PI * 2.0)
      ctx.fill()
      ctx.fillRect(x - hr * 1.05, hy - hr * 0.15, hr * 2.1, hr * 0.5)
    } else {
      ctx.fillStyle = c.hair ?? '#222'
      ctx.beginPath()
      ctx.arc(x, hy - hr * 0.2, hr * 0.95, Math.PI * 1.1, Math.PI * 1.9)
      ctx.fill()
      if (h > 14) {
        ctx.fillStyle = '#1a1a1a'
        ctx.fillRect(x - hr * 0.45, hy - hr * 0.05, hr * 0.25, hr * 0.2)
        ctx.fillRect(x + hr * 0.2, hy - hr * 0.05, hr * 0.25, hr * 0.2)
      }
    }
    if (flash > 0) {
      // Hit flash: tint the torso and head, not a box around them.
      ctx.fillStyle = `rgba(255,255,255,${0.45 * flash})`
      roundRect(ctx, x - tw / 2, top, tw, hip - top + h * 0.04, h * 0.06)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x, hy, hr, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  private drawGate(g: GameState['gates'][number], dz: number) {
    const { ctx } = this
    const a = this.fade(dz)
    const pad = 0.04
    const tl = this.project(g.x0 + pad, g.z, 1.0)
    const br = this.project(g.x1 - pad, g.z, 0)
    const v = Math.round(g.value)
    const good = g.op === 'mul' || v >= 0
    const [fill, edge] = g.op === 'mul' ? ['rgba(255,200,60,0.38)', '#ffd34a'] : good ? ['rgba(60,160,255,0.38)', '#7fd0ff'] : ['rgba(255,60,60,0.38)', '#ff7a6a']
    ctx.globalAlpha = a
    ctx.fillStyle = fill
    ctx.fillRect(tl.sx, tl.sy, br.sx - tl.sx, br.sy - tl.sy)
    if (g.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.25 * g.flash})`
      ctx.fillRect(tl.sx, tl.sy, br.sx - tl.sx, br.sy - tl.sy)
    }
    ctx.strokeStyle = edge
    ctx.lineWidth = Math.max(1.5, 0.05 * br.k)
    ctx.strokeRect(tl.sx, tl.sy, br.sx - tl.sx, br.sy - tl.sy)
    // Posts.
    ctx.fillStyle = '#e8eef5'
    const pw = Math.max(2, 0.06 * br.k)
    ctx.fillRect(tl.sx - pw / 2, tl.sy, pw, br.sy - tl.sy)
    ctx.fillRect(br.sx - pw / 2, tl.sy, pw, br.sy - tl.sy)
    const text = g.op === 'mul' ? `×${v}` : v >= 0 ? `+${v}` : `${v}`
    const size = Math.max(9, Math.min(0.42 * br.k, (br.sx - tl.sx) * 0.42))
    ctx.font = `800 ${size}px Inter, system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = size * 0.14
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'
    const cx = (tl.sx + br.sx) / 2
    const cy = (tl.sy + br.sy) / 2
    ctx.strokeText(text, cx, cy)
    ctx.fillStyle = '#fff'
    ctx.fillText(text, cx, cy)
    ctx.globalAlpha = 1
  }

  private drawBarrel(b: GameState['barrels'][number], s: GameState) {
    const { ctx } = this
    const r = 0.27
    const base = this.project(b.x, b.z, 0)
    const top = this.project(b.x, b.z, 0.62)
    const a = this.fade(base.dz)
    ctx.globalAlpha = a
    const w = r * base.k
    const ry = w * 0.28
    // Glow halo.
    const glow = ctx.createRadialGradient(base.sx, (top.sy + base.sy) / 2, 0, base.sx, (top.sy + base.sy) / 2, w * 1.8)
    glow.addColorStop(0, b.reward.kind === 'weapon' ? 'rgba(255,220,90,0.45)' : 'rgba(120,255,140,0.4)')
    glow.addColorStop(1, 'rgba(255,220,90,0)')
    ctx.fillStyle = glow
    ctx.fillRect(base.sx - w * 2, top.sy - w, w * 4, base.sy - top.sy + w * 2)
    // Body.
    const body = ctx.createLinearGradient(base.sx - w, 0, base.sx + w, 0)
    body.addColorStop(0, '#7a4a22')
    body.addColorStop(0.45, '#c98b4a')
    body.addColorStop(1, '#6a3c18')
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.moveTo(base.sx - w, top.sy)
    ctx.lineTo(base.sx - w, base.sy)
    ctx.ellipse(base.sx, base.sy, w, ry, 0, Math.PI, 0, true)
    ctx.lineTo(base.sx + w, top.sy)
    ctx.closePath()
    ctx.fill()
    // Metal hoops.
    ctx.strokeStyle = '#3a3a40'
    ctx.lineWidth = Math.max(1, w * 0.07)
    for (const t of [0.18, 0.82]) {
      const y = top.sy + (base.sy - top.sy) * t
      ctx.beginPath()
      ctx.ellipse(base.sx, y, w, ry, 0, 0, Math.PI)
      ctx.stroke()
    }
    // Lid.
    ctx.fillStyle = '#d9a466'
    ctx.beginPath()
    ctx.ellipse(base.sx, top.sy, w, ry, 0, 0, Math.PI * 2)
    ctx.fill()
    if (b.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.45 * b.flash})`
      ctx.fillRect(base.sx - w, top.sy, w * 2, base.sy - top.sy)
    }
    // HP number.
    const size = Math.max(9, w * 0.85)
    ctx.font = `800 ${size}px Inter, system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = size * 0.16
    ctx.strokeStyle = 'rgba(0,0,0,0.7)'
    const hp = String(Math.ceil(b.hp))
    ctx.strokeText(hp, base.sx, (top.sy + base.sy) / 2 + ry * 0.4)
    ctx.fillStyle = '#fff'
    ctx.fillText(hp, base.sx, (top.sy + base.sy) / 2 + ry * 0.4)
    // Reward floating above.
    const bob = Math.sin(this.time * 3 + b.id) * w * 0.08
    const iy = top.sy - w * 0.75 + bob
    if (b.reward.kind === 'weapon') {
      const next = WEAPONS[Math.min(WEAPONS.length - 1, s.squad.weapon + 1)]
      drawGun(ctx, base.sx, iy, w * 1.6, next.color)
    } else {
      ctx.font = `800 ${size * 0.9}px Inter, system-ui, sans-serif`
      ctx.lineWidth = size * 0.14
      ctx.strokeText(`+${b.reward.n}`, base.sx, iy)
      ctx.fillStyle = '#8dff7a'
      ctx.fillText(`+${b.reward.n}`, base.sx, iy)
    }
    ctx.globalAlpha = 1
  }

  private drawBullets(s: GameState) {
    const { ctx } = this
    const color = WEAPONS[s.squad.weapon].color
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'
    for (const b of s.bullets) {
      const head = this.project(b.x, b.z, 0.2)
      const tail = this.project(b.x, Math.max(b.z0, b.z - 1.8), 0.2)
      if (head.dz > DRAW_DIST) continue
      ctx.strokeStyle = color
      ctx.globalAlpha = 0.5
      ctx.lineWidth = Math.max(1.5, 0.05 * tail.k)
      ctx.beginPath()
      ctx.moveTo(tail.sx, tail.sy)
      ctx.lineTo(head.sx, head.sy)
      ctx.stroke()
      ctx.globalAlpha = 1
      ctx.lineWidth = Math.max(0.8, 0.018 * tail.k)
      ctx.strokeStyle = '#fff'
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawParticles(dt: number) {
    const { ctx } = this
    for (const p of this.particles) {
      p.life -= dt
      p.x += p.vx * dt
      p.z += p.vz * dt
      p.y += p.vy * dt
      p.vy -= 7 * dt
      if (p.y < 0) {
        p.y = 0
        p.vy *= -0.3
        p.vx *= 0.6
        p.vz *= 0.6
      }
      const q = this.project(p.x, p.z, p.y)
      if (q.dz < 0.3) continue
      ctx.globalAlpha = Math.max(0, p.life / p.max)
      ctx.fillStyle = p.color
      const sz = Math.max(1, p.size * q.k)
      ctx.fillRect(q.sx - sz / 2, q.sy - sz / 2, sz, sz)
    }
    ctx.globalAlpha = 1
    this.particles = this.particles.filter((p) => p.life > 0)
  }

  private drawFloaters(dt: number) {
    const { ctx } = this
    for (const f of this.floaters) {
      f.life -= dt
      f.y += dt * 0.8
      const q = this.project(f.x, f.z, f.y)
      if (q.dz < 0.5) continue
      const size = Math.max(16, Math.min(44, 0.4 * q.k)) * (f.big ? 1 : 0.7)
      ctx.globalAlpha = Math.min(1, f.life * 2)
      ctx.font = `900 ${size}px Inter, system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = size * 0.16
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.strokeText(f.text, q.sx, q.sy)
      ctx.fillStyle = f.color
      ctx.fillText(f.text, q.sx, q.sy)
    }
    ctx.globalAlpha = 1
    this.floaters = this.floaters.filter((f) => f.life > 0)
  }

  private drawSquadBadge(s: GameState) {
    if (s.squad.count <= 0) return
    const { ctx } = this
    const half = squadHalfWidth(s.squad.count)
    const p = this.project(s.squad.x, s.squad.z + half * 0.7, 0.55)
    const text = String(s.squad.count)
    ctx.font = `900 22px Inter, system-ui, sans-serif`
    const w = Math.max(44, ctx.measureText(text).width + 22)
    const h = 30
    const y = p.sy - 18
    ctx.fillStyle = 'rgba(25,70,170,0.92)'
    roundRect(ctx, p.sx - w / 2, y - h / 2, w, h, 15)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, p.sx, y + 1)
  }
}

/** A simple side-on rifle silhouette, centred on (x, y), `w` wide. */
function drawGun(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, color: string) {
  const u = w / 10
  ctx.save()
  ctx.translate(x - w / 2, y)
  ctx.fillStyle = color
  ctx.strokeStyle = 'rgba(0,0,0,0.75)'
  ctx.lineWidth = Math.max(1, u * 0.35)
  ctx.beginPath()
  ctx.moveTo(0, -u * 0.6) // stock
  ctx.lineTo(u * 2.4, -u * 0.9)
  ctx.lineTo(u * 7.4, -u * 0.9) // body
  ctx.lineTo(u * 7.4, -u * 0.5)
  ctx.lineTo(u * 10, -u * 0.5) // barrel
  ctx.lineTo(u * 10, -u * 0.1)
  ctx.lineTo(u * 6, -u * 0.1)
  ctx.lineTo(u * 5.4, u * 1.4) // magazine
  ctx.lineTo(u * 4.6, u * 1.4)
  ctx.lineTo(u * 4.8, u * 0.1)
  ctx.lineTo(u * 3.6, u * 0.1)
  ctx.lineTo(u * 3.2, u * 1.2) // grip
  ctx.lineTo(u * 2.4, u * 1.2)
  ctx.lineTo(u * 2.6, u * 0.2)
  ctx.lineTo(0, u * 0.7)
  ctx.closePath()
  ctx.stroke()
  ctx.fill()
  ctx.restore()
}
