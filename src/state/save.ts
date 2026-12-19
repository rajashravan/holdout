import type { Upgrades } from '../engine/upgrades'

export interface Save extends Upgrades {
  level: number
  coins: number
  best: number
}

const KEY = 'holdout-save-v1'
const fresh: Save = { level: 1, coins: 0, best: 0, recruits: 0, firepower: 0 }

export function loadSave(): Save {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...fresh, ...JSON.parse(raw) }
  } catch {
    /* private mode or blocked storage: start fresh */
  }
  return { ...fresh }
}

export function writeSave(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* progress just won't persist */
  }
}
