(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const n of document.querySelectorAll('link[rel="modulepreload"]'))s(n);new MutationObserver(n=>{for(const t of n)if(t.type==="childList")for(const r of t.addedNodes)r.tagName==="LINK"&&r.rel==="modulepreload"&&s(r)}).observe(document,{childList:!0,subtree:!0});function u(n){const t={};return n.integrity&&(t.integrity=n.integrity),n.referrerPolicy&&(t.referrerPolicy=n.referrerPolicy),n.crossOrigin==="use-credentials"?t.credentials="include":n.crossOrigin==="anonymous"?t.credentials="omit":t.credentials="same-origin",t}function s(n){if(n.ep)return;n.ep=!0;const t=u(n);fetch(n.href,t)}})();const b=`// Port of Swift-Donut/main.swift. Every pixel runs \`fs\` in parallel on the GPU:
// it casts one ray, intersects the donut and the cube, and shades the hit.
//
// WGSL has no methods, overloads or optionals, so:
//   ray.at(t:)            -> rayAt(ray, t)
//   Optional<T>           -> a struct with a \`hit\` / \`count\` field
//   v.norm / .squaredNorm / .normalized -> length(v) / dot(v, v) / normalize(v)

struct Uniforms {
    resolution: vec2f, // canvas size in pixels
    time: f32,         // seconds since start (the Swift \`i\`)
}

@group(0) @binding(0) var<uniform> u: Uniforms;

// ---------- full-screen triangle ----------

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    // One oversized triangle covers the whole screen; the rasterizer clips it.
    var pos = array<vec2f, 3>(vec2f(-1.0, -3.0), vec2f(-1.0, 1.0), vec2f(3.0, 1.0));
    return vec4f(pos[i], 0.0, 1.0);
}

// ---------- quaternions (simd_quaternion / simd_act) ----------

// simd_quaternion(angle, axis): xyz = imaginary part, w = real part
fn quat(angle: f32, axis: vec3f) -> vec4f {
    return vec4f(axis * sin(angle * 0.5), cos(angle * 0.5));
}

// q1 * q2
fn qmul(a: vec4f, b: vec4f) -> vec4f {
    return vec4f(
        a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz),
        a.w * b.w - dot(a.xyz, b.xyz),
    );
}

// simd_act(q, v) = q * v * q⁻¹, in its cheap expanded form
fn act(q: vec4f, v: vec3f) -> vec3f {
    let t = 2.0 * cross(q.xyz, v);
    return v + q.w * t + cross(q.xyz, t);
}

// ---------- Vec extension ----------

// Vec.rotated(pitch:yaw:roll:) — roll first, then pitch, then yaw
fn rotated(v: vec3f, pitch: f32, yaw: f32, roll: f32) -> vec3f {
    let qPitch = quat(pitch, vec3f(1, 0, 0));
    let qYaw   = quat(yaw,   vec3f(0, 1, 0));
    let qRoll  = quat(roll,  vec3f(0, 0, 1));

    return act(qmul(qmul(qYaw, qPitch), qRoll), v);
}

// Vec.rotated(around:by:)
fn rotatedAround(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
    return act(quat(angle, normalize(axis)), v);
}

// ---------- solveQuadratic ----------

// Swift's [Double] becomes a fixed pair plus how many entries are valid.
struct Roots {
    count: u32,
    values: vec2f,
}

fn solveQuadratic(a: f32, b: f32, c: f32) -> Roots {
    let delta = b * b - 4.0 * a * c;

    if (delta < 0.0) {
        return Roots(0u, vec2f(0.0));
    }

    let denom = 1 / (2.0 * a);
    let left = -b * denom;
    let right = sqrt(delta) * denom;

    return Roots(2u, vec2f(left + right, left - right));
}

// ---------- Circle, Plane ----------

struct Circle {
    center: vec3f,
    radius: f32,
}

struct Plane {
    center: vec3f,
    normal: vec3f,
}

// ---------- Ray ----------

struct Ray {
    origin: vec3f,
    direction: vec3f,
}

// Ray.at(t:)
fn rayAt(ray: Ray, t: f32) -> vec3f {
    return ray.origin + t * ray.direction;
}

// Ray.proj(to point:)
fn rayProjPoint(ray: Ray, point: vec3f) -> vec3f {
    let t = dot(ray.direction, point - ray.origin) / dot(ray.direction, ray.direction);
    return rayAt(ray, t);
}

// Ray.proj(to plane:) — like the Swift version, assumes the plane goes through the origin
fn rayProjPlane(ray: Ray, plane: Plane) -> vec3f {
    let t = -dot(plane.normal, ray.origin) / dot(plane.normal, ray.direction);
    return rayAt(ray, t);
}

fn norm2 (v: vec3f) -> f32 {
    return dot(v, v);
}

fn squared (x: f32) -> f32 { return x * x; }

// ---------- ray / torus: the quartic ----------

// f(t) = k0 t^4 + c.x t^3 + c.y t^2 + c.z t + c.w
fn horner(k0: f32, c: vec4f, t: f32) -> f32 {
    return (((k0 * t + c.x) * t + c.y) * t + c.z) * t + c.w;
}

// Up to five increasing numbers: interval bounds, or the roots found in them.
struct Sorted {
    n: u32,
    x: array<f32, 5>,
}

// f is monotonic between two consecutive cuts, so each interval holds at most one
// root: there is one when f changes sign, and bisection finds it.
fn rootsBetween(k0: f32, c: vec4f, cuts: Sorted) -> Sorted {
    var found: Sorted;
    var bounds = cuts.x;
    for (var i = 0u; i + 1u < cuts.n; i++) {
        var lo = bounds[i];
        var hi = bounds[i + 1u];
        let below = horner(k0, c, lo) < 0.0;
        if (below == (horner(k0, c, hi) < 0.0)) { continue; }

        for (var step = 0; step < 28; step++) {
            let mid = 0.5 * (lo + hi);
            if ((horner(k0, c, mid) < 0.0) == below) { lo = mid; } else { hi = mid; }
        }
        found.x[found.n] = 0.5 * (lo + hi);
        found.n += 1u;
    }
    return found;
}

fn withEnds(inner: Sorted, limit: f32) -> Sorted {
    var out: Sorted;
    var values = inner.x;
    out.x[0] = -limit;
    out.n = 1u;
    for (var i = 0u; i < inner.n; i++) {
        out.x[out.n] = clamp(values[i], -limit, limit);
        out.n += 1u;
    }
    out.x[out.n] = limit;
    out.n += 1u;
    return out;
}

// Real roots of alpha t^4 + beta t^3 + u t^2 + v t + w in [-limit, limit], increasing.
// The roots of f'' cut the line where f' is monotonic; the roots of f' cut it where f is.
fn find_quartic_roots(alpha: f32, beta: f32, u: f32, v: f32, w: f32, limit: f32) -> Sorted {
    var bends: Sorted;
    let second = solveQuadratic(12.0 * alpha, 6.0 * beta, 2.0 * u);
    if (second.count == 2u) {
        bends.n = 2u;
        bends.x[0] = min(second.values.x, second.values.y);
        bends.x[1] = max(second.values.x, second.values.y);
    }

    let turns = rootsBetween(0.0, vec4f(4.0 * alpha, 3.0 * beta, 2.0 * u, v), withEnds(bends, limit));
    return rootsBetween(alpha, vec4f(beta, u, v, w), withEnds(turns, limit));
}

// Torus of axis z centred at the origin, ray A + tB with |B| = 1.
// R = (r_o, r_i): radius of the ring, radius of the tube.
fn getCoefficients (A: vec3f, B: vec3f, R: vec2f) -> Sorted {
    let R2 = dot(R, R);

    let b = 2 * dot(A, B);
    let c = norm2(A);

    let alpha = 1.;
    let beta = 2 * b;
    let gamma = 2 * c + squared(b);
    let delta = 2 * b * c;
    let epsilon = squared(c);

    let u = gamma
        + 4 * squared(R.x * B.z)
        - 2 * R2;

    let v = delta
        + 8 * squared(R.x) * A.z * B.z
        - 2 * R2 * b;

    let w = epsilon
        + 4 * squared(R.x * A.z)
        - 2 * R2 * c
        - 4 * squared(R.x * R.y)
        + squared(R2);

    return find_quartic_roots(alpha, beta, u, v, w, R.x + R.y);
}

// Ray.projWithT(to plane:)
struct ProjWithT {
    point: vec3f,
    t: f32,
}

fn rayProjWithT(ray: Ray, plane: Plane) -> ProjWithT {
    let t = dot(plane.normal, plane.center - ray.origin) / dot(plane.normal, ray.direction);
    return ProjWithT(rayAt(ray, t), t);
}

// Ray.intersects(with circle:) — points sorted by t, nearest first
struct Intersections {
    count: u32,
    first: vec3f,
    last: vec3f,
}

fn rayIntersectsCircle(ray: Ray, circle: Circle) -> Intersections {
    let oc = ray.origin - circle.center;
    let ts = solveQuadratic(
        dot(ray.direction, ray.direction),
        2.0 * dot(ray.direction, oc),
        dot(oc, oc) - circle.radius * circle.radius,
    );

    let tMin = min(ts.values.x, ts.values.y);
    let tMax = max(ts.values.x, ts.values.y);

    return Intersections(ts.count, rayAt(ray, tMin), rayAt(ray, tMax));
}

// ---------- Renderable ----------

// (point: Vec, normal: Vec)?
struct Contact {
    hit: bool,
    point: vec3f,
    normal: vec3f,
}

const NO_CONTACT = Contact(false, vec3f(0.0), vec3f(0.0));

// ---------- Donut ----------

struct Donut {
    plane: Plane,
    innerRadius: f32,
    outerRadius: f32,
}

// Donut.getContact: write the ray in the donut's own frame (z = its axis), solve
// the quartic, keep the nearest root.
fn donutGetContact(donut: Donut, ray: Ray) -> Contact {
    let n = normalize(donut.plane.normal);
    let helper = select(vec3f(1, 0, 0), vec3f(0, 1, 0), abs(n.x) > 0.9);
    let e1 = normalize(cross(helper, n));
    let e2 = cross(n, e1);

    // Move the origin to the point of the ray closest to the donut's centre. From
    // the camera (10 units away) the coefficients are too large for f32.
    let B = normalize(ray.direction);
    let shift = dot(donut.plane.center - ray.origin, B);
    let oc = rayAt(Ray(ray.origin, B), shift) - donut.plane.center;

    let reach = donut.outerRadius + donut.innerRadius;
    if (dot(oc, oc) > reach * reach) { return NO_CONTACT; }

    let A = vec3f(dot(oc, e1), dot(oc, e2), dot(oc, n));
    let Bl = vec3f(dot(B, e1), dot(B, e2), dot(B, n));
    let roots = getCoefficients(A, Bl, vec2f(donut.outerRadius, donut.innerRadius));
    if (roots.n == 0u) { return NO_CONTACT; }

    // p = hit point in the donut's frame; q = closest point of the ring
    let p = A + roots.x[0] * Bl;
    let q = vec3f(normalize(p.xy) * donut.outerRadius, 0.0);
    let m = normalize(p - q);
    let normal = m.x * e1 + m.y * e2 + m.z * n;
    let point = donut.plane.center + p.x * e1 + p.y * e2 + p.z * n;

    return Contact(true, point, normal);
}

// ---------- Cube ----------

struct Cube {
    center: vec3f,
    orientation: vec4f, // simd_quatd
    side: f32,
}

// Cube.getContact: test all 6 face planes, keep the nearest hit that lands
// inside its square face.
fn cubeGetContact(cube: Cube, ray: Ray) -> Contact {
    var normals = array<vec3f, 3>(
        act(cube.orientation, vec3f(1, 0, 0)),
        act(cube.orientation, vec3f(0, 1, 0)),
        act(cube.orientation, vec3f(0, 0, 1)),
    );

    // planesWithNormals: (Plane, index of its normal)
    var planes: array<Plane, 6>;
    var indices: array<i32, 6>;
    for (var i = 0; i < 3; i++) {
        planes[i * 2]     = Plane(cube.center + normals[i] * cube.side / 2.0,  normals[i]);
        planes[i * 2 + 1] = Plane(cube.center - normals[i] * cube.side / 2.0, -normals[i]);
        indices[i * 2]     = i;
        indices[i * 2 + 1] = i;
    }

    // tiny slack so f32 rounding doesn't open cracks along edges
    let halfSide = cube.side / 2.0 + 1e-4;
    var retT = 1e30; // .infinity
    var ret = NO_CONTACT;

    for (var k = 0; k < 6; k++) {
        let plane = planes[k];
        let i = indices[k];

        let pt = rayProjWithT(ray, plane);
        let vec = pt.point - plane.center;

        // tangentials = the two normals whose index isn't i, in order
        let ux = normals[select(0, 1, i == 0)];
        let uy = normals[select(2, 1, i == 2)];

        let x = dot(vec, ux);
        let y = dot(vec, uy);

        if (!(abs(x) <= halfSide && abs(y) <= halfSide)) { continue; }

        if (pt.t < retT) {
            retT = pt.t;
            ret = Contact(true, pt.point, plane.normal);
        }
    }

    return ret;
}

// ---------- per-pixel (the body of the Swift \`for y { for x { ... } }\`) ----------

@fragment
fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
    let i = u.time;
    // The shorter screen side spans [-1, 1] — what the Swift version got from
    // \`/ size * 2\` on rows, since terminal cells are twice as tall as wide.
    let size = min(u.resolution.x, u.resolution.y) * 0.5;

    // Orthographic camera: parallel rays from z = -10 looking down +z
    let ray = Ray(
        vec3f((frag.xy - u.resolution * 0.5) / size, -10.0),
        vec3f(0.0, 0.0, 1.0),
    );

    // The animation (the bottom of the Swift while-loop)
    let donut = Donut(
        Plane(vec3f(0.0), rotated(vec3f(0, 0, 1), i * 0.3, i * 0.6, i * 3.0)),
        0.2,
        0.6,
    );
    let cube = Cube(
        vec3f(0.0),
        qmul(quat(0.0, vec3f(1, 0, 0)), quat(i * 10.0, normalize(vec3f(1, 1, 0)))),
        0.8,
    );

    // \`donut.getContact(...) ?? cube.getContact(...)\`: donut always wins
    var contact = donutGetContact(donut, ray);
    if (!contact.hit) {
        // contact = cubeGetContact(cube, ray);
    }
    if (!contact.hit) {
        return vec4f(0.0, 0.0, 0.0, 1.0);
    }

    let light = normalize(vec3f(0, 0, 3));
    let brightness = -dot(light, contact.normal) * -dot(contact.normal, ray.direction);
    return vec4f(vec3f(clamp(brightness * 1.1, 0.0, 1.0)), 1.0);
}
`,c=document.querySelector("#gpu");function m(a){const e=document.querySelector("#error");throw e.textContent=a,e.hidden=!1,new Error(a)}async function g(){navigator.gpu||m("WebGPU is not supported in this browser.");const a=await navigator.gpu.requestAdapter();a||m("No WebGPU adapter found.");const e=await a.requestDevice(),u=c.getContext("webgpu"),s=navigator.gpu.getPreferredCanvasFormat();u.configure({device:e,format:s,alphaMode:"opaque"});const n=e.createShaderModule({code:b}),t=e.createRenderPipeline({layout:"auto",vertex:{module:n,entryPoint:"vs"},fragment:{module:n,entryPoint:"fs",targets:[{format:s}]},primitive:{topology:"triangle-list"}}),r=new Float32Array(4),f=e.createBuffer({size:r.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),p=e.createBindGroup({layout:t.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:f}}]}),d=e.limits.maxTextureDimension2D;new ResizeObserver(([l])=>{var h;const o=(h=l.devicePixelContentBoxSize)==null?void 0:h[0],i=window.devicePixelRatio;c.width=Math.min(d,o?o.inlineSize:Math.round(l.contentRect.width*i)),c.height=Math.min(d,o?o.blockSize:Math.round(l.contentRect.height*i))}).observe(c);const y=performance.now();function v(l){r[0]=c.width,r[1]=c.height,r[2]=(l-y)/1e3,e.queue.writeBuffer(f,0,r);const o=e.createCommandEncoder(),i=o.beginRenderPass({colorAttachments:[{view:u.getCurrentTexture().createView(),loadOp:"clear",storeOp:"store",clearValue:{r:0,g:0,b:0,a:1}}]});i.setPipeline(t),i.setBindGroup(0,p),i.draw(3),i.end(),e.queue.submit([o.finish()]),requestAnimationFrame(v)}requestAnimationFrame(v)}g();
