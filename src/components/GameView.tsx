import { useEffect, useRef, useState } from 'react'
import { BOSS_INFO, createGame, progress, runCoins, runStars, step, survival, throwGrenade, type GameState, type Loadout } from '../engine/game'
import { WEAPONS } from '../engine/weapons'
import { createRenderer } from '../render'
import { playEvents, setMusicIntense, sfx, startMusic, stopMusic, unlockAudio } from '../audio/sfx'
import { MuteButton } from './MuteButton'
import { UPGRADES, upgradeCost, type Upgrades } from '../engine/upgrades'

export interface RunResult {
  level: number
  won: boolean
  coins: number
}

interface Hud {
  count: number
  weapon: number
  progress: number
  bossAwake: boolean
  /** Boss fight going badly: the screen edges pulse red. */
  danger: boolean
  grenades: number
}

interface Props {
  level: number
  loadout: Loadout
  onFinish: (r: RunResult) => void
  onNext: (level: number) => void
  onHome: () => void
  /** Wallet and upgrades before this run, to nudge toward the shop after a loss. */
  coins: number
  upgrades: Upgrades
  /** A grenade left the inventory (saved right away, so quitting mid-run can't refund it). */
  onGrenade: () => void
}

const STEP = 1 / 60

export function GameView({ level, loadout, onFinish, onNext, onHome, coins: walletBefore, upgrades, onGrenade }: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<GameState>(createGame(level, loadout))
  const pausedRef = useRef(false)
  const [paused, setPaused] = useState(false)
  const [started, setStarted] = useState(false)
  const startedRef = useRef(false)
  const [hud, setHud] = useState<Hud>({ count: loadout.startSquad, weapon: 0, progress: 0, bossAwake: false, danger: false, grenades: loadout.grenades ?? 0 })
  const [banner, setBanner] = useState<{ text: string; key: number } | null>(null)
  const [result, setResult] = useState<{ won: boolean; coins: number; bossPct: number; bossName: string; peak: number; kills: number; stars: number; survival: number; combo: number; nudge: string } | null>(null)
  // Mini-boss positions, marked on the progress bar.
  const [miniMarks] = useState(() => gameRef.current.bosses.filter((b) => !b.final).map((b) => Math.min(1, b.z / gameRef.current.arenaZ)))

  const setPause = (p: boolean) => {
    pausedRef.current = p
    setPaused(p)
    if (p) stopMusic()
    else if (gameRef.current.status === 'playing') startMusic()
  }

  const onGrenadeRef = useRef(onGrenade)
  onGrenadeRef.current = onGrenade
  const grenade = () => {
    begin()
    if (pausedRef.current) return
    if (throwGrenade(gameRef.current)) {
      onGrenadeRef.current()
      setHud((h) => ({ ...h, grenades: gameRef.current.grenades }))
    }
  }

  /** First tap or key press: start the run, and (since this is a user gesture) unlock audio. */
  const begin = () => {
    unlockAudio()
    if (startedRef.current) return
    startedRef.current = true
    setStarted(true)
    startMusic()
  }

  // Game loop: fixed-step simulation, render every frame.
  useEffect(() => {
    const canvas = canvasRef.current!
    const stage = stageRef.current!
    const renderer = createRenderer(canvas, overlayRef.current!, gameRef.current)
    const fit = () => renderer.resize(stage.clientWidth, stage.clientHeight)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(stage)

    // Playtest hook (scripts/playtest.cjs): only with ?debug in the URL.
    if (location.search.includes('debug')) (window as unknown as { __holdout: unknown }).__holdout = { game: () => gameRef.current }

    let raf = 0
    let last = performance.now()
    let hudTimer = 0
    let finishedAt = 0
    let resultShown = false
    // Slow-motion: the final boss kill plays at quarter speed; a mini-boss kill gets a short hit-stop.
    let slowFor = 0
    let slowScale = 1
    const frame = (now: number) => {
      const realDt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (slowFor > 0) slowFor -= realDt
      const dt = slowFor > 0 ? realDt * slowScale : realDt
      const s = gameRef.current
      const running = startedRef.current && !pausedRef.current
      if (running) {
        // Advance by exactly this frame's time (in ≤1/60 s slices), so every frame moves the world by the
        // same amount it took to show. A fixed step without interpolation judders, which reads as blur.
        let remaining = dt
        while (remaining > 1e-6) {
          const h = Math.min(STEP, remaining)
          step(s, h)
          remaining -= h
        }
        for (const e of s.events) {
          if (e.type === 'bossAwake' && e.final) {
            const names = s.bosses.filter((b) => b.final).map((b) => BOSS_INFO[b.kind].name.replace('The ', ''))
            setBanner({ text: names.join(' & '), key: now })
          }
          if (e.type !== 'bossDie') continue
          if (e.final) [slowFor, slowScale] = [1.6, 0.25]
          else if (slowFor <= 0) [slowFor, slowScale] = [0.12, 0.08]
        }
        renderer.consume(s.events, s)
        playEvents(s.events)
        s.events.length = 0
        setMusicIntense(s.bosses.some((b) => b.awake && !b.dead))
      }
      renderer.draw(s, running ? dt : 0)

      hudTimer -= realDt
      if (hudTimer <= 0) {
        hudTimer = 0.1
        setHud({ count: s.squad.count, weapon: s.squad.weapon, progress: progress(s), bossAwake: s.bosses.some((b) => b.awake && !b.dead), grenades: s.grenades, danger: s.status === 'playing' && s.bosses.some((b) => b.awake && !b.dead && b.attacking) && s.squad.count < s.peakSquad * 0.4 })
      }
      if (s.status !== 'playing' && !finishedAt) {
        finishedAt = now
        stopMusic()
      }
      if (finishedAt && now - finishedAt > (s.status === 'won' ? 2100 : 1300) && !resultShown) {
        resultShown = true
        if (s.status === 'won') sfx.win()
        else sfx.lose()
        const coins = runCoins(s)
        onFinish({ level, won: s.status === 'won', coins })
        // Who were we fighting when it ended? Lets the loss screen say how close it was.
        const engaged = s.bosses.filter((b) => b.awake && !b.dead)
        const bossPct = engaged.length ? (100 * engaged.reduce((a, b) => a + b.hp, 0)) / engaged.reduce((a, b) => a + b.maxHp, 0) : 100
        const bossName = engaged.map((b) => BOSS_INFO[b.kind].name).join(' & ')
        const wallet = walletBefore + coins
        const options = (Object.keys(UPGRADES) as (keyof Upgrades)[]).map((k) => ({ k, cost: upgradeCost(upgrades[k]) })).sort((a, b) => a.cost - b.cost)
        const nudge = s.status !== 'won' && wallet >= options[0].cost ? `You have ${wallet} coins: enough for ${UPGRADES[options[0].k].name}!` : ''
        setResult({ won: s.status === 'won', coins, bossPct, bossName, peak: s.peakSquad, kills: s.kills, stars: runStars(s), survival: survival(s), combo: s.combo.best, nudge })
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      stopMusic()
      renderer.dispose()
    }
  }, [])

  // Steering: drag anywhere (relative, like the ads), or arrow keys / A-D.
  useEffect(() => {
    const stage = stageRef.current!
    let drag: { x: number; target: number } | null = null
    const unitsPerPx = () => 1.15 / (stage.clientWidth * 0.42)
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return
      begin()
      drag = { x: e.clientX, target: gameRef.current.squad.x }
      stage.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (!drag) return
      gameRef.current.squad.targetX = Math.max(-1, Math.min(1, drag.target + (e.clientX - drag.x) * unitsPerPx()))
    }
    const up = () => (drag = null)
    const keys = new Set<string>()
    let keyRaf = 0
    const keyLoop = () => {
      const dir = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') ? 1 : 0)
      if (dir) {
        const sq = gameRef.current.squad
        sq.targetX = Math.max(-1, Math.min(1, sq.x + dir * 0.4))
      }
      if (keys.size) keyRaf = requestAnimationFrame(keyLoop)
    }
    const kd = (e: KeyboardEvent) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      if (k === 'Escape' || k === 'p') {
        if (startedRef.current) setPause(!pausedRef.current)
        return
      }
      if (k === 'g') {
        if (!e.repeat) grenade()
        return
      }
      if (!['ArrowLeft', 'ArrowRight', 'a', 'd', ' ', 'Enter'].includes(k)) return
      e.preventDefault()
      begin()
      if (k === ' ' || k === 'Enter') return
      if (!keys.size) keyRaf = requestAnimationFrame(keyLoop)
      keys.add(k)
    }
    const ku = (e: KeyboardEvent) => {
      keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key)
      if (!keys.size) cancelAnimationFrame(keyRaf)
    }
    const blur = () => {
      keys.clear()
      if (startedRef.current && gameRef.current.status === 'playing') setPause(true)
    }
    stage.addEventListener('pointerdown', down)
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerup', up)
    stage.addEventListener('pointercancel', up)
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    window.addEventListener('blur', blur)
    return () => {
      stage.removeEventListener('pointerdown', down)
      stage.removeEventListener('pointermove', move)
      stage.removeEventListener('pointerup', up)
      stage.removeEventListener('pointercancel', up)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      window.removeEventListener('blur', blur)
      cancelAnimationFrame(keyRaf)
    }
  }, [])

  const weapon = WEAPONS[hud.weapon]
  const lastSecond = result && !result.won && result.bossName && result.bossPct < 25

  return (
    <div className="screen game-screen">
      <div className={`stage${hud.danger ? ' danger' : ''}`} ref={stageRef}>
        <canvas ref={canvasRef} />
        <canvas ref={overlayRef} className="overlay-canvas" />

        <div className="hud">
          <div className="hud-row">
            <div className="pill level-pill">Level {level}</div>
            <div className="progress">
              <div className="progress-fill" style={{ width: `${hud.progress * 100}%` }} />
              {miniMarks.map((m, i) => (
                <div key={i} className="progress-mini" style={{ left: `${m * 100}%` }} title="Mini-boss">
                  ☠
                </div>
              ))}
              <div className="progress-boss" title="Boss">☠</div>
            </div>
            <MuteButton />
            <button className="icon-btn" aria-label="Pause" onClick={() => setPause(true)}>
              ❚❚
            </button>
          </div>
          <div className="hud-row hud-sub">
            <div className="pill weapon-pill" style={{ color: weapon.color }}>
              {weapon.name}
            </div>
          </div>
        </div>

        {!result && (
          <button className="grenade-btn" aria-label={`Throw grenade (${hud.grenades} left)`} disabled={hud.grenades <= 0} onClick={grenade}>
            💣<span className="grenade-count">{hud.grenades}</span>
          </button>
        )}

        {banner && (
          <div className="boss-banner" key={banner.key} onAnimationEnd={() => setBanner(null)}>
            <small>Boss incoming</small>
            {banner.text}
          </div>
        )}

        {!started && (
          <div className="hint">
            <div className="hint-hand">👆</div>
            <div>Drag to steer</div>
            <small>Shoot gates to raise them · break barrels for guns · stop the horde</small>
          </div>
        )}

        {paused && !result && (
          <div className="overlay">
            <div className="card">
              <h2>Paused</h2>
              <button className="btn primary" onClick={() => setPause(false)}>
                Resume
              </button>
              <button className="btn" onClick={onHome}>
                Quit to menu
              </button>
            </div>
          </div>
        )}

        {result && (
          <div className="overlay">
            <div className={`card result ${result.won ? 'won' : 'lost'}`}>
              {result.won ? (
                <>
                  <div className="stars" aria-label={`${result.stars} of 3 stars`}>
                    {[0, 1, 2].map((i) => (
                      <span key={i} className={i < result.stars ? 'star on' : 'star'} style={{ animationDelay: `${0.15 + i * 0.25}s` }}>
                        ★
                      </span>
                    ))}
                  </div>
                  <h2>Level {level} cleared!</h2>
                  <p className="boss-left">
                    {Math.round(result.survival * 100)}% of your army survived · <b className="coin">×{(1 + result.survival).toFixed(1)}</b> coin bonus
                    {result.stars < 3 ? <><br /><small>Keep 80% alive for ★★★</small></> : null}
                  </p>
                </>
              ) : lastSecond ? (
                <>
                  <div className="result-kicker">So close 😭</div>
                  <h2>Defeated at the very last second!</h2>
                  <p className="boss-left">
                    {result.bossName} had <b>{Math.max(1, Math.round(result.bossPct))}%</b> health left
                  </p>
                </>
              ) : (
                <>
                  <div className="result-kicker">Overrun</div>
                  <h2>Your army fell</h2>
                  <p className="boss-left">
                    {result.bossName ? `Crushed by ${result.bossName}. ` : ''}Grab more gates and guns, or buy upgrades.
                  </p>
                </>
              )}
              <div className="stats">
                <div>
                  <b>{result.peak}</b>
                  <span>peak army</span>
                </div>
                <div>
                  <b>{result.kills}</b>
                  <span>zombies</span>
                </div>
                <div>
                  <b>×{result.combo}</b>
                  <span>best combo</span>
                </div>
                <div>
                  <b className="coin">+{result.coins}</b>
                  <span>coins</span>
                </div>
              </div>
              {result.nudge && <p className="nudge">💰 {result.nudge}</p>}
              {result.won ? (
                <button className="btn primary" onClick={() => onNext(level + 1)}>
                  Next level ▶
                </button>
              ) : (
                <button className={result.nudge ? 'btn' : 'btn primary'} onClick={() => onNext(level)}>
                  Try again
                </button>
              )}
              <button className={result.nudge ? 'btn primary' : 'btn'} onClick={onHome}>
                Upgrades &amp; menu
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
