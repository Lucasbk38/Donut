import shaderCode from './donut.wgsl?raw'

const canvas = document.querySelector<HTMLCanvasElement>('#gpu')!

function fail(message: string): never {
  const el = document.querySelector<HTMLParagraphElement>('#error')!
  el.textContent = message
  el.hidden = false
  throw new Error(message)
}

async function main() {
  if (!navigator.gpu) fail('WebGPU is not supported in this browser.')

  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter) fail('No WebGPU adapter found.')
  const device = await adapter.requestDevice()

  const context = canvas.getContext('webgpu')!
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: 'opaque' })

  const module = device.createShaderModule({ code: shaderCode })
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  })

  // resolution.xy, time, padding — uniform buffers come in 16-byte chunks
  const uniforms = new Float32Array(4)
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
    canvas.width = Math.min(maxSide, box ? box.inlineSize : Math.round(entry.contentRect.width * dpr))
    canvas.height = Math.min(maxSide, box ? box.blockSize : Math.round(entry.contentRect.height * dpr))
  }).observe(canvas)

  const start = performance.now()

  function frame(now: number) {
    uniforms[0] = canvas.width
    uniforms[1] = canvas.height
    uniforms[2] = (now - start) / 1000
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

    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

main()
