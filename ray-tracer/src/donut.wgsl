// One ray per pixel, from the eye through the screen, against a torus.
// The hit is a root of a quartic in the distance t along the ray.

struct Uniforms {
    resolution: vec2f, // canvas size in pixels
    ring: f32,         // R
    tube: f32,         // r
    axis: vec3f,       // unit axis of the torus
    eye: f32,          // D, the eye sits at (0, 0, -D)
    light: vec3f,      // unit vector towards the light
}

@group(0) @binding(0) var<uniform> u: Uniforms;

// Half the height (or width, if smaller) of the view at the donut's center
const VIEW = 1.15;

// ---------- full-screen triangle ----------

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    // One oversized triangle covers the whole screen; the rasterizer clips it.
    var pos = array<vec2f, 3>(vec2f(-1.0, -3.0), vec2f(-1.0, 1.0), vec2f(3.0, 1.0));
    return vec4f(pos[i], 0.0, 1.0);
}

struct Ray {
    origin: vec3f,
    direction: vec3f,
}

fn rayAt(ray: Ray, t: f32) -> vec3f {
    return ray.origin + t * ray.direction;
}

// ---------- solveQuadratic ----------

// A fixed pair plus how many entries are valid.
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

// ---------- Donut ----------

struct Contact {
    hit: bool,
    normal: vec3f,
}

const NO_CONTACT = Contact(false, vec3f(0.0));

// Write the ray in the donut's own frame (z = its axis), solve the quartic,
// keep the nearest root.
fn donutGetContact(ray: Ray) -> Contact {
    let n = u.axis;
    let helper = select(vec3f(1, 0, 0), vec3f(0, 1, 0), abs(n.x) > 0.9);
    let e1 = normalize(cross(helper, n));
    let e2 = cross(n, e1);

    // Move the origin to the point of the ray closest to the donut's center.
    // From the eye the coefficients would be too large for f32.
    let B = ray.direction;
    let oc = rayAt(ray, -dot(ray.origin, B));

    let reach = u.ring + u.tube;
    if (dot(oc, oc) > reach * reach) { return NO_CONTACT; }

    let A = vec3f(dot(oc, e1), dot(oc, e2), dot(oc, n));
    let Bl = vec3f(dot(B, e1), dot(B, e2), dot(B, n));
    let roots = getCoefficients(A, Bl, vec2f(u.ring, u.tube));
    if (roots.n == 0u) { return NO_CONTACT; }

    // p = hit point in the donut's frame; q = closest point of the ring
    let p = A + roots.x[0] * Bl;
    let q = vec3f(normalize(p.xy) * u.ring, 0.0);
    let m = normalize(p - q);

    return Contact(true, m.x * e1 + m.y * e2 + m.z * n);
}

// ---------- per pixel ----------

@fragment
fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
    // The shorter side of the canvas spans [-VIEW, VIEW] at the donut's center
    let half = min(u.resolution.x, u.resolution.y) * 0.5;
    let pixel = (frag.xy - u.resolution * 0.5) / half * VIEW;

    let ray = Ray(vec3f(0.0, 0.0, -u.eye), normalize(vec3f(pixel, u.eye)));

    let contact = donutGetContact(ray);
    if (!contact.hit) {
        return vec4f(0.0, 0.0, 0.0, 1.0);
    }

    let facingLight = max(dot(contact.normal, u.light), 0.0);
    let facingEye = max(dot(contact.normal, -ray.direction), 0.0);
    return vec4f(vec3f(clamp(1.1 * facingLight * facingEye, 0.0, 1.0)), 1.0);
}
