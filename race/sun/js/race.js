// Race mode for the sand world: the course follows the desert route, one direction, with room to swing left and right.
import * as THREE from '../vendor/three.js';
import { height, route, BLOCKS, clamp, mix } from './world.js';
import { U, haze } from './sky.js';
import { G } from './state.js';
import { play, audio, startAudio, setSound } from './audio.js';
import { makeRace } from '../../kit/racekit.js';

const ST = 4, N = route.length;
// Maraya across the course: centre at course metre s (52 m start offset + 245 m of race) on the straight, 80 m long
const MARAYA = { s: 52 + 245, L: 80 };
const path = {
  len: (N - 1) * ST,
  at(s, o) {
    if (s > (N - 1) * ST - .01) { const a = route[N - 2], b = route[N - 1], e = s - (N - 1) * ST;
      // past the desert route the course bends gently onto the city avenue (x = 0, heading -Z) and runs straight down it
      let d0 = (b[0] - a[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1); const B = 80, k = Math.min(e, B), x = b[0] + d0 * (k - k * k / (2 * B)) - b[0] * Math.min(1, e / B);
      let dx = d0 * (1 - k / B) - b[0] / B * (e < B ? 1 : 0), dz = -1; const L = Math.hypot(dx, dz); dx /= L; dz /= L;
      o.x = x; o.z = b[1] - e; o.dx = dx; o.dz = dz; o.rx = -dz; o.rz = dx; o.s = s; return o; }
    const f = clamp(s / ST, 0, N - 1.001), i = f | 0, u = f - i, a = route[i], b = route[i + 1]; let dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const c = route[Math.min(N - 1, i + 2)]; let ex = c[0] - b[0], ez = c[1] - b[1]; const L2 = Math.hypot(ex, ez) || 1; ex /= L2; ez /= L2; let tx = mix(dx, ex, u), tz = mix(dz, ez, u); const L3 = Math.hypot(tx, tz) || 1; tx /= L3; tz /= L3;
    o.x = mix(a[0], b[0], u); o.z = mix(a[1], b[1], u); o.dx = tx; o.dz = tz; o.rx = -tz; o.rz = tx; o.s = s; return o; }
};
// the track floats a little above the sand: the highest sand under it, smoothed into long gentle rises and falls
const PS = 2; let prof; const buildProf = () => { const n = Math.ceil((N - 1) * ST / PS) + 400, raw = new Float32Array(n), o = {};
  for (let i = 0; i < n; i++) { path.at(i * PS, o); let m = -1e9; for (const l of [-7.5, -3.8, 0, 3.8, 7.5]) m = Math.max(m, height(o.x + o.rx * l, o.z + o.rz * l)); raw[i] = m; }
  let y = Float32Array.from(raw); const W2 = 14;
  for (let it = 0; it < 6; it++) { const b = new Float32Array(n); let acc = 0; const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + y[i]; for (let i = 0; i < n; i++) { const a = Math.max(0, i - W2), c = Math.min(n, i + W2 + 1); b[i] = (pre[c] - pre[a]) / (c - a); } for (let i = 0; i < n; i++) y[i] = Math.max(raw[i] + .35, b[i]); }
  const b = new Float32Array(n); const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + y[i]; for (let i = 0; i < n; i++) { const a = Math.max(0, i - 6), c = Math.min(n, i + 7); b[i] = Math.max(raw[i] + .3, (pre[c] - pre[a]) / (c - a)); } return b; };
const trackY = s => { const f = clamp(s / PS, 0, prof.length - 1.001), i = f | 0, u = f - i; return mix(prof[i], prof[i + 1], u) + 1.1; };
const key = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
let tintR = 0, tintD = 0, fog0 = null;
const grey = new THREE.Color(.42, .46, .52), brown = new THREE.Color(.62, .38, .2), tmp = new THREE.Color();

function landmarks(scene) {
  const g = new THREE.Group(); scene.add(g);
  const pt = {};
  const place = (s, side, dist) => { path.at(s, pt); return [pt.x + pt.rx * side * dist, pt.z + pt.rz * side * dist, Math.atan2(pt.dx, pt.dz)]; };
  const minH = (x, z, r) => { let m = 1e9; for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283; for (const k of [0, .5, 1]) m = Math.min(m, height(x + Math.cos(a) * r * k, z + Math.sin(a) * r * k)); } return m; };
  // sandstone: strata, darker base, warm light top
  const rockMat = haze(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .96, metalness: 0 }));
  rockMat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRW=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vRW;float rh(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float rn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(rh(i),rh(i+vec3(1,0,0)),f.x),mix(rh(i+vec3(0,1,0)),rh(i+vec3(1,1,0)),f.x),f.y),mix(mix(rh(i+vec3(0,0,1)),rh(i+vec3(1,0,1)),f.x),mix(rh(i+vec3(0,1,1)),rh(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{float g=rn(vRW*.9)*.5+rn(vRW*2.7)*.3+rn(vRW*7.1)*.2;float st=.5+.5*sin(vRW.y*4.2+rn(vRW*.35)*3.);diffuseColor.rgb*=.8+.3*g+.06*st;}`);
  };
  const noise3 = (x, y, z) => Math.sin(x * .21 + Math.sin(z * .13)) * .5 + Math.sin(z * .17 + y * .11) * .35 + Math.sin(x * .53 + y * .41 + z * .37) * .22 + Math.sin(x * 1.3 + z * 1.1) * .08;
  function blob(geo, cx, cy, cz, amp, out) {
    const p = geo.attributes.position, col = []; const c0 = new THREE.Color(0xa2552e), c1 = new THREE.Color(0xd08a55), c2 = new THREE.Color(0x6e3520);
    for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const L = Math.hypot(x - cx, y - cy, z - cz) || 1; const n = noise3(x, y, z) * amp + Math.sin(y * 1.7) * amp * .18; x += (x - cx) / L * n; y += (y - cy) / L * n * .6; z += (z - cz) / L * n; if (y < 0) y = 0; p.setXYZ(i, x, y, z);
      const band = .5 + .5 * Math.sin(y * .9 + noise3(x * .3, 0, z * .3) * 2); const top = clamp((y - 10) / 40); const c = c2.clone().lerp(c0, clamp(y / 10)).lerp(c1, top * .7 + band * .12); c.multiplyScalar(.88 + band * .16); col.push(c.r, c.g, c.b); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, rockMat); m.castShadow = m.receiveShadow = true; out.add(m); return m; }
  // Elephant Rock: the side profile of Jabal AlFil, the trunk reaching the sand and the arch under it
  {
    const h3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), c = w * w * (3 - 2 * w); const L = (p, q, r) => h3(i + p, j + q, k + r); return mix(mix(mix(L(0, 0, 0), L(1, 0, 0), a), mix(L(0, 1, 0), L(1, 1, 0), a), b), mix(mix(L(0, 0, 1), L(1, 0, 1), a), mix(L(0, 1, 1), L(1, 1, 1), a), b), c); };
    const fbm = (x, y, z) => vn(x, y, z) * .55 + vn(x * 2.1, y * 2.1, z * 2.1) * .28 + vn(x * 4.3, y * 4.3, z * 4.3) * .17;
    const S = new THREE.Shape();
    const pts = [[0, 0], [1, 14], [4, 27], [10, 37], [19, 45], [29, 49.5], [39, 51], [48, 52.5], [56, 50.5], [62, 45], [65.5, 37], [67, 27], [67.6, 16], [68.8, 6], [70.5, 0], [63, 0], [62.4, 9], [61.6, 19], [59, 28], [53.5, 34], [46, 35.5], [39.5, 33], [35, 26], [32.5, 14], [31.5, 0]];
    S.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++)S.lineTo(pts[i][0], pts[i][1]); S.closePath();
    const geo = new THREE.ExtrudeGeometry(S, { depth: 18, bevelEnabled: true, bevelThickness: 6, bevelSize: 2.2, bevelSegments: 5, curveSegments: 1, steps: 6 });
    geo.translate(-35, 0, -9);
    const g2 = geo.index ? geo.toNonIndexed() : geo; const pa = g2.attributes.position; const out = [];
    const tri = (a, b, c, n) => { if (n == 0) { out.push(...a, ...b, ...c); return; } const ab = a.map((v, i) => (v + b[i]) / 2), bc = b.map((v, i) => (v + c[i]) / 2), ca = c.map((v, i) => (v + a[i]) / 2); for (const t of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) tri(...t, n - 1); };
    for (let i = 0; i < pa.count; i += 3) { const A = [pa.getX(i), pa.getY(i), pa.getZ(i)], B = [pa.getX(i + 1), pa.getY(i + 1), pa.getZ(i + 1)], C = [pa.getX(i + 2), pa.getY(i + 2), pa.getZ(i + 2)]; const L = Math.max(Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]), Math.hypot(B[0] - C[0], B[1] - C[1], B[2] - C[2]), Math.hypot(C[0] - A[0], C[1] - A[1], C[2] - A[2])); tri(A, B, C, L > 24 ? 4 : L > 12 ? 3 : L > 6 ? 2 : L > 3 ? 1 : 0); }
    const G2 = new THREE.BufferGeometry(); G2.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    const P2 = G2.attributes.position, col = []; const cB = new THREE.Color(0x5d2a17), cM = new THREE.Color(0x9c4b26), cT = new THREE.Color(0xcf8a52), cS = new THREE.Color(0xd7a06a);
    for (let i = 0; i < P2.count; i++) {
      let x = P2.getX(i), y = P2.getY(i), z = P2.getZ(i);
      const bul = Math.max(0, 1 - Math.pow((x + 4) / 40, 2)) * Math.max(0, 1 - Math.pow((y - 30) / 34, 2)); z += Math.sign(z) * bul * 7;
      const n = fbm(x * .06, y * .06, z * .06), m = fbm(x * .2 + 9, y * .2, z * .2);
      const strata = Math.sin(y * 1.35 + n * 5) * .9 + Math.sin(y * .45 + m * 2) * 1.2;
      const k = (n - .5) * 9 + strata * .8 + (m - .5) * 2.5;
      const r = Math.hypot(x, z) || 1; x += x / r * k * .55; z += z / r * k * .9; y += (m - .5) * 1.2; if (y < 0) y = 0;
      P2.setXYZ(i, x, y, z);
      const band = .5 + .5 * Math.sin(y * 1.35 + n * 5); const t = clamp(y / 50); const c = cB.clone().lerp(cM, clamp(y / 9)).lerp(cT, t * t * .9).lerp(cS, clamp(1 - y / 2.5) * .6); c.multiplyScalar(.8 + band * .14 + (m - .5) * .3); col.push(c.r, c.g, c.b);
    }
    G2.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); G2.computeVertexNormals();
    const e = new THREE.Mesh(G2, rockMat); e.castShadow = e.receiveShadow = true;
    const [x, z, h] = place(720, 1, 95); let y = 0, ny = 0; for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; y += height(x + Math.cos(a) * 30, z + Math.sin(a) * 14); ny++; } y = y / ny - 3; e.position.set(x, y, z); e.rotation.y = h; e.scale.setScalar(1.05); g.add(e); G.elephant = e;
  }
  // Maraya: the mirrored hall, reflecting the desert around it
  // The hall stands across the course on the long straight after the first bends: the rider sees it whole from far off, rides in at one end
  // and out at the other (80 m inside, about 3 s at race speed). It is set along the line from its entrance to its exit (the course bends
  // less than 0.4 m there). It is the only Maraya in the race.
  {
    const sC = MARAYA.s, L = MARAYA.L, W = 150, H = 46, gw = 22;
    const pa = {}, pb = {}; path.at(sC - L / 2, pa); path.at(sC + L / 2, pb);
    const x = (pa.x + pb.x) / 2, z = (pa.z + pb.z) / 2, h = Math.atan2(pb.x - pa.x, pb.z - pa.z); pt.rx = -Math.cos(h); pt.rz = Math.sin(h); pt.dx = Math.sin(h); pt.dz = Math.cos(h);
    let y = 1e9; for (let a = -1; a <= 1; a += .5) for (let b2 = -1; b2 <= 1; b2 += .5) y = Math.min(y, height(x + pt.rx * a * W / 2 + pt.dx * b2 * L / 2, z + pt.rz * a * W / 2 + pt.dz * b2 * L / 2)); y -= 2;
    let yt = -1e9; for (let s2 = sC - L / 2; s2 <= sC + L / 2; s2 += 4) yt = Math.max(yt, trackY(s2)); // the course's highest point inside: the opening clears it
    const open = yt - y + 10; // opening height above the hall's floor line: room for jumps
    const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    // the desert is captured from the middle of the hall (the hall hidden meanwhile), so every face mirrors what stands in front of it
    const cc = new THREE.CubeCamera(2, 6000, cube); cc.position.set(x, y + H / 2, z); scene.add(cc);
    // mirror panels like the real hall: large rectangular mirrors (3 m x 1.5 m) with hair-thin joints; each panel a shade apart, so the
    // reflection breaks very slightly from panel to panel. One texture tile covers 12 m x 12 m.
    const tiles = (() => { const c = document.createElement('canvas'); c.width = c.height = 1024; const g2 = c.getContext('2d'); const cw = 1024 / 4, ch = 1024 / 8;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) { const v = 236 + Math.random() * 19 | 0; g2.fillStyle = `rgb(${v - 2},${v},${Math.min(255, v + 3)})`; g2.fillRect(i * cw, j * ch, cw, ch); }
      g2.fillStyle = 'rgba(70,80,92,.85)'; for (let i = 0; i <= 4; i++) g2.fillRect(i * cw - 1.5, 0, 3, 1024); for (let j = 0; j <= 8; j++) g2.fillRect(0, j * ch - 1.5, 1024, 3);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
    const glass = (rx, ry, k) => { const t = tiles.clone(); t.needsUpdate = true; t.repeat.set(rx / 12, ry / 12); return haze(new THREE.MeshStandardMaterial(k ? { color: 0x5d6a7a, map: t, metalness: 1, roughness: .05, envMap: cube.texture, envMapIntensity: .55 } : { color: 0xe4ebf2, map: t, metalness: 1, roughness: .025, envMap: cube.texture, envMapIntensity: 1 })); };
    const mir = (w2, h2) => glass(w2, h2, 0), inner = (w2, h2) => glass(w2, h2, 1); // outside: bright mirror; inside the tunnel: darker glass that still mirrors
    const roof = haze(new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: .5, metalness: .4 }));
    const hall = new THREE.Group(); hall.position.set(x, y, z); hall.rotation.y = h; g.add(hall);
    const sw = (W - gw) / 2, HH = Math.max(H + 2, open + 12); // always well taller than its opening
    for (const sd of [-1, 1]) { // the two wings beside the opening; the wing's face toward the opening is inside
      const m = [mir(L, HH), mir(L, HH), roof, roof, mir(sw, HH), mir(sw, HH)]; m[sd > 0 ? 1 : 0] = inner(L, HH);
      const o = new THREE.Mesh(new THREE.BoxGeometry(sw, HH, L), m); o.position.set(sd * (gw / 2 + sw / 2), HH / 2, 0); o.castShadow = o.receiveShadow = true; hall.add(o); }
    { const th = HH - open, m = [inner(L, th), inner(L, th), roof, inner(gw, L), mir(gw, th), mir(gw, th)]; const o = new THREE.Mesh(new THREE.BoxGeometry(gw, th, L), m); o.position.set(0, open + th / 2, 0); o.castShadow = o.receiveShadow = true; hall.add(o); }
    { const o = new THREE.Mesh(new THREE.BoxGeometry(W + .6, .6, L + .6), roof); o.position.y = HH + .3; hall.add(o); }
    // light strips running the length of the hall: they stream past the rider inside
    const lm = new THREE.MeshBasicMaterial({ color: 0xffc070 }), lb = new THREE.MeshBasicMaterial({ color: 0x9fdcff });
    for (const sd of [-1, 1]) for (const [hy, mat] of [[open - .4, lm], [open * .55, lb], [2.2 + (yt - y), lm]]) { const o = new THREE.Mesh(new THREE.BoxGeometry(.18, .22, L - .4), mat); o.position.set(sd * (gw / 2 - .1), hy, 0); hall.add(o); }
    for (let k = -L / 2 + 4; k < L / 2; k += 8) { const o = new THREE.Mesh(new THREE.BoxGeometry(gw - .4, .12, .5), lm); o.position.set(0, open - .08, k); hall.add(o); }
    // a soft warm glow from each opening
    for (const e of [-1, 1]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(gw, open), new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: .08, depthWrite: false, side: THREE.DoubleSide })); o.position.set(0, open / 2, e * (L / 2 + .05)); hall.add(o); }
    G.maraya = { cc, b: hall, cube, done: 0 };
  }
  // (the hall used to stand beside the course at 1.5 km; the course now runs through it)
  // a solar farm far on the left: rows of panels catching the low sun
  {
    const geo = new THREE.BoxGeometry(5, .12, 2.6), mat = haze(new THREE.MeshStandardMaterial({ color: 0x0d2a52, metalness: .6, roughness: .22, emissive: 0x061a38, emissiveIntensity: .5 }));
    const frame = haze(new THREE.MeshStandardMaterial({ color: 0xcfd4da, metalness: .7, roughness: .4 }));
    const n = 520, im = new THREE.InstancedMesh(geo, mat, n), legs = new THREE.InstancedMesh(new THREE.BoxGeometry(.15, 1.6, .15), frame, n); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let i = 0; for (let r = 0; r < 13 && i < n; r++) for (let c = 0; c < 40 && i < n; c++, i++) {
      const [x, z, h] = place(820 + c * 9.5, -1, 175 + r * 7); const yy = height(x, z);
      e.set(-.45, h + Math.PI, 0); q.setFromEuler(e); m4.compose(new THREE.Vector3(x, yy + 1.6, z), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m4);
      m4.compose(new THREE.Vector3(x, yy + .8, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)); legs.setMatrixAt(i, m4); }
    im.castShadow = true; im.receiveShadow = true; g.add(im, legs);
  }
  return g;
}

async function start() {
  while (!window.__ready) await new Promise(r => setTimeout(r, 60));
  const P = G.player, scene = G.scene;
  prof = buildProf();
  // the free ride without its story: no rings or buoys of the story, no batteries on the course
  G.free(); G.mode = 'race'; G.hideRings = false; G.pick.update = () => { };
  G.pick.im.visible = G.pick.h.visible = false; G.pick.rings.forEach(r => r.r.visible = false);
  if (G.bat && G.bat.g) G.bat.g.visible = false;
  for (let i = BLOCKS.length - 1; i >= 0; i--) { const b = BLOCKS[i]; if (G.bat && Math.abs(b.z - G.bat.z) < 2 && Math.abs(b.x - G.bat.x) < 30) BLOCKS.splice(i, 1); }
  for (const s of ['#title', '#hud', '#touch', '#dlg', '#radio', '#fact', '#hint', '#sj', '#aim', '#pause', '#end']) { const e = document.querySelector(s); if (e) e.style.display = 'none'; }
  document.querySelectorAll('.bar').forEach(e => e.style.display = 'none');
  G.camO = 0; G.camD = 10.2; G.camH = 2.7; G.alt = G.altTo = 11;
  landmarks(scene);
  if (G.rails && G.rails.g) G.rails.g.visible = false;
  P.frozen = true; P.panel = { race: 1 }; P.deck = null; P.grind = null; P.ct = 0; P.lv = 0;
  const R = makeRace({
    THREE, G, P, scene, cam: G.cam, kind: 'sun', path, trackY: (s) => trackY(s),
    noArch: rs => 52 + rs < MARAYA.s + MARAYA.L / 2 + 40, // no golden arch before or inside the hall: the way to Maraya stays clear
    ground: (x, z) => height(x, z), normal: (x, z, o) => o.set(0, 1, 0), haze,
    slowmo: () => { G.slow = .3; setTimeout(() => G.slow = .65, 260); setTimeout(() => G.slow = 1, 520); },
    play: (k, a) => { try { play(k, a); } catch (e) { } },
    tint: (r, d) => { tintR = r; tintD = d; }, bufH: () => G.R.domElement.height, sunDir: () => U.uSun.value,
    reset: () => { const s0 = 52; const o = {}; path.at(s0, o); P.place(o.x, o.z, o.dx, o.dz, 0); P.frozen = true; P.panel = { race: 1 }; P.leash = 0; P.score = 0; G.snapCam(); return s0; }
  });
  // weather drawn into the sky, light and haze of this world
  G.rDraw = () => {
    if (fog0 === null) fog0 = U.uFog.value;
    const r = tintR, d = tintD; U.uFog.value = fog0 * (1 + 2.2 * r + 26 * d);
    if (r + d < .005) return;
    for (const k of ['uZen', 'uHor', 'uGlow']) { tmp.copy(U[k].value); const t = U[k].value; const lum = t.r * .3 + t.g * .6 + t.b * .1; t.lerp(grey.clone().multiplyScalar(lum * 1.6 + .1), r * .75).lerp(brown.clone().multiplyScalar(lum * 1.3 + .12), d * .8); }
    U.uSunC.value.multiplyScalar(1 - .62 * r - .5 * d); U.uSkyA.value.lerp(grey, r * .35).lerp(brown, d * .5);
    G.sunL.intensity *= 1 - .6 * r - .45 * d;
  };
  // mirror of Maraya: one capture of the desert once everything stands
  setTimeout(() => { const m = G.maraya; if (m) { m.b.visible = false; m.cc.update(G.R, scene); m.b.visible = true; } }, 600);
  window.RACE_AUDIO = audio;
  window.RACE_MUTE = m => setSound(!m);
  window.RACE_SOUND = m => { startAudio(); audio.mood = 'happy'; audio.int = .8; if (audio.mus) audio.mus.gain.value = m; if (audio.ctx && audio.ctx.resume) audio.ctx.resume(); };
  window.parent && window.parent.postMessage({ race: 'ready', kind: 'sun' }, '*');
}
start();
