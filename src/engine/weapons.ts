export interface Weapon {
  name: string
  /** Damage per soldier per shot. */
  damage: number
  /** Volleys per second. */
  rate: number
  color: string
}

export const WEAPONS: Weapon[] = [
  { name: 'Pistol', damage: 1, rate: 2.5, color: '#b6ff7a' },
  { name: 'SMG', damage: 1, rate: 3.5, color: '#8dffb0' },
  { name: 'Rifle', damage: 1.5, rate: 3.5, color: '#7ae8ff' },
  { name: 'Assault rifle', damage: 1.6, rate: 4.5, color: '#7aa8ff' },
  { name: 'Minigun', damage: 1.6, rate: 6, color: '#ffd36a' },
  { name: 'Plasma', damage: 2.4, rate: 6, color: '#ff7af0' },
]
