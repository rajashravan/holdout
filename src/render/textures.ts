// Small textures drawn on a 2D canvas at startup.
import * as THREE from 'three'

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}

const rand = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Deck planks running across the bridge; 8 planks per tile. */
export function plankTexture() {
  // Drawn at 4x (1024px) so the deck stays crisp right under the camera on high-DPI phones.
  const [c, g] = canvas(1024, 1024)
  g.scale(4, 4)
  for (let i = 0; i < 8; i++) {
    const y = i * 32
    const l = 0.85 + rand(i) * 0.25
    g.fillStyle = `rgb(${Math.round(150 * l)},${Math.round(112 * l)},${Math.round(78 * l)})`
    g.fillRect(0, y, 256, 32)
    // Grain.
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = `rgba(60,35,15,${0.06 + rand(i * 31 + k) * 0.08})`
      g.lineWidth = 0.4
      g.beginPath()
      const gy = y + 3 + rand(i * 7 + k) * 26
      g.moveTo(0, gy)
      g.bezierCurveTo(80, gy + 2, 170, gy - 2, 256, gy + rand(k) * 2)
      g.stroke()
    }
    g.fillStyle = 'rgba(30,16,6,0.75)'
    g.fillRect(0, y, 256, 2.5)
    g.fillStyle = 'rgba(255,240,210,0.12)'
    g.fillRect(0, y + 2.5, 256, 1.5)
    // Nails at both ends.
    g.fillStyle = 'rgba(40,40,45,0.8)'
    for (const nx of [14, 242]) {
      g.beginPath()
      g.arc(nx, y + 16, 2.2, 0, Math.PI * 2)
      g.fill()
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Barrel staves, running along the barrel's axis. */
export function staveTexture() {
  const [c, g] = canvas(512, 128)
  g.scale(2, 2)
  const n = 12
  for (let i = 0; i < n; i++) {
    const l = 0.85 + rand(i + 40) * 0.3
    g.fillStyle = `rgb(${Math.round(196 * l)},${Math.round(130 * l)},${Math.round(70 * l)})`
    g.fillRect((i * 256) / n, 0, 256 / n, 64)
    g.fillStyle = 'rgba(70,35,10,0.6)'
    g.fillRect((i * 256) / n, 0, 1.5, 64)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function endGrainTexture() {
  const [c, g] = canvas(64, 64)
  g.fillStyle = '#b97b44'
  g.fillRect(0, 0, 64, 64)
  g.strokeStyle = 'rgba(90,50,20,0.45)'
  for (let r = 4; r < 32; r += 5) {
    g.beginPath()
    g.arc(32, 32, r, 0, Math.PI * 2)
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Soft round blob: glows (white, additive) and contact shadows (black, alpha). */
export function softDot(core = 0.0) {
  const [c, g] = canvas(64, 64)
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(core, 'rgba(255,255,255,0.9)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

/** A label with chunky outlined text, for gates and barrels. Redraw with `draw`. */
export class Label {
  readonly texture: THREE.CanvasTexture
  private ctx: CanvasRenderingContext2D
  private shown = ''

  constructor(
    private w = 256,
    private h = 128,
  ) {
    const [c, g] = canvas(w, h)
    this.ctx = g
    this.texture = new THREE.CanvasTexture(c)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = 4
  }

  draw(text: string, color = '#ffffff', stroke = 'rgba(0,0,0,0.7)') {
    if (text === this.shown) return
    this.shown = text
    const { ctx: g, w, h } = this
    g.clearRect(0, 0, w, h)
    let size = h * 0.78
    g.font = `900 ${size}px Inter, system-ui, sans-serif`
    const width = g.measureText(text).width
    if (width > w * 0.92) {
      size *= (w * 0.92) / width
      g.font = `900 ${size}px Inter, system-ui, sans-serif`
    }
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    g.lineWidth = size * 0.16
    g.strokeStyle = stroke
    g.strokeText(text, w / 2, h / 2 + size * 0.04)
    g.fillStyle = color
    g.fillText(text, w / 2, h / 2 + size * 0.04)
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}
