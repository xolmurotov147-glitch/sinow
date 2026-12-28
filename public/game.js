import * as THREE from 'three';
const $ = id => document.getElementById(id);
const socket = io();
const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, .5, 500);
scene.background = new THREE.Color();
scene.fog = new THREE.Fog(0, 60, 220);
const sun = new THREE.DirectionalLight(0xfff0d0, 2), sky = new THREE.HemisphereLight(0xbfd9ff, 0x8a7350, 1.2);
scene.add(sun, sun.target, sky);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, far: 300 });
sun.shadow.bias = -.0005; sun.shadow.normalBias = .05;

const mats = new Map(), geos = new Map();
const mat = c => mats.get(c) || mats.set(c, new THREE.MeshLambertMaterial({ color: c })).get(c);
function mesh(geo, color, x, y, z, parent = scene) {
  const m = new THREE.Mesh(geo, mat(color)); m.position.set(x, y, z); m.receiveShadow = true; m.castShadow = y > .3; parent.add(m); return m;
}
const box = (w, h, d, color, x, y, z, p) => {
  const k = `${w},${h},${d}`;
  return mesh(geos.get(k) || geos.set(k, new THREE.BoxGeometry(w, h, d)).get(k), color, x, y, z, p);
};
function texture(draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 4; return t;
}
const noise = (base, repeat) => texture(g => {
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1400; i++) { g.fillStyle = i % 2 ? '#ffffff14' : '#00000022'; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
}, repeat);
const windows = lit => texture(g => {
  g.fillStyle = lit ? '#000' : '#fff'; g.fillRect(0, 0, 128, 128);
  for (let x = 8; x < 128; x += 24) for (let y = 10; y < 110; y += 26) { g.fillStyle = lit ? ((x + y) % 3 ? '#ffc766' : '#000') : '#557a99'; g.fillRect(x, y, 13, 16); }
});
const facade = new THREE.MeshLambertMaterial({ map: windows(false), emissiveMap: windows(true), emissive: 0xffffff, emissiveIntensity: 0 });
function instanced(geo, material, list) {
  const m = new THREE.InstancedMesh(geo, material, list.length), d = new THREE.Object3D();
  list.forEach(([x, y, z, sx = 1, sy = 1, sz = 1], i) => { d.position.set(x, y, z); d.scale.set(sx, sy, sz); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
  m.receiveShadow = true; scene.add(m); return m;
}

const fx = { uT: { value: 0 }, uP: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3() }, uL: { value: 1 } };
// rippled water (waves plus rings around the player)
const water = new THREE.MeshPhongMaterial({ color: 0x2b7fb8, shininess: 120, specular: 0xaaccee });
water.onBeforeCompile = s => {
  Object.assign(s.uniforms, fx);
  s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.)).xyz;');
  s.fragmentShader = 'varying vec3 vW; uniform float uT; uniform vec3 uP;\n' + s.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
    vec2 gr = .08 * vec2(cos(vW.x * 1.3 + uT * 1.7) + cos((vW.x + vW.z) * .7 - uT), cos(vW.z * 1.1 - uT * 1.4) + cos((vW.x + vW.z) * .7 - uT));
    vec2 dp = vW.xz - uP.xz; float dl = length(dp);
    gr += dp / max(dl, .1) * cos(dl * 3. - uT * 7.) * .2 * exp(-dl * .12);
    normal = normalize(normal + (viewMatrix * vec4(gr.x, 0., gr.y, 0.)).xyz);`);
};
mats.set(0x2b7fb8, water);

// City: 10×10 blocks, roads every 40 m
box(410, 1, 410, 0x3d4148, 0, -.5, 0).material = new THREE.MeshLambertMaterial({ map: noise('#3d4148', 60) });
const BRIDGES = [-80, 40];
const wet = (x, z, r) => x > 46 - r && x < 74 + r && !BRIDGES.some(b => Math.abs(z - b) < 5 - r);
const walls = [], unit = new THREE.BoxGeometry(1, 1, 1), o = new THREE.Object3D();
const houses = new THREE.InstancedMesh(unit, facade, 100);
const trees = [], paving = noise('#ffffff', 6);
let n = 0;
for (let i = -5; i < 5; i++) for (let j = -5; j < 5; j++) {
  const x = i * 40 + 20, z = j * 40 + 20, seed = Math.abs(i * 7 + j * 13);
  if (i === 1) continue; // river
  if (i === -3 && j === 2) { box(31, .2, 31, 0x5f8f4e, x, .05, z); mesh(new THREE.CylinderGeometry(12, 12, .1, 32), 0x2b7fb8, x, .2, z); walls.push({ x, z, s: 10 }); continue; }
  if (i > 1 && seed % 6) { // village
    box(31, .2, 31, 0x7fa35a, x, .05, z);
    for (const a of [-7, 7]) for (const b of [-7, 7]) {
      box(8, 4, 8, seed % 2 ? 0xe8dcc0 : 0xd8b77a, x + a, 2, z + b);
      mesh(new THREE.ConeGeometry(6.4, 3, 4), 0xa8432f, x + a, 5.5, z + b).rotation.y = Math.PI / 4;
      walls.push({ x: x + a, z: z + b, s: 4 });
    }
    continue;
  }
  const c = seed % 6 ? 0xb9ab8f : 0x5f8f4e;
  box(31, .2, 31, c, x, .05, z); mat(c).map = paving;
  for (const a of [-13.5, 13.5]) for (const b of [-13.5, 13.5]) trees.push([x + a, 0, z + b]);
  if (seed % 6 === 0) {
    for (const a of [-7, 0, 7]) for (const b of [-7, 7]) trees.push([x + a, 0, z + b]);
    continue;
  }
  const h = 6 + seed % 5 * 4;
  o.position.set(x, h / 2, z); o.scale.set(22, h, 22); o.updateMatrix();
  houses.setMatrixAt(n, o.matrix);
  houses.setColorAt(n++, new THREE.Color([0xd8b77a, 0xe8dcc0, 0xc98f65, 0xa9bcc9][seed % 4]));
  walls.push({ x, z, s: 11 });
  if (seed % 4 === 1) mesh(new THREE.SphereGeometry(6, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0x17a2a4, x, h, z);
}
houses.count = n; houses.castShadow = houses.receiveShadow = true; scene.add(houses);
const trunks = instanced(new THREE.CylinderGeometry(.22, .32, 2.4, 6), mat(0x6b4a2f), trees.map(([x, , z]) => [x, 1.2, z]));
const crowns = instanced(new THREE.IcosahedronGeometry(1.8, 1), mat(0x3f7d45), trees.map(([x, , z]) => [x, 3.5, z, 1, 1.15, 1]));
trunks.castShadow = crowns.castShadow = true;
crowns.material = new THREE.MeshLambertMaterial({ color: 0x3f7d45 });
crowns.material.onBeforeCompile = s => {
  Object.assign(s.uniforms, fx);
  s.fragmentShader = 'uniform vec3 uDir; uniform float uL;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>',
    '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(.35, .5, .08) * uL * pow(max(dot(normalize(-vViewPosition), uDir), 0.), 3.);');
};
const marks = [];
for (let k = -4; k <= 4; k++) for (let t = -196; t < 200; t += 8) marks.push([k * 40, .02, t, .2, .02, 3], [t, .02, k * 40, 3, .02, .2]);
instanced(unit, mat(0xf7f3e8), marks.filter(([x, , z]) => !wet(x, z, 0)));
const bank = (z0, z1) => z1 > z0 && box(28, .1, z1 - z0, 0x2b7fb8, 60, .08, (z0 + z1) / 2);
bank(-200, -85); bank(-75, 35); bank(45, 200);
for (const z of BRIDGES) { box(30, .1, 10, 0x8d9096, 60, .1, z); for (const e of [-5, 5]) box(30, 1, .4, 0xd8b77a, 60, .6, z + e); }

function makePerson(name) {
  const g = new THREE.Group(), limbs = [];
  box(.7, .8, .4, 0x123a6b, 0, 1.2, 0, g);
  box(.45, .45, .45, 0xd9a47c, 0, 1.85, 0, g);
  box(.5, .18, .5, 0x111111, 0, 2.15, 0, g);
  for (const [x, y, c] of [[-.2, .8, 0x2b2b33], [.2, .8, 0x2b2b33], [-.48, 1.55, 0xd9a47c], [.48, 1.55, 0xd9a47c]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0); g.add(pivot); limbs.push(pivot);
    box(.24, .8, .28, c, 0, -.4, 0, pivot);
  }
  const c = document.createElement('canvas'); c.width = 256; c.height = 48;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#000'; ctx.lineWidth = 4; ctx.strokeText(name, 128, 34); ctx.fillText(name, 128, 34);
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
  tag.scale.set(3, .56, 1); tag.position.y = 2.7; g.add(tag);
  g.userData.limbs = limbs; scene.add(g); return g;
}
// side profiles as [length, height]
const TYPES = [
  { w: 1.9, paint: 0x1f5fbf, r: .46, body: [[-2.1,.45],[2.1,.45],[2.15,.75],[1.3,1],[-1.7,1.1],[-2.1,.95]], glass: [[-1.5,1.05],[.8,1],[.1,1.5],[-.6,1.52]], wing: true },
  { w: 2.1, paint: 0xd7262b, r: .46, body: [[-2.1,.4],[2.25,.35],[2.25,.55],[1,.9],[-2.1,1.05]], glass: [[-1.1,.95],[1,.88],[.1,1.32],[-.5,1.32]] },
  { w: 2.2, paint: 0x1b1d22, r: .56, body: [[-2.25,.6],[2.25,.6],[2.3,1.35],[1.1,1.5],[-2.25,1.55]], glass: [[-2.15,1.5],[1.05,1.45],[.6,2.2],[-2.05,2.2]], rails: true }
];
function side(points, w) {
  const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  return new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: true, bevelSize: .07, bevelThickness: .07, bevelSegments: 2 }).rotateY(-Math.PI / 2).translate(w / 2, 0, 0);
}
const flakes = texture(g => {
  for (let x = 0; x < 128; x += 2) for (let y = 0; y < 128; y += 2) { g.fillStyle = `rgb(${90 + Math.random() * 76},${90 + Math.random() * 76},255)`; g.fillRect(x, y, 2, 2); }
}, 4);
flakes.colorSpace = THREE.NoColorSpace;
const cubeRT = new THREE.WebGLCubeRenderTarget(64), cube = new THREE.CubeCamera(1, 200, cubeRT);
const paint = c => new THREE.MeshPhysicalMaterial({ color: c, metalness: .5, roughness: .4, clearcoat: 1, clearcoatRoughness: .05,
  normalMap: flakes, normalScale: new THREE.Vector2(.25, .25), envMap: cubeRT.texture });
const carParts = TYPES.map(t => ({ body: side(t.body, t.w), glass: side(t.glass, t.w - .3), paint: paint(t.paint),
  tyre: new THREE.CylinderGeometry(t.r, t.r, .36, 18).rotateZ(Math.PI / 2), rim: new THREE.CylinderGeometry(t.r * .6, t.r * .6, .38, 8).rotateZ(Math.PI / 2) }));
const glassMat = paint(0x2a4458);
function makeCar(i) {
  const root = new THREE.Group(), g = new THREE.Group(), t = TYPES[i % 3], p = carParts[i % 3];
  const add = (geo, m, parent = g) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
  add(p.body, p.paint); add(p.glass, glassMat);
  const roof = t.glass.slice(2), z0 = roof[1][0], z1 = roof[0][0];
  box(t.w - .3, .1, z1 - z0 + .1, t.paint, 0, roof[0][1] + .05, (z0 + z1) / 2, g).material = p.paint;
  for (const x of [-t.w / 2, t.w / 2]) for (const z of [-1.4, 1.4]) { add(p.tyre, mat(0x15161a), root).position.set(x, t.r, z); add(p.rim, mat(0xb8bcc4), root).position.set(x, t.r, z); }
  const y = t.r + .3, front = Math.max(...t.body.map(q => q[0])) + .06, back = t.body[0][0] - .06;
  for (const x of [-.6, .6]) { box(.45, .14, .08, 0xfff4c2, x, y, front, g); box(.45, .14, .08, 0xff3020, x, y + .1, back, g); }
  if (t.wing) { box(1.9, .08, .45, 0x15161a, 0, 1.45, -1.95, g); for (const x of [-.6, .6]) box(.08, .35, .1, 0x15161a, x, 1.25, -1.95, g); }
  if (t.rails) for (const x of [-.75, .75]) box(.08, .08, 2.2, 0xb8bcc4, x, 2.38, -.7, g);
  root.add(g); root.userData.body = g; scene.add(root); return root;
}
const swing = (g, a) => g.userData.limbs.forEach((l, i) => l.rotation.x = (i === 0 || i === 3 ? a : -a));

let me = null, mine = null, offset = 0, yaw = 0, pitch = .35, vy = 0, speed = 0, sent = 0, lastDrag = 0;
const pos = new THREE.Vector3(), others = new Map(), cars = [], keys = {}, joy = { x: 0, y: 0 };
let facing = 0, heading = 0, stepT = 0, audio = null, engine, gain;
const focus = new THREE.Vector3();
// top speed, acceleration, steering, grip (by body type)
const specs = [[27, 16, 2.1, 7], [30, 19, 1.9, 5], [22, 11, 1.6, 9]]; // coupe, supercar, SUV
function startAudio() {
  if (audio) return audio.resume();
  const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
  audio = new A(); engine = audio.createOscillator(); gain = audio.createGain();
  const f = audio.createBiquadFilter(); f.frequency.value = 500;
  engine.type = 'sawtooth'; gain.gain.value = 0; engine.connect(f).connect(gain).connect(audio.destination); engine.start();
}
function step() {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + .08);
  g.gain.setValueAtTime(.15, t); g.gain.exponentialRampToValueAtTime(.001, t + .09);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .1);
}
addEventListener('pointerdown', startAudio); addEventListener('keydown', startAudio);

function auth(create) {
  const name = $('name').value.trim();
  $('error').textContent = 'Connecting…';
  socket.emit('auth', { name, pass: $('pass').value, create }, r => {
    if (r.error) return $('error').textContent = r.error;
    offset = r.time - Date.now(); pos.set(r.x, 0, r.z); unstick();
    me = { id: r.id, name, car: null }; mine = makePerson(name);
    $('login').hidden = true; $('hud').hidden = false; document.activeElement.blur();
  });
}
$('signin').onclick = () => auth(false);
$('signup').onclick = () => auth(true);

socket.on('state', s => {
  s.cars.forEach(c => {
    const g = cars[c.id] ??= makeCar(c.id);
    g.userData.net = c;
  });
  const seen = new Set();
  for (const p of s.players) {
    if (p.id === me?.id) continue;
    if (!me) continue;
    seen.add(p.id);
    let g = others.get(p.id);
    if (!g) { g = makePerson(p.name); g.position.set(p.x, p.y, p.z); others.set(p.id, g); }
    g.userData.net = p;
  }
  for (const [id, g] of others) if (!seen.has(id)) { scene.remove(g); g.children.forEach(c => { if (c.isSprite) { c.material.map.dispose(); c.material.dispose(); } }); others.delete(id); }
  if (me) $('info').textContent = `${me.name}, ${s.players.length} online`;
});
socket.on('fix', p => { pos.x = p.x; pos.z = p.z; speed = 0; });
socket.on('disconnect', () => { if (me) { alert('Connection lost. Sign in again.'); location.reload(); } });
socket.on('chat', m => {
  const line = document.createElement('div');
  line.textContent = m.name ? `${m.name}: ${m.text}` : m.text;
  $('log').append(line);
  while ($('log').children.length > 6) $('log').firstChild.remove();
});

function toggleCar() {
  if (!me) return;
  socket.emit('car', r => {
    if (r.x !== undefined) pos.set(r.x, 0, r.z);
    me.car = r.car; speed = 0; vy = 0;
    if (r.car !== null) facing = heading = r.r;
    else unstick();
    mine.visible = r.car === null; driveUI();
  });
}
function driveUI() {
  const driving = me?.car != null;
  document.querySelectorAll('.drive').forEach(b => b.style.visibility = driving ? 'visible' : 'hidden');
  $('run').disabled = driving; $('jump').textContent = driving ? 'Drift' : 'Jump';
}
driveUI();

const toggleMenu = () => { if (me) { $('menu').hidden = !$('menu').hidden; document.exitPointerLock?.(); for (const k in keys) keys[k] = false; } };
$('menuBtn').onclick = $('resume').onclick = toggleMenu;
$('logout').onclick = () => { me = null; location.reload(); };

addEventListener('keydown', e => {
  if (!me) return;
  if (document.activeElement === $('msg')) {
    if (e.code === 'Enter') { socket.emit('chat', $('msg').value); $('msg').value = ''; $('msg').blur(); }
    if (e.code === 'Escape') $('msg').blur();
    return;
  }
  if (e.code === 'Escape') return toggleMenu();
  if (e.code === 'Enter') { e.preventDefault(); return $('msg').focus(); }
  if ((e.code === 'KeyF' || e.code === 'KeyE') && !e.repeat) toggleCar();
  if (e.code === 'Space') e.preventDefault();
  keys[e.code] = true;
});
addEventListener('keyup', e => keys[e.code] = false);
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

document.querySelectorAll('#pad button').forEach(b => {
  b.onpointerdown = e => { b.setPointerCapture(e.pointerId); if (b.hasAttribute('data-car')) toggleCar(); else keys[b.dataset.key] = true; };
  b.onpointerup = b.onpointercancel = () => { if (b.dataset.key) keys[b.dataset.key] = false; };
});
let stickId = null;
const stick = $('stick');
function moveStick(e) {
  if (e.pointerId !== stickId) return;
  const r = stick.getBoundingClientRect();
  let x = (e.clientX - r.left - 60) / 45, y = -(e.clientY - r.top - 60) / 45;
  const l = Math.max(1, Math.hypot(x, y)); joy.x = x / l; joy.y = y / l;
  $('knob').style.transform = `translate(${joy.x * 38}px,${-joy.y * 38}px)`;
}
stick.onpointerdown = e => { stickId = e.pointerId; stick.setPointerCapture(stickId); moveStick(e); };
stick.onpointermove = moveStick;
stick.onpointerup = stick.onpointercancel = () => { stickId = null; joy.x = joy.y = 0; $('knob').style.transform = ''; };

const cv = renderer.domElement;
let dragId = null, lx = 0, ly = 0;
const look = (dx, dy) => { yaw -= dx * .005; pitch = Math.max(.05, Math.min(1.2, pitch + dy * .004)); lastDrag = performance.now(); };
cv.onpointerdown = e => {
  if (e.pointerType === 'mouse') cv.requestPointerLock?.();
  dragId = e.pointerId; lx = e.clientX; ly = e.clientY; cv.setPointerCapture(e.pointerId);
};
cv.onpointermove = e => {
  if (document.pointerLockElement === cv) return look(e.movementX, e.movementY);
  if (e.pointerId !== dragId) return;
  look(e.clientX - lx, e.clientY - ly); lx = e.clientX; ly = e.clientY;
};
cv.onpointerup = cv.onpointercancel = () => dragId = null;

const puffImg = document.createElement('canvas'); puffImg.width = puffImg.height = 64;
const pg = puffImg.getContext('2d'), rad = pg.createRadialGradient(32, 32, 2, 32, 32, 32);
rad.addColorStop(0, '#ffffffcc'); rad.addColorStop(1, '#ffffff00'); pg.fillStyle = rad; pg.fillRect(0, 0, 64, 64);
const puffTex = new THREE.CanvasTexture(puffImg);
const puffs = Array.from({ length: 30 }, () => { const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false })); p.visible = false; scene.add(p); return p; });
let puffN = 0, puffT = 0, cubeT = 0;
function smoke(dt, drifting) {
  if (drifting && (puffT -= dt) <= 0) {
    puffT = .05; const p = puffs[puffN++ % puffs.length];
    p.position.set(pos.x - Math.sin(facing) * 1.8 + Math.random() - .5, .5, pos.z - Math.cos(facing) * 1.8 + Math.random() - .5);
    p.userData.age = 0; p.visible = true;
  }
  for (const p of puffs) if (p.visible) {
    const a = p.userData.age += dt; p.position.y += dt * .8; p.scale.setScalar(1 + a * 3);
    p.material.opacity = .5 * (1 - a / 1.4); if (a > 1.4) p.visible = false;
  }
}
const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture() });
const rays = new THREE.ShaderMaterial({
  uniforms: { map: { value: target.texture }, depth: { value: target.depthTexture }, sunUv: { value: new THREE.Vector2() }, power: { value: 0 } },
  vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D map, depth; uniform vec2 sunUv; uniform float power; varying vec2 v;
    void main() {
      vec4 col = texture2D(map, v); vec2 p = v, d = (sunUv - v) / 32.; float sum = 0., w = 1.;
      for (int i = 0; i < 32; i++) { p += d; sum += step(.9999, texture2D(depth, p).x) * w * smoothstep(.5, 0., distance(p, sunUv)); w *= .95; }
      gl_FragColor = vec4(col.rgb + vec3(1., .85, .6) * sum * power * .06, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
const post = new THREE.Scene(); post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), rays));
const dir = new THREE.Vector3(), point = new THREE.Vector3(), ahead = new THREE.Vector3();
function draw(now, light) {
  const level = $('quality').value;
  dir.copy(sun.position).sub(sun.target.position).normalize();
  if (now - cubeT > (level === 'high' ? 1000 : level === 'medium' ? 3000 : Infinity) || !cubeT) {
    cubeT = now; cube.position.copy(pos).y += 1.5;
    const own = me?.car != null ? cars[me.car] : null; if (own) own.visible = false;
    cube.update(renderer, scene); cubeRT.texture.needsPMREMUpdate = true; if (own) own.visible = true;
  }
  fx.uT.value = now / 1000; fx.uP.value.copy(pos); fx.uL.value = light;
  camera.updateMatrixWorld(); fx.uDir.value.copy(dir).transformDirection(camera.matrixWorldInverse);
  if (level !== 'high') return renderer.render(scene, camera);
  point.copy(dir).multiplyScalar(100).add(camera.position).project(camera);
  rays.uniforms.sunUv.value.set(point.x * .5 + .5, point.y * .5 + .5);
  rays.uniforms.power.value = light * Math.max(0, camera.getWorldDirection(ahead).dot(dir));
  renderer.setRenderTarget(target); renderer.render(scene, camera);
  renderer.setRenderTarget(null); renderer.render(post, camera);
}

function quality(q) {
  for (const p of carParts) p.paint.clearcoat = q === 'low' ? 0 : 1;
  sun.castShadow = q !== 'low';
  const size = q === 'high' ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  renderer.setPixelRatio({ low: .7, medium: 1, high: Math.min(devicePixelRatio, 2) }[q]);
  scene.fog.far = { low: 130, medium: 220, high: 380 }[q];
  camera.far = scene.fog.far + 20; resize();
  try { localStorage.setItem('quality', q); } catch {}
}
function resize() { renderer.setSize(innerWidth, innerHeight); const size = renderer.getDrawingBufferSize(new THREE.Vector2()); target.setSize(size.x, size.y); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
let q = matchMedia('(pointer:coarse)').matches ? 'low' : 'high';
try { q = localStorage.getItem('quality') || q; } catch {}
$('quality').value = q; quality(q);
$('quality').onchange = e => quality(e.target.value);

const blocked = (x, z, r) => Math.abs(x) > 198 || Math.abs(z) > 198 || wet(x, z, r) || walls.some(w => Math.abs(x - w.x) < w.s + r && Math.abs(z - w.z) < w.s + r);
function unstick() { // saved or exit position inside water or a building
  if (wet(pos.x, pos.z, .4)) pos.x = pos.x < 60 ? 44 : 76;
  for (const w of walls) { const dx = pos.x - w.x, dz = pos.z - w.z, e = w.s + .5;
    if (Math.abs(dx) < e && Math.abs(dz) < e) { if (Math.abs(dx) > Math.abs(dz)) pos.x = w.x + (Math.sign(dx) || 1) * e; else pos.z = w.z + (Math.sign(dz) || 1) * e; } }
}
const day = new THREE.Color(0x9fd0ee), night = new THREE.Color(0x0b1530);
const angle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
let last = performance.now();

renderer.setAnimationLoop(now => {
  const dt = Math.min((now - last) / 1000, .05); last = now;
  const smooth = Math.min(1, dt * 12);
  if (me) {
    const active = $('menu').hidden;
    const ix = active ? Math.max(-1, Math.min(1, joy.x + !!keys.KeyD - !!keys.KeyA)) : 0;
    const iy = active ? Math.max(-1, Math.min(1, joy.y + !!keys.KeyW - !!keys.KeyS)) : 0;
    if (me.car === null) {
      const v = keys.ShiftLeft || keys.ShiftRight ? 9 : 4.5, l = Math.max(1, Math.hypot(ix, iy));
      const mx = (-Math.sin(yaw) * iy + Math.cos(yaw) * ix) / l, mz = (-Math.cos(yaw) * iy - Math.sin(yaw) * ix) / l;
      const nx = pos.x + mx * v * dt, nz = pos.z + mz * v * dt;
      if (!blocked(nx, pos.z, .4)) pos.x = nx;
      if (!blocked(pos.x, nz, .4)) pos.z = nz;
      if (active && keys.Space && pos.y === 0) vy = 6;
      vy -= 18 * dt; pos.y = Math.max(0, pos.y + vy * dt); if (!pos.y) vy = 0;
      if (mx || mz) facing = Math.atan2(mx, mz);
      swing(mine, mx || mz ? Math.sin(now * .002 * v) * .7 : 0);
      if ((mx || mz) && !pos.y && (stepT -= dt) <= 0) { step(); stepT = v > 5 ? .28 : .42; }
    } else {
      const [top, acc, steer, grip] = specs[me.car % 3], drift = keys.Space && active;
      const braking = iy * speed < 0;
      speed += iy * (braking ? 28 : acc * (1 - Math.abs(speed) / (top * 1.4))) * dt;
      speed *= 1 - dt * (drift ? .8 : iy ? .1 : .9);
      speed = Math.max(-7, Math.min(top, speed));
      facing -= ix * steer * (drift ? 1.5 : 1) * dt * Math.max(-1, Math.min(1, speed / 8));
      heading = angle(heading, facing, Math.min(1, dt * (drift ? 1.5 : grip)));
      const nx = pos.x + Math.sin(heading) * speed * dt, nz = pos.z + Math.cos(heading) * speed * dt;
      if (blocked(nx, nz, 1.5)) speed *= -.25; else { pos.x = nx; pos.z = nz; }
      const b = cars[me.car]?.userData.body;
      if (b) { b.rotation.x += (-iy * (braking ? -.07 : .035) - b.rotation.x) * smooth * .5; b.rotation.z += (ix * speed * .003 - b.rotation.z) * smooth * .5; }
      if (now - lastDrag > 1500) yaw = angle(yaw, facing + Math.PI, dt * 3);
    }
    mine.position.copy(pos); mine.rotation.y = facing;
    if (now - sent > 66) { sent = now; socket.volatile.emit('move', { x: pos.x, y: pos.y, z: pos.z, r: facing }); }
    const d = me.car === null ? 7 : 11, flat = Math.cos(pitch) * d;
    focus.lerp(pos, focus.distanceTo(pos) > 20 ? 1 : smooth);
    camera.position.set(focus.x + Math.sin(yaw) * flat, focus.y + 1.5 + Math.sin(pitch) * d, focus.z + Math.cos(yaw) * flat);
    camera.lookAt(focus.x, focus.y + 1.5, focus.z);
    const fov = 65 + (me.car === null ? 0 : Math.abs(speed) * .4);
    if (Math.abs(camera.fov - fov) > .1) { camera.fov += (fov - camera.fov) * smooth; camera.updateProjectionMatrix(); }
    if (audio) {
      gain.gain.setTargetAtTime(me.car === null ? 0 : .05, audio.currentTime, .1);
      engine.frequency.setTargetAtTime(45 + (me.car % 3) * 8 + (Math.abs(speed) % 9) * 7 + Math.abs(speed) * 2, audio.currentTime, .05);
    }
  } else {
    camera.position.set(Math.sin(now * .00005) * 90, 45, Math.cos(now * .00005) * 90); camera.lookAt(0, 0, 0);
  }
  for (const g of others.values()) {
    const p = g.userData.net, moving = Math.hypot(p.x - g.position.x, p.z - g.position.z) > .1;
    g.position.lerp(p, smooth); g.rotation.y = angle(g.rotation.y, p.r, smooth);
    g.visible = p.car === null; swing(g, moving ? Math.sin(now * .012) * .7 : 0);
  }
  cars.forEach((g, i) => {
    const c = g.userData.net;
    if (me?.car === i) { g.position.set(pos.x, 0, pos.z); g.rotation.y = facing; return; }
    g.position.x += (c.x - g.position.x) * smooth; g.position.z += (c.z - g.position.z) * smooth;
    g.rotation.y = angle(g.rotation.y, c.r, smooth);
  });
  // 10-minute day shared through server time
  const a = (Date.now() + offset) % 600000 / 600000 * Math.PI * 2, light = Math.max(0, Math.min(1, Math.sin(a) + .5));
  sun.target.position.copy(pos);
  sun.position.set(pos.x + Math.cos(a) * 100, Math.max(15, Math.sin(a) * 100), pos.z + 40);
  facade.emissiveIntensity = 1 - light;
  sun.intensity = 2 * light; sky.intensity = .35 + light;
  scene.background.lerpColors(night, day, light); scene.fog.color.copy(scene.background);
  smoke(dt, me?.car != null && keys.Space && Math.abs(speed) > 6);
  draw(now, light);
});
