// Numeric check of the fix outside the browser: bun check/check.ts
// A float32 transcription of ../src/donut.wgsl against a float64 reference solver (Durand-Kerner).
// It checks the mathematics; it does not compile the WGSL.
import { writeFileSync } from 'node:fs'

const f = Math.fround
type V = [number, number, number]
const add = (a: V, b: V): V => [f(a[0] + b[0]), f(a[1] + b[1]), f(a[2] + b[2])]
const sub = (a: V, b: V): V => [f(a[0] - b[0]), f(a[1] - b[1]), f(a[2] - b[2])]
const mul = (a: V, s: number): V => [f(a[0] * s), f(a[1] * s), f(a[2] * s)]
const dot = (a: V, b: V) => f(f(f(a[0] * b[0]) + f(a[1] * b[1])) + f(a[2] * b[2]))
const norm = (a: V) => mul(a, f(1 / f(Math.sqrt(dot(a, a)))))
const cross = (a: V, b: V): V => [f(a[1] * b[2] - a[2] * b[1]), f(a[2] * b[0] - a[0] * b[2]), f(a[0] * b[1] - a[1] * b[0])]

// ---- the fixed shader ----
function solveQuadratic(a: number, b: number, c: number): number[] {
  const delta = f(f(b * b) - f(f(4 * a) * c))
  if (delta < 0) return []
  const denom = f(1 / f(2 * a))
  const left = f(-b * denom), right = f(f(Math.sqrt(delta)) * denom)
  return [f(left + right), f(left - right)]
}
const horner = (k0: number, c: number[], t: number) => f(f(f(f(f(f(f(k0 * t) + c[0]) * t) + c[1]) * t) + c[2]) * t + c[3])
function rootsBetween(k0: number, c: number[], cuts: number[]) {
  const found: number[] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    let lo = cuts[i], hi = cuts[i + 1]
    const below = horner(k0, c, lo) < 0
    if (below === horner(k0, c, hi) < 0) continue
    for (let step = 0; step < 28; step++) {
      const mid = f(0.5 * f(lo + hi))
      if (horner(k0, c, mid) < 0 === below) lo = mid; else hi = mid
    }
    found.push(f(0.5 * f(lo + hi)))
  }
  return found
}
const withEnds = (inner: number[], l: number) => [-l, ...inner.map(x => Math.min(Math.max(x, -l), l)), l]
function coefficients(A: V, B: V, Rx: number, Ry: number) {
  const R2 = f(f(Rx * Rx) + f(Ry * Ry))
  const sq = (x: number) => f(x * x)
  const b = f(2 * dot(A, B)), c = dot(A, A)
  const beta = f(2 * b), gamma = f(f(2 * c) + sq(b)), delta = f(f(2 * b) * c), eps = sq(c)
  const u = f(f(gamma + f(4 * sq(f(Rx * B[2])))) - f(2 * R2))
  const v = f(f(delta + f(f(f(8 * sq(Rx)) * A[2]) * B[2])) - f(f(2 * R2) * b))
  const w = f(f(f(f(eps + f(4 * sq(f(Rx * A[2])))) - f(f(2 * R2) * c)) - f(4 * sq(f(Rx * Ry)))) + sq(R2))
  return [beta, u, v, w]
}
function getCoefficients(A: V, B: V, Rx: number, Ry: number) {
  const [beta, u, v, w] = coefficients(A, B, Rx, Ry)
  const limit = f(Rx + Ry)
  const second = solveQuadratic(12, f(6 * beta), f(2 * u)).sort((p, q) => p - q)
  const turns = rootsBetween(0, [4, f(3 * beta), f(2 * u), v], withEnds(second, limit))
  return rootsBetween(1, [beta, u, v, w], withEnds(turns, limit))
}
function fixedHits(o: V, d: V, n0: V, Rx: number, Ry: number) {
  const n = norm(n0)
  const e1 = norm(cross(Math.abs(n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0], n)), e2 = cross(n, e1)
  const B = norm(d), shift = dot(mul(o, -1), B), oc = add(o, mul(B, shift))
  const reach = f(Rx + Ry)
  if (dot(oc, oc) > f(reach * reach)) return { t: [] as number[], normal: null as V | null }
  const A: V = [dot(oc, e1), dot(oc, e2), dot(oc, n)], Bl: V = [dot(B, e1), dot(B, e2), dot(B, n)]
  const roots = getCoefficients(A, Bl, Rx, Ry)
  if (!roots.length) return { t: [], normal: null }
  const p = add(A, mul(Bl, roots[0])), len = f(Math.hypot(p[0], p[1]))
  const m = norm(sub(p, [f(f(p[0] / len) * Rx), f(f(p[1] / len) * Rx), 0]))
  const normal = add(add(mul(e1, m[0]), mul(e2, m[1])), mul(n, m[2]))
  return { t: roots.map(s => s + shift), normal }
}

// ---- the old method: sphere at the ring point under the plane crossing ----
function oldHit(o: V, d: V, n: V, Rx: number, Ry: number) {
  const p = add(o, mul(d, f(-dot(n, o) / dot(n, d))))
  const centre = mul(norm(p), Rx), oc = sub(o, centre)
  const ts = solveQuadratic(dot(d, d), f(2 * dot(d, oc)), f(dot(oc, oc) - f(Ry * Ry)))
  if (!ts.length) return null
  const t = Math.min(...ts)
  return { t, normal: norm(sub(add(o, mul(d, t)), centre)) }
}

// ---- reference, float64, coefficients expanded independently ----
type C = [number, number]
const cm = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
const cd = (a: C, b: C): C => { const q = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / q, (a[1] * b[0] - a[0] * b[1]) / q] }
const pm = (p: number[], q: number[]) => { const r = Array(p.length + q.length - 1).fill(0); p.forEach((a, i) => q.forEach((b, j) => (r[i + j] += a * b))); return r }
function reference(o: number[], d: number[], n0: number[], R: number, r: number) {
  const d3 = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const n = n0.map(x => x / Math.hypot(...n0)), B = d.map(x => x / Math.hypot(...d))
  const sq = [d3(o, o), 2 * d3(o, B), 1]                 // |p(t)|^2, low degree first
  const z = [d3(o, n), d3(B, n)]                          // height over the donut's plane
  const left = pm(sq.map((x, i) => (i ? x : x + R * R - r * r)), sq.map((x, i) => (i ? x : x + R * R - r * r)))
  const z2 = pm(z, z)
  const k = left.map((x, i) => x - 4 * R * R * ((sq[i] ?? 0) - (z2[i] ?? 0)))
  const ev = (t: C) => k.reduceRight<C>((acc, c) => { const m = cm(acc, t); return [m[0] + c, m[1]] }, [0, 0])
  let x: C[] = [0, 1, 2, 3].map(i => [-d3(o, B) + 1.3 * Math.cos(1.6 * i + 0.4), 1.3 * Math.sin(1.6 * i + 0.4)])
  for (let it = 0; it < 200; it++) {
    let worst = 0
    x = x.map((xi, i) => {
      let den: C = [1, 0]
      x.forEach((xj, j) => { if (i !== j) den = cm(den, [xi[0] - xj[0], xi[1] - xj[1]]) })
      const step = cd(ev(xi), den); worst = Math.max(worst, Math.hypot(...step))
      return [xi[0] - step[0], xi[1] - step[1]]
    })
    if (worst < 1e-13) break
  }
  return { t: x.filter(z => Math.abs(z[1]) < 1e-6).map(z => z[0]).sort((a, b) => a - b),
           gap: Math.min(...x.map(z => (Math.abs(z[1]) < 1e-6 ? Infinity : Math.abs(z[1])))) }
}
// distance from a point to the torus surface: a root must be on it
const off = (p: number[], n: number[], R: number, r: number) => {
  const l = Math.hypot(...n), h = (p[0] * n[0] + p[1] * n[1] + p[2] * n[2]) / l
  const rho = Math.sqrt(Math.max(0, p[0] ** 2 + p[1] ** 2 + p[2] ** 2 - h * h))
  return Math.abs(Math.hypot(rho - R, h) - r)
}

let seed = 1
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1
const unit = (): V => { for (;;) { const v: V = [rnd(), rnd(), rnd()]; const l = Math.hypot(...v); if (l > 0.1 && l < 1) return v.map(x => f(x / l)) as V } }

// The page's formulas for c3..c0, against the shader's coefficients, for any origin (b not zero)
function pageFormulas() {
  let worst = 0
  for (let i = 0; i < 100000; i++) {
    const o: V = [f(rnd() * 2), f(rnd() * 2), f(rnd() * 2)], d = unit()
    const R = f(0.6), r = f(0.2)
    const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2]
    const K = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - R * R - r * r
    const page = [
      4 * b,
      4 * b * b + 2 * K + 4 * R * R * d[2] ** 2,
      4 * b * K + 8 * R * R * o[2] * d[2],
      K * K + 4 * R * R * (o[2] ** 2 - r * r),
    ]
    coefficients(o, d, R, r).forEach((got, j) => (worst = Math.max(worst, Math.abs(got - page[j]) / Math.max(1, Math.abs(page[j])))))
  }
  console.log('quartic coefficients, page formulas against the shader, largest relative difference:', worst.toExponential(1))
}
pageFormulas()

function random(label: string, R: number, r: number, count: number) {
  let hits = 0, same = 0, differ = 0, graze = 0, maxErr = 0, maxOff = 0, oldBad = 0
  for (let i = 0; i < count; i++) {
    const n = unit(), target: V = [f(rnd() * (R + r)), f(rnd() * (R + r)), f(rnd() * (R + r))]
    const o = mul(unit(), 10), d = norm(sub(target, o))
    const ref = reference(o, d, n, R, r), got = fixedHits(o, d, n, R, r), old = oldHit(o, d, n, R, r)
    if (!!old !== ref.t.length > 0 || (old && Math.abs(old.t - ref.t[0]) > 0.01)) oldBad++
    if (ref.t.length) hits++
    if (got.t.length !== ref.t.length) {
      differ++
      // two roots almost equal: the ray only touches the surface
      if (ref.gap < 0.02 || ref.t.some((t, j) => j && t - ref.t[j - 1] < 0.02)) graze++
      continue
    }
    same++
    got.t.forEach((t, j) => {
      maxErr = Math.max(maxErr, Math.abs(t - ref.t[j]))
      maxOff = Math.max(maxOff, off(o.map((x, k) => x + t * d[k]), n, R, r))
    })
  }
  console.log(`${label} R=${R} r=${r}: ${count} rays, ${hits} hit the torus
  fixed: same number of roots on ${same}, different on ${differ} (${graze} of them tangent rays)
  fixed: largest root error ${maxErr.toExponential(1)}, largest distance to the surface ${maxOff.toExponential(1)}
  old:   wrong hit/miss or nearest distance off by more than 0.01 on ${oldBad} rays (${((100 * oldBad) / count).toFixed(1)}%)`)
}
random('random rays', 0.6, 0.2, 100000)
random('random rays', 0.6, 0.4, 100000)

// The /2a hypothesis: solveQuadratic against the textbook formula in float64.
let worst = 0
for (let i = 0; i < 100000; i++) {
  const a = 1 + Math.abs(rnd()), b = f(rnd() * 5), c = f(rnd() * 5), D = b * b - 4 * a * c
  if (D < 0.01) continue
  const got = solveQuadratic(f(a), b, c)
  const want = [(-b + Math.sqrt(D)) / (2 * f(a)), (-b - Math.sqrt(D)) / (2 * f(a))]
  got.forEach((g, j) => (worst = Math.max(worst, Math.abs(g - want[j]) / Math.max(1, Math.abs(want[j])))))
}
console.log('solveQuadratic, largest relative error:', worst.toExponential(1))

// The camera of the shader, donut tilted by "tilt" around the vertical axis: old, fixed and reference images.
const size = 240
function image(tilt: number, R: number, r: number) {
  const n: V = [f(Math.sin(tilt)), 0, f(Math.cos(tilt))]
  const rows: number[] = [], bad = { old: 0, fixed: 0 }
  for (let y = 0; y < size; y++) {
    const line: number[][] = [[], [], []]
    for (let x = 0; x < size; x++) {
      const o: V = [f((x + 0.5 - size / 2) / (size / 2)), f((y + 0.5 - size / 2) / (size / 2)), -10], d: V = [0, 0, 1]
      const ref = reference(o, d, n, R, r), got = fixedHits(o, d, n, R, r), old = oldHit(o, d, n, R, r)
      if (!!old !== ref.t.length > 0) bad.old++
      if (!!got.normal !== ref.t.length > 0) bad.fixed++
      let refShade = 0
      if (ref.t.length) {
        const p = o.map((v, k) => v + ref.t[0] * d[k]), h = p[0] * n[0] + p[1] * n[1] + p[2] * n[2]
        const q = p.map((v, k) => v - h * n[k]), l = Math.hypot(...q)
        refShade = ((p[2] - (q[2] * R) / l) / r) ** 2
      }
      const shade = (normal: V | null | undefined) => (normal ? Math.min(255, Math.round(255 * 1.1 * normal[2] ** 2)) : 0)
      line[0].push(shade(old?.normal)); line[1].push(shade(got.normal)); line[2].push(Math.min(255, Math.round(280 * refShade)))
    }
    rows.push(...line[0], ...Array(6).fill(255), ...line[1], ...Array(6).fill(255), ...line[2])
  }
  console.log(`tilt ${((tilt * 180) / Math.PI).toFixed(0)} deg, R=${R} r=${r}: pixels with wrong hit/miss: old ${bad.old}, fixed ${bad.fixed} (of ${size * size})`)
  return Buffer.concat([Buffer.from(`P5 ${size * 3 + 12} ${size} 255\n`), Buffer.from(rows)])
}
const out = process.argv[2]
for (const [tilt, r] of [[1.4, 0.2], [1.1, 0.4]]) {
  const img = image(tilt, 0.6, r)
  if (out) writeFileSync(`${out}/tilt-${Math.round(r * 10)}.pgm`, img)
}
