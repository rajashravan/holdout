import type { Loadout } from './game'

export interface Upgrades {
  recruits: number
  firepower: number
}

export const UPGRADES = {
  recruits: { name: 'Recruits', blurb: '+3 starting soldiers' },
  firepower: { name: 'Firepower', blurb: '+20% damage' },
} as const

/** Consumables bought one at a time. */
export const GRENADES = { name: 'Grenades', blurb: 'Tap 💣 in a run: clears a horde, rips into bosses', cost: 50, max: 9 }

export const upgradeCost = (level: number) => Math.round(40 * Math.pow(1.55, level))

export const loadoutFor = (u: Upgrades): Loadout => ({ startSquad: 8 + u.recruits * 3, damageMult: 1 + u.firepower * 0.2 })
