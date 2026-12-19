// HUD bits drawn on a 2D canvas, shared by both renderers.
import { BOSS_INFO, type GameState } from '../engine/game'

/** One health bar per boss that's up, stacked under the HUD. Shared with the 2D renderer. */
export function drawBossBars(g: CanvasRenderingContext2D, s: GameState, W: number) {
  const up = s.bosses.filter((b) => b.awake && !b.dead)
  const w = Math.min(W * 0.6, 320)
  const x = (W - w) / 2
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  up.forEach((b, i) => {
    const y = 136 + i * 32
    roundRect(g, x - 3, y - 3, w + 6, 18, 9)
    g.fillStyle = 'rgba(0,0,0,0.55)'
    g.fill()
    roundRect(g, x, y, Math.max(0, (w * b.hp) / b.maxHp), 12, 6)
    g.fillStyle = b.final ? '#e2463a' : '#f08a2c'
    g.fill()
    g.font = '800 12px Inter, system-ui, sans-serif'
    g.fillStyle = '#fff'
    const name = BOSS_INFO[b.kind].name.toUpperCase() + (b.final ? '' : ' · MINI-BOSS') + (BOSS_INFO[b.kind].armor ? ' · ARMORED' : '')
    g.fillText(name, W / 2, y - 9)
  })
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}
