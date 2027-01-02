// Oficina 3D de Hashrate. Expone window.HQ; la página funciona aunque esto no cargue.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { EffectComposer } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/geometries/RoundedBoxGeometry.js';

const AG = window.AGENTES, host = document.getElementById('scene');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(innerWidth, innerHeight) < 600;
const FONT = 'Poppins, system-ui, sans-serif';
await Promise.race([Promise.all(['400', '600', '700'].map(w => document.fonts.load(w + ' 40px Poppins'))), new Promise(r => setTimeout(r, 2500))]);

const R = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
R.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.12;
host.append(R.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#04110d'); scene.fog = new THREE.Fog('#04110d', 20, 42);
scene.environment = new THREE.PMREMGenerator(R).fromScene(new RoomEnvironment(), .04).texture;
const cam = new THREE.PerspectiveCamera(36, 1, .1, 80);

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .6, envMapIntensity: .38, ...o });
const glow = (c, i = 2) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), toneMapped: true });
const mesh = (g, m, p, parent = scene, sh = true) => { const x = new THREE.Mesh(g, m); if (p) x.position.set(...p); x.castShadow = sh; x.receiveShadow = true; parent.add(x); return x };
const box = (w, h, d, r = .03) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 8, 18);
const canvasTex = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return { c, g: c.getContext('2d'), t } };
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r) };
const clip = (g, s, w) => { s = String(s ?? ''); if (g.measureText(s).width <= w) return s; while (s && g.measureText(s + '…').width > w) s = s.slice(0, -1); return s.trimEnd() + '…' };

// ---------- luces
scene.add(new THREE.HemisphereLight('#e4f3ea', '#1a2b22', 1.0));
const key = new THREE.DirectionalLight('#fff0d8', 1.9); key.position.set(4, 9, 9); key.castShadow = true;
key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048); Object.assign(key.shadow.camera, { left: -12, right: 12, top: 9, bottom: -9, near: 1, far: 30 }); key.shadow.bias = -.0004; key.shadow.normalBias = .03; key.shadow.radius = 5; scene.add(key);
const wallLight = new THREE.PointLight('#6BDC76', 9, 13, 1.8); wallLight.position.set(0, 3, -4.2); scene.add(wallLight);
for (const [x, c] of [[-8.5, '#7fe0c0'], [8.5, '#ffc48a']]) { const l = new THREE.PointLight(c, 9, 10, 1.8); l.position.set(x, 3, -4); scene.add(l) }

{ const f = new THREE.DirectionalLight('#ffe9d2', 1.15); f.position.set(-6, 5, 14); scene.add(f) }
const soloAncho = [];
// ---------- sala
{
  const { c, g, t } = canvasTex(1024, 1024); g.fillStyle = '#0c201a'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const v = Math.random() * 7; g.fillStyle = `rgb(${11 + v},${29 + v},${24 + v})`; g.fillRect(i * 128 + 1.5, j * 128 + 1.5, 125, 125) }
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2);
  const f = mesh(new THREE.PlaneGeometry(36, 24), M('#ffffff', { map: t, roughness: .62, metalness: 0, envMapIntensity: .3 }), [0, 0, 3], scene, false); f.rotation.x = -Math.PI / 2;
  const wall = M('#0d2720', { roughness: .85 });
  mesh(box(36, .9, .3), wall, [0, 5.55, -6.1]); mesh(box(36, .95, .3), wall, [0, .47, -6.1]);
  for (const x of [-11.6, -4.95, 4.95, 11.6]) mesh(box(.45, 6, .4), M('#12352b', { roughness: .7 }), [x, 3, -6.05]);
  mesh(box(9.6, 4.4, .2), wall, [0, 3, -6.2]);
  for (const s of [-1, 1]) { mesh(box(.3, 6, 20), wall, [s * 12.4, 3, 3]); mesh(new THREE.BoxGeometry(.04, .05, 18), glow('#5CC866', 1.6), [s * 12.2, .12, 3], scene, false) }
  mesh(new THREE.BoxGeometry(23.6, .05, .05), glow('#5CC866', 2), [0, .99, -5.9], scene, false);
  mesh(new THREE.BoxGeometry(23.6, .04, .05), glow('#5CC866', 1.3), [0, 5.06, -5.9], scene, false);
  soloAncho.push(mesh(new THREE.BoxGeometry(36, .2, 24), M('#0a1f19', { roughness: .95 }), [0, 6.1, 5.9], scene, false));
  for (const x of [-7.4, 0, 7.4]) soloAncho.push(mesh(new THREE.BoxGeometry(4.6, .04, .12), glow('#fff1d8', 1.25), [x, 5.9, -2.6], scene, false));
  // isla central
  const rug = soloAncho[soloAncho.push(mesh(new THREE.CircleGeometry(1.75, 64), M('#143c30', { roughness: .95 }), [0, .012, .2], scene, false)) - 1]; rug.rotation.x = -Math.PI / 2;
  const ring = soloAncho[soloAncho.push(mesh(new THREE.RingGeometry(1.75, 1.79, 96), glow('#5CC866', 1.5), [0, .016, .2], scene, false)) - 1]; ring.rotation.x = -Math.PI / 2;
}
// plantas
const plant = (x, z, s = 1) => {
  const p = new THREE.Group(); p.position.set(x, 0, z); p.scale.setScalar(s); scene.add(p);
  mesh(new THREE.CylinderGeometry(.26, .19, .46, 28), M('#d9d2c3', { roughness: .8 }), [0, .23, 0], p);
  const lm = [M('#2f8a4a', { side: 2, roughness: .5 }), M('#1f6a3a', { side: 2, roughness: .55 })], sh = new THREE.Shape(); sh.moveTo(0, 0); sh.bezierCurveTo(.15, .14, .15, .42, 0, .68); sh.bezierCurveTo(-.15, .42, -.15, .14, 0, 0);
  const lg = new THREE.ShapeGeometry(sh, 10), a = lg.attributes.position; for (let i = 0; i < a.count; i++) a.setZ(i, -.5 * a.getY(i) ** 2 + .8 * a.getX(i) ** 2); lg.computeVertexNormals();
  for (let i = 0; i < 17; i++) { const h = new THREE.Group(); h.position.y = .44; h.rotation.y = i * 2.4; const l = mesh(lg, lm[i % 2], [0, .02 * i, .03], h); l.rotation.x = .95 - i * .045; l.scale.setScalar(.85 + (i % 4) * .13); p.add(h) }
};
[[-11.3, -4.8, 1.25], [11.3, -4.8, 1.25], [-4.6, -5.1, .9], [4.6, -5.1, .9], [-11.2, 4.6, 1.3], [11.2, 4.6, 1.3]].forEach(p => plant(...p));

// ---------- sala de máquinas detrás del vidrio (izquierda)
const leds = []; {
  const g = new THREE.Group(); g.position.set(-8.28, 1, -8.1); scene.add(g);
  mesh(new THREE.PlaneGeometry(7, 4.4), M('#071a15'), [0, 2, -1], g, false);
  const nx = 9, ny = 7, body = new THREE.InstancedMesh(box(.52, .4, .9, .02), M('#66736f', { metalness: .5, roughness: .5, envMapIntensity: .6 }), nx * ny), fan = new THREE.InstancedMesh(new THREE.RingGeometry(.045, .155, 28), M('#0a1210', { roughness: .5, side: 2 }), nx * ny), led = new THREE.InstancedMesh(new THREE.CircleGeometry(.018, 10), new THREE.MeshBasicMaterial(), nx * ny), m4 = new THREE.Matrix4();
  let n = 0; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const X = -2.72 + x * .68, Y = .34 + y * .56; body.setMatrixAt(n, m4.makeTranslation(X, Y, .3)); fan.setMatrixAt(n, m4.makeTranslation(X - .06, Y, .758)); led.setMatrixAt(n, m4.makeTranslation(X + .19, Y + .1, .76)); led.setColorAt(n, new THREE.Color('#6BDC76')); n++ }
  g.add(body, fan, led); leds.push(led);
  for (let y = 0; y <= ny; y++) mesh(new THREE.BoxGeometry(6.4, .035, 1), M('#1d2f2a', { metalness: .6, roughness: .4 }), [0, .1 + y * .56, .3], g);
  const l = new THREE.PointLight('#a8f5d2', 7, 8, 1.6); l.position.set(0, 2.2, 2.3); g.add(l);
}
// ---------- ventana con la represa (derecha)
{
  const { g, t } = canvasTex(1400, 900); let k = g.createLinearGradient(0, 0, 0, 620); [['0', '#071a33'], ['.45', '#1f3f5e'], ['.75', '#c9735a'], ['1', '#ffc27a']].forEach(s => k.addColorStop(...s)); g.fillStyle = k; g.fillRect(0, 0, 1400, 900);
  for (let i = 0; i < 110; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * .8})`; g.fillRect(Math.random() * 1400, Math.random() * 260, 2, 2) }
  const hills = (y, a, c, s) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, 900); for (let x = 0; x <= 1400; x += 10) g.lineTo(x, y + Math.sin(x / 170 + s) * a + Math.sin(x / 61 + s * 3) * a * .3); g.lineTo(1400, 900); g.fill() };
  hills(545, 26, '#7a4a55', 1); hills(585, 20, '#33374a', 4);
  g.fillStyle = '#bfae9f'; g.beginPath(); g.moveTo(150, 560); g.lineTo(1250, 560); g.lineTo(1250, 735); g.lineTo(150, 735); g.fill(); g.fillStyle = '#e0cdb8'; g.fillRect(150, 548, 1100, 16);
  for (let i = 0; i < 12; i++) { const x = 176 + i * 90; g.fillStyle = '#7f746d'; g.fillRect(x, 575, 62, 160); const w = g.createLinearGradient(0, 610, 0, 760); w.addColorStop(0, '#cfe9ea'); w.addColorStop(1, '#ffffff'); g.fillStyle = w; g.beginPath(); g.moveTo(x + 6, 612); g.lineTo(x + 56, 612); g.lineTo(x + 66, 765); g.lineTo(x - 4, 765); g.fill() }
  k = g.createLinearGradient(0, 740, 0, 900); k.addColorStop(0, '#d9b39a'); k.addColorStop(.3, '#4b7480'); k.addColorStop(1, '#12323b'); g.fillStyle = k; g.fillRect(0, 742, 1400, 160); g.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 90; i++) g.fillRect(Math.random() * 1400, 750 + Math.random() ** 2 * 140, 20 + Math.random() * 70, 2);
  g.strokeStyle = '#1b2130'; g.lineWidth = 4; for (const x of [70, 1325]) { g.beginPath(); g.moveTo(x - 26, 600); g.lineTo(x, 330); g.lineTo(x + 26, 600); g.moveTo(x - 46, 380); g.lineTo(x + 46, 380); g.moveTo(x - 36, 430); g.lineTo(x + 36, 430); g.stroke() }
  g.lineWidth = 1.5; for (const d of [0, 50]) { g.beginPath(); g.moveTo(70, 380 + d); g.quadraticCurveTo(700, 500 + d, 1325, 380 + d); g.stroke() }
  mesh(new THREE.PlaneGeometry(8.4, 5.4), new THREE.MeshBasicMaterial({ map: t, color: '#b9b9b9' }), [8.4, 3.1, -7.6], scene, false);
}
for (const x of [-8.28, 8.28]) {
  mesh(new THREE.PlaneGeometry(6.4, 4.1), new THREE.MeshBasicMaterial({ color: '#bfeee0', transparent: true, opacity: .035 }), [x, 3.02, -5.98], scene, false);
  for (const d of [-1.07, 1.07]) mesh(box(.07, 4.1, .1, .02), M('#0a1c17', { metalness: .5, roughness: .4 }), [x + d, 3.02, -5.95]);
}

// ---------- pantalla central
const W = canvasTex(2048, 900), wallData = { hoy: 0, total: 0, market: null, last: [], splash: null }, logo = new Image(); logo.src = 'logo.png'; logo.onload = () => { wallDirty = true };
let wallDirty = true;
mesh(box(9.1, 4.06, .16, .06), M('#050d0b', { metalness: .6, roughness: .35 }), [0, 3.05, -5.98]);
mesh(new THREE.PlaneGeometry(8.9, 3.91), new THREE.MeshBasicMaterial({ map: W.t, color: '#e4e4e4' }), [0, 3.05, -5.885], scene, false);
const ST = { idle: 'Disponible', queue: 'En espera', work: 'Trabajando', search: 'Buscando en la web', review: 'Revisando', done: 'Listo' };
function drawWall(now) {
  const g = W.g, d = wallData; const bg = g.createLinearGradient(0, 0, 2048, 900); bg.addColorStop(0, '#06211a'); bg.addColorStop(1, '#020c09'); g.fillStyle = bg; g.fillRect(0, 0, 2048, 900); g.textBaseline = 'alphabetic';
  if (d.splash && now < d.splash.until) {
    const a = AG.find(x => x.id === d.splash.id); g.fillStyle = a.color; g.fillRect(0, 0, 26, 900); g.fillStyle = a.color; g.font = '600 58px ' + FONT; g.fillText(`${a.nombre} · ${a.area}`, 130, 270); g.fillStyle = '#fff'; g.font = '700 150px ' + FONT; g.fillText('Entrega lista', 122, 450);
    g.font = '400 56px ' + FONT; g.fillStyle = '#cfe7dc'; g.fillText(clip(g, d.splash.title, 1700), 130, 570); g.lineWidth = 26; g.strokeStyle = '#6BDC76'; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.arc(1790, 370, 120, 0, 7); g.stroke(); g.beginPath(); g.moveTo(1735, 372); g.lineTo(1775, 415); g.lineTo(1850, 325); g.stroke();
    g.fillStyle = '#123a2d'; rr(g, 130, 700, 1788, 18, 9); g.fill(); g.fillStyle = a.color; rr(g, 130, 700, Math.max(18, 1788 * (d.splash.until - now) / 4500), 18, 9); g.fill();
  } else {
    if (logo.naturalWidth) { const h = 74; g.drawImage(logo, 80, 66, h * logo.naturalWidth / logo.naturalHeight, h) }
    g.fillStyle = '#8fb8a7'; g.font = '400 38px ' + FONT; g.textAlign = 'right'; g.fillText(new Date().toLocaleString('es', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }), 1968, 116); g.textAlign = 'left';
    g.fillStyle = '#fff'; g.font = '700 270px ' + FONT; g.fillText(String(d.hoy), 68, 480); g.fillStyle = '#6BDC76'; g.font = '600 46px ' + FONT; g.fillText(d.hoy === 1 ? 'entrega hoy' : 'entregas hoy', 82, 556);
    const m = d.market; g.fillStyle = '#8fb8a7'; g.font = '400 36px ' + FONT; g.fillText('Bitcoin', 82, 676); g.fillStyle = '#fff'; g.font = '600 72px ' + FONT; g.fillText(m ? 'USD ' + Math.round(m.btc).toLocaleString('es') : 'Sin datos', 82, 758); g.fillStyle = '#8fb8a7'; g.font = '400 32px ' + FONT; if (m) g.fillText('Dato del ' + new Date(m.at).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), 82, 812);
    const x0 = 730; AG.forEach((a, i) => { const s = S[a.id], y = 214 + i * 78, on = s.state !== 'idle'; g.fillStyle = a.color; g.beginPath(); g.arc(x0 + 14, y - 13, 13, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '600 40px ' + FONT; g.fillText(a.nombre, x0 + 48, y); g.fillStyle = '#8fb8a7'; g.font = '400 34px ' + FONT; g.fillText(a.area, x0 + 215, y); g.fillStyle = on ? a.color : '#5d8574'; g.font = (on ? '600' : '400') + ' 34px ' + FONT; g.textAlign = 'right'; g.fillText(ST[s.state], 1968, y); g.textAlign = 'left'; g.fillStyle = '#103528'; rr(g, x0 + 48, y + 17, 1190, 8, 4); g.fill(); if (on) { g.fillStyle = a.color; const p = s.state === 'done' ? 1 : .28, o = s.state === 'done' ? 0 : ((now / 1600 + i * .13) % 1) * (1 - p); rr(g, x0 + 48 + 1190 * o, y + 17, 1190 * p, 8, 4); g.fill() } });
  } W.t.needsUpdate = true;
}

// ---------- puestos y personajes
const S = {}, clickable = [];
const skin = ['#f0c3a0', '#d99a72', '#f3cdb0', '#c98a63', '#eab894', '#d7a27c', '#f1c7a8', '#b97a55'];
const POS = [[-2.55, -3.1], [-7.2, -2.5], [2.55, -3.1], [7.2, -2.5], [-6.6, 1.9], [6.6, 1.9], [-2.75, 2.7], [2.75, 2.7]];
const deskTop = M('#c9a77c', { roughness: .45 }), dark = M('#14211e', { roughness: .45, metalness: .3 }), white = M('#e9e7e0', { roughness: .5 });
const pool = (() => { const { g, t } = canvasTex(256, 256), k = g.createRadialGradient(128, 128, 0, 128, 128, 128); k.addColorStop(0, 'rgba(255,255,255,.75)'); k.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = k; g.fillRect(0, 0, 256, 256); return t })();

function person(a, i, parent) {
  const sk = M(skin[i], { roughness: .55 }), hair = M(a.pelo, { roughness: .5 }), top = M(a.ropa, { roughness: .85 }), pants = M('#22303a', { roughness: .9 }), shoe = M('#f1efe9', { roughness: .5 });
  const P = new THREE.Group(); P.position.set(0, 0, -.12); parent.add(P);
  const hips = mesh(cap(.17, .14), pants, [0, .58, 0], P); hips.rotation.z = Math.PI / 2;
  for (const s of [-1, 1]) { const th = mesh(cap(.09, .34), pants, [s * .115, .56, .24], P); th.rotation.x = Math.PI / 2; mesh(cap(.072, .34), pants, [s * .125, .31, .46], P); const sh = mesh(cap(.07, .13), shoe, [s * .125, .075, .54], P); sh.rotation.x = Math.PI / 2 }
  const torso = new THREE.Group(); torso.position.y = .6; P.add(torso);
  const prof = [[0, 0], [.2, .01], [.225, .1], [.215, .24], [.235, .4], [.2, .5], [.11, .56], [0, .575]].map(p => new THREE.Vector2(...p)), lathe = mesh(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(28), 36), top, [0, 0, 0], torso); lathe.scale.z = .74;
  mesh(new THREE.TorusGeometry(.085, .028, 12, 28), top, [0, .55, .0], torso).rotation.x = Math.PI / 2;
  mesh(new THREE.CylinderGeometry(.062, .07, .13, 20), sk, [0, .6, 0], torso);
  const head = new THREE.Group(); head.position.y = .64; torso.add(head);
  const sk0 = mesh(new THREE.SphereGeometry(.19, 40, 32), sk, [0, .17, 0], head); sk0.scale.set(.95, 1.1, .98);
  for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(.036, 16, 12), sk, [s * .182, .155, -.005], head); e.scale.set(.5, 1, .8) }
  const nose = mesh(new THREE.SphereGeometry(.019, 14, 12), sk, [0, .138, .186], head); nose.scale.set(.9, 1.1, 1);
  const eyes = []; for (const s of [-1, 1]) { const w = mesh(new THREE.SphereGeometry(.0225, 20, 16), M('#17110f', { roughness: .15, envMapIntensity: .9 }), [s * .066, .172, .168], head, false); w.scale.set(.86, 1.25, .55); mesh(new THREE.SphereGeometry(.0062, 10, 8), glow('#ffffff', 1), [s * .066 + .007, .182, .1808], head, false); const ck = mesh(new THREE.SphereGeometry(.03, 16, 12), M('#e58a74', { transparent: true, opacity: .35, roughness: .9 }), [s * .108, .112, .148], head, false); ck.scale.set(1, .62, .3); ck.rotation.y = s * .6; eyes.push(w); const b = mesh(cap(.0075, .04), hair, [s * .068, .232, .172], head, false); b.rotation.set(.15, 0, Math.PI / 2 - s * .12) }
  const mouth = mesh(new THREE.TorusGeometry(.034, .0058, 8, 20, Math.PI * .8), M(a.barba ? '#d98f80' : '#8a3f39'), [0, .098, a.barba ? .186 : .176], head, false); mouth.rotation.set(-.2, 0, Math.PI + Math.PI * .1);
  // peinados
  const hcap = mesh(new THREE.SphereGeometry(.2, 44, 32, 0, Math.PI * 2, 0, Math.PI * .5), hair, [0, .183, -.008], head); hcap.scale.set(.985, 1.13, 1.0); hcap.rotation.x = -.52; if (a.estilo !== 'rulos') { const fl = mesh(new THREE.SphereGeometry(.12, 28, 20), hair, [a.estilo === 'corto' ? .02 : .055, .335, .075], head); fl.scale.set(1.2, .55, .85); fl.rotation.set(.45, 0, a.estilo === 'corto' ? .1 : -.38) }
  if (a.estilo === 'largo') { const b = mesh(cap(.15, .2), hair, [0, .06, -.085], head); b.scale.set(1.22, 1, .62); for (const s of [-1, 1]) { const l = mesh(cap(.045, .2), hair, [s * .165, .08, .0], head); l.scale.z = 1.3 } }
  if (a.estilo === 'rodete') { mesh(new THREE.SphereGeometry(.088, 24, 18), hair, [0, .41, -.07], head); const b = mesh(new THREE.SphereGeometry(.185, 28, 20), hair, [0, .17, -.045], head); b.scale.set(1.02, 1, .92) }
  if (a.estilo === 'carre') { for (const s of [-1, 1]) { const l = mesh(cap(.055, .13), hair, [s * .16, .12, -.01], head); l.scale.z = 1.6 } const b = mesh(new THREE.SphereGeometry(.19, 28, 20), hair, [0, .13, -.06], head); b.scale.set(1.04, 1.05, .85) }
  if (a.estilo === 'corto') { const b = mesh(new THREE.SphereGeometry(.187, 28, 20), hair, [0, .2, -.035], head); b.scale.set(1.0, .95, .95); for (const q of [-1, 1]) mesh(cap(.014, .05), hair, [q * .178, .165, .045], head) }
  if (a.estilo === 'rulos') for (let k = 0; k < 46; k++) { const t = k * 2.399, y = 1 - k / 46 * 1.15, r = Math.sqrt(Math.max(0, 1 - y * y)); const z = Math.sin(t) * r; if (z > .55 && y < .55) continue; mesh(new THREE.SphereGeometry(.052, 12, 10), hair, [Math.cos(t) * r * .185, .19 + y * .2, z * .19 - .02], head) }
  if (a.barba) { const b = mesh(new THREE.SphereGeometry(.168, 30, 20, 0, Math.PI, Math.PI * .63, Math.PI * .34), hair, [0, .172, .02], head); b.scale.set(1.04, 1.12, 1.03) }
  if (a.lentes) { for (const s of [-1, 1]) mesh(new THREE.TorusGeometry(.044, .0055, 8, 28), dark, [s * .066, .178, .187], head, false); mesh(cap(.005, .03), dark, [0, .182, .191], head, false).rotation.z = Math.PI / 2 }
  if (a.auris) { const b = mesh(new THREE.TorusGeometry(.205, .013, 10, 36, Math.PI), dark, [0, .19, -.01], head); b.scale.y = 1.16; for (const s of [-1, 1]) { mesh(new THREE.CylinderGeometry(.052, .052, .04, 24), dark, [s * .2, .16, 0], head).rotation.z = Math.PI / 2; mesh(new THREE.CylinderGeometry(.03, .03, .044, 20), glow(a.color, 1.3), [s * .2, .16, 0], head, false).rotation.z = Math.PI / 2 } }
  const arms = [-1, 1].map(s => { const sh = new THREE.Group(); sh.position.set(s * .225, .45, 0); torso.add(sh); mesh(cap(.063, .2), top, [0, -.13, 0], sh); const el = new THREE.Group(); el.position.y = -.27; sh.add(el); mesh(cap(.053, .17), top, [0, -.11, 0], el); mesh(new THREE.SphereGeometry(.052, 18, 14), sk, [0, -.25, 0], el).scale.set(.85, 1.15, .7); return { sh, el, s } });
  return { P, torso, head, arms, eyes };
}

AG.forEach((a, i) => {
  const [x, z] = POS[i], g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = -Math.sign(x) * (Math.abs(x) > 4 ? .95 : .8); scene.add(g);
  mesh(box(1.9, .055, .86, .025), deskTop, [0, .8, .72], g); for (const s of [-1, 1]) mesh(box(.05, .78, .74, .02), dark, [s * .86, .39, .72], g); mesh(box(1.68, .42, .03, .01), dark, [0, .56, 1.08], g);
  mesh(new THREE.BoxGeometry(1.86, .018, .012), glow(a.color, 2.2), [0, .772, 1.153], g, false);
  const scr = canvasTex(512, 220), smat = new THREE.MeshBasicMaterial({ map: scr.t }), mon = new THREE.Group(); const ms = Math.sign(i % 2 ? 1 : -1) === Math.sign(x) || !small ? Math.sign(x) : (i % 2 ? 1 : -1); mon.position.set(ms * -.34, .83, .95); mon.rotation.y = ms * -.3; mon.scale.setScalar(.86); g.add(mon);
  mesh(box(1.06, .46, .035, .015), dark, [0, .3, 0], mon); const sp = mesh(new THREE.PlaneGeometry(1.02, .42), smat, [0, .3, -.019], mon, false); sp.rotation.y = Math.PI; mesh(box(.05, .2, .04, .01), dark, [0, .08, .03], mon); mesh(box(.28, .014, .18, .006), dark, [0, .007, .02], mon); mesh(new THREE.CircleGeometry(.035, 24), glow(a.color, 1.8), [0, .3, .0185], mon, false);
  mesh(box(.44, .018, .14, .008), white, [0, .837, .5], g); mesh(box(.06, .022, .1, .01), white, [.32, .84, .5], g);
  const mug = mesh(new THREE.CylinderGeometry(.036, .032, .09, 24), M(a.color, { roughness: .35 }), [-.7, .874, .58], g); const hd = mesh(new THREE.TorusGeometry(.024, .006, 8, 18), mug.material, [-.74, .874, .58], g); 
  mesh(box(.2, .03, .27, .006), M(a.ropa), [.68, .843, .62], g); mesh(box(.19, .024, .25, .006), white, [.675, .87, .625], g).rotation.y = .16;
  // silla
  const ch = M('#1b2b27', { roughness: .8 }); mesh(box(.52, .09, .5, .04), ch, [0, .43, -.12], g); const bk = mesh(box(.5, .66, .075, .035), ch, [0, .86, -.42], g); bk.rotation.x = -.1; mesh(new THREE.CylinderGeometry(.03, .03, .32, 16), dark, [0, .25, -.12], g); for (let k = 0; k < 5; k++) { const l = mesh(box(.3, .03, .05, .012), dark, [Math.cos(k * 1.2566) * .15, .075, -.12 + Math.sin(k * 1.2566) * .15], g); l.rotation.y = -k * 1.2566; mesh(new THREE.SphereGeometry(.032, 14, 10), dark, [Math.cos(k * 1.2566) * .29, .034, -.12 + Math.sin(k * 1.2566) * .29], g) }
  const pl = mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ map: pool, color: a.color, transparent: true, opacity: .13, blending: THREE.AdditiveBlending, depthWrite: false }), [0, .02, .3], g, false); pl.rotation.x = -Math.PI / 2;
  const body = person(a, i, g);
  const hit = mesh(new THREE.BoxGeometry(2, 1.9, 2.1), new THREE.MeshBasicMaterial({ visible: false }), [0, .9, .3], g, false); hit.userData.id = a.id; clickable.push(hit);
  // cartel
  const H = canvasTex(640, 300), hm = new THREE.MeshBasicMaterial({ map: H.t, transparent: true, depthWrite: false }), holo = mesh(new THREE.PlaneGeometry(2.05, .961), hm, null, scene, false); holo.position.set(x, 2.32, z); holo.userData.id = a.id; holo.castShadow = holo.receiveShadow = false; clickable.push(holo);
  S[a.id] = { a, i, g, body, scr, H, holo, pl, state: 'idle', text: '', since: 0, dirty: true, cheer: 0, seed: i * 1.7 };
});
function drawHolo(s, now) {
  const g = s.H.g, a = s.a, on = s.state !== 'idle'; g.clearRect(0, 0, 640, 300); g.fillStyle = on ? 'rgba(4,20,15,.985)' : 'rgba(4,20,15,.9)'; const y0 = on ? 6 : 176, h = on ? 288 : 118; rr(g, 6, y0, 628, h, 26); g.fill(); g.lineWidth = on ? 5 : 2.5; g.strokeStyle = on ? a.color : a.color + '77'; g.stroke();
  g.textBaseline = 'alphabetic'; g.fillStyle = a.color; g.beginPath(); g.arc(50, y0 + 60, 15, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '600 46px ' + FONT; g.fillText(a.nombre, 82, y0 + 76); const w = g.measureText(a.nombre).width; g.fillStyle = '#9fc4b4'; g.font = '400 34px ' + FONT; g.fillText(clip(g, a.area, 520 - w), 100 + w, y0 + 75);
  if (on) {
    g.fillStyle = a.color; g.font = '600 34px ' + FONT; g.fillText(ST[s.state] + (s.state === 'done' ? '' : '.'.repeat(1 + Math.floor(now / 450) % 3)), 40, 144);
    g.fillStyle = '#e8f5ee'; g.font = '400 29px ' + FONT; const words = s.text.replace(/[#*|_>`]/g, '').replace(/\s+/g, ' ').trim().split(' '), L = []; let l = ''; for (const q of words) { if (g.measureText(l + ' ' + q).width > 555) { L.push(l); l = q } else l = l ? l + ' ' + q : q } if (l) L.push(l); (s.state === 'work' ? L.slice(-2) : L.slice(0, 2)).forEach((t, k) => g.fillText(clip(g, t, 560), 40, 194 + k * 40));
    g.fillStyle = '#123a2d'; rr(g, 40, 262, 560, 10, 5); g.fill(); g.fillStyle = a.color; if (s.state === 'done') { rr(g, 40, 262, 560, 10, 5) } else { const p = (now / 1300 + s.i * .2) % 1; rr(g, 40 + p * 400, 262, 160, 10, 5) } g.fill();
  } s.H.t.needsUpdate = true;
}
function drawScreen(s, now) {
  const g = s.scr.g, a = s.a; g.fillStyle = '#04120e'; g.fillRect(0, 0, 512, 220); g.fillStyle = a.color; g.fillRect(0, 0, 512, 10); const on = s.state !== 'idle', o = on ? now / 90 : 0;
  for (let r = 0; r < 9; r++) { const k = Math.floor(o / 20) + r; g.fillStyle = r % 3 ? '#2d5c4b' : a.color; g.globalAlpha = on ? .9 : .4; g.fillRect(24 + (k * 7 % 3) * 18, 28 + r * 20 - (o % 20), 60 + (k * 97 % 190), 8) }
  g.globalAlpha = 1; for (let r = 0; r < 12; r++) { const v = 20 + (Math.sin(r * 1.3 + (on ? now / 500 : 0) + s.seed) + 1) * 55; g.fillStyle = a.color; g.fillRect(330 + r * 13, 196 - v, 8, v) } s.scr.t.needsUpdate = true;
}

// ---------- paquetes que viajan entre puestos
const packs = [];
function packet(from, to) {
  if (calm) return; const A = S[from], B = to === 'wall' ? null : S[to]; if (!A) return;
  const p0 = new THREE.Vector3(A.g.position.x, 1.5, A.g.position.z), p1 = B ? new THREE.Vector3(B.g.position.x, 1.5, B.g.position.z) : new THREE.Vector3(0, 3, -5.7), mid = p0.clone().lerp(p1, .5); mid.y += 2;
  const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1), o = new THREE.Group(); scene.add(o); mesh(box(.3, .2, .02, .01), glow('#ffffff', 1.1), null, o, false); mesh(box(.33, .23, .012, .01), glow(A.a.color, 1.8), null, o, false);
  const dots = []; for (let k = 0; k < 14; k++) dots.push(mesh(new THREE.SphereGeometry(.03 * (1 - k / 16), 8, 8), glow(A.a.color, 1.6), null, scene, false)); packs.push({ curve, o, dots, t: 0 });
}

// ---------- cámara
let focus = null, px = 0, py = 0, tx = 0, ty = 0, pad = 0, padNow = 0; const cp = new THREE.Vector3(0, 7, 19), ct = new THREE.Vector3(0, 1.8, -1);
const goalP = new THREE.Vector3(), goalT = new THREE.Vector3();
function goal(t) {
  if (focus) { const s = S[focus], sx = Math.sign(s.g.position.x); const l = new THREE.Vector3(sx * 1.5, 2.25, 4.6); s.g.localToWorld(l); goalP.copy(l); goalT.set(s.g.position.x, s.state === 'idle' ? 1.2 : 1.55, s.g.position.z); if (alto) goalP.lerp(goalT, .12); return }
  if (alto) { const D = Math.max(11.5, 3.9 / (Math.tan(cam.fov * Math.PI / 360) * cam.aspect)); goalP.set(Math.sin(t * .1) * .4, 1 + D * .56, 1.4 + D * .83); goalT.set(0, .55, 1.0); return }
  const half = 8.7, dist = Math.min(30, half / (Math.tan(cam.fov * Math.PI / 360) * cam.aspect)) + .6, d = Math.max(12.4, dist);
  goalP.set(Math.sin(t * .1) * .7 + px * 1.6, 2.9 + d * .15 - py * .5, d); goalT.set(px * .4, cam.aspect < .9 ? 2 : 1.45, -1.2);
}
let alto = null;
function acomodar(v) { if (v === alto) return; alto = v; soloAncho.forEach(o => o.visible = !v); AG.forEach((a, i) => { const s = S[a.id], [x, z] = v ? [i % 2 ? 1.75 : -1.75, -3 + (i >> 1) * 2.55] : POS[i]; s.g.position.set(x, 0, z); s.g.rotation.y = -Math.sign(x) * (Math.abs(x) > 4 ? .95 : v ? .55 : .8); s.holo.position.set(x, 2.02, z) }) }
function size() { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; R.setSize(w, h); composer.setSize(w, h); cam.aspect = w / h; acomodar(innerWidth < innerHeight * .95); cam.fov = alto ? 50 : 36; cam.updateProjectionMatrix() }
const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }), composer = new EffectComposer(R, rt); composer.setPixelRatio(R.getPixelRatio());
composer.addPass(new RenderPass(scene, cam)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), .2, .5, 1.0)); composer.addPass(new OutputPass());
new ResizeObserver(size).observe(host); size();
addEventListener('pointermove', e => { tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1 });
const ray = new THREE.Raycaster(), pick = e => { const b = R.domElement.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), cam); return ray.intersectObjects(clickable)[0]?.object.userData.id };
let down = null; R.domElement.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]); R.domElement.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) dispatchEvent(new CustomEvent('hq-pick', { detail: pick(e) || null })) });
R.domElement.addEventListener('pointermove', e => R.domElement.style.cursor = pick(e) ? 'pointer' : '');

const clock = new THREE.Clock(), damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt)); let lastDraw = 0, led = 0;
function pose(s, t, dt) {
  const b = s.body, w = s.state === 'work' || s.state === 'review' || s.state === 'search', c = s.cheer > 0; if (c) s.cheer -= dt; const T = t + s.seed;
  b.torso.rotation.x = damp(b.torso.rotation.x, w ? .13 : .02, 5, dt); b.torso.position.y = .6 + Math.sin(T * 1.6) * .004 + (c ? Math.abs(Math.sin(T * 8)) * .035 : 0);
  b.head.rotation.x = damp(b.head.rotation.x, c ? -.22 : w ? .1 + Math.sin(T * .9) * .04 : .02 + Math.sin(T * .5) * .03, 5, dt); b.head.rotation.y = damp(b.head.rotation.y, focus === s.a.id && !w ? Math.sign(s.g.position.x) * .28 : w ? Math.sin(T * .8) * .16 : Math.sin(T * .37) * .42, 4, dt); b.head.rotation.z = Math.sin(T * .6) * .025;
  const bl = (T % 4.1) < .12 ? .12 : 1.25; b.eyes.forEach(e => e.scale.y = bl);
  b.arms.forEach(({ sh, el, s: q }) => { const ty = w ? Math.sin(T * 15 + q * 1.4) * .035 + Math.sin(T * 3 + q) * .03 : 0, cz = c ? q * (2.65 + Math.sin(T * 9) * .14) : q * .1; sh.rotation.x = damp(sh.rotation.x, c ? 0 : -.62 + ty * .4, 8, dt); sh.rotation.z = damp(sh.rotation.z, cz, 8, dt); el.rotation.x = damp(el.rotation.x, c ? -.25 : -1.0 + ty, 12, dt); el.rotation.z = damp(el.rotation.z, c ? 0 : -q * .28, 8, dt) });
  s.pl.material.opacity = damp(s.pl.material.opacity, w ? .4 + Math.sin(T * 3) * .06 : .13, 4, dt); { const on = s.state !== 'idle', z = damp(s.holo.scale.x, on ? 1.1 : .84, 6, dt); s.holo.scale.setScalar(z); s.holo.position.y = damp(s.holo.position.y, on ? 2.42 : 2.02, 6, dt) + Math.sin(T * 1.1) * .0008 } s.holo.quaternion.copy(cam.quaternion);
  const near = !focus || focus === s.a.id; s.holo.material.opacity = damp(s.holo.material.opacity, near ? 1 : alto ? 0 : .15, 6, dt);
}
function frame() {
  if (document.hidden) return; const dt = Math.min(.05, clock.getDelta()), t = calm ? 0 : clock.elapsedTime, now = performance.now();
  if (!calm) { px = damp(px, tx, 2, dt); py = damp(py, ty, 2, dt) } goal(t); const k = calm ? 60 : 2.6; for (const q of ['x', 'y', 'z']) { cp[q] = damp(cp[q], goalP[q], k, dt); ct[q] = damp(ct[q], goalT[q], k, dt) } cam.position.copy(cp); cam.lookAt(ct);
  padNow = damp(padNow, pad, 4, dt); const w = host.clientWidth, h = host.clientHeight; if (padNow > 1) cam.setViewOffset(w, h, padNow / 2, 0, w, h); else cam.clearViewOffset();
  for (const id in S) pose(S[id], t, dt);
  if (now - lastDraw > 90) { lastDraw = now; let busy = false; for (const id in S) { const s = S[id], on = s.state !== 'idle'; busy ||= on; if (on || s.dirty) { drawHolo(s, now); drawScreen(s, now); s.dirty = false } } if (busy || wallDirty || wallData.splash || now % 20000 < 100) { if (wallData.splash && now > wallData.splash.until) wallData.splash = null; drawWall(now); wallDirty = false } }
  if (!calm && now - led > 160) { led = now; const L = leds[0]; for (let k = 0; k < 5; k++) L.setColorAt(Math.random() * L.count | 0, new THREE.Color(Math.random() < .75 ? '#7dff9a' : '#123')); L.instanceColor.needsUpdate = true }
  for (let k = packs.length; k--;) { const p = packs[k]; p.t += dt / 1.5; if (p.t > 1.12) { scene.remove(p.o, ...p.dots); packs.splice(k, 1); continue } p.curve.getPoint(Math.min(1, p.t), p.o.position); p.o.quaternion.copy(cam.quaternion); p.dots.forEach((d, j) => { const u = p.t - j * .018; d.visible = u > 0 && u < 1; if (d.visible) p.curve.getPoint(u, d.position) }) }
  composer.render();
}
R.setAnimationLoop(frame);
window.HQ = {
  estado(id, state, text = '') { const s = S[id]; if (!s) return; if (state === 'done' && s.state !== 'done') s.cheer = 2.6; s.state = state; s.text = text; s.dirty = true; wallDirty = true },
  foco(id, p = 0) { focus = id; pad = p }, paquete: packet,
  pared(d) { Object.assign(wallData, d); wallDirty = true },
  entrega(id, title) { wallData.splash = { id, title, until: performance.now() + 4500 }; wallDirty = true },
  _saltar() { goal(0); cp.copy(goalP); ct.copy(goalT); padNow = pad }
};
document.documentElement.classList.add('con-3d'); dispatchEvent(new Event('hq-lista'));
