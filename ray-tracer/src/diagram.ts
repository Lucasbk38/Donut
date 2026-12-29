// Side view: the scene cut by the vertical plane through the eye and the donut's center.
// Points are [z, y]; y points down, as on screen. The donut keeps its tilt, not its spin.
import { axis, light, scene, VIEW } from './scene'

type P = [number, number]

export function drawDiagram(svg: SVGSVGElement, caption: HTMLElement) {
  const { R, r, D, tilt, pixel } = scene
  const width = svg.clientWidth || 600
  const left = -D - 0.3
  const span = D + 0.3 + 1.45
  const scale = Math.min(width / span, 130)
  const height = Math.round(scale * 3)
  const x0 = (width - span * scale) / 2
  const at = ([z, y]: P): P => [x0 + (z - left) * scale, height / 2 + y * scale]
  const xy = (p: P) => at(p).map(v => v.toFixed(1)).join(' ')
  const line = (a: P, b: P, cls: string) => `<path class="${cls}" d="M${xy(a)}L${xy(b)}"/>`
  const text = (p: P, label: string, cls = '', dx = 0, dy = 0) => {
    const [x, y] = at(p)
    return `<text class="${cls}" x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}">${label}</text>`
  }
  const dot = (p: P, radius: number, cls: string) => {
    const [x, y] = at(p)
    return `<circle class="${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius}"/>`
  }

  const [, ay, az] = axis(tilt, 0)
  // direction from the center of the donut to the center of one tube section
  const u: P = [-ay, az]
  const centres: P[] = [[R * u[0], R * u[1]], [-R * u[0], -R * u[1]]]

  const eye: P = [-D, 0]
  const length = Math.hypot(D, VIEW * pixel)
  const d: P = [D / length, (VIEW * pixel) / length]
  const along = (t: number): P => [eye[0] + t * d[0], eye[1] + t * d[1]]

  const hits: { t: number; center: P }[] = []
  for (const center of centres) {
    const o: P = [eye[0] - center[0], eye[1] - center[1]]
    const b = o[0] * d[0] + o[1] * d[1]
    const delta = b * b - (o[0] * o[0] + o[1] * o[1] - r * r)
    if (delta < 0) continue
    for (const t of [-b - Math.sqrt(delta), -b + Math.sqrt(delta)]) hits.push({ t, center })
  }
  hits.sort((p, q) => p.t - q.t)

  const screenZ = -Math.min(1.4, (D + VIEW) / 2)
  const half = (VIEW * (D + screenZ)) / D
  const onScreen: P = [screenZ, (VIEW * pixel * (D + screenZ)) / D]

  let out = line([screenZ, -half], [screenZ, half], 'screen') + text([screenZ, -half], 'screen', 'label mid', 0, -8)
  out += line([ay * 1.3, -az * 1.3], [-ay * 1.3, az * 1.3], 'axis')
  for (const c of centres) out += `<circle class="tube" cx="${at(c)[0].toFixed(1)}" cy="${at(c)[1].toFixed(1)}" r="${(r * scale).toFixed(1)}"/>`

  out += line([0, 0], centres[0], 'ring') + dot([0, 0], 2.5, 'ink')
  out += text([(R / 2) * u[0], (R / 2) * u[1]], 'R', 'letter R', 8, 4)
  const c2 = centres[1]
  const rEnd: P = [c2[0] + r * 0.8, c2[1] - r * 0.6]
  out += line(c2, rEnd, 'radius') + dot(c2, 2.5, 'ink') + text(rEnd, 'r', 'letter r', 5, -3)

  out += line(eye, along(hits.length ? hits[0].t : length + 1.2), 'ray')
  if (hits.length) out += line(along(hits[0].t), along(length + 1.2), 'ray beyond')
  out += dot(eye, 6, 'ink') + text(eye, 'eye', 'label', -8, -14) + text([-D / 2 + screenZ / 2, 0], 'D', 'letter mid', 0, 18)
  out += line(eye, [screenZ, 0], 'measure')
  out += dot(onScreen, 3.5, 'ink')
  for (const hit of hits.slice(1)) out += dot(along(hit.t), 3, 'other')

  if (!hits.length) {
    caption.textContent = 'This ray misses the torus: no root, so the pixel stays black.'
  } else {
    const p = along(hits[0].t)
    const n: P = [(p[0] - hits[0].center[0]) / r, (p[1] - hits[0].center[1]) / r]
    const l = light()
    const toward: P = [l[2], l[1]]
    const arrow = (v: P, cls: string, label: string) => {
      const tip: P = [p[0] + v[0] * 0.5, p[1] + v[1] * 0.5]
      const angle = (Math.atan2(v[1], v[0]) * 180) / Math.PI
      const [tx, ty] = at(tip)
      return line(p, tip, cls) +
        `<path class="${cls} head" d="M0 0L-8 -4L-8 4Z" transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) rotate(${angle.toFixed(1)})"/>` +
        text(tip, label, 'letter', v[0] < 0 ? -12 : 6, label === 'l' ? -5 : 17)
    }
    out += arrow(n, 'normal', 'n')
    if (Math.hypot(...toward) > 0.15) out += arrow(toward, 'light', 'l')
    out += dot(p, 4.5, 'hit') + text(along(hits[0].t * 0.55), 't', 'letter', 0, pixel < 0 ? -8 : 18)

    const facingLight = Math.max(0, n[0] * l[2] + n[1] * l[1])
    const facingEye = Math.max(0, -(n[0] * d[0] + n[1] * d[1]))
    const brightness = Math.min(1, 1.1 * facingLight * facingEye)
    const grey = Math.round(255 * brightness)
    caption.innerHTML = `This ray crosses the surface ${hits.length} times. The nearest crossing is the pixel, with brightness ` +
      `${brightness.toFixed(2)} <span class="swatch" style="background: rgb(${grey} ${grey} ${grey})"></span>`
  }

  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.style.height = `${height}px`
  svg.innerHTML = out
}
