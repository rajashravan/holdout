// Chunky low-poly models built from primitives and merged into one geometry each, so a whole squad or horde
// draws as a handful of instanced meshes. Colors are vertex colors; parts meant to be tinted per instance are white.
// Local units: a character is ~1 tall, feet at y=0. Three's forward is -z; the squad faces -z, zombies face +z.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

interface Place {
  x?: number
  y?: number
  z?: number
  rx?: number
  ry?: number
  rz?: number
  sx?: number
  sy?: number
  sz?: number
}

function part(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, p: Place = {}) {
  const g = geo
  g.scale(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1)
  if (p.rx) g.rotateX(p.rx)
  if (p.ry) g.rotateY(p.ry)
  if (p.rz) g.rotateZ(p.rz)
  g.translate(p.x ?? 0, p.y ?? 0, p.z ?? 0)
  const c = new THREE.Color(color)
  const n = g.attributes.position.count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r
    arr[i * 3 + 1] = c.g
    arr[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  // Keep only what every part has, so they merge.
  for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(key)) g.deleteAttribute(key)
  return g
}

function merge(parts: THREE.BufferGeometry[]) {
  const nonIndexed = parts.map((p) => (p.index ? p.toNonIndexed() : p))
  const out = mergeGeometries(nonIndexed)!
  out.computeBoundingSphere()
  return out
}

const sphere = (r: number, w = 12, h = 8) => new THREE.SphereGeometry(r, w, h)
const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 8)
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z)
const cyl = (rt: number, rb: number, h: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg)

export const SOLDIER = {
  skin: '#f2c49c',
  helmet: '#2f78e6',
  helmetDark: '#235fc0',
  vest: '#dcc092',
  pack: '#8b7b55',
  belt: '#5a4630',
  pants: '#2c5bb5',
  boot: '#2a2a30',
}

/** Squad member, minus legs and gun (animated separately). Faces -z, so we see the backpack. */
export function soldierBody() {
  const s = SOLDIER
  return merge([
    part(capsule(0.2, 0.12), s.vest, { y: 0.52, sx: 1.12, sz: 0.85 }),
    part(cyl(0.215, 0.215, 0.06), s.belt, { y: 0.38 }),
    part(box(0.3, 0.3, 0.15), s.pack, { y: 0.55, z: 0.19 }),
    part(cyl(0.065, 0.065, 0.32, 8), '#6d7a4a', { y: 0.73, z: 0.19, rz: Math.PI / 2 }),
    part(sphere(0.22), s.skin, { y: 0.88 }),
    part(new THREE.SphereGeometry(0.245, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), s.helmet, { y: 0.9, sy: 0.92 }),
    part(cyl(0.26, 0.26, 0.04, 14), s.helmetDark, { y: 0.9 }),
    // Arms reaching forward to the gun.
    part(capsule(0.065, 0.2), s.vest, { x: -0.19, y: 0.6, z: -0.1, rx: -1.15, rz: -0.35 }),
    part(capsule(0.065, 0.2), s.vest, { x: 0.21, y: 0.6, z: -0.1, rx: -1.25, rz: 0.2 }),
    part(sphere(0.06, 8, 6), s.skin, { x: -0.07, y: 0.55, z: -0.28 }),
    part(sphere(0.06, 8, 6), s.skin, { x: 0.14, y: 0.56, z: -0.24 }),
  ])
}

/** One leg with its boot, hanging from a hip pivot at the origin. */
export function leg(pants: string, boot: string) {
  return merge([part(capsule(0.085, 0.18), pants, { y: -0.17 }), part(box(0.15, 0.08, 0.22), boot, { y: -0.34, z: -0.03 })])
}

/** Held rifle; the material color (weapon tier) tints it. Points -z. */
export function rifle() {
  return merge([
    part(box(0.08, 0.1, 0.36), '#5a5e66'),
    part(cyl(0.025, 0.025, 0.24, 6), '#3a3d44', { z: -0.28, rx: Math.PI / 2 }),
    part(box(0.06, 0.13, 0.07), '#3a3d44', { y: -0.1, z: -0.04 }),
    part(box(0.07, 0.09, 0.16), '#ffffff', { y: -0.01, z: 0.24 }),
    part(box(0.04, 0.05, 0.14), '#ffffff', { y: 0.07, z: -0.04 }),
  ])
}

/** Zombie skin: head, outstretched arms, hands. White so instance color sets the skin tone; eyes stay dark. */
export function zombieSkin() {
  return merge([
    part(sphere(0.21), '#ffffff', { y: 0.9 }),
    part(sphere(0.035, 6, 4), '#1a1a1a', { x: -0.075, y: 0.93, z: 0.18 }),
    part(sphere(0.035, 6, 4), '#1a1a1a', { x: 0.075, y: 0.93, z: 0.18 }),
    part(box(0.1, 0.025, 0.03), '#3a1a1a', { y: 0.82, z: 0.19 }),
    part(new THREE.SphereGeometry(0.22, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.6), '#cfd6c4', { y: 0.93, sy: 0.8 }),
    part(capsule(0.06, 0.26), '#ffffff', { x: -0.2, y: 0.63, z: 0.17, rx: Math.PI / 2 - 0.15 }),
    part(capsule(0.06, 0.26), '#ffffff', { x: 0.2, y: 0.66, z: 0.17, rx: Math.PI / 2 + 0.05 }),
    part(sphere(0.065, 8, 6), '#ffffff', { x: -0.2, y: 0.6, z: 0.37 }),
    part(sphere(0.065, 8, 6), '#ffffff', { x: 0.2, y: 0.67, z: 0.37 }),
  ])
}

/** Zombie torso; tinted per instance for a varied crowd. */
export function zombieShirt() {
  return merge([part(capsule(0.19, 0.14), '#ffffff', { y: 0.52, sz: 0.8 }), part(cyl(0.2, 0.19, 0.06), '#bbbbbb', { y: 0.36 })])
}

/** Barrel lying on its side, axis along x, sitting on y=0. Material array: [staves, end, end]. */
export function barrelGeometry() {
  const g = new THREE.CylinderGeometry(0.29, 0.29, 0.6, 18, 1)
  g.rotateZ(Math.PI / 2)
  g.translate(0, 0.29, 0)
  return g
}

export function barrelHoops() {
  return merge(
    [-0.2, 0.2].map((x) => part(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 18, 1, true), '#3c3f46', { x, y: 0.29, rz: Math.PI / 2 })),
  )
}

/** A chunky floating gun pickup, side-on, ~1 long. Tinted by material. */
export function pickupGun() {
  return merge([
    part(box(0.5, 0.16, 0.12), '#ffffff'),
    part(box(0.42, 0.06, 0.06), '#d0d0d0', { x: 0.42, y: 0.03 }),
    part(box(0.12, 0.24, 0.1), '#9a9a9a', { x: 0.05, y: -0.17, rz: -0.15 }),
    part(box(0.1, 0.2, 0.1), '#9a9a9a', { x: -0.14, y: -0.14, rz: 0.2 }),
    part(box(0.26, 0.14, 0.1), '#ffffff', { x: -0.36, y: -0.03, rz: 0.12 }),
    part(box(0.2, 0.05, 0.08), '#6a6a6a', { x: 0.05, y: 0.11 }),
  ])
}

/** Pine tree for the valley: trunk plus three stacked cones. ~1 tall. */
export function pine() {
  return merge([
    part(cyl(0.05, 0.07, 0.3, 5), '#4a3322', { y: 0.15 }),
    part(new THREE.ConeGeometry(0.32, 0.45, 7), '#ffffff', { y: 0.42 }),
    part(new THREE.ConeGeometry(0.25, 0.38, 7), '#f0f0f0', { y: 0.65 }),
    part(new THREE.ConeGeometry(0.17, 0.32, 7), '#e4e4e4', { y: 0.85 }),
  ])
}
