// The whole simulation: pure data and a fixed-step `step`, so it can be tested and balanced without a canvas.
// World units: the bridge deck spans x ∈ [-1, 1]; z grows forward along the bridge.
import { mulberry32 } from './rng'
import { WEAPONS } from './weapons'

export const SQUAD_SPEED = 6
export const LATERAL_SPEED = 3.4
export const BULLET_SPEED = 40
export const BULLET_RANGE = 21
/** How much one bullet raises a gate: red gates climb fast, blue ones slowly (or every gate snowballs). */
export const GATE_GAIN = { negative: 0.3, positive: 0.12 }
export const ZOMBIE_WAKE = 28
export const MAX_SQUAD = 999
const ZOMBIE_RADIUS = 0.12
const BARREL_RADIUS = 0.27
const BOSS_RADIUS = 0.5
const BOSS_REACH = 1.1

export type Op = 'add' | 'mul'
export interface Gate { id: number; z: number; x0: number; x1: number; op: Op; value: number; passed: boolean; flash: number }
export type Reward = { kind: 'weapon' } | { kind: 'troops'; n: number }
export interface Barrel { id: number; z: number; x: number; hp: number; maxHp: number; reward: Reward; broken: boolean; flash: number }
export interface Zombie { id: number; z: number; x: number; hp: number; maxHp: number; speed: number; awake: boolean; dead: boolean; look: number; flash: number }
export interface Boss { z: number; x: number; hp: number; maxHp: number; speed: number; dps: number; awake: boolean; flash: number; attacking: boolean }
export interface Bullet { x: number; z: number; z0: number; dmg: number; dead: boolean }

export type HitTarget = 'gate' | 'barrel' | 'zombie' | 'boss'

export type GameEvent =
  | { type: 'gate'; x: number; z: number; text: string; good: boolean }
  | { type: 'shot'; weapon: number }
  | { type: 'hit'; x: number; z: number; y: number; target: HitTarget }
  | { type: 'zombieDie'; x: number; z: number }
  | { type: 'barrelBreak'; x: number; z: number; text: string; weapon: boolean }
  | { type: 'bossAwake' }
  | { type: 'bossStomp' }
  | { type: 'barrelCrash'; x: number; z: number; lost: number }
  | { type: 'soldierLost'; x: number; z: number }
  | { type: 'bossDie'; x: number; z: number }

export interface Loadout {
  startSquad: number
  damageMult: number
}

export interface GameState {
  level: number
  length: number
  arenaZ: number
  time: number
  squad: { x: number; z: number; targetX: number; count: number; weapon: number; fireTimer: number; bossDrain: number }
  gates: Gate[]
  barrels: Barrel[]
  zombies: Zombie[]
  boss: Boss
  bullets: Bullet[]
  events: GameEvent[]
  status: 'playing' | 'won' | 'lost'
  kills: number
  peakSquad: number
  damageMult: number
}

export const squadHalfWidth = (count: number) => Math.min(0.55, 0.1 + 0.035 * Math.sqrt(Math.max(1, count)))

/** Builds a level. Same level number → same layout. */
export function createGame(level: number, loadout: Loadout): GameState {
  const rng = mulberry32(level * 7919 + 13)
  const rand = (a: number, b: number) => a + rng() * (b - a)
  const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1))
  let id = 1
  const length = 150 + level * 12
  const arenaZ = length - 26
  const gates: Gate[] = []
  const barrels: Barrel[] = []
  const zombies: Zombie[] = []
  const zombieHp = 1 + level * 0.4

  const gate = (z: number, x0: number, x1: number, op: Op, value: number) =>
    gates.push({ id: id++, z, x0, x1, op, value, passed: false, flash: 0 })
  const barrel = (z: number, x: number, hp: number, reward: Reward) =>
    barrels.push({ id: id++, z, x, hp, maxHp: hp, reward, broken: false, flash: 0 })
  const horde = (z: number, x0: number, x1: number, count: number) => {
    const cols = Math.max(2, Math.round((x1 - x0) / 0.24))
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / cols)
      const col = i % cols
      zombies.push({
        id: id++,
        z: z + row * 0.34 + rand(-0.08, 0.08),
        x: x0 + ((col + 0.5) / cols) * (x1 - x0) + rand(-0.05, 0.05),
        hp: zombieHp,
        maxHp: zombieHp,
        speed: rand(0.7, 1.5),
        awake: false,
        dead: false,
        look: randInt(0, 7),
        flash: 0,
      })
    }
  }
  const goodGate = (): [Op, number] => (level > 1 && rng() < 0.18 ? ['mul', 2] : ['add', randInt(5, 9) + level * 2])
  const badValue = () => -(randInt(6, 12) + level * 3)

  let z = 16
  // Open with a gate choice, then the ad shot (weapon barrel beside a horde), so every level shows both ideas early.
  let index = 0
  while (z < arenaZ - 12) {
    const roll = index === 0 ? 0 : index === 1 ? 0.4 : rng()
    const flip = rng() < 0.5
    const L: [number, number] = [-1, 0]
    const R: [number, number] = [0, 1]
    const [good, bad] = flip ? [R, L] : [L, R]
    if (roll < 0.3) {
      const [op, v] = goodGate()
      gate(z, good[0], good[1], op, v)
      // The first wrong turn hurts but never wipes out a fresh squad.
      gate(z, bad[0], bad[1], 'add', index === 0 ? Math.max(badValue(), -Math.floor(loadout.startSquad * 0.6)) : badValue())
    } else if (roll < 0.55) {
      // The ad shot: a barrel in one lane, a horde streaming down the other.
      const bx = flip ? 0.5 : -0.5
      barrel(z, bx, Math.round(10 + level * 6), index === 1 || rng() < 0.35 ? { kind: 'weapon' } : { kind: 'troops', n: randInt(5, 10) + level * 2 })
      const hx: [number, number] = flip ? [-0.95, -0.05] : [0.05, 0.95]
      horde(z - 2, hx[0], hx[1], Math.round(6 + level * 1.5))
    } else if (roll < 0.72) {
      horde(z, -0.95, 0.95, Math.round(8 + level * 2.5))
    } else if (roll < 0.86) {
      // One gate across the whole deck: no way around it, so shoot it up first.
      gate(z, -1, 1, 'add', -(randInt(6, 10) + level * 3))
    } else {
      const weaponLeft = rng() < 0.5
      const hp = Math.round(9 + level * 6)
      barrel(z, -0.5, hp, weaponLeft ? { kind: 'weapon' } : { kind: 'troops', n: randInt(6, 12) + level * 2 })
      barrel(z, 0.5, hp, weaponLeft ? { kind: 'troops', n: randInt(6, 12) + level * 2 } : { kind: 'weapon' })
    }
    z += rand(13, 17)
    index++
  }
  horde(length - 9, -0.95, 0.95, 14 + level * 5)

  const bossHp = Math.round(620 * Math.pow(1.45, level - 1))
  return {
    level,
    length,
    arenaZ,
    time: 0,
    squad: { x: 0, z: 0, targetX: 0, count: loadout.startSquad, weapon: 0, fireTimer: 0, bossDrain: 0 },
    gates,
    barrels,
    zombies,
    boss: { z: length, x: 0, hp: bossHp, maxHp: bossHp, speed: 2.4, dps: 4 + level * 2, awake: false, flash: 0, attacking: false },
    bullets: [],
    events: [],
    status: 'playing',
    kills: 0,
    peakSquad: loadout.startSquad,
    damageMult: loadout.damageMult,
  }
}

/** How far through the level the squad is, 0..1 (1 = reached the boss arena). */
export const progress = (s: GameState) => Math.min(1, s.squad.z / s.arenaZ)

export function applyGate(count: number, op: Op, value: number) {
  const v = Math.round(value)
  return Math.max(0, Math.min(MAX_SQUAD, op === 'mul' ? count * v : count + v))
}

function loseSoldiers(s: GameState, n: number) {
  const lost = Math.min(n, s.squad.count)
  s.squad.count -= lost
  for (let i = 0; i < Math.min(lost, 6); i++) s.events.push({ type: 'soldierLost', x: s.squad.x, z: s.squad.z })
  if (s.squad.count <= 0) s.status = 'lost'
}

function fire(s: GameState) {
  const { squad } = s
  const w = WEAPONS[squad.weapon]
  const emitters = Math.min(squad.count, 10)
  const total = w.damage * s.damageMult * Math.pow(squad.count, 0.75)
  const half = squadHalfWidth(squad.count) * 0.9
  s.events.push({ type: 'shot', weapon: squad.weapon })
  for (let i = 0; i < emitters; i++) {
    const t = emitters === 1 ? 0.5 : i / (emitters - 1)
    const x = squad.x + (t - 0.5) * 2 * half + (Math.random() - 0.5) * 0.04
    const z = squad.z + 0.3 + Math.random() * 0.5 // staggered, so a volley reads as tracers, not a wall
    s.bullets.push({ x, z, z0: z, dmg: total / emitters, dead: false })
  }
}

function moveBullet(s: GameState, b: Bullet, dt: number) {
  const from = b.z
  const to = b.z + BULLET_SPEED * dt
  // Find the nearest thing this bullet passes through this step.
  let bestZ = Infinity
  let hit: (() => void) | undefined
  let target: HitTarget = 'zombie'
  const consider = (z: number, kind: HitTarget, f: () => void) => {
    if (z >= from - 0.15 && z <= to + 0.15 && z < bestZ) {
      bestZ = z
      hit = f
      target = kind
    }
  }
  for (const g of s.gates)
    if (!g.passed && g.op === 'add' && b.x >= g.x0 && b.x <= g.x1)
      consider(g.z, 'gate', () => {
        g.value += g.value < 0 ? GATE_GAIN.negative : GATE_GAIN.positive
        g.flash = 1
      })
  for (const br of s.barrels)
    if (!br.broken && Math.abs(br.x - b.x) < BARREL_RADIUS)
      consider(br.z, 'barrel', () => {
        br.hp -= b.dmg
        br.flash = 1
        if (br.hp <= 0) breakBarrel(s, br)
      })
  for (const zb of s.zombies)
    if (!zb.dead && Math.abs(zb.x - b.x) < ZOMBIE_RADIUS)
      consider(zb.z, 'zombie', () => {
        zb.hp -= b.dmg
        zb.flash = 1
        if (zb.hp <= 0) {
          zb.dead = true
          s.kills++
          s.events.push({ type: 'zombieDie', x: zb.x, z: zb.z })
        }
      })
  const boss = s.boss
  if (boss.hp > 0 && Math.abs(boss.x - b.x) < BOSS_RADIUS)
    consider(boss.z, 'boss', () => {
      boss.hp = Math.max(0, boss.hp - b.dmg)
      boss.flash = 1
      if (boss.hp <= 0) {
        s.events.push({ type: 'bossDie', x: boss.x, z: boss.z })
        s.status = 'won'
      }
    })
  if (hit) {
    hit()
    b.dead = true
    s.events.push({ type: 'hit', x: b.x, z: bestZ, y: 0.15, target })
    return
  }
  b.z = to
  if (b.z - b.z0 > BULLET_RANGE) b.dead = true
}

function breakBarrel(s: GameState, br: Barrel) {
  br.broken = true
  let text: string
  if (br.reward.kind === 'weapon') {
    s.squad.weapon = Math.min(WEAPONS.length - 1, s.squad.weapon + 1)
    text = WEAPONS[s.squad.weapon].name + '!'
  } else {
    s.squad.count = Math.min(MAX_SQUAD, s.squad.count + br.reward.n)
    s.peakSquad = Math.max(s.peakSquad, s.squad.count)
    text = `+${br.reward.n}`
  }
  s.events.push({ type: 'barrelBreak', x: br.x, z: br.z, text, weapon: br.reward.kind === 'weapon' })
}

export function step(s: GameState, dt: number) {
  if (s.status !== 'playing') return
  s.time += dt
  const { squad, boss } = s
  const half = squadHalfWidth(squad.count)

  // Steer toward the target, at a capped lateral speed.
  const target = Math.max(-1 + half, Math.min(1 - half, squad.targetX))
  const dx = target - squad.x
  squad.x += Math.sign(dx) * Math.min(Math.abs(dx), LATERAL_SPEED * dt)

  const prevZ = squad.z
  squad.z = Math.min(s.arenaZ, squad.z + SQUAD_SPEED * dt)

  // Gates: walk through one, take its number.
  for (const g of s.gates) {
    g.flash = Math.max(0, g.flash - dt * 6)
    if (!g.passed && prevZ < g.z && squad.z >= g.z) {
      g.passed = true
      if (squad.x >= g.x0 && squad.x < g.x1) {
        const before = squad.count
        squad.count = applyGate(squad.count, g.op, g.value)
        s.peakSquad = Math.max(s.peakSquad, squad.count)
        const v = Math.round(g.value)
        const text = g.op === 'mul' ? `×${v}` : v >= 0 ? `+${v}` : `${v}`
        s.events.push({ type: 'gate', x: squad.x, z: g.z, text, good: squad.count >= before })
        if (squad.count <= 0) s.status = 'lost'
      }
    }
  }

  // Barrels left standing are walls: crash into one and lose soldiers.
  for (const br of s.barrels) {
    br.flash = Math.max(0, br.flash - dt * 6)
    if (!br.broken && prevZ < br.z && squad.z >= br.z && Math.abs(br.x - squad.x) < BARREL_RADIUS + half) {
      br.broken = true
      const lost = Math.min(squad.count, Math.ceil(br.hp / 3))
      s.events.push({ type: 'barrelCrash', x: br.x, z: br.z, lost })
      loseSoldiers(s, lost)
    }
  }

  // Zombies wake up as the squad gets close, then rush it.
  for (const zb of s.zombies) {
    if (zb.dead) continue
    zb.flash = Math.max(0, zb.flash - dt * 6)
    const ahead = zb.z - squad.z
    if (!zb.awake && ahead < ZOMBIE_WAKE) zb.awake = true
    if (!zb.awake) continue
    zb.z -= zb.speed * dt
    if (ahead < 9) zb.x += Math.sign(squad.x - zb.x) * Math.min(Math.abs(squad.x - zb.x), zb.speed * 0.45 * dt)
    if (ahead < 0.25 && ahead > -0.6 && Math.abs(zb.x - squad.x) < half + 0.1) {
      zb.dead = true
      loseSoldiers(s, 1)
    } else if (ahead < -1.5) zb.dead = true // slipped past
  }
  if (s.zombies.length > 400 || s.time % 2 < dt) s.zombies = s.zombies.filter((z) => !z.dead || z.z > squad.z - 2)

  // The boss walks in once the squad reaches the arena, then crushes soldiers on contact.
  boss.flash = Math.max(0, boss.flash - dt * 6)
  if (!boss.awake && squad.z >= s.arenaZ - 12) {
    boss.awake = true
    s.events.push({ type: 'bossAwake' })
  }
  if (boss.awake && boss.hp > 0) {
    const gap = boss.z - squad.z
    boss.x += Math.sign(squad.x - boss.x) * Math.min(Math.abs(squad.x - boss.x), 0.6 * dt)
    boss.attacking = gap <= BOSS_REACH
    if (!boss.attacking) boss.z -= boss.speed * dt
    else {
      squad.bossDrain += boss.dps * dt
      const n = Math.floor(squad.bossDrain)
      if (n > 0) {
        squad.bossDrain -= n
        loseSoldiers(s, n)
        s.events.push({ type: 'bossStomp' })
      }
    }
  }

  // Shoot.
  squad.fireTimer -= dt
  if (squad.count > 0 && squad.fireTimer <= 0) {
    squad.fireTimer += 1 / WEAPONS[squad.weapon].rate
    fire(s)
  }
  for (const b of s.bullets) if (!b.dead) moveBullet(s, b, dt)
  s.bullets = s.bullets.filter((b) => !b.dead)

  if (s.squad.count <= 0) s.status = 'lost'
}

/** Coins for a finished run. */
export const runCoins = (s: GameState) => s.kills + (s.status === 'won' ? 40 + s.level * 15 : 0)
