import type { Loadout } from './game'

export interface Upgrades {
  recruits: number
  firepower: number
}

export const UPGRADES = {
  recruits: { name: 'Recruits', blurb: '+2 starting soldiers' },
  firepower: { name: 'Firepower', blurb: '+15% damage' },
} as const

export const upgradeCost = (level: number) => Math.round(40 * Math.pow(1.55, level))

export const loadoutFor = (u: Upgrades): Loadout => ({ startSquad: 8 + u.recruits * 2, damageMult: 1 + u.firepower * 0.15 })
