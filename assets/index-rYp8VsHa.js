(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const n of document.querySelectorAll('link[rel="modulepreload"]'))i(n);new MutationObserver(n=>{for(const a of n)if(a.type==="childList")for(const f of a.addedNodes)f.tagName==="LINK"&&f.rel==="modulepreload"&&i(f)}).observe(document,{childList:!0,subtree:!0});function s(n){const a={};return n.integrity&&(a.integrity=n.integrity),n.referrerPolicy&&(a.referrerPolicy=n.referrerPolicy),n.crossOrigin==="use-credentials"?a.credentials="include":n.crossOrigin==="anonymous"?a.credentials="omit":a.credentials="same-origin",a}function i(n){if(n.ep)return;n.ep=!0;const a=s(n);fetch(n.href,a)}})();const gt=`// One ray per pixel, from the eye through the screen, against a torus.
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
`,xt=""+new URL("ray-tracer-DP4USqnM.webp",import.meta.url).href,l={R:.6,r:.2,D:4,tilt:.5,speed:1,alpha:0,beta:0,pixel:-.38},O=1.15;function st(t,e){return[Math.cos(t)*Math.sin(e),-Math.sin(t),Math.cos(t)*Math.cos(e)]}function at(){const{alpha:t,beta:e}=l;return[Math.sin(t)*Math.cos(e),-Math.sin(e),-Math.cos(t)*Math.cos(e)]}function ct(t,e){const{R:s,r:i,D:n,tilt:a,pixel:f}=l,$=t.clientWidth||600,W=-n-.3,E=n+.3+1.45,x=Math.min($/E,130),B=Math.round(x*3),y=($-E*x)/2,h=([o,r])=>[y+(o-W)*x,B/2+r*x],b=o=>h(o).map(r=>r.toFixed(1)).join(" "),c=(o,r,d)=>`<path class="${d}" d="M${b(o)}L${b(r)}"/>`,q=(o,r,d="",v=0,R=0)=>{const[Q,X]=h(o);return`<text class="${d}" x="${(Q+v).toFixed(1)}" y="${(X+R).toFixed(1)}">${r}</text>`},C=(o,r,d)=>{const[v,R]=h(o);return`<circle class="${d}" cx="${v.toFixed(1)}" cy="${R.toFixed(1)}" r="${r}"/>`},[,V,Y]=st(a,0),L=[-V,Y],D=[[s*L[0],s*L[1]],[-s*L[0],-s*L[1]]],w=[-n,0],U=Math.hypot(n,O*f),P=[n/U,O*f/U],F=o=>[w[0]+o*P[0],w[1]+o*P[1]],p=[];for(const o of D){const r=[w[0]-o[0],w[1]-o[1]],d=r[0]*P[0]+r[1]*P[1],v=d*d-(r[0]*r[0]+r[1]*r[1]-i*i);if(!(v<0))for(const R of[-d-Math.sqrt(v),-d+Math.sqrt(v)])p.push({t:R,center:o})}p.sort((o,r)=>o.t-r.t);const M=-Math.min(1.4,(n+O)/2),H=O*(n+M)/n,ht=[M,O*f*(n+M)/n];let u=c([M,-H],[M,H],"screen")+q([M,-H],"screen","label mid",0,-8);u+=c([V*1.3,-Y*1.3],[-V*1.3,Y*1.3],"axis");for(const o of D)u+=`<circle class="tube" cx="${h(o)[0].toFixed(1)}" cy="${h(o)[1].toFixed(1)}" r="${(i*x).toFixed(1)}"/>`;u+=c([0,0],D[0],"ring")+C([0,0],2.5,"ink"),u+=q([s/2*L[0],s/2*L[1]],"R","letter R",8,4);const G=D[1],nt=[G[0]+i*.8,G[1]-i*.6];u+=c(G,nt,"radius")+C(G,2.5,"ink")+q(nt,"r","letter r",5,-3),u+=c(w,F(p.length?p[0].t:U+1.2),"ray"),p.length&&(u+=c(F(p[0].t),F(U+1.2),"ray beyond")),u+=C(w,6,"ink")+q(w,"eye","label",-8,-14)+q([-n/2+M/2,0],"D","letter mid",0,18),u+=c(w,[M,0],"measure"),u+=C(ht,3.5,"ink");for(const o of p.slice(1))u+=C(F(o.t),3,"other");if(!p.length)e.textContent="This ray misses the torus: no root, so the pixel stays black.";else{const o=F(p[0].t),r=[(o[0]-p[0].center[0])/i,(o[1]-p[0].center[1])/i],d=at(),v=[d[2],d[1]],R=(k,rt,it)=>{const Z=[o[0]+k[0]*.5,o[1]+k[1]*.5],pt=Math.atan2(k[1],k[0])*180/Math.PI,[mt,vt]=h(Z);return c(o,Z,rt)+`<path class="${rt} head" d="M0 0L-8 -4L-8 4Z" transform="translate(${mt.toFixed(1)} ${vt.toFixed(1)}) rotate(${pt.toFixed(1)})"/>`+q(Z,it,"letter",k[0]<0?-12:6,it==="l"?-5:17)};u+=R(r,"normal","n"),Math.hypot(...v)>.15&&(u+=R(v,"light","l")),u+=C(o,4.5,"hit")+q(F(p[0].t*.55),"t","letter",0,f<0?-8:18);const Q=Math.max(0,r[0]*d[2]+r[1]*d[1]),X=Math.max(0,-(r[0]*P[0]+r[1]*P[1])),ot=Math.min(1,1.1*Q*X),j=Math.round(255*ot);e.innerHTML=`This ray crosses the surface ${p.length} times. The nearest crossing is the pixel, with brightness ${ot.toFixed(2)} <span class="swatch" style="background: rgb(${j} ${j} ${j})"></span>`}t.setAttribute("viewBox",`0 0 ${$} ${B}`),t.style.height=`${B}px`,t.innerHTML=u}const g=t=>document.querySelector(t),m=g("#gpu"),J=g("#diagram"),lt=g("#hit"),ut=g("#play"),I=window.matchMedia("(prefers-reduced-motion: reduce)"),yt={...l},K=t=>`${Math.round(t*180/Math.PI)}°`,bt={R:t=>t.toFixed(2),r:t=>t.toFixed(2),D:t=>t.toFixed(1),tilt:K,alpha:K,beta:K,speed:t=>t.toFixed(1),pixel:t=>t.toFixed(2)};let N=0,tt=0,et=0,S=!I.matches,z=!0;const dt=Array.from(document.querySelectorAll("input[data-key]"));function T(){for(const t of dt){const e=t.dataset.key;t.value=String(l[e]);const s=bt[e](l[e]);t.setAttribute("aria-valuetext",s);const i=document.querySelector(`output[for="${t.id}"]`);i&&(i.textContent=s)}ut.textContent=S?"Pause":"Play",ct(J,lt),z=!0}for(const t of dt)t.addEventListener("input",()=>{const e=t.dataset.key;l[e]=Number(t.value),l.r=Math.min(l.r,l.R-.02),T()});ut.addEventListener("click",()=>{S=!S,T()});g("#reset").addEventListener("click",()=>{Object.assign(l,yt),N=tt=et=0,S=!I.matches,T()});I.addEventListener("change",()=>{S=!I.matches,T()});let A=null;function ft(t,e){et+=t,tt+=e,z=!0}m.addEventListener("pointerdown",t=>{A={x:t.clientX,y:t.clientY},m.setPointerCapture(t.pointerId)});m.addEventListener("pointermove",t=>{A&&(ft((A.x-t.clientX)*.01,(t.clientY-A.y)*.01),A={x:t.clientX,y:t.clientY})});for(const t of["pointerup","pointercancel"])m.addEventListener(t,()=>A=null);m.addEventListener("keydown",t=>{const i={ArrowLeft:[.15,0],ArrowRight:[-.15,0],ArrowUp:[0,-.15],ArrowDown:[0,.15]}[t.key];i&&(t.preventDefault(),ft(...i))});new ResizeObserver(()=>ct(J,lt)).observe(J);function _(t){m.hidden=!0;const e=g("#still");e.src=xt,e.hidden=!1;const s=g("#why");s.textContent=`${t}, so this is a still picture. The sliders still move the diagram.`,s.hidden=!1,g("#playback").hidden=!0,g("#drag").hidden=!0}async function wt(){if(!navigator.gpu)return _("This browser has no WebGPU");const t=await navigator.gpu.requestAdapter();if(!t)return _("WebGPU found no graphics adapter here");const e=await t.requestDevice(),s=m.getContext("webgpu"),i=navigator.gpu.getPreferredCanvasFormat();s.configure({device:e,format:i,alphaMode:"opaque"});const n=e.createShaderModule({code:gt}),a=await e.createRenderPipelineAsync({layout:"auto",vertex:{module:n,entryPoint:"vs"},fragment:{module:n,entryPoint:"fs",targets:[{format:i}]},primitive:{topology:"triangle-list"}}),f=new Float32Array(12),$=e.createBuffer({size:f.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),W=e.createBindGroup({layout:a.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:$}}]}),E=e.limits.maxTextureDimension2D;new ResizeObserver(([y])=>{var c;const h=(c=y.devicePixelContentBoxSize)==null?void 0:c[0],b=window.devicePixelRatio;m.width=Math.max(1,Math.min(E,h?h.inlineSize:Math.round(y.contentRect.width*b))),m.height=Math.max(1,Math.min(E,h?h.blockSize:Math.round(y.contentRect.height*b))),z=!0}).observe(m),e.lost.then(()=>_("The graphics device stopped"));let x=performance.now();function B(y){const h=Math.min(.05,(y-x)/1e3);if(x=y,S&&!A&&l.speed>0&&(N+=h*l.speed,z=!0),z){z=!1,f.set([m.width,m.height,l.R,l.r]),f.set([...st(l.tilt+.3*N+tt,.6*N+et),l.D],4),f.set(at(),8),e.queue.writeBuffer($,0,f);const b=e.createCommandEncoder(),c=b.beginRenderPass({colorAttachments:[{view:s.getCurrentTexture().createView(),loadOp:"clear",storeOp:"store",clearValue:{r:0,g:0,b:0,a:1}}]});c.setPipeline(a),c.setBindGroup(0,W),c.draw(3),c.end(),e.queue.submit([b.finish()])}requestAnimationFrame(B)}requestAnimationFrame(B)}T();wt().catch(()=>_("WebGPU failed to start"));
