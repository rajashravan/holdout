import { GRENADES, UPGRADES, loadoutFor, upgradeCost } from '../engine/upgrades'
import type { Save } from '../state/save'
import { sfx, unlockAudio } from '../audio/sfx'
import { MuteButton } from './MuteButton'

interface Props {
  save: Save
  onSave: (s: Save) => void
  onPlay: () => void
}

export function Home({ save, onSave, onPlay }: Props) {
  const loadout = loadoutFor(save)
  const buy = (key: keyof typeof UPGRADES) => {
    const cost = upgradeCost(save[key])
    if (save.coins < cost) return
    unlockAudio()
    sfx.coin()
    onSave({ ...save, coins: save.coins - cost, [key]: save[key] + 1 })
  }
  const buyGrenade = () => {
    if (save.coins < GRENADES.cost || save.grenades >= GRENADES.max) return
    unlockAudio()
    sfx.coin()
    onSave({ ...save, coins: save.coins - GRENADES.cost, grenades: save.grenades + 1 })
  }

  return (
    <div className="screen home">
      <div className="home-inner">
        <div className="topbar">
          <MuteButton />
          <div className="coins">
            <span className="coin-dot" /> {save.coins}
          </div>
        </div>
        <div className="logo">
          <div className="logo-sub">Can your army hold the</div>
          <h1>HOLDOUT</h1>
          <div className="logo-sub">bridge?</div>
        </div>

        <button
          className="btn play"
          onClick={() => {
            unlockAudio()
            sfx.click()
            onPlay()
          }}
        >
          <span>Play</span>
          <small>Level {save.level}</small>
        </button>

        <div className="shop">
          {(Object.keys(UPGRADES) as (keyof typeof UPGRADES)[]).map((key) => {
            const cost = upgradeCost(save[key])
            const value = key === 'recruits' ? `${loadout.startSquad} soldiers` : `${Math.round(loadout.damageMult * 100)}% damage`
            return (
              <button key={key} className="shop-card" disabled={save.coins < cost} onClick={() => buy(key)}>
                <div className="shop-icon">{key === 'recruits' ? '🪖' : '💥'}</div>
                <div className="shop-name">{UPGRADES[key].name}</div>
                <div className="shop-value">{value}</div>
                <div className="shop-blurb">{UPGRADES[key].blurb}</div>
                <div className="shop-cost">
                  <span className="coin-dot" /> {cost}
                </div>
              </button>
            )
          })}
          <button className="shop-card shop-consumable" disabled={save.coins < GRENADES.cost || save.grenades >= GRENADES.max} onClick={buyGrenade}>
            <div className="shop-icon">💣</div>
            <div>
              <div className="shop-name">{GRENADES.name}</div>
              <div className="shop-value">
                {save.grenades} / {GRENADES.max} carried
              </div>
              <div className="shop-blurb">{GRENADES.blurb}</div>
            </div>
            <div className="shop-cost">{save.grenades >= GRENADES.max ? 'Full' : <><span className="coin-dot" /> {GRENADES.cost}</>}</div>
          </button>
        </div>

        <ul className="how">
          <li>
            <b>Drag</b> (or ←/→) to steer your squad down the bridge. They fire on their own.
          </li>
          <li>
            Walk through <span className="blue">blue</span> gates, avoid <span className="red">red</span> ones. Shooting a gate raises its number.
          </li>
          <li>Shoot barrels open for better guns and more troops. Don't run into them.</li>
          <li>
            In a pinch, tap <b>💣</b> (or press G) to lob a grenade at the biggest threat.
          </li>
          <li>Hold off the horde, then take down the Brute.</li>
        </ul>
      </div>
    </div>
  )
}
