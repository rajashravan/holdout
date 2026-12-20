// The whole simulation: pure data and a `step(dt)`, so it can be tested and balanced without a canvas.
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
const BOSS_REACH = 1.1

export type Op = 'add' | 'mul'
export interface Gate {
  id: number
  z: number
  x0: number
  x1: number
  op: Op
  value: number
  passed: boolean
  flash: number
  /** Sliding gates swing side to side: x center = center + sin(time * speed + phase) * amp. */
  sway?: { center: number; half: number; amp: number; speed: number; phase: number }
}
export type Reward = { kind: 'weapon' } | { kind: 'troops'; n: number }
export interface Barrel { id: number; z: number; x: number; hp: number; maxHp: number; reward: Reward; broken: boolean; flash: number }
export interface Zombie { id: number; z: number; x: number; hp: number; maxHp: number; speed: number; awake: boolean; dead: boolean; look: number; flash: number }
export type BossKind = 'brute' | 'charger' | 'brood' | 'tank'
export const BOSS_KINDS: BossKind[] = ['brute', 'charger', 'brood', 'tank']
export const BOSS_INFO: Record<BossKind, { name: string; hp: number; speed: number; dps: number; radius: number; armor: number }> = {
  /** Walks in, smashes. */
  brute: { name: 'The Brute', hp: 1, speed: 2.4, dps: 1, radius: 0.5, armor: 0 },
  /** Slow, then lunges forward every few seconds. */
  charger: { name: 'The Charger', hp: 0.8, speed: 1.3, dps: 1.3, radius: 0.45, armor: 0 },
  /** Spits out fresh zombies as she comes. */
  brood: { name: 'The Broodmother', hp: 0.85, speed: 1.5, dps: 0.8, radius: 0.55, armor: 0 },
  /** Armored: shrugs off a third of every bullet. */
  tank: { name: 'The Tank', hp: 1.25, speed: 1.1, dps: 1.6, radius: 0.6, armor: 0.35 },
}
export interface Boss {
  id: number
  kind: BossKind
  /** Final bosses end the level; mini-bosses block the bridge mid-level. */
  final: boolean
  /** Render and reach scale: 1 for finals, smaller for minis. */
  size: number
  z: number
  x: number
  homeX: number
  hp: number
  maxHp: number
  speed: number
  dps: number
  awake: boolean
  dead: boolean
  flash: number
  attacking: boolean
  /** Ability clock (charges, spawns). */
  timer: number
  /** Seconds left in a charge. */
  charging: number
}
/** Consumables: a grenade lobbed at the biggest threat ahead. */
export const GRENADE = {
  flight: 0.7,
  radius: 1.05,
  /** Share of a boss's max health one blast takes off (ignores armor). */
  bossShare: { final: 0.15, mini: 0.35 },
  range: 15,
  cooldown: 0.45,
}
export interface Grenade { x0: number; z0: number; x: number; z: number; t: number }
export interface Bullet { x: number; z: number; z0: number; dmg: number; dead: boolean }

export type HitTarget = 'gate' | 'barrel' | 'zombie' | 'boss'

export type GameEvent =
  | { type: 'gate'; x: number; z: number; text: string; good: boolean }
  | { type: 'shot'; weapon: number }
  | { type: 'hit'; x: number; z: number; y: number; target: HitTarget }
  | { type: 'zombieDie'; x: number; z: number }
  | { type: 'barrelBreak'; x: number; z: number; text: string; weapon: boolean }
  | { type: 'bossAwake'; kind: BossKind; final: boolean }
  | { type: 'bossStomp' }
  | { type: 'bossCharge'; x: number; z: number }
  | { type: 'bossSpawn'; x: number; z: number }
  | { type: 'barrelCrash'; x: number; z: number; lost: number }
  | { type: 'soldierLost'; x: number; z: number }
  | { type: 'combo'; count: number; x: number; z: number }
  | { type: 'bossDie'; x: number; z: number; final: boolean; size: number }
  | { type: 'grenadeThrow' }
  | { type: 'grenadeBoom'; x: number; z: number; kills: number }

export interface Loadout {
  startSquad: number
  damageMult: number
  /** Grenades carried into the run. */
  grenades?: number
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
  bosses: Boss[]
  bullets: Bullet[]
  zombieHp: number
  events: GameEvent[]
  status: 'playing' | 'won' | 'lost'
  kills: number
  /** Kills in quick succession; resets after a second without one. */
  combo: { count: number; timer: number; best: number }
  peakSquad: number
  damageMult: number
  /** Grenades left, in flight, and thrown this run. */
  grenades: number
  thrown: Grenade[]
  grenadesUsed: number
  grenadeCooldown: number
}

export const squadHalfWidth = (count: number) => Math.min(0.55, 0.1 + 0.035 * Math.sqrt(Math.max(1, count)))

/** Builds a level. Same level number → same layout. */
export function createGame(level: number, loadout: Loadout): GameState {
  const rng = mulberry32(level * 7919 + 13)
  const rand = (a: number, b: number) => a + rng() * (b - a)
  const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1))
  let id = 1
  const length = 160 + level * 12
  const arenaZ = length - 26
  const gates: Gate[] = []
  const barrels: Barrel[] = []
  const zombies: Zombie[] = []
  const zombieHp = 1.2 + level * 0.55

  const gate = (z: number, x0: number, x1: number, op: Op, value: number) =>
    gates.push({ id: id++, z, x0, x1, op, value, passed: false, flash: 0 })
  const barrel = (z: number, x: number, hp: number, reward: Reward) => {
    hp = Math.round(hp * (0.5 + 0.5 * warm(z)))
    barrels.push({ id: id++, z, x, hp, maxHp: hp, reward, broken: false, flash: 0 })
  }
  // Warm-up: the first third of the bridge ramps from ~40% to full strength, so a fresh squad can build up
  // before the level's real fights instead of being wiped out in the first few seconds.
  const warm = (z: number) => Math.min(1, 0.4 + (0.6 * Math.max(0, z - 11)) / (arenaZ * 0.35))
  // Zombie placement has its own random stream, so tuning horde sizes doesn't reshuffle the level layout.
  const jrng = mulberry32(level * 104729 + 7)
  const jit = (a: number, b: number) => a + jrng() * (b - a)
  const jitInt = (a: number, b: number) => Math.floor(jit(a, b + 1))
  const horde = (z: number, x0: number, x1: number, count: number) => {
    const hp = zombieHp * (0.55 + 0.45 * warm(z))
    count = Math.max(4, Math.round(count * warm(z)))
    const cols = Math.max(2, Math.round((x1 - x0) / 0.24))
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / cols)
      const col = i % cols
      zombies.push({
        id: id++,
        z: z + row * 0.34 + jit(-0.08, 0.08),
        x: x0 + ((col + 0.5) / cols) * (x1 - x0) + jit(-0.05, 0.05),
        hp,
        maxHp: hp,
        speed: jit(0.7, 1.5),
        awake: false,
        dead: false,
        look: jitInt(0, 7),
        flash: 0,
      })
    }
  }
  const goodGate = (): [Op, number] => (level > 1 && rng() < 0.18 ? ['mul', 2] : ['add', randInt(5, 9) + level * 2])
  const badValue = (z = arenaZ) => -Math.round((randInt(7, 13) + level * 3.5) * warm(z))
  // Mini-bosses: one from level 2, two from level 8. Keep their stretch of bridge clear of other set pieces.
  const minis = level >= 8 ? [0.38, 0.68] : level >= 2 ? [0.55] : []
  const miniZ = minis.map((f) => Math.round(16 + f * (arenaZ - 28)))
  const nearMini = (z: number) => miniZ.some((m) => Math.abs(z - m) < 9)

  let z = 11
  // Open with a gate choice, then the ad shot (weapon barrel beside a horde), so every level shows both ideas early.
  let index = 0
  while (z < arenaZ - 12) {
    if (nearMini(z)) {
      z += 4
      continue
    }
    const roll = index === 0 ? 0 : index === 1 ? 0.4 : rng()
    const flip = rng() < 0.5
    const L: [number, number] = [-1, 0]
    const R: [number, number] = [0, 1]
    const [good, bad] = flip ? [R, L] : [L, R]
    if (roll < 0.3) {
      const [op, v] = goodGate()
      gate(z, good[0], good[1], op, v)
      // The first wrong turn hurts but never wipes out a fresh squad.
      gate(z, bad[0], bad[1], 'add', index === 0 ? Math.max(badValue(z), -Math.floor(loadout.startSquad * 0.6)) : badValue(z))
    } else if (roll < 0.55) {
      // The ad shot: a barrel in one lane, a horde streaming down the other.
      const bx = flip ? 0.5 : -0.5
      barrel(z, bx, Math.round(12 + level * 7), index === 1 || rng() < 0.45 ? { kind: 'weapon' } : { kind: 'troops', n: randInt(5, 10) + level * 2 })
      const hx: [number, number] = flip ? [-0.95, -0.05] : [0.05, 0.95]
      horde(z - 2, hx[0], hx[1], Math.round(7 + level * 2))
    } else if (roll < 0.72) {
      horde(z, -0.95, 0.95, Math.round(10 + level * 3))
    } else if (roll < 0.86 && level >= 3 && rng() < 0.6) {
      // A sliding gate: catch the blue one, or dodge the red one, as it swings across the deck.
      const good = rng() < 0.55
      const [op, v] = goodGate()
      gate(z, -0.35, 0.35, good ? op : 'add', good ? v + 4 : badValue(z) - 6)
      gates[gates.length - 1].sway = { center: 0, half: 0.35, amp: 0.62, speed: 1.4 + rng() * 0.8 + level * 0.05, phase: rng() * 6 }
    } else if (roll < 0.86) {
      // One gate across the whole deck: no way around it, so shoot it up first.
      gate(z, -1, 1, 'add', -Math.round((randInt(7, 11) + level * 3.5) * warm(z)))
    } else {
      const weaponLeft = rng() < 0.5
      const hp = Math.round(11 + level * 7)
      barrel(z, -0.5, hp, weaponLeft ? { kind: 'weapon' } : { kind: 'troops', n: randInt(6, 12) + level * 2 })
      barrel(z, 0.5, hp, weaponLeft ? { kind: 'troops', n: randInt(6, 12) + level * 2 } : { kind: 'weapon' })
    }
    z += rand(11, 14)
    index++
  }
  // The final horde stands just ahead of the arena and charges in with the boss.
  horde(arenaZ + 9, -0.95, 0.95, 16 + level * 6)

  // Bosses rotate by level. From level 6 two final bosses come at once.
  const baseHp = 1700 * Math.pow(1.36, level - 1)
  const bosses: Boss[] = []
  const boss = (kind: BossKind, z: number, x: number, final: boolean, hpMult: number, size: number) => {
    const info = BOSS_INFO[kind]
    const hp = Math.round(baseHp * info.hp * hpMult)
    bosses.push({
      id: id++, kind, final, size, z, x, homeX: x, hp, maxHp: hp,
      speed: info.speed, dps: (4 + level * 2) * info.dps * (final ? 1 : 0.6),
      awake: false, dead: false, flash: 0, attacking: false, timer: 0, charging: 0,
    })
  }
  const finalKind = BOSS_KINDS[(level - 1) % BOSS_KINDS.length]
  if (level >= 6) {
    boss(finalKind, arenaZ + 17, -0.38, true, 0.62, 0.85)
    boss(BOSS_KINDS[level % BOSS_KINDS.length], arenaZ + 18.5, 0.38, true, 0.62, 0.85)
  } else boss(finalKind, arenaZ + 17, 0, true, 1, 1)
  miniZ.forEach((mz, i) => boss(BOSS_KINDS[(level + 1 + i) % BOSS_KINDS.length], mz, 0, false, 0.14, 0.62))
  return {
    level,
    length,
    arenaZ,
    time: 0,
    squad: { x: 0, z: 0, targetX: 0, count: loadout.startSquad, weapon: 0, fireTimer: 0, bossDrain: 0 },
    gates,
    barrels,
    zombies,
    bosses,
    bullets: [],
    zombieHp,
    events: [],
    status: 'playing',
    kills: 0,
    combo: { count: 0, timer: 0, best: 0 },
    peakSquad: loadout.startSquad,
    damageMult: loadout.damageMult,
    grenades: loadout.grenades ?? 0,
    thrown: [],
    grenadesUsed: 0,
    grenadeCooldown: 0,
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
        if (zb.hp <= 0) killZombie(s, zb)
      })
  for (const boss of s.bosses)
    if (!boss.dead && Math.abs(boss.x - b.x) < BOSS_INFO[boss.kind].radius * boss.size)
      consider(boss.z, 'boss', () => {
        boss.hp = Math.max(0, boss.hp - b.dmg * (1 - BOSS_INFO[boss.kind].armor))
        boss.flash = 1
        if (boss.hp <= 0) killBoss(s, boss)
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

function killZombie(s: GameState, zb: Zombie) {
  zb.dead = true
  s.kills++
  bumpCombo(s, zb.x, zb.z)
  s.events.push({ type: 'zombieDie', x: zb.x, z: zb.z })
}

/** Where a grenade should land: the nearest awake boss, else the thickest knot of zombies ahead, else a barrel. */
export function grenadeTarget(s: GameState): { x: number; z: number } {
  const { squad } = s
  const boss = s.bosses.filter((b) => b.awake && !b.dead).sort((a, b) => a.z - b.z)[0]
  if (boss) return { x: boss.x, z: boss.z - 0.3 }
  // The squad marches ~4 units during the flight, so aim past where it will be.
  const marching = !s.bosses.some((b) => b.awake && !b.dead)
  const minAhead = marching ? SQUAD_SPEED * GRENADE.flight + 1.3 : 2
  const near = s.zombies.filter((z) => !z.dead && z.z > squad.z + minAhead && z.z < squad.z + GRENADE.range)
  let best: Zombie | undefined
  let bestN = 2
  const r2 = GRENADE.radius * GRENADE.radius
  for (const a of near) {
    // Lead the target a little: awake zombies walk toward the squad during the flight.
    let n = 0
    for (const b of near) if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 < r2) n++
    if (n > bestN) [best, bestN] = [a, n]
  }
  if (best) return { x: best.x, z: best.z - (best.awake ? best.speed * GRENADE.flight * 0.7 : 0) }
  const barrel = s.barrels.find((b) => !b.broken && b.z > squad.z + minAhead && b.z < squad.z + GRENADE.range)
  if (barrel) return { x: barrel.x, z: barrel.z }
  return { x: squad.x, z: squad.z + minAhead + 4 }
}

/** Throws a grenade if one is left and the arm has recovered. Returns whether it went. */
export function throwGrenade(s: GameState) {
  if (s.status !== 'playing' || s.grenades <= 0 || s.grenadeCooldown > 0) return false
  const { x, z } = grenadeTarget(s)
  s.grenades--
  s.grenadesUsed++
  s.grenadeCooldown = GRENADE.cooldown
  s.thrown.push({ x0: s.squad.x, z0: s.squad.z + 0.3, x, z, t: 0 })
  s.events.push({ type: 'grenadeThrow' })
  return true
}

function explode(s: GameState, g: Grenade) {
  const r = GRENADE.radius
  let kills = 0
  for (const zb of s.zombies)
    if (!zb.dead && (zb.x - g.x) ** 2 + (zb.z - g.z) ** 2 < r * r) {
      killZombie(s, zb)
      kills++
    }
  for (const br of s.barrels)
    if (!br.broken && Math.abs(br.x - g.x) < r && Math.abs(br.z - g.z) < r) {
      br.hp = 0
      breakBarrel(s, br)
    }
  for (const boss of s.bosses) {
    if (boss.dead || !boss.awake) continue
    const reach = r + BOSS_INFO[boss.kind].radius * boss.size
    if (Math.abs(boss.x - g.x) < reach && Math.abs(boss.z - g.z) < reach) {
      boss.hp = Math.max(0, boss.hp - boss.maxHp * (boss.final ? GRENADE.bossShare.final : GRENADE.bossShare.mini))
      boss.flash = 1
      if (boss.hp <= 0) killBoss(s, boss)
    }
  }
  s.events.push({ type: 'grenadeBoom', x: g.x, z: g.z, kills })
}

const COMBO_CALLS = [10, 25, 50, 100, 200, 400]

function bumpCombo(s: GameState, x: number, z: number) {
  const c = s.combo
  c.count = c.timer > 0 ? c.count + 1 : 1
  c.timer = 1.1
  c.best = Math.max(c.best, c.count)
  if (COMBO_CALLS.includes(c.count)) s.events.push({ type: 'combo', count: c.count, x, z })
}

function killBoss(s: GameState, boss: Boss) {
  boss.dead = true
  boss.attacking = false
  s.events.push({ type: 'bossDie', x: boss.x, z: boss.z, final: boss.final, size: boss.size })
  if (s.bosses.every((b) => !b.final || b.dead)) s.status = 'won'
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
  const { squad } = s
  const half = squadHalfWidth(squad.count)

  // Steer toward the target, at a capped lateral speed.
  const target = Math.max(-1 + half, Math.min(1 - half, squad.targetX))
  const dx = target - squad.x
  squad.x += Math.sign(dx) * Math.min(Math.abs(dx), LATERAL_SPEED * dt)

  const prevZ = squad.z
  // While a boss is up, the squad holds its ground and fights; it can't walk past one.
  const standoff = s.bosses.some((b) => b.awake && !b.dead)
  if (!standoff) squad.z = Math.min(s.arenaZ, squad.z + SQUAD_SPEED * dt)

  // Gates: walk through one, take its number.
  for (const g of s.gates) {
    g.flash = Math.max(0, g.flash - dt * 6)
    if (g.sway && !g.passed) {
      const c = g.sway.center + Math.sin(s.time * g.sway.speed + g.sway.phase) * g.sway.amp
      g.x0 = c - g.sway.half
      g.x1 = c + g.sway.half
    }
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

  stepBosses(s, dt)

  // Grenades in flight: land, then blow.
  s.grenadeCooldown = Math.max(0, s.grenadeCooldown - dt)
  for (const g of s.thrown) {
    g.t += dt / GRENADE.flight
    if (g.t >= 1) explode(s, g)
  }
  s.thrown = s.thrown.filter((g) => g.t < 1)

  s.combo.timer = Math.max(0, s.combo.timer - dt)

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

function stepBosses(s: GameState, dt: number) {
  const { squad } = s
  const finalsAlive = s.bosses.filter((b) => b.final && !b.dead).length
  for (const boss of s.bosses) {
    if (boss.dead) continue
    boss.flash = Math.max(0, boss.flash - dt * 6)
    const gap = boss.z - squad.z
    if (!boss.awake && (boss.final ? squad.z >= s.arenaZ - 1 : gap < 14)) {
      boss.awake = true
      // Scale to the army that showed up: never a formality (it reaches the squad), never a hopeless wall (a fight
      // lasts a few seconds of contact at most). Inside that window the level's baseline decides.
      const info = BOSS_INFO[boss.kind]
      const w = WEAPONS[squad.weapon]
      // Scale to the army you arrive with (gates, guns), but only half-way to the firepower upgrade, so it pays off.
      const dps = w.damage * w.rate * Math.sqrt(s.damageMult) * Math.pow(Math.max(1, squad.count), 0.75) * (1 - info.armor)
      const finals = s.bosses.filter((b) => b.final).length
      // The charger's lunges (speed 8 for 0.6 s every 2.6 s) close the gap at ~2.8 on average.
      const walk = Math.max(0, gap - BOSS_REACH * boss.size) / (boss.kind === 'charger' ? 2.8 : info.speed)
      const share = boss.final && finals > 1 ? 0.42 : 1
      // The floor counts full firepower, so even an upgraded army has to take a hit or two.
      const lo = dps * Math.sqrt(s.damageMult) * (boss.final ? walk + 2.5 : 3) * share
      const hi = Math.max(lo, dps * (boss.final ? walk + 9 : 7) * share)
      if (dps > 0) boss.maxHp = boss.hp = Math.round(Math.min(hi, Math.max(lo, boss.maxHp)))
      s.events.push({ type: 'bossAwake', kind: boss.kind, final: boss.final })
    }
    if (!boss.awake) continue
    // A lone boss tracks the squad sideways; a pair holds its lanes so both can be targeted.
    const tx = boss.final && finalsAlive > 1 ? boss.homeX : squad.x
    boss.x += Math.sign(tx - boss.x) * Math.min(Math.abs(tx - boss.x), 0.6 * dt)
    const reach = BOSS_REACH * boss.size
    boss.attacking = gap <= reach + 0.05 && gap > -1 // tolerance: the squad halts exactly at `reach`
    boss.timer += dt
    if (boss.kind === 'charger' && !boss.attacking && boss.charging <= 0 && boss.timer > 2.6 && gap > 3) {
      boss.timer = 0
      boss.charging = 0.6
      s.events.push({ type: 'bossCharge', x: boss.x, z: boss.z })
    }
    if (boss.kind === 'brood' && boss.timer > 2.2 && gap > 2.5) {
      boss.timer = 0
      for (let i = 0; i < 3 + Math.floor(s.level / 3); i++)
        s.zombies.push({
          id: 100000 + Math.floor(s.time * 1000) + i,
          z: boss.z - 0.6 * boss.size - i * 0.15,
          x: Math.max(-0.9, Math.min(0.9, boss.x + (i - 1) * 0.3)),
          hp: s.zombieHp,
          maxHp: s.zombieHp,
          speed: 1.4,
          awake: true,
          dead: false,
          look: i * 3,
          flash: 0,
        })
      s.events.push({ type: 'bossSpawn', x: boss.x, z: boss.z })
    }
    if (!boss.attacking) {
      const speed = boss.charging > 0 ? 8 : boss.speed
      boss.z = Math.max(squad.z + reach, boss.z - speed * dt)
      boss.charging = Math.max(0, boss.charging - dt)
    } else {
      boss.charging = 0
      squad.bossDrain += boss.dps * dt
      const n = Math.floor(squad.bossDrain)
      if (n > 0) {
        squad.bossDrain -= n
        loseSoldiers(s, n)
        s.events.push({ type: 'bossStomp' })
      }
    }
  }
}

/** The bosses that end the level, and how much health they have left together (0..1). */
export function finalBossHealth(s: GameState) {
  const finals = s.bosses.filter((b) => b.final)
  return finals.reduce((a, b) => a + b.hp, 0) / finals.reduce((a, b) => a + b.maxHp, 0)
}

/** Share of the army still standing at the end, 0..1. */
export const survival = (s: GameState) => (s.peakSquad > 0 ? s.squad.count / s.peakSquad : 0)

/** 1–3 stars for a win: more for bringing more of your army home. */
export const runStars = (s: GameState) => (s.status !== 'won' ? 0 : 1 + (survival(s) >= 0.45 ? 1 : 0) + (survival(s) >= 0.8 ? 1 : 0))

/** Coins for a finished run. A win pays more the more soldiers survive (up to 2x). */
export function runCoins(s: GameState) {
  const base = s.kills + s.bosses.filter((b) => b.dead && !b.final).length * (20 + s.level * 5)
  if (s.status !== 'won') return base
  return Math.round((base + 50 + s.level * 20) * (1 + survival(s)))
}
