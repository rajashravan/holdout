import type { GameEvent, GameState } from '../engine/game'
import { Renderer2D } from './renderer2d'
import { Renderer3D } from './renderer3d'

export interface GameRenderer {
  resize(width: number, height: number): void
  consume(events: GameEvent[], s: GameState): void
  draw(s: GameState, dt: number): void
  dispose(): void
}

/** 3D when WebGL works; otherwise the flat canvas renderer, drawn on the overlay canvas. */
export function createRenderer(gl: HTMLCanvasElement, overlay: HTMLCanvasElement, s: GameState): GameRenderer {
  if (Renderer3D.supported() && !location.search.includes('flat')) {
    try {
      return new Renderer3D(gl, overlay, s)
    } catch (e) {
      console.warn('WebGL renderer failed, using 2D', e)
    }
  }
  gl.style.display = 'none'
  return new Renderer2D(overlay)
}
