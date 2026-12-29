import './style.css'
import shaderCode from './donut.wgsl?raw'
import still from '../../docs/ray-tracer.webp'
import { drawDiagram } from './diagram'
import { axis, light, scene } from './scene'

const $ = <E extends Element>(selector: string) => document.querySelector<E>(selector)!
const canvas = $<HTMLCanvasElement>('#gpu')
const diagram = $<SVGSVGElement>('#diagram')
const caption = $<HTMLElement>('#hit')
const playButton = $<HTMLButtonElement>('#play')

type Key = keyof typeof scene
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
const start = { ...scene }
const degrees = (v: number) => `${Math.round((v * 180) / Math.PI)}°`
const format: Record<Key, (v: number) => string> = {
  R: v => v.toFixed(2),
  r: v => v.toFixed(2),
  D: v => v.toFixed(1),
  tilt: degrees,
  alpha: degrees,
  beta: degrees,
  speed: v => v.toFixed(1),
  pixel: v => v.toFixed(2),
}

/** Turning state: the time the animation has run, plus what dragging added. */
let phase = 0
let dragPitch = 0
let dragYaw = 0
let playing = !calm.matches
/** A still picture is drawn again only when something changed. */
let dirty = true

const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-key]'))

function show() {
  for (const input of inputs) {
    const key = input.dataset.key as Key
    input.value = String(scene[key])
    const text = format[key](scene[key])
    input.setAttribute('aria-valuetext', text)
    const output = document.querySelector(`output[for="${input.id}"]`)
    if (output) output.textContent = text
  }
  playButton.textContent = playing ? 'Pause' : 'Play'
  drawDiagram(diagram, caption)
  dirty = true
}

for (const input of inputs) {
  input.addEventListener('input', () => {
    const key = input.dataset.key as Key
    scene[key] = Number(input.value)
    // the tube stays thinner than the ring
    scene.r = Math.min(scene.r, scene.R - 0.02)
    show()
  })
}

playButton.addEventListener('click', () => {
  playing = !playing
  show()
})

$('#reset').addEventListener('click', () => {
  Object.assign(scene, start)
  phase = dragPitch = dragYaw = 0
  playing = !calm.matches
  show()
})

calm.addEventListener('change', () => {
  playing = !calm.matches
  show()
})

// Drag or arrow keys turn the donut. On touch, a vertical swipe still scrolls the page.
let last: { x: number; y: number } | null = null

function turn(yaw: number, pitch: number) {
  dragYaw += yaw
  dragPitch += pitch
  dirty = true
}

canvas.addEventListener('pointerdown', e => {
  last = { x: e.clientX, y: e.clientY }
  canvas.setPointerCapture(e.pointerId)
})
canvas.addEventListener('pointermove', e => {
  if (!last) return
  turn((last.x - e.clientX) * 0.01, (e.clientY - last.y) * 0.01)
  last = { x: e.clientX, y: e.clientY }
})
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => (last = null))

canvas.addEventListener('keydown', e => {
  const step = 0.15
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [step, 0],
    ArrowRight: [-step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }
  const move = moves[e.key]
  if (!move) return
  e.preventDefault()
  turn(...move)
})

new ResizeObserver(() => drawDiagram(diagram, caption)).observe(diagram)

/** Shows the still picture in place of the canvas, and says why. */
function fallback(reason: string) {
  canvas.hidden = true
  const image = $<HTMLImageElement>('#still')
  image.src = still
  image.hidden = false
  const note = $<HTMLElement>('#why')
  note.textContent = `${reason}, so this is a still picture. The sliders still move the diagram.`
  note.hidden = false
  $<HTMLElement>('#playback').hidden = true
  $<HTMLElement>('#drag').hidden = true
}

async function run() {
  if (!navigator.gpu) return fallback('This browser has no WebGPU')
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter) return fallback('WebGPU found no graphics adapter here')
  const device = await adapter.requestDevice()

  const context = canvas.getContext('webgpu')!
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: 'opaque' })

  const module = device.createShaderModule({ code: shaderCode })
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  })

  // Same order as struct Uniforms: resolution, R, r, axis, D, light, padding
  const uniforms = new Float32Array(12)
  const uniformBuffer = device.createBuffer({
    size: uniforms.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
  })

  // Match the canvas backing store to real device pixels
  const maxSide = device.limits.maxTextureDimension2D
  new ResizeObserver(([entry]) => {
    const box = entry.devicePixelContentBoxSize?.[0]
    const dpr = window.devicePixelRatio
    canvas.width = Math.max(1, Math.min(maxSide, box ? box.inlineSize : Math.round(entry.contentRect.width * dpr)))
    canvas.height = Math.max(1, Math.min(maxSide, box ? box.blockSize : Math.round(entry.contentRect.height * dpr)))
    dirty = true
  }).observe(canvas)

  device.lost.then(() => fallback('The graphics device stopped'))

  let previous = performance.now()

  function frame(now: number) {
    const step = Math.min(0.05, (now - previous) / 1000)
    previous = now
    if (playing && !last && scene.speed > 0) {
      phase += step * scene.speed
      dirty = true
    }
    if (dirty) {
      dirty = false
      uniforms.set([canvas.width, canvas.height, scene.R, scene.r])
      uniforms.set([...axis(scene.tilt + 0.3 * phase + dragPitch, 0.6 * phase + dragYaw), scene.D], 4)
      uniforms.set(light(), 8)
      device.queue.writeBuffer(uniformBuffer, 0, uniforms)

      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        }],
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bindGroup)
      pass.draw(3)
      pass.end()
      device.queue.submit([encoder.finish()])
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

show()
run().catch(() => fallback('WebGPU failed to start'))
