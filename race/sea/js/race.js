// Race mode for the sea world: the course runs down the coast, one direction, with room to swing left and right.
import * as THREE from 'three';
import { U, hz } from './env.js';
import { height, normal, sea } from './sea.js';
import { tb } from './tube.js';
import { G } from './state.js';
import { play, audio, startAudio, setSound } from './audio.js';
import { pathX } from './map.js';
import { makeRace } from '../../kit/racekit.js';

const Z0 = 1000, dX = z => 70 * .0011 * Math.cos(z * .0011) + 36 * .0027 * Math.cos(z * .0027 + 1);
const path = {
  len: 9000,
  at(s, o) { const z = Z0 - s, k = dX(z), n = Math.hypot(k, 1); o.x = pathX(z); o.z = z; o.dx = -k / n; o.dz = -1 / n; o.rx = 1 / n; o.rz = -k / n; o.s = s; return o; },
  proj(x, z, o) { const k = dX(z), n = Math.hypot(k, 1); o.s = Z0 - z; o.dx = -k / n; o.dz = -1 / n; o.rx = 1 / n; o.rz = -k / n; o.l = (x - pathX(z)) / n; return o; }
};
let tk = 0, fog0 = null;
const key = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));

function landmarks(scene) {
  const g = new THREE.Group(); scene.add(g); const blades = [];
  const white = hz(new THREE.MeshStandardMaterial({ color: 0xeef1f3, roughness: .38, metalness: .08 }));
  const yellow = hz(new THREE.MeshStandardMaterial({ color: 0xf2b630, roughness: .5 }));
  const grey = hz(new THREE.MeshStandardMaterial({ color: 0x5b646c, roughness: .6, metalness: .3 }));
  const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, .2, .1) });
  const bladeGeo = (() => { const b = new THREE.BoxGeometry(1, 1, 1, 1, 12, 1); const p = b.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) + .5, w = THREE.MathUtils.lerp(3.4, .45, Math.pow(y, .8)) * (y < .06 ? .6 + y * 6 : 1), t = THREE.MathUtils.lerp(.7, .12, y); p.setXYZ(i, p.getX(i) * w + Math.sin(y * 3) * .6 * (p.getX(i) > 0 ? 1 : .3), y * 50, p.getZ(i) * t + p.getX(i) * w * .18 * (1 - y)); } b.computeVertexNormals(); return b; })();
  function turbine(x, z, sc = 1, yaw = 0) {
    const t = new THREE.Group(); t.position.set(x, 0, z); t.scale.setScalar(sc); t.rotation.y = yaw;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.9, 14, 24), yellow); base.position.y = 2; t.add(base);
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 6.5, .8, 24), grey); deck.position.y = 9; t.add(deck);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 3, 76, 24), white); tower.position.y = 47; t.add(tower);
    const nac = new THREE.Mesh(new THREE.BoxGeometry(4.2, 4.4, 12), white); nac.position.set(0, 86, -2); t.add(nac);
    const lt = new THREE.Mesh(new THREE.SphereGeometry(.45, 8, 6), red); lt.position.set(0, 88.6, -5); t.add(lt);
    const hub = new THREE.Group(); hub.position.set(0, 86, 4.6); t.add(hub);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(2.3, 20, 14), white); nose.scale.z = 1.5; hub.add(nose);
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(bladeGeo, white); b.rotation.z = i * Math.PI * 2 / 3; b.position.z = .4; hub.add(b); }
    t.traverse(o => { if (o.isMesh) o.castShadow = true; });
    hub.rotation.z = Math.random() * 6; blades.push({ hub, w: .9 + Math.random() * .35, lt, ph: Math.random() * 6 }); g.add(t); return t;
  }
  // a farm along both sides, and another far out at sea
  for (let i = 0, s = 300; s < 3300; s += 230, i++) { const z = Z0 - s, x = pathX(z), side = i % 2 ? 1 : -1; turbine(x + side * (95 + (i * 37 % 50)), z - (i * 13 % 40), 1, 0); }
  for (let i = 0, s = 450; s < 3600; s += 300, i++) { const z = Z0 - s, x = pathX(z); turbine(x - 420 - (i % 3) * 90, z, 1, 0); turbine(x + 380 + (i % 2) * 120, z - 120, 1, 0); }
  // green islands with a ring of sand, between the course and the far coast
  const sand = hz(new THREE.MeshStandardMaterial({ color: 0xe7cf9a, roughness: .95 })), leaf = hz(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 }));
  for (const [s, off, r] of [[700, 300, 60], [1500, -340, 80], [2300, 260, 55], [2900, -300, 70]]) {
    const z = Z0 - s, x = pathX(z) + off;
    const bs = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), sand); bs.scale.y = .09; bs.position.set(x, -1.5, z); g.add(bs);
    const geo = new THREE.SphereGeometry(r * .78, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2); const p = geo.attributes.position, c = []; const c0 = new THREE.Color(0x2f5a1c), c1 = new THREE.Color(0x5e8a2a);
    for (let i = 0; i < p.count; i++) { const X = p.getX(i), Y = p.getY(i), Zz = p.getZ(i); const n = Math.sin(X * .21 + Zz * .13) * .5 + Math.sin(X * .53 - Zz * .41) * .25 + Math.sin(X * 1.7 + Zz * 1.9) * .12; const k = 1 + n * .14; p.setXYZ(i, X * k, Y * (.32 + n * .08), Zz * k); const q = c0.clone().lerp(c1, .5 + n * .5); c.push(q.r, q.g, q.b); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, leaf); m.position.set(x, -.5, z); m.castShadow = m.receiveShadow = true; g.add(m);
  }
  return blades;
}

// ---------- the giant wave from the rival ----------
// A curling wall runs along the left of the course and never touches it: the lanes stay dry and in full view.
// Two smooth rollers come down the course one after the other; the board climbs each one and flies off its top.
const GW = { on: 0, t: 0, n: 0, k: 0, roll: 0 }, qa = {}, qb = {}, WALL = 18, HALF = 6.2;
function waveOff() { G.tube.off(); sea.hump.a = sea.hump.to = 0; Object.assign(GW, { on: 0, t: 0, n: 0, k: 0, roll: 0 }); }
function waveTick(d) {
  const P = G.player, H = sea.hump, s = Z0 - P.p.z;
  if (GW.k > 0 && !GW.on && !GW.roll) {
    path.at(s, qa); path.at(s + 300, qb);
    const h = Math.atan2(qb.x - qa.x, qb.z - qa.z), x = Math.sin(h), z = Math.cos(h);
    GW.on = 1; GW.t = GW.n = 0; GW.gap = 0;
    // the rider runs 58 m along the wall; its middle starts well out to the left and comes in to its line
    G.tube.rise(qa.x + z * 60 - x * 58, qa.z - x * 60 - z * 58, WALL, h);
    Object.assign(tb, { rate: 1.1, k: .62, kTo: 1.22, kr: .7, foam: .6 }); GW.x = 60; play('wave');
  }
  if (GW.on) {
    GW.t += d;
    if (tb.on == 1) {
      // keep pace with the rider, and keep the foot of the wall outside the left edge along its whole length
      tb.loc(P.p.x, P.p.z, qb); const dd = qb.d - 58; let need = -99;
      for (let a = -50; a <= 170; a += 20) { path.at(s + a, qa); const x = tb.loc(qa.x, qa.z, qb).x - GW.x, q = 58 + a; need = Math.max(need, tb.H * (q < 40 ? 1.1 : 1.1 - .003 * (q - 40)) + HALF + 3 - x); }
      GW.x += (Math.max(need, 24) - GW.x) * (1 - Math.exp(-d * (need > GW.x ? 6 : 1.1)));
      path.at(s, qa); const x = tb.loc(qa.x, qa.z, qb).x; tb.go(dd, x - GW.x);
      if (GW.k <= 0) G.tube.end(1.3);
    } else if (tb.on) tb.go(P.speed * .8 * d, -9 * d);
    else if (GW.k <= 0) GW.on = 0;
    if (!GW.roll && GW.k > 0 && GW.n < 2 && (GW.gap -= d) < -.5) {
      path.at(s + 118, qa); Object.assign(H, { x: qa.x, z: qa.z, dx: -qa.dx, dz: -qa.dz, w: 27, l: 64, c: 7, a: 0, to: 5.4 }); GW.roll = 1; GW.top = 0; GW.n++;
      { const R = window.RACE, v = Math.max(20, R.spd), m = R.rs + 118 * v / (v + 7); R.wash(m - 9, m + v * 1.7); }
    }
  }
  if (GW.roll) {
    const u = (P.p.x - H.x) * H.dx + (P.p.z - H.z) * H.dz;   // how far the crest still is
    if (!GW.top && u < 1) GW.top = 1;
    if (u < -62) { H.a = H.to = 0; GW.roll = 0; GW.gap = 0; }
  }
}

async function start() {
  while (!window.__ready) await new Promise(r => setTimeout(r, 60));
  const P = G.player, scene = G.scene;
  G.race = 1; G.ampBase = .5; G.start();
  for (const s of ['#title', '#hud', '#touch', '#pause']) { const e = document.querySelector(s); if (e) e.style.display = 'none'; }
  G.setLook && G.setLook('gold'); G.camO = 0; G.camD = 12.2; G.camH = 2.1;
  const blades = landmarks(scene);
  // mist hangs over the sea, not over the lanes: the course always stays clear to read
  const sand = G.fx.sand, add = sand.add.bind(sand);
  sand.add = (x, y, z, vx, vy, vz, life, size, grow, r, g, b, al, ...o) => add(x, y, z, vx, vy, vz, life, size, grow, r, g, b, size > .2 && Math.abs(x - pathX(z)) < 10 ? al * .28 : al, ...o);
  P.frozen = true;
  const R = makeRace({
    THREE, G, P, scene, cam: G.cam, kind: 'sea', path,
    trackY: (s, l = 0, x, z) => { if (x === undefined) { const o = path.at(s, {}); x = o.x + o.rx * l; z = o.z + o.rz * l; } return height(x, z); },
    ground: (x, z) => height(x, z), normal: (x, z, o) => normal(x, z, o), haze: hz,
    slowmo: () => { G.slow = .3; G.slowTo = 1; }, play: (k, a) => { try { play(k, a); } catch (e) { } },
    swell: k => { GW.k = k; }, crest: () => { if (GW.top != 1) return false; GW.top = 2; return true; }, tint: k => { tk = k; }, bufH: () => G.R.domElement.height, sunDir: () => U.uSun.value,
    reset: () => { waveOff(); const s0 = 500; const o = {}; path.at(s0, o); P.place(o.x, o.z, Math.atan2(o.dx, o.dz), 0); P.frozen = true; P.score = 0; G.snapCam(); return s0; }
  });
  // the storm darkens this sea: sky, sun and haze
  const base = {}; G.rDraw = () => { if (fog0 === null) fog0 = U.uFog.value; U.uFog.value = fog0 * (1 + 2.5 * tk); if (tk < .005) { for (const k of ['uZen', 'uHor', 'uGlow', 'uSunC']) base[k] = U[k].value.clone(); return; } for (const k of ['uZen', 'uHor', 'uGlow']) if (base[k]) U[k].value.copy(base[k]).multiplyScalar(1 - .7 * tk); if (base.uSunC) U.uSunC.value.copy(base.uSunC).multiplyScalar(1 - .6 * tk); if (G.keyL) G.keyL.intensity *= 1 - .55 * tk; };
  const tick = G.rTick; G.rTick = d => { tick(d); waveTick(d); for (const b of blades) { b.hub.rotation.z -= b.w * d; b.lt.visible = Math.sin(G.t * 2.4 + b.ph) > .2; } };
  window.RACE_AUDIO = audio;
  window.RACE_MUTE = m => setSound(!m);
  window.RACE_SOUND = m => { startAudio(); audio.mood = 'happy'; audio.int = .8; if (audio.mus) audio.mus.gain.value = m; if (audio.ctx && audio.ctx.resume) audio.ctx.resume(); };
  window.parent && window.parent.postMessage({ race: 'ready', kind: 'sea' }, '*');
}
start();
