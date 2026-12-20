// Every sound is synthesized with Web Audio, so there are no audio files to load or license.
import type { GameEvent } from '../engine/game'

const MUTE_KEY = 'holdout-muted'

let ctx: AudioContext | undefined
let master: GainNode | undefined
let sfxBus: GainNode | undefined
let musicBus: GainNode | undefined
let noise: AudioBuffer | undefined
let muted = readMuted()
const lastPlayed = new Map<string, number>()
const listeners = new Set<() => void>()

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export const isMuted = () => muted

export function setMuted(m: boolean) {
  muted = m
  try {
    localStorage.setItem(MUTE_KEY, m ? '1' : '0')
  } catch {
    /* fine: it just won't be remembered */
  }
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.02)
  listeners.forEach((l) => l())
}

export function onMuteChange(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Browsers (iOS especially) only allow audio after a tap or key press, so call this from one. */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    ctx = new AC()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 1
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 6
    master.connect(comp).connect(ctx.destination)
    sfxBus = ctx.createGain()
    sfxBus.gain.value = 0.7
    sfxBus.connect(master)
    musicBus = ctx.createGain()
    musicBus.gain.value = 0.32
    musicBus.connect(master)
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  if (ctx.state === 'suspended') void ctx.resume()
}

/** Skip a sound if the same kind played less than `gap` seconds ago (hundreds of hits a second would be mush). */
function throttle(name: string, gap: number) {
  if (!ctx || muted) return false
  const t = ctx.currentTime
  if (t - (lastPlayed.get(name) ?? -1) < gap) return false
  lastPlayed.set(name, t)
  return true
}

function tone(freq: number, dur: number, opts: { type?: OscillatorType; vol?: number; to?: number; at?: number; bus?: GainNode } = {}) {
  if (!ctx) return
  const t = ctx.currentTime + (opts.at ?? 0)
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = opts.type ?? 'square'
  o.frequency.setValueAtTime(freq, t)
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(opts.vol ?? 0.2, t + 0.005)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(opts.bus ?? sfxBus!)
  o.start(t)
  o.stop(t + dur + 0.02)
}

function hiss(dur: number, opts: { freq?: number; to?: number; q?: number; vol?: number; type?: BiquadFilterType; at?: number; bus?: GainNode } = {}) {
  if (!ctx || !noise) return
  const t = ctx.currentTime + (opts.at ?? 0)
  const src = ctx.createBufferSource()
  src.buffer = noise
  src.loop = true
  const f = ctx.createBiquadFilter()
  f.type = opts.type ?? 'bandpass'
  f.frequency.setValueAtTime(opts.freq ?? 1500, t)
  if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, t + dur)
  f.Q.value = opts.q ?? 1
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(opts.vol ?? 0.3, t + 0.004)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f).connect(g).connect(opts.bus ?? sfxBus!)
  src.start(t, Math.random() * 0.5)
  src.stop(t + dur + 0.02)
}

export const sfx = {
  shot(weapon: number) {
    if (!throttle('shot', 0.06)) return
    // Heavier guns: lower crack, more body. Plasma gets a zap.
    if (weapon >= 5) tone(1400, 0.09, { type: 'sawtooth', to: 300, vol: 0.07 })
    hiss(0.05 + weapon * 0.008, { freq: 2600 - weapon * 250, q: 0.7, vol: 0.13 })
    tone(180 - weapon * 12, 0.05, { type: 'triangle', to: 60, vol: 0.12 })
  },
  hit() {
    if (!throttle('hit', 0.045)) return
    tone(900 + Math.random() * 300, 0.03, { type: 'square', vol: 0.025 })
  },
  zombieDie() {
    if (!throttle('zdie', 0.07)) return
    hiss(0.14, { freq: 700, to: 200, q: 3, vol: 0.16 })
    tone(220 + Math.random() * 60, 0.12, { type: 'sawtooth', to: 90, vol: 0.05 })
  },
  gateGood() {
    ;[523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.07, at: i * 0.05 }))
  },
  gateBad() {
    tone(330, 0.35, { type: 'sawtooth', to: 110, vol: 0.12 })
    tone(311, 0.35, { type: 'square', to: 104, vol: 0.06 })
  },
  gateTick() {
    if (!throttle('gtick', 0.05)) return
    tone(1300, 0.025, { type: 'triangle', vol: 0.04 })
  },
  barrelBreak(weapon: boolean) {
    hiss(0.25, { freq: 400, to: 150, q: 0.8, vol: 0.35 })
    tone(120, 0.18, { type: 'triangle', to: 50, vol: 0.3 })
    if (weapon) {
      // Power-up sweep + chord.
      tone(300, 0.35, { type: 'sawtooth', to: 1200, vol: 0.06, at: 0.05 })
      ;[784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.22, { type: 'square', vol: 0.06, at: 0.1 + i * 0.06 }))
    } else [659, 880].forEach((f, i) => tone(f, 0.15, { type: 'square', vol: 0.07, at: 0.05 + i * 0.07 }))
  },
  crash() {
    hiss(0.35, { freq: 300, to: 80, q: 0.6, vol: 0.45, type: 'lowpass' })
    tone(90, 0.3, { type: 'triangle', to: 35, vol: 0.4 })
  },
  soldierLost() {
    if (!throttle('lost', 0.09)) return
    tone(160, 0.12, { type: 'square', to: 70, vol: 0.09 })
    hiss(0.08, { freq: 500, q: 2, vol: 0.08 })
  },
  bossRoar() {
    if (!ctx) return
    const t = ctx.currentTime
    const o = ctx.createOscillator()
    const lfo = ctx.createOscillator()
    const lfoGain = ctx.createGain()
    const g = ctx.createGain()
    const f = ctx.createBiquadFilter()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(95, t)
    o.frequency.linearRampToValueAtTime(70, t + 1.3)
    lfo.frequency.value = 22
    lfoGain.gain.value = 14
    lfo.connect(lfoGain).connect(o.frequency)
    f.type = 'lowpass'
    f.frequency.value = 700
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.15)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4)
    o.connect(f).connect(g).connect(sfxBus!)
    o.start(t)
    lfo.start(t)
    o.stop(t + 1.5)
    lfo.stop(t + 1.5)
    hiss(1.2, { freq: 400, q: 1.5, vol: 0.18 })
  },
  charge() {
    tone(70, 0.5, { type: 'sawtooth', to: 160, vol: 0.25 })
    hiss(0.5, { freq: 300, to: 1200, q: 1, vol: 0.2 })
  },
  spawn() {
    hiss(0.3, { freq: 500, to: 150, q: 4, vol: 0.25 })
    tone(200, 0.25, { type: 'sawtooth', to: 70, vol: 0.1 })
  },
  bossHit() {
    if (!throttle('bhit', 0.12)) return
    tone(110, 0.08, { type: 'triangle', to: 60, vol: 0.12 })
  },
  bossStomp() {
    if (!throttle('stomp', 0.45)) return
    tone(70, 0.3, { type: 'sine', to: 30, vol: 0.5 })
    hiss(0.2, { freq: 200, type: 'lowpass', vol: 0.25 })
  },
  explosion() {
    hiss(1.4, { freq: 1200, to: 60, type: 'lowpass', q: 0.5, vol: 0.6 })
    tone(80, 1, { type: 'sine', to: 25, vol: 0.6 })
  },
  win() {
    const notes = [523, 659, 784, 1047, 784, 1047]
    const at = [0, 0.12, 0.24, 0.36, 0.56, 0.68]
    notes.forEach((f, i) => tone(f, i === notes.length - 1 ? 0.6 : 0.14, { type: 'square', vol: 0.09, at: at[i] }))
    notes.forEach((f, i) => tone(f / 2, i === notes.length - 1 ? 0.6 : 0.14, { type: 'triangle', vol: 0.12, at: at[i] }))
  },
  lose() {
    // The sad trombone, for that "defeated at the last second" feeling.
    ;[392, 370, 349].forEach((f, i) => tone(f, 0.38, { type: 'sawtooth', vol: 0.09, at: i * 0.42 }))
    if (!ctx) return
    const t = ctx.currentTime + 1.26
    const o = ctx.createOscillator()
    const lfo = ctx.createOscillator()
    const lg = ctx.createGain()
    const g = ctx.createGain()
    o.type = 'sawtooth'
    o.frequency.value = 330
    lfo.frequency.value = 6
    lg.gain.value = 9
    lfo.connect(lg).connect(o.frequency)
    g.gain.setValueAtTime(0.09, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1)
    o.connect(g).connect(sfxBus!)
    o.start(t)
    lfo.start(t)
    o.stop(t + 1.2)
    lfo.stop(t + 1.2)
  },
  click() {
    tone(660, 0.05, { type: 'square', vol: 0.06 })
  },
  coin() {
    tone(988, 0.07, { type: 'square', vol: 0.07 })
    tone(1319, 0.2, { type: 'square', vol: 0.07, at: 0.07 })
  },
  grenadeThrow() {
    hiss(0.35, { freq: 900, to: 2400, q: 1.2, vol: 0.12 })
  },
  grenadeBoom() {
    hiss(0.9, { freq: 1800, to: 90, type: 'lowpass', q: 0.6, vol: 0.55 })
    tone(110, 0.6, { type: 'sine', to: 35, vol: 0.55 })
  },
  /** Rising arpeggio; each combo tier starts a step higher. */
  combo(count: number) {
    const tier = [10, 25, 50, 100, 200, 400].indexOf(count)
    const base = 523 * Math.pow(2, Math.max(0, tier) / 4)
    for (let i = 0; i < 3; i++) tone(base * [1, 1.26, 1.5][i], 0.09, { type: 'square', vol: 0.06, at: i * 0.06 })
  },
}

/** Plays the sounds for one frame's worth of game events. */
export function playEvents(events: GameEvent[]) {
  if (!ctx || muted) return
  for (const e of events) {
    switch (e.type) {
      case 'shot':
        sfx.shot(e.weapon)
        break
      case 'hit':
        if (e.target === 'gate') sfx.gateTick()
        else if (e.target === 'boss') sfx.bossHit()
        else sfx.hit()
        break
      case 'zombieDie':
        sfx.zombieDie()
        break
      case 'gate':
        if (e.good) sfx.gateGood()
        else sfx.gateBad()
        break
      case 'barrelBreak':
        sfx.barrelBreak(e.weapon)
        break
      case 'barrelCrash':
        sfx.crash()
        break
      case 'soldierLost':
        sfx.soldierLost()
        break
      case 'bossAwake':
        sfx.bossRoar()
        break
      case 'bossCharge':
        sfx.charge()
        break
      case 'bossSpawn':
        sfx.spawn()
        break
      case 'bossStomp':
        sfx.bossStomp()
        break
      case 'bossDie':
        sfx.explosion()
        break
      case 'grenadeThrow':
        sfx.grenadeThrow()
        break
      case 'grenadeBoom':
        sfx.grenadeBoom()
        break
      case 'combo':
        sfx.combo(e.count)
        break
    }
  }
}

// ---- music: a looping march, scheduled slightly ahead with the audio clock --------------------

let musicTimer: number | undefined
let nextBeat = 0
let beat = 0
let intense = false
const BPM = 128
const BASS = [55, 55, 65.4, 55, 73.4, 55, 65.4, 49]

function scheduleBeat(t: number, i: number) {
  if (!ctx || !musicBus || !noise) return
  const step = i % 16
  const kick = step % 4 === 0
  const snare = step % 8 === 4
  if (kick) {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.setValueAtTime(150, t)
    o.frequency.exponentialRampToValueAtTime(40, t + 0.12)
    g.gain.setValueAtTime(0.7, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
    o.connect(g).connect(musicBus)
    o.start(t)
    o.stop(t + 0.2)
  }
  if (snare || (intense && step % 2 === 1)) {
    const src = ctx.createBufferSource()
    src.buffer = noise
    const f = ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = snare ? 1500 : 7000
    const g = ctx.createGain()
    const v = snare ? 0.35 : 0.08
    g.gain.setValueAtTime(v, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + (snare ? 0.12 : 0.03))
    src.connect(f).connect(g).connect(musicBus)
    src.start(t, Math.random() * 0.5)
    src.stop(t + 0.15)
  }
  if (step % 2 === 0) {
    const o = ctx.createOscillator()
    const f = ctx.createBiquadFilter()
    const g = ctx.createGain()
    o.type = 'sawtooth'
    const bar = Math.floor(i / 16) % 2
    o.frequency.value = BASS[(step / 2 + bar * 4) % 8] * (intense ? 1.06 : 1)
    f.type = 'lowpass'
    f.frequency.value = intense ? 900 : 500
    g.gain.setValueAtTime(0.22, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2)
    o.connect(f).connect(g).connect(musicBus)
    o.start(t)
    o.stop(t + 0.22)
  }
}

export function startMusic() {
  if (!ctx || musicTimer !== undefined) return
  intense = false
  beat = 0
  nextBeat = ctx.currentTime + 0.1
  const sixteenth = 60 / BPM / 4
  musicTimer = window.setInterval(() => {
    if (!ctx) return
    while (nextBeat < ctx.currentTime + 0.2) {
      scheduleBeat(nextBeat, beat++)
      nextBeat += sixteenth
    }
  }, 50)
}

/** Boss fight: busier hats, brighter, slightly higher bass. */
export function setMusicIntense(on: boolean) {
  intense = on
}

export function stopMusic() {
  if (musicTimer !== undefined) window.clearInterval(musicTimer)
  musicTimer = undefined
}
