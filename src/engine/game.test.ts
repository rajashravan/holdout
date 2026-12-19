import { describe, expect, it } from 'vitest'
import { applyGate, createGame, step, type GameState } from './game'
import { WEAPONS } from './weapons'

const DT = 1 / 60
const base = { startSquad: 8, damageMult: 1 }

function run(s: GameState, steer: (s: GameState) => number, maxSeconds = 200) {
  for (let t = 0; t < maxSeconds && s.status === 'playing'; t += DT) {
    s.squad.targetX = steer(s)
    step(s, DT)
    s.events.length = 0
  }
  return s
}

/** Plays like a decent player: takes the better gate, shoots weapon barrels, otherwise holds the middle. */
function smart(s: GameState) {
  const { squad } = s
  const gates = s.gates.filter((g) => !g.passed && g.z > squad.z && g.z - squad.z < 16)
  if (gates.length) {
    const z = Math.min(...gates.map((g) => g.z))
    const row = gates.filter((g) => g.z === z)
    const best = row.reduce((a, b) => (applyGate(squad.count, b.op, b.value) > applyGate(squad.count, a.op, a.value) ? b : a))
    return (best.x0 + best.x1) / 2
  }
  const barrel = s.barrels.find((b) => !b.broken && b.z > squad.z && b.z - squad.z < 18)
  if (barrel) return barrel.x
  return 0
}

describe('gates', () => {
  it('adds, subtracts and multiplies, never below zero', () => {
    expect(applyGate(10, 'add', 6)).toBe(16)
    expect(applyGate(10, 'add', -15)).toBe(0)
    expect(applyGate(10, 'mul', 2)).toBe(20)
    expect(applyGate(10, 'add', 2.6)).toBe(13)
  })

  it('walking through a gate changes the squad; shooting a gate raises it', () => {
    const s = createGame(1, base)
    s.zombies = []
    s.barrels = []
    s.gates = [{ id: 1, z: 15, x0: -1, x1: 1, op: 'add', value: -3, passed: false, flash: 0 }]
    run(s, () => 0, 3)
    expect(s.gates[0].passed).toBe(true)
    // It was shot on the way in, so it gave more than -3.
    expect(s.squad.count).toBeGreaterThan(2)
  })
})

describe('barrels', () => {
  it('shooting a weapon barrel open upgrades the weapon', () => {
    const s = createGame(1, { startSquad: 20, damageMult: 1 })
    s.zombies = []
    s.gates = []
    s.barrels = [{ id: 1, z: 20, x: 0, hp: 10, maxHp: 10, reward: { kind: 'weapon' }, broken: false, flash: 0 }]
    run(s, () => 0, 4)
    expect(s.squad.weapon).toBe(1)
    expect(s.squad.count).toBe(20)
  })

  it('running into a standing barrel costs soldiers', () => {
    const s = createGame(1, { startSquad: 30, damageMult: 0 })
    s.zombies = []
    s.gates = []
    s.barrels = [{ id: 1, z: 10, x: 0, hp: 30, maxHp: 30, reward: { kind: 'weapon' }, broken: false, flash: 0 }]
    run(s, () => 0, 3)
    expect(s.squad.count).toBe(20)
  })
})

describe('zombies and boss', () => {
  it('each zombie that reaches the squad takes a soldier', () => {
    const s = createGame(1, { startSquad: 10, damageMult: 0 })
    s.gates = []
    s.barrels = []
    s.zombies = s.zombies.slice(0, 0)
    for (let i = 0; i < 4; i++) s.zombies.push({ id: i, z: 8, x: 0, hp: 5, maxHp: 5, speed: 1, awake: false, dead: false, look: 0, flash: 0 })
    run(s, () => 0, 3)
    expect(s.squad.count).toBe(6)
  })

  it('a squad with no firepower loses to the boss', () => {
    const s = createGame(1, { startSquad: 10, damageMult: 0 })
    run(s, () => 0)
    expect(s.status).toBe('lost')
  })
})

describe('levels', () => {
  it('are deterministic', () => {
    const a = createGame(4, base)
    const b = createGame(4, base)
    expect(a.gates.map((g) => [g.z, g.value])).toEqual(b.gates.map((g) => [g.z, g.value]))
    expect(a.zombies.length).toBe(b.zombies.length)
  })

  it('have weapon barrels to find', () => {
    for (let n = 1; n <= 10; n++) expect(createGame(n, base).barrels.some((b) => b.reward.kind === 'weapon')).toBe(true)
  })

  it('early levels are winnable by playing well, with no upgrades', () => {
    for (let n = 1; n <= 3; n++) {
      const s = run(createGame(n, base), smart)
      expect(s.status, `level ${n}: squad ${s.squad.count}, boss ${Math.round(s.boss.hp)}/${s.boss.maxHp}`).toBe('won')
    }
  })

  it('standing still in the middle loses on later levels', () => {
    const s = run(createGame(6, base), () => 0)
    expect(s.status).toBe('lost')
  })

  it('weapons get strictly stronger', () => {
    for (let i = 1; i < WEAPONS.length; i++)
      expect(WEAPONS[i].damage * WEAPONS[i].rate).toBeGreaterThan(WEAPONS[i - 1].damage * WEAPONS[i - 1].rate)
  })
})

describe('balance report', () => {
  it('prints how a smart bot does per level and upgrade tier', () => {
    const rows: string[] = []
    for (const up of [0, 3, 6])
      for (let n = 1; n <= 12; n++) {
        const s = run(createGame(n, { startSquad: 8 + up * 2, damageMult: 1 + up * 0.15 }), smart)
        rows.push(
          `up${up} L${n} ${s.status.padEnd(4)} squad=${s.squad.count} peak=${s.peakSquad} wpn=${s.squad.weapon} boss=${Math.round((100 * s.boss.hp) / s.boss.maxHp)}% atArena=${s.squad.z >= s.arenaZ} t=${s.time.toFixed(0)}s`,
        )
      }
    console.log(rows.join('\n'))
  })
})
