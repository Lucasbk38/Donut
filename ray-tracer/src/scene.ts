// The values the sliders set, and the vectors derived from them
export type Vec3 = [number, number, number]

export const scene = {
  R: 0.6,
  r: 0.2,
  D: 4,
  tilt: 0.5,
  speed: 1,
  alpha: 0,
  beta: 0,
  // the diagram's ray, as a height on the screen
  pixel: -0.38,
}

/** Half the view at the donut's center: the same constant as VIEW in donut.wgsl. */
export const VIEW = 1.15

/** Axis of the torus: (0, 0, 1) turned by pitch around x, then by yaw around y. y points down. */
export function axis(pitch: number, yaw: number): Vec3 {
  return [Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)]
}

/** Unit vector towards the light: (0, 0, -1), back at the eye, when both angles are zero. */
export function light(): Vec3 {
  const { alpha, beta } = scene
  return [Math.sin(alpha) * Math.cos(beta), -Math.sin(beta), -Math.cos(alpha) * Math.cos(beta)]
}
