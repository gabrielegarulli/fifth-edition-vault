// Static white-on-alpha GPU stamp textures for native PixiJS spell effects
// (MYDND-339). Painted once onto small offscreen canvases and uploaded once per
// Pixi renderer, then tinted, scaled, rotated and blended (`normal` / `add`) on
// the GPU with zero per-frame Canvas 2D drawing or `texImage2D` uploads.

import { CONE_HALF_ANGLE, TAU } from '../model/fxProfiles'

export type StampKind =
  | 'glow'
  | 'soft'
  | 'ringSoft'
  | 'linearV'
  | 'linearH'
  | 'coneGrad'
  | 'spark'
  | 'crystal'
  | 'bubble'
  | 'droplet'
  | 'star'
  | 'hex'
  | 'ring'
  | 'rock'
  | 'needle'
  | 'crescent'

export interface StampSpec {
  readonly width: number
  readonly height: number
  readonly ax: number
  readonly ay: number
}

/** Natural pixel dimensions and anchor for every GPU stamp template. */
export const STAMP_SPECS: Record<StampKind, StampSpec> = {
  glow: { width: 64, height: 64, ax: 0.5, ay: 0.5 },
  soft: { width: 128, height: 128, ax: 0.5, ay: 0.5 },
  ringSoft: { width: 128, height: 128, ax: 0.5, ay: 0.5 },
  linearV: { width: 16, height: 128, ax: 0.5, ay: 1 },
  linearH: { width: 128, height: 16, ax: 0.5, ay: 0.5 },
  coneGrad: { width: 128, height: 128, ax: 0, ay: 0.5 },
  spark: { width: 64, height: 16, ax: 1, ay: 0.5 },
  crystal: { width: 64, height: 32, ax: 0.5, ay: 0.5 },
  bubble: { width: 64, height: 64, ax: 0.5, ay: 0.5 },
  droplet: { width: 64, height: 32, ax: 0.5, ay: 0.5 },
  star: { width: 64, height: 64, ax: 0.5, ay: 0.5 },
  hex: { width: 64, height: 64, ax: 0.5, ay: 0.5 },
  ring: { width: 64, height: 64, ax: 0.5, ay: 0.5 },
  rock: { width: 64, height: 64, ax: 0.5, ay: 0.5 },
  needle: { width: 64, height: 24, ax: 0.5, ay: 0.5 },
  crescent: { width: 64, height: 64, ax: 0.5, ay: 0.5 },
}

export const STAMP_KINDS = Object.keys(STAMP_SPECS) as readonly StampKind[]

/** Paints one white-on-alpha stamp template onto a fresh canvas context once. */
export function paintStamp(g: CanvasRenderingContext2D, kind: StampKind): void {
  const { width: w, height: h } = STAMP_SPECS[kind]
  const cx = w / 2
  const cy = h / 2
  const r = Math.min(cx, cy)

  switch (kind) {
    case 'glow': {
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r)
      grad.addColorStop(0, 'rgba(255,255,255,1)')
      grad.addColorStop(0.24, 'rgba(255,255,255,0.92)')
      grad.addColorStop(0.55, 'rgba(255,255,255,0.42)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
      return
    }
    case 'soft': {
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r)
      grad.addColorStop(0, 'rgba(255,255,255,1)')
      grad.addColorStop(0.45, 'rgba(255,255,255,0.68)')
      grad.addColorStop(0.78, 'rgba(255,255,255,0.28)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
      return
    }
    case 'ringSoft': {
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r)
      grad.addColorStop(0, 'rgba(255,255,255,0.12)')
      grad.addColorStop(0.58, 'rgba(255,255,255,0.58)')
      grad.addColorStop(0.86, 'rgba(255,255,255,0.95)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
      return
    }
    case 'linearV': {
      const grad = g.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0, 'rgba(255,255,255,0)')
      grad.addColorStop(0.52, 'rgba(255,255,255,0.62)')
      grad.addColorStop(1, 'rgba(255,255,255,1)')
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
      return
    }
    case 'linearH': {
      const grad = g.createLinearGradient(0, 0, w, 0)
      grad.addColorStop(0, 'rgba(255,255,255,0)')
      grad.addColorStop(0.22, 'rgba(255,255,255,0.55)')
      grad.addColorStop(0.5, 'rgba(255,255,255,1)')
      grad.addColorStop(0.78, 'rgba(255,255,255,0.55)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
      return
    }
    case 'coneGrad': {
      // Apex at (0, cy), fanning to radius w along +X at ±CONE_HALF_ANGLE.
      g.beginPath()
      g.moveTo(0, cy)
      g.arc(0, cy, w, -CONE_HALF_ANGLE, CONE_HALF_ANGLE)
      g.closePath()
      const grad = g.createRadialGradient(0, cy, 2, 0, cy, w)
      grad.addColorStop(0, 'rgba(255,255,255,1)')
      grad.addColorStop(0.45, 'rgba(255,255,255,0.72)')
      grad.addColorStop(0.85, 'rgba(255,255,255,0.45)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grad
      g.fill()
      return
    }
    case 'spark': {
      const grad = g.createLinearGradient(4, cy, w - 4, cy)
      grad.addColorStop(0, 'rgba(255,255,255,0)')
      grad.addColorStop(0.45, 'rgba(255,255,255,0.75)')
      grad.addColorStop(1, 'rgba(255,255,255,1)')
      g.strokeStyle = grad
      g.lineWidth = 7
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(5, cy)
      g.lineTo(w - 5, cy)
      g.stroke()
      g.strokeStyle = 'rgba(255,255,255,1)'
      g.lineWidth = 2.8
      g.beginPath()
      g.moveTo(w * 0.45, cy)
      g.lineTo(w - 4, cy)
      g.stroke()
      return
    }
    case 'crystal': {
      g.fillStyle = 'rgba(255,255,255,0.85)'
      g.strokeStyle = 'rgba(255,255,255,1)'
      g.lineWidth = 2.4
      g.beginPath()
      g.moveTo(w - 4, cy)
      g.lineTo(cx, h - 4)
      g.lineTo(6, cy)
      g.lineTo(cx, 4)
      g.closePath()
      g.fill()
      g.stroke()
      return
    }
    case 'bubble': {
      const br = r - 5
      g.fillStyle = 'rgba(255,255,255,0.22)'
      g.strokeStyle = 'rgba(255,255,255,0.95)'
      g.lineWidth = 3.5
      g.beginPath()
      g.arc(cx, cy, br, 0, TAU)
      g.fill()
      g.stroke()
      g.fillStyle = 'rgba(255,255,255,1)'
      g.beginPath()
      g.arc(cx - br * 0.32, cy - br * 0.32, br * 0.22, 0, TAU)
      g.fill()
      return
    }
    case 'droplet': {
      g.fillStyle = 'rgba(255,255,255,0.95)'
      g.beginPath()
      g.ellipse(cx, cy, cx - 4, cy - 4, 0, 0, TAU)
      g.fill()
      return
    }
    case 'star': {
      const outer = r - 3
      const inner = outer * 0.22
      g.fillStyle = 'rgba(255,255,255,1)'
      g.beginPath()
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4
        const d = k % 2 === 0 ? outer : inner
        const x = cx + Math.cos(a) * d
        const y = cy + Math.sin(a) * d
        if (k === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.closePath()
      g.fill()
      return
    }
    case 'hex': {
      const hr = r - 5
      g.strokeStyle = 'rgba(255,255,255,1)'
      g.lineWidth = 4
      g.beginPath()
      for (let k = 0; k < 6; k++) {
        const a = (k * TAU) / 6
        const x = cx + Math.cos(a) * hr
        const y = cy + Math.sin(a) * hr
        if (k === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.closePath()
      g.stroke()
      return
    }
    case 'ring': {
      g.strokeStyle = 'rgba(255,255,255,1)'
      g.lineWidth = 4.5
      g.beginPath()
      g.arc(cx, cy, r - 5, 0, TAU)
      g.stroke()
      return
    }
    case 'rock': {
      const rr = r - 6
      g.fillStyle = 'rgba(255,255,255,0.92)'
      g.strokeStyle = 'rgba(200,200,200,0.85)'
      g.lineWidth = 2.5
      g.beginPath()
      g.moveTo(cx - rr, cy - rr * 0.5)
      g.lineTo(cx + rr * 0.3, cy - rr * 0.9)
      g.lineTo(cx + rr, cy + rr * 0.2)
      g.lineTo(cx, cy + rr * 0.9)
      g.lineTo(cx - rr * 0.8, cy + rr * 0.6)
      g.closePath()
      g.fill()
      g.stroke()
      return
    }
    case 'needle': {
      g.strokeStyle = 'rgba(255,255,255,0.9)'
      g.lineWidth = 3.5
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(6, cy)
      g.lineTo(w - 14, cy)
      g.stroke()
      g.fillStyle = 'rgba(255,255,255,1)'
      g.beginPath()
      g.moveTo(w - 3, cy)
      g.lineTo(w - 18, cy - 6.5)
      g.lineTo(w - 18, cy + 6.5)
      g.closePath()
      g.fill()
      return
    }
    case 'crescent': {
      const cr = r - 8
      g.lineCap = 'round'
      g.strokeStyle = 'rgba(255,255,255,0.7)'
      g.lineWidth = 10
      g.beginPath()
      g.arc(cx, cy, cr, -0.95, 0.95)
      g.stroke()
      g.strokeStyle = 'rgba(255,255,255,1)'
      g.lineWidth = 4.2
      g.beginPath()
      g.arc(cx, cy, cr, -0.85, 0.85)
      g.stroke()
      return
    }
  }
}
