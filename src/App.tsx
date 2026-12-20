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

  const finish = (r: RunResult) => {
    const level = r.won ? Math.max(save.level, r.level + 1) : save.level
    update({ ...save, coins: save.coins + r.coins, level, best: Math.max(save.best, r.won ? r.level : 0) })
  }

  if (playing)
    return (
      <GameView
        key={playing.key}
        level={playing.level}
        loadout={loadoutFor(save)}
        onFinish={finish}
        onNext={(level) => setPlaying({ level, key: Date.now() })}
        onHome={() => setPlaying(null)}
        coins={save.coins}
        upgrades={save}
      />
    )
  return <Home save={save} onSave={update} onPlay={() => setPlaying({ level: save.level, key: Date.now() })} />
}
