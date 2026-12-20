import { useState } from 'react'
import { loadoutFor } from './engine/upgrades'
import { GameView, type RunResult } from './components/GameView'
import { Home } from './components/Home'
import { loadSave, writeSave, type Save } from './state/save'

export function App() {
  const [save, setSave] = useState<Save>(loadSave)
  const [playing, setPlaying] = useState<{ level: number; key: number } | null>(null)

  const update = (next: Save) => {
    setSave(next)
    writeSave(next)
  }
  // The run's callbacks are captured when it starts, so they must update from the latest save, not a stale copy.
  const patch = (f: (s: Save) => Save) =>
    setSave((prev) => {
      const next = f(prev)
      writeSave(next)
      return next
    })

  const finish = (r: RunResult) =>
    patch((s) => ({
      ...s,
      coins: s.coins + r.coins,
      level: r.won ? Math.max(s.level, r.level + 1) : s.level,
      best: Math.max(s.best, r.won ? r.level : 0),
    }))

  if (playing)
    return (
      <GameView
        key={playing.key}
        level={playing.level}
        loadout={{ ...loadoutFor(save), grenades: save.grenades }}
        onFinish={finish}
        onNext={(level) => setPlaying({ level, key: Date.now() })}
        onHome={() => setPlaying(null)}
        coins={save.coins}
        upgrades={save}
        onGrenade={() => patch((s) => ({ ...s, grenades: Math.max(0, s.grenades - 1) }))}
      />
    )
  return <Home save={save} onSave={update} onPlay={() => setPlaying({ level: save.level, key: Date.now() })} />
}
