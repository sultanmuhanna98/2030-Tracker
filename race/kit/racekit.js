// Race layer shared by the sand world and the sea world: four lanes on a track, one direction, swipe between lanes.
// The engine draws the world, the rider, the camera and the light; this layer moves the rider and runs the race.
// Same seed on both sides, so both racers meet the same pattern of energy, hydrogen, boxes and obstacles.
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, mix = (a, b, t) => a + (b - a) * t;
const sst = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export const NL = 3, LW = 3.7, HW = NL * LW / 2;   // three lanes of 3.7 m
const ALL = [...Array(NL).keys()];
export const laneC = i => (i - (NL - 1) / 2) * LW;
export const LEN = 2900;                            // metres laid out (more than anyone rides in 90 s)
const G_AIR = 34, JUMP = 12.8;                     // jump: about 2.4 m high, 0.75 s in the air

// ---------- layout: the same list for both worlds ----------
export function layout(seed) {
  const r = rng(seed), it = [], ri = n => (r() * n) | 0;
  const rows = [];
  // obstacle rows: every row leaves at least one way through
  for (let s = 140; s < LEN - 40; s += 36 + r() * 26) {
    const p = r(); let row;
    if (p < .12) row = [{ k: 'lo', lanes: ALL.slice() }];
    else if (p < .55) { const free = ri(NL); row = ALL.filter(l => l != free).map(l => ({ k: 'blk', lanes: [l] })); row.free = free; }
    else {
      const L = ALL.slice().sort(() => r() - .5), free = L[0], kinds = [];
      for (let i = 1; i < NL; i++) { const q = r(); if (q < .3) kinds.push({ k: 'blk', lanes: [L[i]] }); else if (q < .7) kinds.push({ k: 'lo', lanes: [L[i]] }); else kinds.push({ k: 'hi', lanes: [L[i]] }); }
      row = []; for (const o of kinds.sort((a, b) => a.lanes[0] - b.lanes[0])) { const last = row[row.length - 1]; if (last && last.k == o.k && o.k != 'blk' && last.lanes[last.lanes.length - 1] + 1 == o.lanes[0]) last.lanes.push(o.lanes[0]); else row.push(o); }
      row.free = free;
    }
    for (const o of row) it.push({ ...o, s });
    rows.push({ s, row });
  }
  const busy = (s, lane, gap = 5) => rows.some(R => Math.abs(R.s - s) < gap && R.row.some(o => o.lanes.includes(lane)));
  // hydrogen in groups of three; boxes now and then
  for (const q of [260, 330, 400, 900, 980, 1060, 1560, 1640, 1720, 2200, 2280, 2360]) { let lane = ri(NL), s = q + (r() - .5) * 10; for (let k = 0; k < NL && busy(s, lane, 7); k++) lane = (lane + 1) % NL; it.push({ k: 'h2', s, lane }); }
  for (let q = 200; q < LEN - 60; q += 150 + r() * 70) { let lane = ri(NL); for (let k = 0; k < NL && busy(q, lane, 7); k++) lane = (lane + 1) % NL; it.push({ k: 'box', s: q, lane }); }
  // energy: lines in a lane, lane switches, and arcs over low pieces
  let s = 50, lane = ri(NL);
  while (s < LEN - 30) {
    const n = 7 + ri(6), gap = 4.2;
    for (let i = 0; i < n; i++) {
      const q = s + i * gap;
      const lo = rows.find(R => Math.abs(R.s - q) < 7 && R.row.some(o => o.lanes.includes(lane)));
      if (lo) {
        const o = lo.row.find(o => o.lanes.includes(lane));
        if (o.k == 'lo') { const u = (q - lo.s + 7) / 14; it.push({ k: 'orb', s: q, lane, y: 1.3 + Math.sin(clamp(u) * Math.PI) * 2.4 }); continue; }
        if (o.k == 'hi') { it.push({ k: 'orb', s: q, lane, y: .7 }); continue; }
        // a block: the line steps to a free lane
        const fr = lo.row.free ?? ALL.find(l => !lo.row.some(o => o.lanes.includes(l)));
        if (fr !== undefined) lane = fr; continue;
      }
      it.push({ k: 'orb', s: q, lane, y: 1.3 });
      if (i == (n >> 1) && r() < .35) { const nl = clamp(lane + (r() < .5 ? -1 : 1), 0, NL - 1); if (!busy(q + gap, nl)) lane = nl; }
    }
    s += n * gap + 8 + r() * 14; if (r() < .5) lane = clamp(lane + (r() < .5 ? -1 : 1), 0, NL - 1);
  }
  return it;
}

// ---------- glow points: halos, sparks ----------
function glowMat(T) {
  return new T.ShaderMaterial({
    uniforms: { uScale: { value: 600 } }, transparent: true, depthWrite: false,
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
    vertexShader: `attribute float size;attribute vec4 col;varying vec4 vC;uniform float uScale;
      void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=min(512.,size*uScale/max(.5,-mv.z));vC=col;}`,
    fragmentShader: `varying vec4 vC;void main(){vec2 d=gl_PointCoord-.5;float r=length(d)*2.;if(r>1.)discard;
      float a=exp(-r*r*3.2)*(1.-r*r)+smoothstep(.3,.0,r)*.9;gl_FragColor=vec4(vC.rgb*a*vC.a,1.);}`
  });
}
class Glow {
  constructor(T, n) {
    this.n = n; const g = new T.BufferGeometry();
    this.p = new Float32Array(n * 3); this.s = new Float32Array(n); this.c = new Float32Array(n * 4);
    g.setAttribute('position', new T.BufferAttribute(this.p, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('size', new T.BufferAttribute(this.s, 1).setUsage(T.DynamicDrawUsage));
    g.setAttribute('col', new T.BufferAttribute(this.c, 4).setUsage(T.DynamicDrawUsage));
    g.boundingSphere = new T.Sphere(new T.Vector3(), 1e7);
    this.m = new T.Points(g, glowMat(T)); this.m.frustumCulled = false; this.m.renderOrder = 5; this.i = 0;
  }
  begin() { this.i = 0; }
  add(x, y, z, s, r, g, b, a) { if (this.i >= this.n) return; const i = this.i++, j = i * 3, k = i * 4; this.p[j] = x; this.p[j + 1] = y; this.p[j + 2] = z; this.s[i] = s; this.c[k] = r; this.c[k + 1] = g; this.c[k + 2] = b; this.c[k + 3] = a; }
  end() { const g = this.m.geometry; g.setDrawRange(0, this.i); for (const k of ['position', 'size', 'col']) g.attributes[k].needsUpdate = true; }
}
class Sparks {
  constructor(n) { this.L = []; this.n = n; }
  add(x, y, z, vx, vy, vz, life, size, r, g, b, grav = 6) { if (this.L.length >= this.n) this.L.shift(); this.L.push({ x, y, z, vx, vy, vz, t: 0, life, size, r, g, b, grav }); }
  burst(x, y, z, n, sp, c, up = 3, life = .7, size = .5) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, e = Math.random() * 2 - 1, q = Math.sqrt(1 - e * e), v = sp * (.4 + Math.random() * .6); this.add(x, y, z, Math.cos(a) * q * v, e * v * .6 + up, Math.sin(a) * q * v, life * (.6 + Math.random() * .7), size * (.6 + Math.random() * .8), c[0], c[1], c[2]); } }
  update(d, G) { for (let i = this.L.length - 1; i >= 0; i--) { const p = this.L[i]; p.t += d; if (p.t >= p.life) { this.L.splice(i, 1); continue; } p.vy -= p.grav * d; const k = Math.exp(-1.8 * d); p.vx *= k; p.vz *= k; p.x += p.vx * d; p.y += p.vy * d; p.z += p.vz * d; const u = 1 - p.t / p.life; G.add(p.x, p.y, p.z, p.size * (.4 + .6 * u), p.r, p.g, p.b, u * u); } }
}
function canvasTex(T, w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; }
const addMat = (T, o) => Object.assign(new T.MeshBasicMaterial({ transparent: true, depthWrite: false, ...o }), { blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor });

// ---------- the race on one side ----------
export function makeRace(A) {
  const T = A.THREE, G = A.G, scene = A.scene, cam = A.cam, sun = A.kind == 'sun', P = A.P;
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
  const TEAM = sun ? [3.4, 2.0, .55] : [.7, 2.1, 3.6], H2C = [.35, 1.3, 3.8];
  const NEON = sun ? [1.9, .95, .24] : [.32, 1.5, 2.6];
  const R = window.RACE = {
    kind: A.kind, tally: {}, ready: false, live: false, done: false, score: 0, chain: 0, mult: 1, best: 0, h2: 0, od: 0, odT: 0, odMax: 6.5, shield: 0,
    orbs: 0, tricks: 0, hits: 0, smash: 0, boxes: 0, sent: 0, got: 0, ods: 0, s: 0, rs: 0, l: 0, lane: 1, spd: 0, alt: 0, weather: null, wT: 0, ev: [], bot: false, queue: []
  };
  const emit = (t, o = {}) => { R.ev.push({ t, ...o }); if (o.v) R.tally[t] = (R.tally[t] || 0) + o.v; };
  const reflective = [];
  const root = new T.Group(); scene.add(root); if (!cam.parent) scene.add(cam);
  const glow = new Glow(T, 4000), spk = new Sparks(900); root.add(glow.m);
  const path = A.path, pt = {}, pt2 = {};
  const world = (s, l, o = V()) => { path.at(s, pt); return o.set(pt.x + pt.rx * l, 0, pt.z + pt.rz * l); };
  let items = [], s0 = 0;

  // ---------- the track ----------
  const track = new T.Group(); root.add(track);
  const neonMat = new T.MeshBasicMaterial({ color: new T.Color(...NEON), side: T.DoubleSide });
  const neonEdge = new T.MeshBasicMaterial({ color: new T.Color(...NEON).multiplyScalar(1.05), side: T.DoubleSide });
  let seaLines = null;
  function tubeGeo(n) { const g = new T.BufferGeometry(), p = new Float32Array(n * 3 * 3), idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); } g.setIndex(idx); g.setAttribute('position', new T.BufferAttribute(p, 3).setUsage(T.DynamicDrawUsage)); g.boundingSphere = new T.Sphere(V(), 1e7); return g; }
  function stripGeo(n) { const g = new T.BufferGeometry(), p = new Float32Array(n * 2 * 3), idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } g.setIndex(idx); g.setAttribute('position', new T.BufferAttribute(p, 3).setUsage(T.DynamicDrawUsage)); g.boundingSphere = new T.Sphere(V(), 1e7); return g; }
  function buildSunTrack() {
    // a long solar panel: blue cells, silver lines, neon between the lanes
    const cell = canvasTex(T, 1024, 1024, (g, w) => {
      const f = 22, n = 6, c = (w - 2 * f) / n;
      g.fillStyle = '#aeb6bf'; g.fillRect(0, 0, w, w); g.fillStyle = '#7d8790'; g.fillRect(f - 3, f - 3, w - 2 * f + 6, w - 2 * f + 6);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = f + i * c + 2, y = f + j * c + 2, s = c - 4, q = g.createLinearGradient(x, y, x + s, y + s);
        q.addColorStop(0, '#0d1d3a'); q.addColorStop(.55, '#0a1630'); q.addColorStop(1, '#101f3f'); g.fillStyle = q;
        const k = s * .12; g.beginPath(); g.moveTo(x + k, y); g.lineTo(x + s - k, y); g.lineTo(x + s, y + k); g.lineTo(x + s, y + s - k); g.lineTo(x + s - k, y + s); g.lineTo(x + k, y + s); g.lineTo(x, y + s - k); g.lineTo(x, y + k); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(120,150,200,.10)'; g.lineWidth = 1; for (let k2 = 1; k2 < 14; k2++) { g.beginPath(); g.moveTo(x + k2 * s / 14, y + 3); g.lineTo(x + k2 * s / 14, y + s - 3); g.stroke(); }
        g.strokeStyle = 'rgba(225,232,242,.75)'; g.lineWidth = 2.2; for (const u of [.33, .66]) { g.beginPath(); g.moveTo(x + u * s, y); g.lineTo(x + u * s, y + s); g.stroke(); }
      }
      g.fillStyle = '#7d8790'; g.fillRect(0, 0, w, 6); g.fillRect(0, 0, 6, w);
    });
    cell.wrapS = cell.wrapT = T.RepeatWrapping;
    // relief under the glass: cells sit a hair below the frame, busbars stand up, the silicon has a faint grain
    const NS = 512, hc = document.createElement('canvas'); hc.width = hc.height = NS; const hg = hc.getContext('2d');
    { const f = 11, n = 6, c = (NS - 2 * f) / n; hg.fillStyle = '#c8c8c8'; hg.fillRect(0, 0, NS, NS); hg.fillStyle = '#7a7a7a'; hg.fillRect(f, f, NS - 2 * f, NS - 2 * f);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = f + i * c + 1, y = f + j * c + 1, q = c - 2, k = q * .12; hg.fillStyle = '#5a5a5a'; hg.beginPath(); hg.moveTo(x + k, y); hg.lineTo(x + q - k, y); hg.lineTo(x + q, y + k); hg.lineTo(x + q, y + q - k); hg.lineTo(x + q - k, y + q); hg.lineTo(x + k, y + q); hg.lineTo(x, y + q - k); hg.lineTo(x, y + k); hg.closePath(); hg.fill();
        hg.fillStyle = '#9a9a9a'; for (const u of [.33, .66]) hg.fillRect(x + u * q - 1, y, 2.2, q); } }
    const hd = hg.getImageData(0, 0, NS, NS).data, nc = document.createElement('canvas'); nc.width = nc.height = NS; const ng = nc.getContext('2d'), nd = ng.createImageData(NS, NS);
    for (let y = 0; y < NS; y++) for (let x = 0; x < NS; x++) { const H = (a, b) => hd[(((b + NS) % NS) * NS + ((a + NS) % NS)) * 4] / 255 + ((a * 7 + b * 13) % 17) / 17 * .012; const dx = (H(x + 1, y) - H(x - 1, y)) * 2.2, dy = (H(x, y + 1) - H(x, y - 1)) * 2.2, L = Math.hypot(dx, dy, 1), o = (y * NS + x) * 4; nd.data[o] = (-dx / L * .5 + .5) * 255; nd.data[o + 1] = (dy / L * .5 + .5) * 255; nd.data[o + 2] = (1 / L * .5 + .5) * 255; nd.data[o + 3] = 255; }
    ng.putImageData(nd, 0, 0); const nrm = new T.CanvasTexture(nc); nrm.wrapS = nrm.wrapT = T.RepeatWrapping; nrm.anisotropy = 8;
    const scr = canvasTex(T, 512, 512, (g, w) => { g.fillStyle = 'rgb(18,18,18)'; g.fillRect(0, 0, w, w); g.lineCap = 'round';
      for (let i = 0; i < 70; i++) { const v = 60 + Math.random() * 60 | 0, x = Math.random() * w, y = Math.random() * w, a = Math.random() * 6.28, L = 20 + Math.random() * 90; g.strokeStyle = `rgba(${v},${v},${v},.55)`; g.lineWidth = .6 + Math.random() * .8; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + .3) * L * .5, y + Math.sin(a + .3) * L * .5, x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke(); }
      for (let i = 0; i < 1600; i++) { const v = 40 + Math.random() * 50 | 0; g.fillStyle = `rgba(${v},${v},${v},.5)`; g.fillRect(Math.random() * w, Math.random() * w, 1.2, 1.2); } });
    scr.colorSpace = T.NoColorSpace; scr.wrapS = scr.wrapT = T.RepeatWrapping;
    // the low sun mirrors straight into the rider's eyes on some stretches: its streak stays as a warm sheen, but it never grows brighter than `sun`
    // (and the mirrored sky never brighter than `sky`), so lanes, obstacles and energy stay readable
    const calm = (m, sun, sky) => { m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'vec3 calmTo(vec3 c, float k) { return c * (k / (k + dot(c, vec3(.3, .6, .1)))); }\nvoid main() {')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directSpecular = calmTo(reflectedLight.directSpecular, ${sun.toFixed(3)}); reflectedLight.indirectSpecular = calmTo(reflectedLight.indirectSpecular, ${sky.toFixed(3)});
        #ifdef USE_CLEARCOAT
        clearcoatSpecularDirect = calmTo(clearcoatSpecularDirect, ${sun.toFixed(3)}); clearcoatSpecularIndirect = calmTo(clearcoatSpecularIndirect, ${sky.toFixed(3)});
        #endif`); }; m.customProgramCacheKey = () => 'calm' + sun + '/' + sky; return m; };
    const surf = A.haze(calm(new T.MeshPhysicalMaterial({ map: cell, normalMap: nrm, normalScale: new T.Vector2(.55, .55), roughnessMap: scr, color: 0xe2e8f4, roughness: 2.3, metalness: .55, emissive: 0x050f24, emissiveIntensity: .35, clearcoat: .45, clearcoatRoughness: 1, clearcoatRoughnessMap: scr, side: T.DoubleSide }), .62, .8)); reflective.push([surf, .85]); WX.surf = surf;
    const frame = A.haze(calm(new T.MeshStandardMaterial({ color: 0xb4bcc6, roughness: .38, metalness: .85, side: T.DoubleSide }), .5, .8)); reflective.push([frame, .9]);
    const ds = 2, s1 = s0 - 60, s2 = s0 + LEN + 140, n = Math.ceil((s2 - s1) / ds) + 1;
    const top = [], uv = [], idx = [], side = [], sidx = [];
    const xs = [-HW - .5, -HW, HW, HW + .5];
    for (let i = 0; i < n; i++) {
      const s = s1 + i * ds; path.at(s, pt); const y = A.trackY(s);
      for (let k = 0; k < xs.length; k++) { const l = xs[k]; top.push(pt.x + pt.rx * l, y + (k == 0 || k == 3 ? .12 : 0), pt.z + pt.rz * l); uv.push((l + HW) / LW, s / LW); }
      for (const l of [-HW - .5, HW + .5]) { side.push(pt.x + pt.rx * l, y + .12, pt.z + pt.rz * l, pt.x + pt.rx * l, y - .9, pt.z + pt.rz * l); }
    }
    for (let i = 0; i < n - 1; i++) { for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = a + 4; idx.push(a, b, a + 1, a + 1, b, b + 1); } for (let k = 0; k < 2; k++) { const a = i * 4 + k * 2, b = a + 4; sidx.push(a, a + 1, b, b, a + 1, b + 1); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(top, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    // the two outer bands are the frame, the middle band is the panel
    g.clearGroups(); const per = 3 * 6; for (let i = 0; i < n - 1; i++) { g.addGroup(i * per, 6, 1); g.addGroup(i * per + 6, 6, 0); g.addGroup(i * per + 12, 6, 1); }
    const m = new T.Mesh(g, [surf, frame]); m.receiveShadow = true; m.frustumCulled = false; track.add(m);
    const sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(side, 3)); sg.setIndex(sidx); sg.computeVertexNormals();
    const sm = new T.Mesh(sg, A.haze(new T.MeshStandardMaterial({ color: 0x2a3340, roughness: .6, metalness: .5, side: T.DoubleSide }))); sm.frustumCulled = false; track.add(sm);
    // neon lines between lanes and along both edges
    for (const [l, w, mat, h] of [[-LW / 2, .07, neonMat, .025], [LW / 2, .07, neonMat, .025], [-HW - .03, .05, neonEdge, .14], [HW + .03, .05, neonEdge, .14]]) {
      const P2 = [], I2 = []; for (let i = 0; i < n; i++) { const s = s1 + i * ds; path.at(s, pt); const y = A.trackY(s) + h; P2.push(pt.x + pt.rx * (l - w), y, pt.z + pt.rz * (l - w), pt.x + pt.rx * (l + w), y, pt.z + pt.rz * (l + w)); }
      for (let i = 0; i < n - 1; i++) { const a = i * 2; I2.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(P2, 3)); lg.setIndex(I2); const lm = new T.Mesh(lg, mat); lm.frustumCulled = false; track.add(lm);
    }
    // legs down to the sand
    const nl = Math.ceil((s2 - s1) / 16) * 2, legs = new T.InstancedMesh(new T.CylinderGeometry(.22, .3, 1, 8).translate(0, -.5, 0), frame, nl), M = new T.Matrix4(); let j = 0;
    for (let s = s1; s < s2 && j < nl; s += 16) { path.at(s, pt); const y = A.trackY(s) - .85; for (const l of [-HW + .6, HW - .6]) { const x = pt.x + pt.rx * l, z = pt.z + pt.rz * l, gy = A.ground(x, z); const h = Math.max(.1, y - gy + 1.5); M.compose(V(x, y, z), new T.Quaternion(), V(1, h, 1)); legs.setMatrixAt(j++, M); } }
    legs.count = j; legs.castShadow = true; track.add(legs);
  }
  function buildSeaTrack() {
    // floating lines on the real sea: white edges with neon tops, neon lines between the lanes
    const N = 130; const L = [];
    const white = A.haze(new T.MeshStandardMaterial({ color: 0xd9e1e6, roughness: .45, side: T.DoubleSide })); reflective.push([white, .6]);
    // the lane lines are raised ridges of light, not flat paint: they keep their shape when seen low and close
    for (const [l, w, mat, h, up] of [[-HW - .35, .3, white, .12, .3], [HW + .35, .3, white, .12, .3], [-HW - .3, .05, neonEdge, .25, 0], [HW + .3, .05, neonEdge, .25, 0], [-LW / 2, .07, neonMat, .06, .1], [LW / 2, .07, neonMat, .06, .1]]) {
      const tube = up > 0, g = tube ? tubeGeo(N) : stripGeo(N); const m = new T.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 2; m.castShadow = mat === white; track.add(m); L.push({ l, w, h, g, m, tube, up, nrm: mat === white });
    }
    // foam where the floats sit in the water: broken white, thick at the float and fading outward, drifting with the swell
    const foamM = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { t: { value: 0 } },
      vertexShader: `attribute vec2 fw;varying vec2 vF;void main(){vF=fw;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform float t;varying vec2 vF;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        void main(){float a=1.-abs(vF.x);vec2 q=vec2(vF.x*3.,vF.y*.9-t*.6);float m=n(q*2.)*.6+n(q*5.3+3.)*.3+n(q*11.+7.)*.15;float f=smoothstep(.18+.5*(1.-a),.75,m+a*.45)*a*a;gl_FragColor=vec4(vec3(.93,.97,1.)*(.85+.15*m),f*.85);}` });
    const FN = N, foams = [];
    for (const l of [-HW - .35, HW + .35]) { const g = new T.BufferGeometry(), pp = new Float32Array(FN * 3 * 3), fw = new Float32Array(FN * 3 * 2), idx = [];
      for (let i = 0; i < FN - 1; i++) { const a = i * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
      g.setIndex(idx); g.setAttribute('position', new T.BufferAttribute(pp, 3).setUsage(T.DynamicDrawUsage)); g.setAttribute('fw', new T.BufferAttribute(fw, 2).setUsage(T.DynamicDrawUsage)); g.boundingSphere = new T.Sphere(V(), 1e7);
      const m = new T.Mesh(g, foamM); m.frustumCulled = false; m.renderOrder = 6; track.add(m); foams.push({ l, g, pp, fw, m }); }
    seaLines = { N, L, foams, foamM };
  }
  function seaTrackTick() {
    if (!seaLines) return; const { N, L } = seaLines; const a = s0 + R.rs - 25, ds = 2.6;
    const hs = new Float32Array(N * L.length);
    for (let i = 0; i < N; i++) { path.at(a + i * ds, pt); for (let k = 0; k < L.length; k++) { const o = L[k]; const p = o.g.attributes.position.array; if (o.tube) { const j = i * 9; let k = 0; for (const [sg, up] of [[-1, 0], [0, 1], [1, 0]]) { const ll = o.l + sg * o.w, x = pt.x + pt.rx * ll, z = pt.z + pt.rz * ll; p[j + k] = x; p[j + k + 1] = A.ground(x, z) + o.h - (o.nrm ? .12 : 0) + up * o.up; p[j + k + 2] = z; k += 3; } } else { const j = i * 6; for (const [e, sg] of [[0, -1], [3, 1]]) { const ll = o.l + sg * o.w, x = pt.x + pt.rx * ll, z = pt.z + pt.rz * ll; p[j + e] = x; p[j + e + 1] = A.ground(x, z) + o.h; p[j + e + 2] = z; } } } }
    for (const o of L) { o.g.attributes.position.needsUpdate = true; if (o.nrm) o.g.computeVertexNormals(); }
    const { foams, foamM } = seaLines; foamM.uniforms.t.value = G.t;
    for (const f of foams) { for (let i = 0; i < N; i++) { const ss = a + i * ds; path.at(ss, pt); let k = 0; for (const sg of [-1, 0, 1]) { const ll = f.l + sg * 1.05, x = pt.x + pt.rx * ll, z = pt.z + pt.rz * ll, j = (i * 3 + k) * 3; f.pp[j] = x; f.pp[j + 1] = A.ground(x, z) + .04; f.pp[j + 2] = z; f.fw[(i * 3 + k) * 2] = sg; f.fw[(i * 3 + k) * 2 + 1] = ss * .35; k++; } }
      f.g.attributes.position.needsUpdate = f.g.attributes.fw.needsUpdate = true; }
    // little posts of light along the edges
    for (let i = 0; i < N; i += 6) { path.at(a + i * ds + ((s0 + R.rs) % (6 * ds) ? 0 : 0), pt); for (const l of [-HW - .3, HW + .3]) { const x = pt.x + pt.rx * l, z = pt.z + pt.rz * l; glow.add(x, A.ground(x, z) + .5, z, 1.3, NEON[0], NEON[1], NEON[2], .5); } }
  }

  // ---------- pickups and obstacles ----------
  const orbGeo = new T.SphereGeometry(.5, 20, 14);
  const orbMat = new T.MeshBasicMaterial({ color: new T.Color(...TEAM).multiplyScalar(sun ? .95 : 1.15) });
  const ringGeoO = new T.TorusGeometry(.95, .075, 8, 48), ringMatO = addMat(T, { color: new T.Color(...TEAM).multiplyScalar(sun ? .42 : .6) });
  let orbIM, ringIM;
  const M4 = new T.Matrix4(), Q = new T.Quaternion(), S3 = V(), P3 = V(), UPV = V(0, 1, 0), NV = V(), ZERO = new T.Matrix4().makeScale(0, 0, 0);
  const bt = canvasTex(T, 256, 256, (g, w) => {
    const q = g.createLinearGradient(0, 0, w, w); q.addColorStop(0, '#0b2d5c'); q.addColorStop(1, '#062042'); g.fillStyle = q; g.fillRect(0, 0, w, w);
    g.strokeStyle = '#ffaf3a'; g.lineWidth = 16; g.strokeRect(14, 14, w - 28, w - 28); g.strokeStyle = '#36b8ff'; g.lineWidth = 5; g.strokeRect(34, 34, w - 68, w - 68);
    g.fillStyle = '#ffb23e'; g.font = '900 170px HNA,HB,"Helvetica Neue",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', w / 2, w / 2 + 8);
  });
  const boxMat = A.haze(new T.MeshStandardMaterial({ map: bt, emissive: 0xffffff, emissiveMap: bt, emissiveIntensity: 1.5, roughness: .35, metalness: .2 }));
  const boxGeo = new T.BoxGeometry(1.5, 1.5, 1.5);
  const h2Mat = A.haze(new T.MeshStandardMaterial({ color: 0x55c4ff, emissive: 0x1a7dff, emissiveIntensity: 1.6, roughness: .1, metalness: .3 })); reflective.push([h2Mat, 1]);
  const h2Geo = new T.SphereGeometry(.55, 24, 16), ringGeo = new T.TorusGeometry(1.35, .055, 8, 64), ringMat = addMat(T, { color: new T.Color(...H2C).multiplyScalar(.7) });
  const loStrip = new T.MeshBasicMaterial({ color: new T.Color(3.2, 1.25, .2) }), hiStrip = new T.MeshBasicMaterial({ color: new T.Color(.35, 1.5, 3.6) }), redStrip = new T.MeshBasicMaterial({ color: new T.Color(3.4, .5, .3) });
  const metal = A.haze(new T.MeshStandardMaterial({ color: 0xc9d1d9, roughness: .28, metalness: .9 })); reflective.push([metal, 1]);
  const dark = A.haze(new T.MeshStandardMaterial({ color: 0x2b3440, roughness: .4, metalness: .7 })); reflective.push([dark, .8]);
  const orange = A.haze(new T.MeshStandardMaterial({ color: 0xff6a1f, roughness: .45 })), whiteM = A.haze(new T.MeshStandardMaterial({ color: 0xf2f0ea, roughness: .5 }));
  const sandMat = A.haze(new T.MeshStandardMaterial({ color: 0xd59a5a, roughness: .95 }));
  const brushTex = canvasTex(T, 256, 64, (g, w, h) => { g.fillStyle = '#1a1d22'; g.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { g.fillStyle = Math.random() < .5 ? '#2c3138' : '#101215'; g.fillRect(Math.random() * w, Math.random() * h, 1, 5 + Math.random() * 9); } });
  const brushMat = A.haze(new T.MeshStandardMaterial({ map: brushTex, roughness: .95 }));
  // worn metal: smudges and fine brushing in the roughness, so light breaks up across the surface
  const wear = canvasTex(T, 512, 512, (g, w) => { g.fillStyle = '#8c8c8c'; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 2600; i++) { const v = 110 + Math.random() * 90 | 0; g.fillStyle = `rgba(${v},${v},${v},.2)`; g.fillRect(Math.random() * w, Math.random() * w, 1 + Math.random() * 2, 6 + Math.random() * 30); }
    for (let i = 0; i < 70; i++) { const x = Math.random() * w, y = Math.random() * w, r = 10 + Math.random() * 50, q = g.createRadialGradient(x, y, 0, x, y, r), v = Math.random() < .5 ? 60 : 210; q.addColorStop(0, `rgba(${v},${v},${v},.25)`); q.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); } });
  wear.colorSpace = T.NoColorSpace; wear.wrapS = wear.wrapT = T.RepeatWrapping;
  metal.roughnessMap = wear; metal.roughness = .52; dark.roughnessMap = wear; dark.roughness = .74;
  // an inverter cabinet: louvres, door seam, handles, a warning label, a rating plate, dust settling at the foot
  const cabFace = front => canvasTex(T, 512, 576, (g, w, h) => {
    const q0 = g.createLinearGradient(0, 0, 0, h); q0.addColorStop(0, '#34404e'); q0.addColorStop(1, '#262f3a'); g.fillStyle = q0; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#141a22'; g.lineWidth = 7; g.strokeRect(20, 20, w - 40, h - 40); g.strokeStyle = 'rgba(255,255,255,.09)'; g.lineWidth = 2; g.strokeRect(27, 27, w - 54, h - 54);
    if (front) { g.strokeStyle = '#141a22'; g.lineWidth = 5; g.beginPath(); g.moveTo(w / 2, 20); g.lineTo(w / 2, h - 20); g.stroke(); }
    const cols = front ? [[48, w / 2 - 28], [w / 2 + 28, w - 48]] : [[48, w - 48]];
    for (const y0 of [52, h - 170]) for (let i = 0; i < 8; i++) for (const [a, b] of cols) { const y = y0 + i * 14; g.fillStyle = '#0b1016'; g.fillRect(a, y, b - a, 7); g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(a, y + 7, b - a, 2); }
    if (front) {
      const cx = w / 4, cy = h / 2 - 6; g.fillStyle = '#f2c230'; g.beginPath(); g.moveTo(cx, cy - 52); g.lineTo(cx + 58, cy + 46); g.lineTo(cx - 58, cy + 46); g.closePath(); g.fill(); g.strokeStyle = '#151515'; g.lineWidth = 6; g.stroke();
      g.fillStyle = '#151515'; g.beginPath(); g.moveTo(cx + 6, cy - 26); g.lineTo(cx - 14, cy + 8); g.lineTo(cx, cy + 8); g.lineTo(cx - 8, cy + 36); g.lineTo(cx + 16, cy - 2); g.lineTo(cx + 2, cy - 2); g.closePath(); g.fill();
      g.fillStyle = '#c4cad1'; g.fillRect(w * .58, h / 2 - 50, 150, 96); g.fillStyle = '#5c6570'; for (let i = 0; i < 6; i++) g.fillRect(w * .58 + 12, h / 2 - 38 + i * 14, 70 + (i * 37) % 56, 5); g.fillStyle = '#1a73c9'; g.fillRect(w * .58 + 112, h / 2 - 40, 26, 26);
      g.fillStyle = '#a7b0ba'; g.fillRect(w / 2 - 22, h / 2 - 46, 9, 92); g.fillRect(w / 2 + 13, h / 2 - 46, 9, 92); g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(w / 2 - 13, h / 2 - 46, 3, 92); g.fillRect(w / 2 + 22, h / 2 - 46, 3, 92);
    }
    for (const [x, y] of [[34, 34], [w - 34, 34], [34, h - 34], [w - 34, h - 34]]) { g.fillStyle = '#9aa3ad'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
    const q = g.createLinearGradient(0, h - 130, 0, h); q.addColorStop(0, 'rgba(170,115,60,0)'); q.addColorStop(1, 'rgba(170,115,60,.45)'); g.fillStyle = q; g.fillRect(0, h - 130, w, 130);
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(190,130,70,.12)'; g.fillRect(Math.random() * w, h - 20 - Math.random() * 90, 2, 10 + Math.random() * 30); } });
  const cabF = sun ? A.haze(new T.MeshStandardMaterial({ map: cabFace(1), roughnessMap: wear, roughness: .7, metalness: .55 })) : null, cabS = sun ? A.haze(new T.MeshStandardMaterial({ map: cabFace(0), roughnessMap: wear, roughness: .7, metalness: .55 })) : null;
  if (sun) { reflective.push([cabF, .6], [cabS, .6]); }
  const concrete = A.haze(new T.MeshStandardMaterial({ color: 0xb9ab98, roughness: .95 }));
  const hazTex = canvasTex(T, 256, 64, (g, w, h) => { g.fillStyle = '#2f9bff'; g.fillRect(0, 0, w, h); g.fillStyle = '#eef6ff'; for (let x = -h; x < w + h; x += 48) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 24, h); g.lineTo(x + 24 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill(); } });
  hazTex.wrapS = hazTex.wrapT = T.RepeatWrapping; hazTex.repeat.set(1, 4);
  const hazMat = A.haze(new T.MeshStandardMaterial({ map: hazTex, roughness: .45, metalness: .3 }));
  const buoyTex = canvasTex(T, 256, 256, (g, w, h) => { g.fillStyle = '#ff6a1f'; g.fillRect(0, 0, w, h); for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${90 + Math.random() * 60 | 0},${40 + Math.random() * 30 | 0},20,.18)`; g.fillRect(Math.random() * w, Math.random() * h * .8, 2 + Math.random() * 3, 12 + Math.random() * 50); }
    const q = g.createLinearGradient(0, h * .72, 0, h); q.addColorStop(0, 'rgba(40,60,40,0)'); q.addColorStop(1, 'rgba(30,55,35,.85)'); g.fillStyle = q; g.fillRect(0, h * .72, w, h * .28); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(0, h * .3, w, 16); });
  const buoyMat = A.haze(new T.MeshStandardMaterial({ map: buoyTex, roughness: .55 }));
  const towerTex = canvasTex(T, 128, 256, (g, w, h) => { g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, w, h); g.fillStyle = '#d8262b'; g.fillRect(0, h * .18, w, h * .16); g.fillRect(0, h * .58, w, h * .16); for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(120,100,80,.12)'; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 8 + Math.random() * 30); } });
  const towerMat = A.haze(new T.MeshStandardMaterial({ map: towerTex, roughness: .5 }));
  const blackM = A.haze(new T.MeshStandardMaterial({ color: 0x1c1f24, roughness: .8 }));
  const flagB = new T.MeshBasicMaterial({ color: 0x2f9bff, side: T.DoubleSide }), flagW = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide });
  // small parts that share a material are merged into one piece, so a detailed tower costs one draw and not twenty
  const mergeAt = parts => { const pos = [], nor = []; for (const [g0, x, y, z] of parts) { const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position.array, n = g.attributes.normal.array; for (let i = 0; i < p.length; i += 3) { pos.push(p[i] + x, p[i + 1] + y, p[i + 2] + z); nor.push(n[i], n[i + 1], n[i + 2]); } } const m = new T.BufferGeometry(); m.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); m.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); return m; };
  let towerKit = null; const towerParts = () => towerKit || (towerKit = keep(mergeAt([
    [new T.CylinderGeometry(1.2, 1.2, .1, 24), 0, 1.33, 0], ...[5.05, 5.4].map(y => [new T.TorusGeometry(.36, .025, 6, 20).rotateX(Math.PI / 2), 0, y, 0]),
    ...[0, 1, 2, 3].map(i => [new T.CylinderGeometry(.02, .02, .4, 4), Math.cos(i / 4 * 6.283) * .36, 5.22, Math.sin(i / 4 * 6.283) * .36]),
    ...[-.16, .16].map(x => [new T.BoxGeometry(.04, 3, .04), x, 2.6, -.5]), ...Array.from({ length: 9 }, (_, i) => [new T.BoxGeometry(.36, .035, .035), 0, 1.3 + i * .33, -.5])])));
  const add = (g, geo, mat, x, y, z, sh = true) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = sh; g.add(m); return m; };

  // each obstacle is built in its own frame: x across the lanes, y up, z along the track
  function buildObstacle(o) {
    const g = new T.Group(); o.g = g; root.add(g);
    const a = laneC(o.lanes[0]) - LW / 2 + .15, b = laneC(o.lanes[o.lanes.length - 1]) + LW / 2 - .15, w = b - a, mid = (a + b) / 2; o.mid = mid;
    if (o.k == 'lo') {
      if (sun) {
        add(g, new T.BoxGeometry(w, .14, .7), metal, mid, 1.02, 0); add(g, new T.BoxGeometry(w, .5, .28), dark, mid, .82, .34);
        const br = add(g, new T.CylinderGeometry(.36, .36, w - .3, 18, 1).rotateZ(Math.PI / 2), brushMat, mid, .4, -.05); o.brush = br;
        for (const x of [a + .2, b - .2]) { add(g, new T.BoxGeometry(.3, 1.05, .8), dark, x, .52, 0); add(g, new T.CylinderGeometry(.2, .2, .16, 14).rotateZ(Math.PI / 2), metal, x, .2, .25); add(g, new T.SphereGeometry(.1, 10, 8), loStrip, x, 1.16, 0, false); }
        add(g, new T.BoxGeometry(w * .9, .06, .06), loStrip, mid, 1.1, -.36, false);
      }
      else { const n = Math.max(1, Math.round(w / 1.6)); for (let i = 0; i < n; i++) add(g, new T.CylinderGeometry(.42, .42, w / n * .94, 14).rotateZ(Math.PI / 2), i % 2 ? whiteM : orange, a + (i + .5) * w / n, .35, 0); add(g, new T.BoxGeometry(w, .07, .07), loStrip, mid, .82, 0, false); }
    } else if (o.k == 'hi') {
      const y = 2.1;
      for (const x of [a + .15, b - .15]) add(g, new T.CylinderGeometry(.14, .18, 3.2, 10), sun ? dark : whiteM, x, 1.6, 0);
      add(g, new T.CylinderGeometry(.22, .22, w, 18).rotateZ(Math.PI / 2), hazMat, mid, y + .22, 0);
      for (const x of [a + .15, b - .15]) { add(g, new T.BoxGeometry(.5, .14, .5), sun ? concrete : blackM, x, .07, 0); add(g, new T.BoxGeometry(.34, .34, .34), sun ? dark : metal, x, y + .22, 0, false); }
      add(g, new T.BoxGeometry(w, .07, .07), hiStrip, mid, y - .02, 0, false);
      if (!sun) { const nf = Math.round(w * 2), fl = [[], []]; for (let i = 0; i < nf; i++) fl[i % 2].push([new T.PlaneGeometry(.38, .55), a + (i + .5) * w / nf, y - .3, 0]);
        fl.forEach((L, i) => { if (L.length) { const f = new T.Mesh(mergeAt(L), i ? flagB : flagW); g.add(f); } }); }
      o.barY = y;
    } else {
      // a block that fills the lane: an inverter cabinet on the sand track, a channel marker tower at sea
      for (const ln of o.lanes) {
        const x = laneC(ln);
        if (sun) { add(g, new T.BoxGeometry(2.8, .26, 1.9), concrete, x, .13, 0); add(g, new T.BoxGeometry(2.5, 2.84, 1.6), [cabS, cabS, dark, dark, cabS, cabF], x, 1.68, 0); add(g, new T.BoxGeometry(2.72, .1, 1.84), dark, x, 3.15, 0); add(g, new T.BoxGeometry(.5, .3, .5), dark, x + .6, 3.33, .2, false); add(g, new T.BoxGeometry(2.6, .12, .12), redStrip, x, 3.15, -.84, false); add(g, new T.BoxGeometry(.12, 3, .12), redStrip, x - 1.25, 1.55, -.82, false); add(g, new T.BoxGeometry(.12, 3, .12), redStrip, x + 1.25, 1.55, -.82, false); }
        else { add(g, new T.CylinderGeometry(1.15, 1.35, 1.6, 24), buoyMat, x, .5, 0); add(g, new T.TorusGeometry(1.32, .16, 10, 40).rotateX(Math.PI / 2), blackM, x, .2, 0, false); add(g, towerParts(), metal, x, 0, 0, false);
          add(g, new T.CylinderGeometry(.35, .5, 3.2, 16), towerMat, x, 2.6, 0); add(g, new T.ConeGeometry(.7, 1, 16), orange, x, 4.6, 0); add(g, new T.SphereGeometry(.28, 12, 10), redStrip, x, 5.2, 0, false);
          add(g, new T.BoxGeometry(.6, .04, .42).rotateX(-.5), dark, x, 3.9, .45, false); add(g, new T.TorusGeometry(1.25, .08, 8, 32).rotateX(Math.PI / 2), redStrip, x, 1.38, 0, false); }
      }
    }
    // the group turns with the track, and its local x then points to the left: mirror the pieces so lane 0 sits on the left
    for (const m of g.children) m.position.x = -m.position.x;
  }
  // one capture of the world around the course: the panels, metal and floats reflect real sky and land
  const envRT = new T.WebGLCubeRenderTarget(256, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const envCam = new T.CubeCamera(1, 8000, envRT);
  function captureEnv() {
    world(s0 + 120, 0, P3); envCam.position.set(P3.x, A.trackY(s0 + 120, 0, P3.x, P3.z) + 6, P3.z); scene.add(envCam);
    const hid = [root]; hid.forEach(o => o.visible = false); envCam.update(A.G.R, scene); hid.forEach(o => o.visible = true);
    for (const [m, k] of reflective) { m.envMap = envRT.texture; m.envMapIntensity = k; m.needsUpdate = true; }
    const rider = A.G.rider; if (rider) for (const r of [rider.root, rider.cloths]) r && r.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) if (m && m.isMeshStandardMaterial && !m.envMap) { m.envMap = envRT.texture; m.envMapIntensity = .55; m.needsUpdate = true; } });
  }
  // arches of light over the track every 120 m
  const arches = [];
  function buildArches() {
    const am = new T.MeshBasicMaterial({ color: new T.Color(...NEON).multiplyScalar(.75) }), pm = A.haze(new T.MeshStandardMaterial({ color: sun ? 0x2a3442 : 0xeef2f5, roughness: .4, metalness: .6 }));
    const arc = new T.TorusGeometry(HW + 1.1, .13, 10, 64, Math.PI), post = new T.CylinderGeometry(.22, .3, 1, 12).translate(0, .5, 0);
    for (let s = 70; s < LEN; s += 120) { if (A.noArch && A.noArch(s)) continue; const g = new T.Group(); const a = new T.Mesh(arc, am); a.position.y = 3.2; g.add(a); const a2 = new T.Mesh(new T.TorusGeometry(HW + 1.1, .05, 8, 64, Math.PI), am); a2.position.y = 3.2; a2.scale.setScalar(.92); g.add(a2);
      for (const x of [-HW - 1.1, HW + 1.1]) { const p = new T.Mesh(post, pm); p.position.x = x; p.scale.y = 3.2; p.castShadow = true; g.add(p); }
      root.add(g); arches.push({ s, g }); }
  }
  function buildH2(o) { const g = new T.Group(); const a = new T.Mesh(h2Geo, h2Mat), b = new T.Mesh(h2Geo, h2Mat); a.position.x = -.48; b.position.x = .48; g.add(a, b); const r1 = new T.Mesh(ringGeo, ringMat), r2 = new T.Mesh(ringGeo, ringMat); r2.rotation.x = Math.PI / 2; g.add(r1, r2); o.rings = [r1, r2]; o.g = g; root.add(g); }
  const KEEP = new Set([orbGeo, ringGeoO, boxGeo, h2Geo, ringGeo]);
  function keep(g) { KEEP.add(g); return g; }
  function buildBox(o) { const m = new T.Mesh(boxGeo, boxMat); m.castShadow = true; o.g = m; root.add(m); }

  // hydrogen run: field, trail and shock ring
  const fieldMat = new T.ShaderMaterial({
    uniforms: { t: { value: 0 }, k: { value: 0 } }, transparent: true, depthWrite: false, side: T.DoubleSide,
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
    vertexShader: `varying vec3 vN,vV;varying vec3 vP;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=position;vN=normalize(mat3(modelMatrix)*normal);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `uniform float t,k;varying vec3 vN,vV,vP;void main(){float f=pow(1.-abs(dot(vN,vV)),2.6);float hex=.5+.5*sin(vP.y*9.-t*7.)*sin(atan(vP.x,vP.z)*10.+t*2.);float a=(f*1.1+hex*f*.6)*k;gl_FragColor=vec4(vec3(.25,1.1,3.2)*a,1.);}`
  });
  const field = new T.Mesh(new T.SphereGeometry(2.5, 32, 20), fieldMat); field.visible = false; root.add(field);
  const fieldMat2 = fieldMat.clone(), field2 = new T.Mesh(new T.SphereGeometry(3.15, 32, 20), fieldMat2); field2.visible = false; root.add(field2);
  const orbitM = addMat(T, { color: new T.Color(...H2C).multiplyScalar(.85), side: T.DoubleSide }), orbits = [0, 1].map(i => { const m = new T.Mesh(new T.TorusGeometry(2.05 + i * .25, .03, 6, 72), orbitM); m.visible = false; root.add(m); return m; });
  // the wave of light that runs down the track when hydrogen fires: a band across all lanes, bright at its front
  const WC = 9, WR = 3, waveG = new T.BufferGeometry(), waveP = new Float32Array(WC * WR * 3), waveA = new Float32Array(WC * WR * 2), waveI = [];
  for (let i = 0; i < WC; i++) for (let r = 0; r < WR; r++) { const v = (i * WR + r) * 2; waveA[v] = r == 1 ? 1 : 0; waveA[v + 1] = i / (WC - 1) * 2 - 1; }
  for (let i = 0; i < WC - 1; i++) for (let r = 0; r < WR - 1; r++) { const a = i * WR + r, b = a + WR; waveI.push(a, a + 1, b, b, a + 1, b + 1); }
  waveG.setIndex(waveI); waveG.setAttribute('position', new T.BufferAttribute(waveP, 3).setUsage(T.DynamicDrawUsage)); waveG.setAttribute('w', new T.BufferAttribute(waveA, 2)); waveG.boundingSphere = new T.Sphere(V(), 1e7);
  const waveM = new T.Mesh(waveG, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
    uniforms: { k: { value: 0 } }, vertexShader: `attribute vec2 w;varying vec2 vW;void main(){vW=w;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float k;varying vec2 vW;void main(){float f=pow(vW.x,2.2);float e=1.+1.6*pow(abs(vW.y),6.);gl_FragColor=vec4(mix(vec3(.2,.8,2.6),vec3(1.4,2.2,3.4),f*f)*f*e*k,1.);}` }));
  waveM.frustumCulled = false; waveM.visible = false; waveM.renderOrder = 3; root.add(waveM);
  let camB = null; const cin = { t: 9, w: 9 };
  // gulls over the sea: a loose flock ahead of the racer, wings beating then gliding
  const birds = [];
  if (!sun) { const wg = new T.BufferGeometry(); wg.setAttribute('position', new T.Float32BufferAttribute([0, 0, -.25, 0, 0, .3, 1, .05, -.05, 1, .05, -.05, 0, 0, .3, 1.9, -.1, -.25], 3)); wg.computeVertexNormals();
    const bm = A.haze(new T.MeshStandardMaterial({ color: 0xe8ecf0, roughness: .8, side: T.DoubleSide })), bodyG = new T.CapsuleGeometry(.12, .5, 3, 6).rotateX(Math.PI / 2);
    for (let i = 0; i < 11; i++) { const g = new T.Group(), b = new T.Mesh(bodyG, bm), L = new T.Mesh(wg, bm), Rw = new T.Mesh(wg, bm); Rw.scale.x = -1; g.add(b, L, Rw); g.scale.setScalar(1.3); root.add(g); birds.push({ g, L, Rw, ph: Math.random() * 6, ox: (Math.random() - .5) * 30, oy: Math.random() * 8, oz: (Math.random() - .5) * 26, s: 0 }); } }
  const flock = { s: 160, l: -40 };
  function birdTick(d, t) {
    if (!birds.length) return; flock.s += 13 * d; if (flock.s < R.rs + 40) { flock.s = R.rs + 260 + Math.random() * 80; flock.l = (Math.random() < .5 ? -1 : 1) * (25 + Math.random() * 40); }
    for (const b of birds) { const w = world(s0 + flock.s + b.oz, flock.l + b.ox + Math.sin(t * .3 + b.ph) * 3, P3); b.g.position.set(w.x, 22 + b.oy + Math.sin(t * .7 + b.ph) * 1.5, w.z); path.at(s0 + flock.s, pt); b.g.rotation.set(0, Math.atan2(pt.dx, pt.dz), Math.sin(t * .5 + b.ph) * .2);
      const beat = Math.sin(t * .55 + b.ph) > -.2, a = beat ? Math.sin(t * 9 + b.ph) * .55 : .08; b.L.rotation.z = a; b.Rw.rotation.z = -a; }
  }
  // sand blowing off the dunes beside the track: low streams crossing with the wind, never over the lanes
  let sandAcc = 0;
  function sandTick(d) {
    const fx = A.G.fx; if (!sun || !fx || !fx.sand) return; sandAcc += d * 70 * (fx.k || 1);
    while (sandAcc > 1) { sandAcc--; const ahead = 15 + Math.random() * 110, side = (Math.random() < .5 ? -1 : 1) * (HW + 4 + Math.random() * 45); const w = world(s0 + R.rs + ahead, side, P3); const gy = A.ground(w.x, w.z);
      fx.sand.add(w.x, gy + .15 + Math.random() * .5, w.z, pt.rx * 5 + (Math.random() - .5) * 2, .2 + Math.random() * .5, pt.rz * 5 + (Math.random() - .5) * 2, 1.4 + Math.random(), .3 + Math.random() * .5, .8, .95, .64, .36, .16, -.05, .2); }
  }
  const shock = new T.Mesh(new T.RingGeometry(.9, 1.2, 64), addMat(T, { color: new T.Color(.3, 1, 2.4), side: T.DoubleSide })); shock.rotation.x = -Math.PI / 2; shock.visible = false; root.add(shock);
  const TN = 56, trailG = stripGeo(TN), trailA = new Float32Array(TN * 2); trailG.setAttribute('a', new T.BufferAttribute(trailA, 1).setUsage(T.DynamicDrawUsage));
  const trailP = trailG.attributes.position.array;
  const trail = new T.Mesh(trailG, new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
    uniforms: { k: { value: 0 } }, vertexShader: `attribute float a;varying float vA;void main(){vA=a;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float k;varying float vA;void main(){gl_FragColor=vec4(mix(vec3(.1,.45,1.6),vec3(.6,1.4,2.4),vA*vA)*vA*vA*k*.55,1.);}`
  })); trail.frustumCulled = false; trail.visible = false; root.add(trail);
  const hist = [];

  // ---------- weather from the rival ----------
  const WX = {};
  if (sun) {
    const n = 1400, g = new T.BufferGeometry(), p = new Float32Array(n * 6); g.setAttribute('position', new T.BufferAttribute(p, 3).setUsage(T.DynamicDrawUsage));
    const rain = new T.LineSegments(g, new T.LineBasicMaterial({ color: 0xcfd9e8, transparent: true, opacity: 0, depthWrite: false })); rain.frustumCulled = false; root.add(rain);
    const drops = []; for (let i = 0; i < n; i++)drops.push({ x: (Math.random() - .5) * 60, y: Math.random() * 30, z: (Math.random() - .5) * 60, v: 26 + Math.random() * 12 });
    const dust = new Glow(T, 1600); root.add(dust.m); const dp = []; for (let i = 0; i < 1600; i++)dp.push({ x: (Math.random() - .5) * 80, y: Math.random() * 18, z: (Math.random() - .5) * 80, s: .25 + Math.random() * .9 });
    const veil = new T.Mesh(new T.PlaneGeometry(4, 4), new T.MeshBasicMaterial({ color: 0x55606e, transparent: true, opacity: 0, depthTest: false, depthWrite: false })); veil.position.z = -.6; veil.renderOrder = 9999; cam.add(veil);
    Object.assign(WX, { rain, drops, dust, dp, veil });
    // dust devils: a spinning column of sand that sweeps down a lane marked in red
    const H = 24, dg = new T.CylinderGeometry(1, 1, H, 40, 30, true); const dpp = dg.attributes.position;
    for (let i = 0; i < dpp.count; i++) { const y = dpp.getY(i) / H + .5, r = mix(.8, 4.6, Math.pow(y, 1.5)); dpp.setX(i, dpp.getX(i) * r); dpp.setZ(i, dpp.getZ(i) * r); dpp.setY(i, y * H); }
    dg.computeVertexNormals();
    const devMat = new T.ShaderMaterial({
      uniforms: { t: { value: 0 }, k: { value: 0 } }, transparent: true, depthWrite: false, side: T.DoubleSide,
      vertexShader: `uniform float t;varying vec3 vN,vV;varying vec2 vU;void main(){vec3 p=position;float y=p.y/24.;p.x+=sin(y*5.+t*3.)*1.1*y;p.z+=cos(y*4.+t*2.6)*.9*y;vec4 w=modelMatrix*vec4(p,1.);vU=vec2(atan(position.x,position.z),y);vN=normalize(mat3(modelMatrix)*normal);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `uniform float t,k;varying vec3 vN,vV;varying vec2 vU;
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
        void main(){float s=vU.x*2.+vU.y*7.-t*9.;float q=n(vec2(s*2.,vU.y*10.-t*4.))*.6+n(vec2(s*5.,vU.y*24.-t*7.))*.4;
          float edge=pow(1.-abs(dot(vN,vV)),1.2);float a=(.3+edge*.8)*(.45+.7*q)*k*smoothstep(1.,.6,vU.y)*smoothstep(0.,.05,vU.y);
          vec3 c=mix(vec3(.42,.24,.12),vec3(.86,.6,.36),q);gl_FragColor=vec4(c,a*.75);}`
    });
    const devils = [0, 1, 2].map(() => { const m = new T.Mesh(dg, devMat); m.visible = false; m.frustumCulled = false; m.renderOrder = 4; root.add(m); return m; });
    Object.assign(WX, { devils, devMat, strikes: [] });
  } else {
    const H = 120, geo = new T.CylinderGeometry(1, 1, H, 48, 40, true); const pp = geo.attributes.position;
    for (let i = 0; i < pp.count; i++) { const y = pp.getY(i) / H + .5, r = mix(2.2, 26, Math.pow(y, 2.2)) + (y < .04 ? (0.04 - y) * 140 : 0); pp.setX(i, pp.getX(i) * r); pp.setZ(i, pp.getZ(i) * r); pp.setY(i, y * H); }
    geo.computeVertexNormals();
    const spoutMat = new T.ShaderMaterial({
      uniforms: { t: { value: 0 }, k: { value: 0 }, sun: { value: V(0, 1, 0) } }, transparent: true, depthWrite: false, side: T.DoubleSide,
      vertexShader: `uniform float t;varying vec3 vN,vV;varying vec2 vU;void main(){vec3 p=position;float y=p.y/120.;p.x+=sin(y*6.+t*.9)*4.*y;p.z+=cos(y*5.+t*.7)*3.*y;vec4 w=modelMatrix*vec4(p,1.);vU=vec2(atan(position.x,position.z),y);vN=normalize(mat3(modelMatrix)*normal);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `uniform float t,k;uniform vec3 sun;varying vec3 vN,vV;varying vec2 vU;
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
        void main(){float s=vU.x*3.+vU.y*9.-t*2.6;float q=n(vec2(s*2.,vU.y*14.-t*3.))*.6+n(vec2(s*5.,vU.y*30.-t*5.))*.4;
          float edge=pow(1.-abs(dot(vN,vV)),1.4);float a=(.25+edge*.9)*(.55+.6*q)*k*smoothstep(1.,.75,vU.y)*smoothstep(.0,.03,vU.y);
          float lit=.55+.45*max(0.,dot(vN,normalize(sun)));vec3 c=mix(vec3(.42,.5,.6),vec3(.95,.98,1.),q*lit);gl_FragColor=vec4(c,a*.85);}`
    });
    const spout = new T.Mesh(geo, spoutMat); spout.visible = false; spout.frustumCulled = false; spout.renderOrder = 4; root.add(spout);
    const cloud = new T.Mesh(new T.CircleGeometry(110, 48), new T.MeshBasicMaterial({ color: 0x3a4656, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide })); cloud.rotation.x = Math.PI / 2; cloud.visible = false; root.add(cloud);
    Object.assign(WX, { spout, spoutMat, cloud });
    // lightning: one jagged bolt with a soft halo and branches, rebuilt in place for every strike
    const bolt = new T.Group(); bolt.visible = false; root.add(bolt);
    const core = new T.MeshBasicMaterial({ color: new T.Color(4.2, 4.6, 5.8) }), halo = new T.MeshBasicMaterial({ color: new T.Color(.45, .65, 1.6), transparent: true, opacity: .3, depthWrite: false });
    const veil = new T.Mesh(new T.PlaneGeometry(4, 4), new T.MeshBasicMaterial({ color: 0x1a2433, transparent: true, opacity: 0, depthTest: false, depthWrite: false })); veil.position.z = -.6; veil.renderOrder = 9999; cam.add(veil); WX.veil = veil;
    const cyl = new T.CylinderGeometry(1, 1, 1, 6, 1, true);
    const segs = []; for (let i = 0; i < 110; i++) { const a = new T.Mesh(cyl, core), b = new T.Mesh(cyl, halo); bolt.add(a, b); segs.push([a, b]); }
    Object.assign(WX, { bolt, segs, strikes: [] });
  }

  // ---------- setup ----------
  let built = false;
  R.setup = (seed, opts = {}) => {
    for (const o of items) if (o.g) { root.remove(o.g); o.g.traverse(m => { if (m.geometry && !KEEP.has(m.geometry)) m.geometry.dispose(); }); }
    if (orbIM) { root.remove(orbIM, ringIM); orbIM.dispose(); ringIM.dispose(); }
    s0 = A.reset(); R.seed = seed;
    if (!built) { built = true; sun ? buildSunTrack() : buildSeaTrack(); buildArches(); setTimeout(captureEnv, 400); }
    items = layout(seed).map(o => ({ ...o, alive: true }));
    const orbs = items.filter(o => o.k == 'orb');
    orbIM = new T.InstancedMesh(orbGeo, orbMat, orbs.length); orbIM.frustumCulled = false; orbIM.instanceMatrix.setUsage(T.DynamicDrawUsage);
    ringIM = new T.InstancedMesh(ringGeoO, ringMatO, orbs.length); ringIM.frustumCulled = false; ringIM.instanceMatrix.setUsage(T.DynamicDrawUsage);
    orbs.forEach((o, i) => { o.i = i; orbIM.setMatrixAt(i, ZERO); ringIM.setMatrixAt(i, ZERO); }); root.add(orbIM, ringIM);
    for (const o of items) { o.l = o.lanes ? laneC(o.lanes[0]) : laneC(o.lane); if (o.k == 'lo' || o.k == 'hi' || o.k == 'blk') buildObstacle(o); else if (o.k == 'h2') buildH2(o); else if (o.k == 'box') buildBox(o); }
    for (const o of items) { const w = world(s0 + o.s, o.k == 'orb' || o.k == 'h2' || o.k == 'box' ? o.l : 0); o.x = w.x; o.z = w.z; path.at(s0 + o.s, pt); o.yaw = Math.atan2(pt.dx, pt.dz); o.rx = pt.rx; o.rz = pt.rz; }
    Object.assign(R, { sprint: 0, score: 0, chain: 0, mult: 1, best: 0, h2: 0, od: 0, odT: 0, shield: 0, orbs: 0, tricks: 0, hits: 0, smash: 0, boxes: 0, sent: 0, got: 0, ods: 0, done: false, live: false, weather: null, wT: 0, bot: !!opts.bot, level: opts.level ?? 2, lastOrb: -9,
      rs: 0, lane: 1, l: laneC(1), lv: 0, y: 0, vy: 0, air: false, duckT: 0, spinT: 0, spd: 0, stun: 0, tally: {}, queue: [] });
    R.ev.length = 0; spk.L.length = 0; hist.length = 0; field.visible = trail.visible = shock.visible = false; bs.cool = 0; cin.t = cin.w = 9; R.stumT = 9;
    if (WX.spout) WX.spout.visible = WX.cloud.visible = false;
    // nothing from the last race carries over: no pending curl, no strikes left on the track, no storm light
    R.crestAir = 0; WX.strikes = []; WX.dv = []; WX.boltT = 0; R.wK = 0; R.sp = null;
    A.swell && A.swell(0); place(0); R.layoutN = items.length;
  };
  // the giant roller takes the obstacles between a and b under, well before the rider gets there
  R.wash = (a, b) => { for (const o of items) if (o.lanes && !o.dead && !o.passed && o.s > a && o.s < b) o.wash = o.wash || 1; };
  R.intro = () => { R.introT = 0; R.intro0 = 1; R.air = true; R.vy = 0; emit('intro'); };
  R.go = () => { R.live = true; R.spd = 20; emit('go'); };
  R.end = () => { R.live = false; R.done = true; if (R.od) odEnd(); };

  // ---------- input: one action per swipe or key ----------
  function act(k) {
    if (!R.live) return;
    if (k == 'L' || k == 'R') { const n = clamp(R.lane + (k == 'R' ? 1 : -1), 0, NL - 1); if (n != R.lane) { R.lane = n; R.laneAt = G.t; emit('lane', { d: k == 'R' ? 1 : -1 }); const sd = k == 'R' ? -1 : 1; for (let i = 0; i < 10; i++) spk.add(P.p.x + pt.rx * sd * .6, P.p.y + .1, P.p.z + pt.rz * sd * .6, pt.rx * sd * (3 + Math.random() * 3) - pt.dx * 3, 1 + Math.random() * 2, pt.rz * sd * (3 + Math.random() * 3) - pt.dz * 3, .35, .28, ...(sun ? [1.6, 1.1, .5] : [1.3, 1.5, 1.7]), 7); } else { R.lv += (k == 'R' ? 1 : -1) * 4; A.play('land', .2); } }
    else if (k == 'J') { if (!R.air) { R.jumpAt = G.t; R.air = true; R.vy = JUMP * (R.od ? 1.12 : 1); R.duckT = 0; A.play('jump'); spk.burst(P.p.x, P.p.y + .2, P.p.z, 14, 4, TEAM, 1, .5, .35); } else if (R.spinT <= 0) { R.spinT = .55; R.spinDir = R.lv > .5 ? -1 : 1; R.tricks++; R.airTricks = (R.airTricks || 0) + 1; const v = pts(40 * R.mult); emit('trick', { n: 'دورة كاملة', v }); A.play('trick', 1); } }
    else if (k == 'D') { R.duckAt = G.t; if (R.air) { R.vy = Math.min(R.vy, -30); R.duckT = .9; } else { R.duckT = .95; A.play('sweep'); A.play('grind'); } }
  }
  R.input = (k, down) => { if (!R.live || R.bot || !down) return; act(k); };

  // ---------- scoring ----------
  const pts = n => { const v = Math.round(n * (R.od ? 2 : 1)); R.score += v; return v; };
  function orbGot(o) {
    o.alive = false; orbIM.setMatrixAt(o.i, ZERO); ringIM.setMatrixAt(o.i, ZERO);
    R.chain++; R.best = Math.max(R.best, R.chain); R.mult = Math.min(5, 1 + Math.floor(R.chain / 10)); R.lastOrb = G.t; R.orbs++;
    let k = R.mult * (R.sprint ? 2 : 1);
    const v = pts(10 * k); spk.burst(o.x, o.wy, o.z, 6, 3, TEAM, 1, .35, .4); for (let i = 0; i < 7; i++) { const u = i / 7; spk.add(mix(o.x, P.p.x, u * .5), mix(o.wy, P.p.y + 1, u * .5), mix(o.z, P.p.z, u * .5), (P.p.x - o.x) * 5 + P.v.x, (P.p.y + 1 - o.wy) * 5, (P.p.z - o.z) * 5 + P.v.z, .18, .32 - u * .15, ...TEAM, 0); } emit('orb', { v, c: R.chain, m: R.mult }); A.play('orb');
  }
  function h2Got(o) {
    o.alive = false; if (o.g) root.remove(o.g); spk.burst(o.x, o.wy, o.z, 40, 9, H2C, 3, .9, .7);
    if (R.od) { R.odT = Math.min(R.odMax + 2, R.odT + 2.5); pts(250); emit('h2x'); A.play('level', 2); return; }
    R.h2 = Math.min(3, R.h2 + 1); pts(100); emit('h2', { n: R.h2 }); A.play('level', R.h2);
    if (R.h2 >= 3) odStart();
  }
  function odStart() {
    R.h2 = 0; R.od = 1; R.odT = R.odMax; R.ods++; emit('od'); A.slowmo(); A.play('super', 3);
    shock.visible = true; shock.userData.t = 0; G.shake = Math.max(G.shake || 0, .45); G.flash = Math.max(G.flash || 0, .08); G.fovK = 12;
    spk.burst(P.p.x, P.p.y + 1, P.p.z, 70, 14, H2C, 4, .9, .55); cin.t = 0; cin.w = 0; A.G.fx && A.G.fx.burst(P.p, 60, 8, 1.2);
  }
  function odEnd() { R.od = 0; R.odT = 0; emit('odEnd'); }
  const BOX = sun ? ['wave', 'bolt'] : ['rain', 'storm'];
  function boxGot(o) {
    o.alive = false; root.remove(o.g); R.boxes++; spk.burst(o.x, o.wy, o.z, 50, 10, [3, 1.6, .4], 3, .9, .6); A.play('ring');
    // the box's content comes from the shared seed and its place on the track: the same box holds the same prize for both racers
    const hs = x => { const v = Math.sin(x * 12.9898 + (R.seed || 0) * 78.233) * 43758.5453; return v - Math.floor(v); };
    const r = hs(o.s), r2 = hs(o.s + 101.3);
    if (r < .42) { const w = BOX[(r2 * 2) | 0]; R.sent++; emit('send', { w }); }
    else if (r < .62) { R.shield = 1; emit('shield'); }
    else if (r < .8) { emit('boxh2'); h2Got({ x: o.x, wy: o.wy, z: o.z }); }
    else { const v = pts(500); emit('bag', { v }); }
  }
  function hit(o) {
    if (R.od) { R.smash++; const v = pts(150); emit('smash', { v }); smashFx(o); A.play('land', 1); G.shake = Math.max(G.shake || 0, .45); return; }
    if (R.shield) { R.shield = 0; emit('shieldUsed'); smashFx(o); A.play('super', 1); return; }
    crash(o.k); A.play('land', 1);
    if (o.k == 'blk') { // bounce into the nearest open lane
      const open = [R.lane - 1, R.lane + 1].filter(l => l >= 0 && l < NL); R.lane = open[(Math.random() * open.length) | 0]; R.lv += (R.lane > o.lanes[0] ? 1 : -1) * 6;
    }
    o.hitT = 1;
  }
  function crash(k) {
    R.hits++; R.chain = 0; R.mult = 1; R.stun = .9; R.spd *= .55; P.wob = 1; emit('hit', { k });
    R.stumT = 0; R.stumDir = Math.random() < .5 ? -1 : 1; G.shake = Math.max(G.shake || 0, .75); G.flash = Math.max(G.flash || 0, .05);
    const fx = A.G.fx; if (fx) { fx.burst(P.p, sun ? 190 : 130, sun ? 9 : 10, sun ? 2 : 1.3); setTimeout(() => fx.burst(P.p, 40, 5, 1), 180); }
    spk.burst(P.p.x, P.p.y + .3, P.p.z, 18, 6, [3, .9, .4], 2, .4, .35);
  }
  function smashFx(o) {
    o.dead = 1;
    o.g.children.forEach(m => { m.userData.fly = { vx: (Math.random() - .5) * 12, vy: 7 + Math.random() * 8, vz: 8 + Math.random() * 10, r: (Math.random() - .5) * 9 }; });
    spk.burst(P.p.x, P.p.y + 1, P.p.z, 70, 13, sun ? [2.6, 1.3, .5] : [1.6, 1.8, 2], 3, 1, .7);
  }

  // ---------- weather from the rival ----------
  R.receive = w => {
    if (!R.live) return; if (R.weather) { R.queue.push(w); return; }
    R.weather = w; R.wT = w == 'wave' ? 9 : 7.5; R.got++; R.wHit = R.hits; emit('recv', { w });
    if (w == 'spout') { R.sp = { s: R.rs + 95, ph: Math.random() * 6, done: 0 }; WX.spout.visible = WX.cloud.visible = true; }
    if (w == 'bolt') { R.wT = 8.5; WX.boltNext = 1.1; WX.strikes = []; }
    if (w == 'storm') { R.wT = 8.5; WX.devNext = 1.2; WX.strikes = []; WX.dv = []; }
  };
  function weatherEnd() {
    const w = R.weather; R.weather = null;
    if (R.hits == R.wHit) { const v = pts(w == 'spout' ? 0 : 250); if (v) emit('survive', { v, w }); }
    if (WX.spout) { WX.spout.visible = WX.cloud.visible = false; R.sp = null; }
    if (R.queue.length) { const n = R.queue.shift(); setTimeout(() => R.receive(n), 900); }
  }

  // ---------- moving the rider along the track ----------
  const f3 = V(), r3 = V(), n3 = V(), m3 = new T.Matrix4(), qs = new T.Quaternion(), base = { v: 22 };
  function place(d) {
    world(s0 + R.rs, R.l, P3); const gy = A.trackY(s0 + R.rs, R.l, P3.x, P3.z);
    if (!R.air) R.y = gy; R.alt = R.y - gy;
    P.p.set(P3.x, R.y, P3.z);
    // the board follows the slope along the track; at sea it also follows the water across
    const s1 = s0 + R.rs, ya = A.trackY(s1 + 1.5, R.l), yb = A.trackY(s1 - 1.5, R.l);
    path.at(s1, pt); f3.set(pt.dx, (ya - yb) / 3, pt.dz).normalize();
    A.normal(P3.x, P3.z, n3); if (!sun) n3.lerp(UPV, .4); else n3.copy(UPV);
    n3.addScaledVector(f3, -n3.dot(f3)).normalize();
    if (R.air) { const pit = clamp(R.vy / Math.max(10, R.spd), -.6, .6); f3.y = mix(f3.y, pit, .7); f3.normalize(); n3.copy(UPV).addScaledVector(f3, -f3.y).normalize(); }
    r3.crossVectors(n3, f3); m3.makeBasis(r3, n3, f3); P.q.setFromRotationMatrix(m3);
    if (R.duckT > 0 && !R.air) { const k = Math.min(1, R.duckT / .15, (.95 - Math.max(0, .95 - R.duckT)) * 8); qs.setFromAxisAngle(r3, -.32 * k); P.q.premultiply(qs); G.squash = Math.max(G.squash || 0, .36 * k); }
    if (R.stumT < .95) { const u = R.stumT / .95, pk = u < .14 ? sst(0, .14, u) : Math.exp(-(u - .14) * 5.5) * Math.cos((u - .14) * 13);
      qs.setFromAxisAngle(r3, .55 * pk); P.q.premultiply(qs); qs.setFromAxisAngle(f3, .4 * (R.stumDir || 1) * Math.sin(u * Math.PI * 2.4) * (1 - u)); P.q.premultiply(qs);
      if (!R.air) P.p.y += .45 * Math.sin(Math.min(1, u * 2.6) * Math.PI); P.crouch = Math.max(P.crouch, .8 * (1 - u)); }
    if (R.spinT > 0) { const u = 1 - R.spinT / .55, e = u < .5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u); qs.setFromAxisAngle(UPV, e * Math.PI * 2 * (R.spinDir || 1)); P.q.premultiply(qs); }
    P.h = Math.atan2(pt.dx, pt.dz); P.v.set(pt.dx * R.spd + pt.rx * R.lv, R.air ? R.vy : 0, pt.dz * R.spd + pt.rz * R.lv);
    P.ground = !R.air; P.lean = clamp(R.lv / 7, -1, 1); P.crouch = mix(P.crouch, R.duckT > 0 && !R.air ? 1 : 0, 1 - Math.exp(-14 * (d || .016)));
    P.boosting = R.od ? 1 : 0; P.energy = R.od ? 1 : .3 + R.mult * .12; P.wob = Math.max(0, (P.wob || 0) - (d || 0) * 1.6); P.air = R.air ? (P.air || 0) + (d || 0) : 0;
    P.cur = null; P.frozen = true;
  }
  A.G.rPre = d => {
    if (!R.ready || !orbIM) return;
    if (R.live) {
      // the more energy, the faster: from 22 up to about 31 m/s, and 8 more on hydrogen
      base.v = 24.5 + 8 * (1 - Math.exp(-R.orbs / 90)) + (R.od ? 8 : 0) + (R.sprint ? 2.5 : 0);
      if (R.stun > 0) R.stun -= d;
      R.spd = mix(R.spd, base.v, 1 - Math.exp(-(R.stun > 0 ? .6 : 1.4) * d));
      R.rs += R.spd * d;
    } else if (R.done) { R.spd = mix(R.spd, 14, 1 - Math.exp(-.8 * d)); R.rs += R.spd * d; }
    if (R.intro0) { // the hero drops from the sky and slams onto the track
      R.introT += d; const gy = A.trackY(s0 + R.rs, R.l), u = Math.min(1, R.introT / .95);
      R.air = true; R.y = gy + 34 * (1 - u * u); R.vy = -40 * u; P.crouch = 0;
      if (u >= 1) { R.intro0 = 0; R.air = false; R.y = gy; R.vy = 0; R.duckT = .55; slam(); }
      place(d); return;
    }
    // the lane: a stiff spring, so a swipe slides across in about a fifth of a second
    const tl = laneC(R.lane), k = 17; R.lv += (k * k * (tl - R.l) - 2 * k * R.lv) * d; R.l += R.lv * d;
    if (Math.abs(R.l) > HW - .6) { R.l = Math.sign(R.l) * (HW - .6); R.lv *= -.3; }
    if (!sun && !R.air && R.live) { // big swells: a crest that falls away under the board throws it up
      world(s0 + R.rs, R.l, P3); const gy = A.trackY(s0 + R.rs, R.l, P3.x, P3.z), dy = (gy - (R.pgy ?? gy)) / Math.max(d, 1e-3); R.pgy = gy;
      if ((R.pdy || 0) > 5.5 && dy < (R.pdy || 0) - 4) { R.air = true; R.vy = R.pdy * .95; R.y = gy; } R.pdy = mix(R.pdy || 0, dy, .5);
      // the top of a giant roller: a clean flight for free (R.wash clears what the crest would hide)
      if (A.crest && A.crest()) { R.crestAir = 1; if (!R.air) { R.air = true; R.y = gy; } R.vy = Math.max(R.vy, 13.5); R.duckT = 0; A.play('jump'); emit('crest'); }
    } else R.pgy = undefined;
    if (!R.air) R.crestAir = 0;
    if (R.air) { R.vy -= G_AIR * (R.crestAir ? .8 : 1) * d * (R.vy < 0 ? 1.15 : 1); R.y += R.vy * d; world(s0 + R.rs, R.l, P3); const gy = A.trackY(s0 + R.rs, R.l, P3.x, P3.z); if (R.y <= gy) { R.y = gy; R.air = false; const hard = R.vy < -18; R.vy = 0; landed(hard); } }
    if (R.duckT > 0 && !R.air) { R.duckT -= d; if (Math.random() < .9) { const b = P.p; spk.add(b.x - pt.dx * 1.2 + (Math.random() - .5) * .6, b.y + .08, b.z - pt.dz * 1.2 + (Math.random() - .5) * .6, -pt.dx * 4 + (Math.random() - .5) * 3, 1 + Math.random() * 2.5, -pt.dz * 4 + (Math.random() - .5) * 3, .35, .3, ...TEAM, 9); } }
    if (R.spinT > 0) { R.spinT -= d; if (R.spinT <= 0) R.spinT = 0; }
    if (R.stumT < 2) R.stumT += d;
    place(d);
  };
  function slam() {
    A.play('land', 1); A.play('super', 2); G.shake = Math.max(G.shake || 0, .95); G.flash = Math.max(G.flash || 0, .14); G.squash = .4; G.fovK = 10;
    shock.visible = true; shock.userData.t = 0;
    spk.burst(P.p.x, P.p.y + .2, P.p.z, 120, 15, TEAM, 3, 1.1, .7); spk.burst(P.p.x, P.p.y + .1, P.p.z, 70, 9, sun ? [1.8, 1.2, .6] : [1.4, 1.6, 1.8], 5, 1, .6);
    emit('slam');
  }
  function landed(hard) {
    A.play('land', hard ? .8 : .4); spk.burst(P.p.x, P.p.y + .1, P.p.z, hard ? 26 : 12, 5, sun ? [1.8, 1.2, .6] : [1.4, 1.6, 1.8], 1, .5, .4); G.squash = .2; P.air = 0;
    if (R.spinT > .12) { R.chain = 0; R.mult = 1; R.spinT = 0; P.wob = 1; emit('bad'); }
    if (R.spoutAir) { R.spoutAir = 0; if ((R.airTricks || 0) > 0) { const v = pts(600); emit('spoutOk', { v }); } else { R.chain = 0; R.mult = 1; emit('spoutBad'); } }
    R.airTricks = 0;
  }

  // ---------- each frame ----------
  let prevS = 0, gl = 0;
  A.G.rTick = d => {
    if (!R.ready || !orbIM) return; const t = G.t, s = R.rs, ps = prevS; prevS = s;
    glow.begin();
    if (!sun) seaTrackTick();
    for (const a of arches) { const vis = a.s > R.rs - 30 && a.s < R.rs + 400; a.g.visible = vis; if (!vis) continue; world(s0 + a.s, 0, P3); a.g.position.set(P3.x, A.trackY(s0 + a.s, 0, P3.x, P3.z), P3.z); path.at(s0 + a.s, pt); a.g.rotation.set(0, Math.atan2(pt.dx, pt.dz), 0);
      for (let i = 0; i < 7; i++) { const u = i / 6 * Math.PI, l = Math.cos(u) * (HW + 1.1), w = world(s0 + a.s, l, P3); glow.add(w.x, a.g.position.y + 3.2 + Math.sin(u) * (HW + 1.1), w.z, 2.2, NEON[0], NEON[1], NEON[2], .25); } }
    // motes of light hanging beside the track: they stream past and show the speed
    { const st = 3.5, a0 = Math.floor((R.rs - 10) / st); for (let i = a0; i < a0 + 70; i++) { const q = i * st; for (const sg of [-1, 1]) { const hh = Math.sin(i * 12.9898 + sg * 78.233) * 43758.5453, h = hh - Math.floor(hh); const l = sg * (HW + 1.4 + h * 4), w = world(s0 + q, l, P3); const y = A.trackY(s0 + q, 0, P3.x, P3.z) + .6 + h * 3.5; glow.add(w.x, y, w.z, .35 + h * .4, TEAM[0], TEAM[1], TEAM[2], .18 + .12 * Math.sin(t * 3 + i)); } } }
    if (R.live && t - R.lastOrb > 3 && R.chain > 0) { R.chain = 0; R.mult = 1; emit('chainEnd'); }
    if (R.od) { R.odT -= d; if (R.odT <= 0) odEnd(); }
    gl = mix(gl, R.od ? 1 : 0, 1 - Math.exp(-d * 6));
    // the hydrogen moment: the camera pulls back for a breath, the field bursts open, a wave runs down the track
    cin.t += d; cin.w += d;
    if (camB === null) camB = { D: G.camD, H: G.camH };
    { const u = cin.t, k = u < .3 ? sst(0, .3, u) : u < .8 ? 1 : 1 - sst(.8, 1.9, u); G.camD = camB.D * (1 + .38 * k); G.camH = camB.H + 1.4 * k; }
    const pop = cin.t < .5 ? (1 - Math.pow(1 - cin.t / .5, 3)) * (1 + .4 * Math.sin(cin.t / .5 * Math.PI)) : 1;
    field.visible = gl > .02; if (field.visible) { field.position.set(P.p.x, P.p.y + 1.2, P.p.z); fieldMat.uniforms.t.value = t; fieldMat.uniforms.k.value = gl * ((sun ? .48 : .6) + .1 * Math.sin(t * 9)) * (cin.t < .5 ? 1.6 - cin.t * 1.2 : 1); field.scale.setScalar(pop * (1 + .04 * Math.sin(t * 13))); }
    field2.visible = orbits[0].visible = orbits[1].visible = field.visible;
    if (field2.visible) { field2.position.copy(field.position); fieldMat2.uniforms.t.value = -t * .7; fieldMat2.uniforms.k.value = gl * .22; field2.scale.setScalar(pop * (1 + .05 * Math.sin(t * 7 + 1))); field2.rotation.y = t * .4;
      orbitM.opacity = gl * .75; orbits.forEach((o, i) => { o.position.copy(field.position); o.rotation.set(Math.PI / 2 + Math.sin(t * 1.7 + i * 2) * .5, t * (1.6 + i * .7), (i ? -1 : 1) * .45); o.scale.setScalar(pop); }); }
    waveM.visible = cin.w < 1.15; if (waveM.visible) { const sf = R.rs + 1.5 + cin.w * 70, sb = sf - 5.5;
      waveM.material.uniforms.k.value = clamp(1 - cin.w / 1.15) * clamp(cin.w * 8);
      for (let i = 0; i < WC; i++) { const l = -HW - .7 + i * (2 * HW + 1.4) / (WC - 1); for (const [r, ss, up] of [[0, sb, 0], [1, sf, 0], [2, sf + .6, 1.15]]) { const w = world(s0 + ss, l, P3), j = (i * WR + r) * 3; waveP[j] = w.x; waveP[j + 1] = A.trackY(s0 + ss, l, w.x, w.z) + .1 + up; waveP[j + 2] = w.z; } }
      waveG.attributes.position.needsUpdate = true;
      const wk = clamp(1 - cin.w / 1.15); for (const l of [-HW - .3, -LW / 2, LW / 2, HW + .3]) { const w = world(s0 + sf, l, P3); glow.add(w.x, A.trackY(s0 + sf, l, w.x, w.z) + .3, w.z, 2.6, H2C[0], H2C[1], H2C[2], .7 * wk); } }
    if (shock.visible) { const u = (shock.userData.t += d); shock.scale.setScalar(1 + u * 38); shock.position.set(P.p.x, P.p.y + .2, P.p.z); shock.material.opacity = .6 * clamp(1 - u / .8); if (u > .8) shock.visible = false; }
    hist.unshift({ x: P.p.x, y: P.p.y + .35, z: P.p.z }); if (hist.length > TN) hist.pop();
    trail.visible = gl > .02 && hist.length > 4; if (trail.visible) {
      trail.material.uniforms.k.value = gl;
      for (let i = 0; i < TN; i++) { const h = hist[Math.min(i, hist.length - 1)], h2 = hist[Math.min(i + 1, hist.length - 1)]; let dx = h.x - h2.x, dz = h.z - h2.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L; const w = .42 * (1 - i / TN) + .05, j = i * 6; trailP[j] = h.x - dz * w; trailP[j + 1] = h.y; trailP[j + 2] = h.z + dx * w; trailP[j + 3] = h.x + dz * w; trailP[j + 4] = h.y; trailP[j + 5] = h.z - dx * w; trailA[i * 2] = trailA[i * 2 + 1] = 1 - i / TN; }
      trailG.attributes.position.needsUpdate = trailG.attributes.a.needsUpdate = true;
      if (Math.random() < .8) spk.add(P.p.x + (Math.random() - .5), P.p.y + .4, P.p.z + (Math.random() - .5), (Math.random() - .5) * 2, 1 + Math.random() * 2, (Math.random() - .5) * 2, .5, .35, ...H2C, -1);
    }
    if (R.weather) { R.wT -= d; if (R.wT <= 0) weatherEnd(); }
    weatherTick(d, t); birdTick(d, t); if (R.live) sandTick(d);
    // objects near the racer
    const near = s - 9, far = s + 320, mag = R.od ? 14 : 0, dim = R.weather == 'rain' ? .4 : 1;
    for (const o of items) {
      const out = o.s < near || o.s > far;
      if (!o.alive || out) { if (o.vis && (out || !o.alive)) { o.vis = 0; if (o.k == 'orb') { orbIM.setMatrixAt(o.i, ZERO); ringIM.setMatrixAt(o.i, ZERO); } else if (o.g && !o.dead) o.g.visible = false; } if (!o.dead || out) continue; }
      if (o.g && !o.dead) o.g.visible = true;
      if (o.k == 'orb') {
        if (mag && o.s > s - 2 && o.s < s + mag) { const k = clamp(d * 9); o.l = mix(o.l, R.l, k); o.s = mix(o.s, s + .5, k * .5); const w = world(s0 + o.s, o.l, P3); o.x = w.x; o.z = w.z; o.y = mix(o.y, R.alt + 1, k); }
        const g0 = A.trackY(s0 + o.s, o.l, o.x, o.z); o.vis = 1; const y = g0 + o.y + Math.sin(t * 2.4 + o.s) * .1; o.wy = y;
        let pul = 1 + .08 * Math.sin(t * 6 + o.s * .3), vis = 1;
        if (R.weather == 'rain') { vis = mix(1, .5, R.wK || 0); pul *= vis; }
        M4.compose(P3.set(o.x, y, o.z), Q.identity(), S3.setScalar(pul)); orbIM.setMatrixAt(o.i, M4);
        Q.setFromAxisAngle(UPV, t * 2.6 + o.s * .21); M4.compose(P3, Q, S3.setScalar(vis)); ringIM.setMatrixAt(o.i, M4);
        glow.add(o.x, y, o.z, (sun ? 2.0 : 2.3) * pul, TEAM[0], TEAM[1], TEAM[2], (sun ? .26 : .34) * vis);
        if (R.live && Math.abs(o.s - s) < 1.9 && Math.abs(o.l - R.l) < 1.45 && (R.crestAir || Math.abs(o.y - (R.alt + 1)) < 1.9)) orbGot(o);
      } else if (o.k == 'h2' || o.k == 'box') {
        const g0 = A.trackY(s0 + o.s, o.l, o.x, o.z), y = g0 + 1.4 + Math.sin(t * 2 + o.s) * .2; o.wy = y; o.g.position.set(o.x, y, o.z); o.vis = 1;
        if (o.k == 'h2') { o.g.rotation.y = t * 1.6; o.g.rotation.z = Math.sin(t * 1.3) * .4; o.rings[0].rotation.x = t * 2.2; o.rings[1].rotation.y = t * 2.7; glow.add(o.x, y, o.z, 4.5, H2C[0], H2C[1], H2C[2], .35 + .12 * Math.sin(t * 5)); }
        else { o.g.rotation.set(t * .7, t * 1.1, 0); glow.add(o.x, y, o.z, 3.6, 2.6, 1.3, .35, .3); }
        if (R.live && Math.abs(o.s - s) < 2 && Math.abs(o.l - R.l) < 1.6 && R.alt < 3) (o.k == 'h2' ? h2Got : boxGot)(o);
      } else {
        o.vis = 1; world(s0 + o.s, 0, P3); const gy = A.trackY(s0 + o.s, 0, P3.x, P3.z);
        if (o.wash) { o.wash += d * 1.4; if (o.wash > 2) { o.alive = false; o.g.visible = false; o.vis = 0; continue; } }
        if (!o.dead) { o.g.position.set(P3.x, gy - (o.wash ? 8 * sst(1, 2, o.wash) : 0), P3.z); o.g.rotation.set(0, o.yaw, 0); if (!sun) { A.normal(P3.x, P3.z, NV); o.g.rotation.x = -NV.z * .5; o.g.rotation.z = NV.x * .5; } }
        else for (const m of o.g.children) { const q = m.userData.fly; if (!q) continue; q.vy -= 22 * d; m.position.x += q.vx * d; m.position.y += q.vy * d; m.position.z += q.vz * d; m.rotation.x += q.r * d; if (m.position.y < -6) m.visible = false; }
        if (o.brush && !o.dead) o.brush.rotation.x += d * 9;
        if (o.hitT > 0) { o.hitT -= d * 2; }
        if (!o.dead && !o.wash && o.k == 'blk') for (const ln of o.lanes) { const w = world(s0 + o.s, laneC(ln), P3); glow.add(w.x, gy + (sun ? 3.2 : 5.2), w.z, 1.6, 3, .4, .2, .55 + .3 * Math.sin(t * 7)); }
        // crossing the line of the obstacle this frame
        if (R.live && !o.dead && !o.wash && !o.passed && ps < o.s && s >= o.s) {
          o.passed = 1; const inL = o.lanes.some(ln => Math.abs(laneC(ln) - R.l) < 1.35);

          if (inL) {
            if (o.k == 'lo') { if (R.alt < 1.15) hit(o); else { const v = pts(40); emit('clear', { v, k: 'lo' }); } }
            else if (o.k == 'hi') { const duck = R.duckT > 0 && R.alt < .4; if (duck || R.alt > 2.7) { const v = pts(60); emit('clear', { v, k: 'hi' }); } else hit(o); }
            else { if (R.alt > 3.4) { const v = pts(80); emit('clear', { v, k: 'blk' }); } else hit(o); }
          }
        }
      }
    }
    orbIM.instanceMatrix.needsUpdate = ringIM.instanceMatrix.needsUpdate = true;
    if (R.od) glow.add(P.p.x, P.p.y + 1.2, P.p.z, 9, .3, 1, 2.6, .35);
    if (R.shield) glow.add(P.p.x, P.p.y + 1.2, P.p.z, 7, 2.2, 1.6, .4, .3 + .1 * Math.sin(t * 8));
    spk.update(d, glow); glow.end();
    const sc = A.bufH() * cam.projectionMatrix.elements[5] * .5; glow.m.material.uniforms.uScale.value = sc; if (WX.dust) WX.dust.m.material.uniforms.uScale.value = sc;
    if (R.bot && R.live) bot(d, s);
  };

  function weatherTick(d, t) {
    const w = R.weather; const dur = w == 'wave' ? 9 : 7.5, tk = w ? clamp(Math.min(R.wT, dur - R.wT + .001) * 1.4) : 0; R.wK = tk;
    if (sun) {
      const rk = w == 'rain' ? tk : 0, dk = w == 'storm' ? tk : 0;
      A.tint(rk, dk);
      if (WX.surf) { WX.surf.roughness = mix(2.3, .8, rk); WX.surf.clearcoatRoughness = mix(1, .35, rk); WX.surf.metalness = mix(.55, .78, rk); WX.surf.envMapIntensity = mix(.85, 1.25, rk); }
      if (rk > .05) for (let i = 0; i < 6 * rk; i++) { const q = R.rs + 3 + Math.random() * 30, l = (Math.random() - .5) * HW * 2, w = world(s0 + q, l, P3); spk.add(w.x, A.trackY(s0 + q) + .05, w.z, (Math.random() - .5) * 1.5, 1.2 + Math.random() * 1.5, (Math.random() - .5) * 1.5, .25, .16, 1.1, 1.2, 1.35, 9); }
      const rn = WX.rain; rn.material.opacity = .5 * rk; rn.visible = rk > .01;
      if (rn.visible) { const p = rn.geometry.attributes.position.array, c = cam.position; let i = 0; for (const q of WX.drops) { q.y -= q.v * d; q.x -= P.v.x * d * .4; q.z -= P.v.z * d * .4; if (q.y < -6) { q.y = 24; q.x = (Math.random() - .5) * 60; q.z = (Math.random() - .5) * 60; } if (q.x > 30) q.x -= 60; if (q.x < -30) q.x += 60; if (q.z > 30) q.z -= 60; if (q.z < -30) q.z += 60; const x = c.x + q.x, y = c.y + q.y - 6, z = c.z + q.z; p[i++] = x; p[i++] = y; p[i++] = z; p[i++] = x - P.v.x * .02; p[i++] = y - 1.1; p[i++] = z - P.v.z * .02; } rn.geometry.attributes.position.needsUpdate = true; }
      
      WX.veil.material.opacity = .32 * rk + .52 * dk; const q = dk / (rk + dk + .001); WX.veil.material.color.setRGB(mix(.34, .55, q), mix(.38, .3, q), mix(.44, .14, q)); WX.veil.visible = rk + dk > .01;
      if (w == 'storm' && R.live) devilTick(d, t);
      WX.devMat.uniforms.t.value = t; for (const m of WX.devils) m.visible = false;
      if (WX.dv) for (let i = WX.dv.length - 1; i >= 0; i--) { const q = WX.dv[i]; q.t += d; if (q.t > 1.1) { WX.dv.splice(i, 1); continue; } const m = WX.devils[i % 3]; m.visible = true; const w2 = world(s0 + q.s - q.t * 4, laneC(q.lane), P3); m.position.set(w2.x, A.trackY(s0 + q.s) - .3, w2.z); const k2 = Math.min(1, q.t * 6, (1.1 - q.t) * 4); WX.devMat.uniforms.k.value = k2; m.scale.setScalar(.7 + .3 * k2); for (let j = 0; j < 4; j++) { const a = Math.random() * 6.28, r = 1 + Math.random() * 3; spk.add(w2.x + Math.cos(a) * r, m.position.y + .5, w2.z + Math.sin(a) * r, -Math.sin(a) * 7, 2 + Math.random() * 5, Math.cos(a) * 7, .8, .7, 1.6, .95, .45, 3); } }
      const ds = WX.dust; ds.begin(); if (dk > .01) { const c = cam.position; for (const q of WX.dp) { q.x += (-14 - P.v.x * .3) * d * q.s * 2; q.z -= P.v.z * d * .3; if (q.x < -40) q.x += 80; if (q.x > 40) q.x -= 80; if (q.z > 40) q.z -= 80; if (q.z < -40) q.z += 80; ds.add(c.x + q.x, P.p.y - 2 + q.y, c.z + q.z, .18 + q.s * .3, 1.3, .75, .38, .22 * dk); } } ds.end();
    } else {
      A.swell && A.swell(w == 'wave' ? tk : 0);
      A.tint && A.tint(w == 'bolt' ? tk : 0); if (WX.veil) { WX.veil.material.opacity = (w == 'bolt' ? .34 * tk : 0) * (WX.boltT > 0 ? .2 : 1); WX.veil.visible = WX.veil.material.opacity > .005; }
      if (w == 'bolt' && R.live) boltTick(d, t);
      if (WX.bolt) { WX.boltT = (WX.boltT || 0) - d; WX.bolt.visible = WX.boltT > 0; }
      const sp = R.sp; WX.spoutMat.uniforms.t.value = t;
      if (sp) {
        const l = Math.sin(t * .8 + sp.ph) * HW * .9, p = world(s0 + sp.s, l, P3), y = A.ground(p.x, p.z) - .5;
        WX.spout.position.set(p.x, y, p.z); WX.spoutMat.uniforms.k.value = tk; WX.cloud.position.set(p.x, y + 118, p.z); WX.cloud.material.opacity = .82 * tk; WX.spoutMat.uniforms.sun.value.copy(A.sunDir());
        for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28, r = 3 + Math.random() * 7; spk.add(p.x + Math.cos(a) * r, y + .6, p.z + Math.sin(a) * r, -Math.sin(a) * 9, 3 + Math.random() * 7, Math.cos(a) * 9, 1.2, 1.2, 1.4, 1.5, 1.6, 4); }
        if (!sp.done && Math.abs(R.rs - sp.s) < 2.5 && Math.abs(R.l - l) < 3.4 && R.live) { sp.done = 1; R.spoutAir = 1; R.airTricks = 0; R.air = true; R.vy = 21; emit('spout'); G.shake = Math.max(G.shake || 0, .6); spk.burst(P.p.x, P.p.y, P.p.z, 90, 14, [1.5, 1.6, 1.8], 6, 1.2, .9); A.play('splash'); }
        if (R.rs > sp.s + 40) R.wT = Math.min(R.wT, .6);
      }
    }
  }

  // a lane turns red for one second, then lightning strikes it where the rider would be
  function boltTick(d, t) {
    WX.boltNext -= d;
    if (WX.boltNext <= 0 && R.wT > 1.4) {
      WX.boltNext = 1.45 + Math.random() * .4;
      const lane = Math.random() < .6 ? R.lane : (Math.random() * NL) | 0;
      WX.strikes.push({ lane, s: R.rs + Math.max(18, R.spd) * 1.05, t: 1.05 }); A.play('warn');
    }
    for (let i = WX.strikes.length - 1; i >= 0; i--) {
      const k = WX.strikes[i]; k.t -= d;
      // red warning along the lane on the water, pulsing faster as the strike comes
      const pulse = .55 + .45 * Math.sin(t * (10 + (1.05 - k.t) * 30));
      for (let q = -10; q <= 10; q += 1.6) { const w = world(s0 + k.s + q, laneC(k.lane), P3); glow.add(w.x, A.ground(w.x, w.z) + .25, w.z, 1.6, 3.2, .35, .2, (.35 + .3 * pulse) * (1 - Math.abs(q) / 14)); }
      if (k.t <= 0) {
        WX.strikes.splice(i, 1); const w = world(s0 + k.s, laneC(k.lane), P3), gy = A.ground(w.x, w.z); strikeBolt(w.x, gy, w.z);
        if (Math.abs(R.rs - k.s) < 9 && Math.abs(laneC(k.lane) - R.l) < 1.5 && R.alt < 3) {
          if (R.od) { R.smash++; const v = pts(150); emit('smash', { v }); }
          else if (R.shield) { R.shield = 0; emit('shieldUsed'); A.play('super', 1); }
          else crash('bolt');
        }
      }
    }
  }
  function devilTick(d, t) {
    WX.devNext -= d;
    if (WX.devNext <= 0 && R.wT > 1.4) { WX.devNext = 1.5 + Math.random() * .4; const lane = Math.random() < .6 ? R.lane : (Math.random() * NL) | 0; WX.strikes.push({ lane, s: R.rs + Math.max(18, R.spd) * 1.05, t: 1.05 }); A.play('warn'); }
    for (let i = WX.strikes.length - 1; i >= 0; i--) {
      const k = WX.strikes[i]; k.t -= d; const pulse = .55 + .45 * Math.sin(t * (10 + (1.05 - k.t) * 30));
      for (let q = -10; q <= 10; q += 1.6) { const w = world(s0 + k.s + q, laneC(k.lane), P3); glow.add(w.x, A.trackY(s0 + k.s + q) + .12, w.z, 1.5, 3.2, .45, .15, (.35 + .3 * pulse) * (1 - Math.abs(q) / 14)); }
      if (k.t <= 0) {
        WX.strikes.splice(i, 1); (WX.dv = WX.dv || []).push({ s: k.s + 6, lane: k.lane, t: 0 }); A.play('wave'); G.shake = Math.max(G.shake || 0, .25);
        if (Math.abs(R.rs - k.s) < 9 && Math.abs(laneC(k.lane) - R.l) < 1.5 && R.alt < 3) {
          if (R.od) { R.smash++; const v = pts(150); emit('smash', { v }); }
          else if (R.shield) { R.shield = 0; emit('shieldUsed'); A.play('super', 1); }
          else crash('devil');
        }
      }
    }
  }
  function strikeBolt(x, y, z) {
    const pts = []; let px = x + (Math.random() - .5) * 24, pz = z + (Math.random() - .5) * 24; const H = 160, n = 64; let ox = 0, oz = 0;
    for (let i = 0; i <= n; i++) { const u = i / n, j2 = Math.sin(u * Math.PI) * 4.5; ox = (ox + (Math.random() - .5) * j2) * .7; oz = (oz + (Math.random() - .5) * j2) * .7; if (Math.random() < .12) { ox += (Math.random() - .5) * j2 * 2.5; } pts.push(V(mix(px, x, u) + (i < n ? ox : 0), y + H * (1 - u) * (1 - u * .15), mix(pz, z, u) + (i < n ? oz : 0))); }
    let j = 0; const put = (A2, B, w) => { if (j >= WX.segs.length) return; const [a, b] = WX.segs[j++]; for (const [m, ww] of [[a, w], [b, w * 3.2]]) { const dv = B.clone().sub(A2), L = dv.length(); m.position.copy(A2).add(B).multiplyScalar(.5); m.quaternion.setFromUnitVectors(UPV, dv.normalize()); m.scale.set(ww, L, ww); m.visible = true; } };
    for (let i = 0; i < n; i++) put(pts[i], pts[i + 1], .085);
    for (const st of [10, 18, 27, 36, 44]) { let q = pts[st]; const dx = (Math.random() - .5) * 2, dz = (Math.random() - .5) * 2; for (let i = 0; i < 8; i++) { const nq = q.clone().add(V(dx * 4 + (Math.random() - .5) * 4, -2.5 - Math.random() * 3, dz * 4 + (Math.random() - .5) * 4)); put(q, nq, .04); q = nq; } }
    for (; j < WX.segs.length; j++) WX.segs[j][0].visible = WX.segs[j][1].visible = false;
    WX.boltT = .34; G.flash = Math.max(G.flash || 0, .16); G.shake = Math.max(G.shake || 0, .3); A.play('thunder');
    spk.burst(x, y + .3, z, 70, 14, [2.2, 2.6, 3.6], 5, .8, .6);
  }

  // ---------- computer racer: reads the next 45 m and picks a lane ----------
  // easy sees a shorter way, thinks longer and misses more; hard is the full racer
  const SKILL = [{ see: 24, cool: .85, noise: 7, jump: .5 }, { see: 28, cool: .62, noise: 4, jump: .62 }, { see: 46, cool: .22, noise: .4, jump: .88 }];
  const bs = { cool: 0, act: 0 };
  function bot(d, s) {
    bs.cool -= d; const K = SKILL[R.level] || SKILL[2];
    const ahead = items.filter(o => o.s > s + 1 && o.s < s + K.see && !o.dead && (o.alive || !(o.k == 'orb' || o.k == 'h2' || o.k == 'box')));
    const score = ln => { let v = 0; if (WX.strikes) for (const k of WX.strikes) if (k.lane == ln) v -= 30; for (const o of ahead) { const inL = o.lanes ? o.lanes.includes(ln) : o.lane == ln; if (!inL) continue; const w = 1 / (1 + (o.s - s) * .04); if (o.k == 'orb') v += (o.y > 2.6 ? .3 : 1) * w; else if (o.k == 'h2') v += 6 * w; else if (o.k == 'box') v += 4 * w; else if (o.k == 'blk') v -= (o.s - s < 30 ? 40 : 8) * w; else v -= .6 * w; } return v - Math.abs(ln - R.lane) * .6; };
    if (bs.cool <= 0) { let best = R.lane, bv = -1e9; for (let ln = 0; ln < NL; ln++) { const v = score(ln) + (Math.random() - .5) * K.noise; if (v > bv) { bv = v; best = ln; } } if (best != R.lane) { act(best > R.lane ? 'R' : 'L'); bs.cool = K.cool + Math.random() * .15; } }
    const ob = items.find(o => o.lanes && !o.passed && !o.dead && o.s > s && o.lanes.some(ln => Math.abs(laneC(ln) - R.l) < 1.4) && (o.s - s) / Math.max(8, R.spd) < .32);
    if (ob && !bs.act) { bs.act = 1; if (Math.random() < K.jump) { if (ob.k == 'lo' && !R.air) act('J'); if (ob.k == 'hi') act('D'); } }
    if (!ob) bs.act = 0;
    if (R.air && R.vy > 2 && !R.spinT && Math.random() < d * (R.spoutAir ? 6 : .6)) act('J');
  }

  R.debugOD = odStart; R.debugCrash = () => crash('lo'); R._dbg = { shock, waveM, cin, sea: () => seaLines, box: boxGot, hit }; R._items = () => items; R._wx = WX; R.ready = true; emit('ready');
  return R;
}
export { clamp, mix, sst, rng };
