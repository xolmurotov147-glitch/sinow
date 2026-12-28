import * as THREE from 'three';

const $ = id => document.getElementById(id);
const socket = io();
const isMobile = matchMedia('(pointer:coarse)').matches;

const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', antialias: !isMobile });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.5, 450);
scene.background = new THREE.Color(0x9fd0ee);
scene.fog = new THREE.FogExp2(0x9fd0ee, 0.0045);

const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
const sky = new THREE.HemisphereLight(0xbfe0ff, 0x7d6848, 1.1);
scene.add(sun, sun.target, sky);
Object.assign(sun.shadow.camera, { left: -65, right: 65, top: 65, bottom: -65, near: 10, far: 300 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;

// Procedural Photoscanned-Style Textures & Bump/Normal Maps
const mats = new Map(), geos = new Map();
function makeTexture(draw, repeat = 1, isLinear = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = isLinear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = isMobile ? 2 : 8;
  return t;
}

const asphaltTex = makeTexture(g => {
  g.fillStyle = '#363a42'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = 45 + Math.random() * 35;
    g.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
}, 65);

const asphaltBump = makeTexture(g => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = 90 + Math.random() * 80;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
}, 65, true);

const pavingTex = makeTexture(g => {
  g.fillStyle = '#cfc5b2'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#9e9380'; g.lineWidth = 2;
  for (let x = 0; x < 256; x += 32) {
    for (let y = 0; y < 256; y += 32) {
      g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`;
      g.fillRect(x, y, 32, 32);
      g.strokeRect(x + 1, y + 1, 30, 30);
    }
  }
}, 6);

const grassTex = makeTexture(g => {
  g.fillStyle = '#528243'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = i % 2 ? '#639652' : '#416b34';
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 5);
  }
}, 8);

const mat = (c, opts = {}) => {
  const k = `${c}_${JSON.stringify(opts)}`;
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0.05, ...opts }));
  return mats.get(k);
};

function mesh(geo, color, x, y, z, parent = scene, opts = {}) {
  const m = new THREE.Mesh(geo, typeof color === 'number' ? mat(color, opts) : color);
  m.position.set(x, y, z);
  m.receiveShadow = true;
  m.castShadow = y > 0.25;
  parent.add(m);
  return m;
}

const box = (w, h, d, color, x, y, z, p, opts) => {
  const k = `${w},${h},${d}`;
  return mesh(geos.get(k) || geos.set(k, new THREE.BoxGeometry(w, h, d)).get(k), color, x, y, z, p, opts);
};

const windows = lit => makeTexture(g => {
  g.fillStyle = lit ? '#000' : '#f4efe6'; g.fillRect(0, 0, 256, 256);
  for (let x = 16; x < 256; x += 48) {
    for (let y = 20; y < 220; y += 52) {
      g.fillStyle = lit ? ((x + y) % 3 ? '#ffcf70' : '#000') : '#385975';
      g.fillRect(x, y, 26, 32);
      if (!lit) {
        g.strokeStyle = '#ffffff55'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, 22, 28);
      }
    }
  }
});

const facade = new THREE.MeshStandardMaterial({
  map: windows(false), emissiveMap: windows(true), emissive: 0xffd27d, emissiveIntensity: 0, roughness: 0.5
});

function instanced(geo, material, list) {
  const m = new THREE.InstancedMesh(geo, material, list.length), d = new THREE.Object3D();
  list.forEach(([x, y, z, sx = 1, sy = 1, sz = 1], i) => {
    d.position.set(x, y, z); d.scale.set(sx, sy, sz); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
  });
  m.receiveShadow = true; scene.add(m); return m;
}

// Shader Uniforms & Ripple Water Simulation
const fx = { uT: { value: 0 }, uP: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3() }, uL: { value: 1 } };
const water = new THREE.MeshPhysicalMaterial({
  color: 0x1e78b5, roughness: 0.12, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.1, reflectivity: 0.9
});
water.onBeforeCompile = s => {
  Object.assign(s.uniforms, fx);
  s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.)).xyz;');
  s.fragmentShader = 'varying vec3 vW; uniform float uT; uniform vec3 uP;\n' + s.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
    vec2 gr = .09 * vec2(cos(vW.x * 1.4 + uT * 1.8) + cos((vW.x + vW.z) * .75 - uT), cos(vW.z * 1.2 - uT * 1.5) + cos((vW.x + vW.z) * .75 - uT));
    vec2 dp = vW.xz - uP.xz; float dl = length(dp);
    gr += dp / max(dl, .1) * cos(dl * 3.2 - uT * 7.5) * .22 * exp(-dl * .11);
    normal = normalize(normal + (viewMatrix * vec4(gr.x, 0., gr.y, 0.)).xyz);`);
};

// World Ground (Parallax-like normal/bump asphalt)
const groundMat = new THREE.MeshStandardMaterial({ map: asphaltTex, bumpMap: asphaltBump, bumpScale: 0.04, roughness: 0.85 });
box(410, 1, 410, groundMat, 0, -0.5, 0);

const BRIDGES = [-80, 40];
const wet = (x, z, r) => x > 46 - r && x < 74 + r && !BRIDGES.some(b => Math.abs(z - b) < 5 - r);
const walls = [], interactiveSpots = [], unit = new THREE.BoxGeometry(1, 1, 1), o = new THREE.Object3D();
const houses = new THREE.InstancedMesh(unit, facade, 100);
const trees = [], lamps = [];
let n = 0;

for (let i = -5; i < 5; i++) for (let j = -5; j < 5; j++) {
  const x = i * 40 + 20, z = j * 40 + 20, seed = Math.abs(i * 7 + j * 13);
  if (i === 1) continue; // River channel

  // Central Registan Square & Fountain Park
  if (i === -1 && j === 0) {
    box(32, 0.25, 32, mat(0xffffff, { map: pavingTex }), x, 0.05, z);
    // Blue Registan Dome Monument
    box(14, 10, 14, 0xd8b77a, x, 5, z - 6);
    mesh(new THREE.SphereGeometry(5.5, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), 0x0ea5e9, x, 10, z - 6, scene, { roughness: 0.2, metalness: 0.3 });
    // Fountain
    mesh(new THREE.CylinderGeometry(5, 5.4, 0.7, 24), 0xe2e8f0, x, 0.4, z + 7);
    mesh(new THREE.CylinderGeometry(4.5, 4.5, 0.75, 24), water, x, 0.42, z + 7);
    walls.push({ x, z: z - 6, s: 7.2 }, { x, z: z + 7, s: 5.2 });
    interactiveSpots.push({ x, z: z + 13, name: 'Registon Maydoni', bonus: 'Dam olish zonasi' });
    continue;
  }

  // Park with Lake
  if (i === -3 && j === 2) {
    box(32, 0.2, 32, mat(0xffffff, { map: grassTex }), x, 0.05, z);
    mesh(new THREE.CylinderGeometry(11, 11, 0.15, 32), water, x, 0.2, z);
    walls.push({ x, z, s: 10.5 });
    for (const a of [-13, 13]) for (const b of [-13, 13]) trees.push([x + a, 0, z + b]);
    continue;
  }

  // Mahalla / Village Zone
  if (i > 1 && seed % 6) {
    box(32, 0.2, 32, mat(0xffffff, { map: grassTex }), x, 0.05, z);
    for (const a of [-7.5, 7.5]) for (const b of [-7.5, 7.5]) {
      box(8, 4.2, 8, seed % 2 ? 0xe8dcc0 : 0xd8b77a, x + a, 2.1, z + b);
      mesh(new THREE.ConeGeometry(6.4, 3, 4), 0xa8432f, x + a, 5.6, z + b).rotation.y = Math.PI / 4;
      walls.push({ x: x + a, z: z + b, s: 4.2 });
    }
    trees.push([x, 0, z]);
    continue;
  }

  const isPark = seed % 6 === 0;
  box(32, 0.22, 32, mat(0xffffff, { map: isPark ? grassTex : pavingTex }), x, 0.05, z);
  for (const a of [-14, 14]) for (const b of [-14, 14]) {
    trees.push([x + a, 0, z + b]);
    if ((i + j) % 2 === 0) lamps.push([x + a * 1.08, 0, z + b * 1.08]);
  }
  if (isPark) {
    for (const a of [-6, 0, 6]) for (const b of [-6, 6]) trees.push([x + a, 0, z + b]);
    continue;
  }

  // City Buildings & Shops
  const h = 7 + (seed % 5) * 4.5;
  o.position.set(x, h / 2, z); o.scale.set(22, h, 22); o.updateMatrix();
  houses.setMatrixAt(n, o.matrix);
  houses.setColorAt(n++, new THREE.Color([0xd8b77a, 0xe8dcc0, 0xc98f65, 0xa9bcc9][seed % 4]));
  walls.push({ x, z, s: 11.2 });

  // Shops & Choyxona Signboards on select blocks
  if (seed % 3 === 0) {
    const isCafe = seed % 2 === 0;
    box(10, 1.4, 0.4, isCafe ? 0x0d9488 : 0xd97706, x, 3.6, z + 11.2);
    box(12, 0.2, 2.5, 0x1e293b, x, 2.8, z + 12.2);
    interactiveSpots.push({ x, z: z + 13, name: isCafe ? 'Milliy Choyxona' : 'Supermarket 24/7', bonus: 'Energiya tiklandi!' });
  }
  if (seed % 4 === 1) {
    mesh(new THREE.SphereGeometry(6, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0x14b8a6, x, h, z, scene, { roughness: 0.25 });
  }
}
houses.count = n; houses.castShadow = houses.receiveShadow = true; scene.add(houses);

// Trees with Leaf Translucency Shader
const trunks = instanced(new THREE.CylinderGeometry(0.22, 0.34, 2.5, 6), mat(0x5c3d24), trees.map(([x, , z]) => [x, 1.25, z]));
const crownMat = new THREE.MeshStandardMaterial({ color: 0x3b7a42, roughness: 0.65 });
crownMat.onBeforeCompile = s => {
  Object.assign(s.uniforms, fx);
  s.fragmentShader = 'uniform vec3 uDir; uniform float uL;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>',
    '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(.38, .55, .09) * uL * pow(max(dot(normalize(-vViewPosition), uDir), 0.), 2.8);');
};
const crowns = instanced(new THREE.IcosahedronGeometry(1.9, 1), crownMat, trees.map(([x, , z]) => [x, 3.6, z, 1.05, 1.2, 1.05]));
trunks.castShadow = crowns.castShadow = true;

// Street Lamps (Glow at Night)
const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
instanced(new THREE.CylinderGeometry(0.08, 0.12, 4.5, 6), mat(0x1e293b), lamps.map(([x, , z]) => [x, 2.25, z]));
const lampBulbs = instanced(new THREE.SphereGeometry(0.25, 8, 8), lampBulbMat, lamps.map(([x, , z]) => [x, 4.6, z]));
// Road Markings & Bridges
const marks = [];
for (let k = -4; k <= 4; k++) for (let t = -196; t < 200; t += 8) marks.push([k * 40, 0.02, t, 0.22, 0.02, 3.2], [t, 0.02, k * 40, 3.2, 0.02, 0.22]);
instanced(unit, mat(0xf8fafc, { roughness: 0.4 }), marks.filter(([x, , z]) => !wet(x, z, 0)));
const bank = (z0, z1) => z1 > z0 && box(28, 0.1, z1 - z0, water, 60, 0.08, (z0 + z1) / 2);
bank(-200, -85); bank(-75, 35); bank(45, 200);
for (const z of BRIDGES) {
box(30, 0.15, 10, 0x64748b, 60, 0.1, z);
for (const e of [-5, 5]) box(30, 1.1, 0.4, 0xd8b77a, 60, 0.6, z + e);
}
// Character Builder (Players & AI NPCs)
function makePerson(name, shirtColor = 0x123a6b) {
const g = new THREE.Group(), limbs = [];
box(0.68, 0.82, 0.38, shirtColor, 0, 1.2, 0, g);
box(0.44, 0.44, 0.44, 0xd9a47c, 0, 1.85, 0, g);
box(0.48, 0.18, 0.48, 0x111827, 0, 2.14, 0, g);
for (const [x, y, c] of [[-0.19, 0.8, 0x1e293b], [0.19, 0.8, 0x1e293b], [-0.46, 1.55, 0xd9a47c], [0.46, 1.55, 0xd9a47c]]) {
const pivot = new THREE.Group(); pivot.position.set(x, y, 0); g.add(pivot); limbs.push(pivot);
box(0.22, 0.78, 0.26, c, 0, -0.39, 0, pivot);
}
if (name) {
const c = document.createElement('canvas'); c.width = 256; c.height = 48;
const ctx = c.getContext('2d');
ctx.font = 'bold 28px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
ctx.strokeStyle = '#000'; ctx.lineWidth = 4; ctx.strokeText(name, 128, 34); ctx.fillText(name, 128, 34);
const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
tag.scale.set(3, 0.56, 1); tag.position.y = 2.7; g.add(tag);
}
g.userData.limbs = limbs; scene.add(g); return g;
}
// Vehicles with Clearcoat Flake Shader & Dynamic Reflections
const TYPES = [
{ name: 'Cobalt Sport', w: 1.9, paint: 0x1d4ed8, r: 0.46, body: [[-2.1,.45],[2.1,.45],[2.15,.75],[1.3,1],[-1.7,1.1],[-2.1,.95]], glass: [[-1.5,1.05],[.8,1],[.1,1.5],[-.6,1.52]], wing: true },
{ name: 'Malibu Turbo', w: 2.1, paint: 0xdc2626, r: 0.46, body: [[-2.1,.4],[2.25,.35],[2.25,.55],[1,.9],[-2.1,1.05]], glass: [[-1.1,.95],[1,.88],[.1,1.32],[-.5,1.32]] },
{ name: 'Captiva SUV', w: 2.2, paint: 0x18181b, r: 0.56, body: [[-2.25,.6],[2.25,.6],[2.3,1.35],[1.1,1.5],[-2.25,1.55]], glass: [[-2.15,1.5],[1.05,1.45],[.6,2.2],[-2.05,2.2]], rails: true }
];
function side(points, w) {
const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
return new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.07, bevelSegments: 2 }).rotateY(-Math.PI / 2).translate(w / 2, 0, 0);
}
const flakes = makeTexture(g => {
for (let x = 0; x < 256; x += 2) for (let y = 0; y < 256; y += 2) {
g.fillStyle = rgb(${105 + Math.random() * 60},${105 + Math.random() * 60},255);
g.fillRect(x, y, 2, 2);
}
}, 5, true);
const cubeRT = new THREE.WebGLCubeRenderTarget(64), cube = new THREE.CubeCamera(1, 200, cubeRT);
const paint = c => new THREE.MeshPhysicalMaterial({
color: c, metalness: 0.55, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04,
normalMap: flakes, normalScale: new THREE.Vector2(0.22, 0.22), envMap: cubeRT.texture, envMapIntensity: 1.1
});
const carParts = TYPES.map(t => ({
body: side(t.body, t.w),
glass: side(t.glass, t.w - 0.3),
paint: paint(t.paint),
tyre: new THREE.CylinderGeometry(t.r, t.r, 0.36, 18).rotateZ(Math.PI / 2),
rim: new THREE.CylinderGeometry(t.r * 0.6, t.r * 0.6, 0.38, 8).rotateZ(Math.PI / 2)
}));
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x1e293b, roughness: 0.08, metalness: 0.2, clearcoat: 1, envMap: cubeRT.texture });
function makeCar(i, customColor = null) {
const root = new THREE.Group(), g = new THREE.Group(), t = TYPES[i % 3], p = carParts[i % 3];
const carPaint = customColor ? paint(customColor) : p.paint;
const add = (geo, m, parent = g) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
add(p.body, carPaint); add(p.glass, glassMat);
const roof = t.glass.slice(2), z0 = roof[1][0], z1 = roof[0][0];
box(t.w - 0.3, 0.1, z1 - z0 + 0.1, carPaint, 0, roof[0][1] + 0.05, (z0 + z1) / 2, g);
const wheels = [];
for (const x of [-t.w / 2, t.w / 2]) for (const z of [-1.4, 1.4]) {
const wGrp = new THREE.Group(); wGrp.position.set(x, t.r, z);
add(p.tyre, mat(0x111827), wGrp); add(p.rim, mat(0xcbd5e1), wGrp);
root.add(wGrp); wheels.push(wGrp);
}
const y = t.r + 0.3, front = Math.max(...t.body.map(q => q[0])) + 0.06, back = t.body[0][0] - 0.06;
const tailLights = [];
for (const x of [-0.6, 0.6]) {
box(0.45, 0.14, 0.08, new THREE.MeshBasicMaterial({ color: 0xfef08a }), x, y, front, g);
tailLights.push(box(0.45, 0.14, 0.08, new THREE.MeshBasicMaterial({ color: 0xef4444 }), x, y + 0.1, back, g));
}
if (t.wing) {
box(1.9, 0.08, 0.45, 0x111827, 0, 1.45, -1.95, g);
for (const x of [-0.6, 0.6]) box(0.08, 0.35, 0.1, 0x111827, x, 1.25, -1.95, g);
}
if (t.rails) for (const x of [-0.75, 0.75]) box(0.08, 0.08, 2.2, 0xcbd5e1, x, 2.38, -0.7, g);
root.add(g);
root.userData = { body: g, wheels, tailLights };
scene.add(root);
return root;
}
// AI Pedestrians & AI City Traffic
const ROADS = [-160, -120, -80, -40, 0, 40, 80, 120, 160];
const npcs = Array.from({ length: 18 }, (_, i) => {
const colors = [0x0ea5e9, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xec4899];
const g = makePerson('', colors[i % colors.length]);
const rx = ROADS[i % ROADS.length] + (i % 2 ? 4.5 : -4.5);
const rz = (Math.random() - 0.5) * 320;
g.position.set(rx, 0, rz);
return { g, dir: i % 2 ? 1 : -1, axis: i % 3 === 0 ? 'x' : 'z', speed: 1.6 + Math.random() * 0.8, panic: 0 };
});
const traffic = Array.from({ length: 8 }, (_, i) => {
const colors = [0xf8fafc, 0x94a3b8, 0x0284c7, 0xeab308];
const g = makeCar(i + 1, colors[i % colors.length]);
const axis = i % 2 === 0 ? 'z' : 'x';
const lane = ROADS[(i * 2) % ROADS.length];
const dir = i < 4 ? 1 : -1;
const x = axis === 'z' ? lane + dir * 2.2 : (Math.random() - 0.5) * 300;
const z = axis === 'x' ? lane - dir * 2.2 : (Math.random() - 0.5) * 300;
g.position.set(x, 0, z);
return { g, axis, dir, speed: 11 + (i % 3) * 2, curSpeed: 10, honkCd: 0 };
});
const swing = (g, a) => g.userData.limbs.forEach((l, i) => l.rotation.x = (i === 0 || i === 3 ? a : -a));
// State & Physics Variables
let me = null, mine = null, offset = 0, yaw = 0, pitch = 0.32, vy = 0, speed = 0, sent = 0, lastDrag = 0;
let camMode = 0, camShake = 0, lastSpot = '';
const pos = new THREE.Vector3(), others = new Map(), cars = [], keys = {}, joy = { x: 0, y: 0 };
let facing = 0, heading = 0, stepT = 0;
const focus = new THREE.Vector3();
// [topSpeed, acceleration, steering, grip]
const specs = [[29, 17, 2.2, 7.5], [34, 21, 2.0, 5.5], [24, 13, 1.7, 9.5]];
// Web Audio API Procedural Sound Engine
let audio = null, masterGain, engineOsc, engineGain, skidGain;
function startAudio() {
if (audio) return audio.resume();
const A = window.AudioContext || window.webkitAudioContext;
if (!A) return;
audio = new A();
masterGain = audio.createGain();
masterGain.gain.value = parseFloat($('vol').value);
masterGain.connect(audio.destination);
engineOsc = audio.createOscillator();
engineGain = audio.createGain();
const filter = audio.createBiquadFilter();
filter.type = 'lowpass'; filter.frequency.value = 450;
engineOsc.type = 'sawtooth';
engineGain.gain.value = 0;
engineOsc.connect(filter).connect(engineGain).connect(masterGain);
engineOsc.start();
// Tire Skid Noise
const bufSize = audio.sampleRate * 1.5;
const buf = audio.createBuffer(1, bufSize, audio.sampleRate);
const data = buf.getChannelData(0);
for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
const noiseSrc = audio.createBufferSource();
noiseSrc.buffer = buf; noiseSrc.loop = true;
const bp = audio.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100;
skidGain = audio.createGain(); skidGain.gain.value = 0;
noiseSrc.connect(bp).connect(skidGain).connect(masterGain);
noiseSrc.start();
}
function playStep() {
if (!audio) return;
const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
o.frequency.setValueAtTime(115, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.08);
g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
o.connect(g).connect(masterGain); o.start(t); o.stop(t + 0.1);
}
function playHorn(volScale = 1) {
if (!audio) return;
const t = audio.currentTime;
[390, 490].forEach(freq => {
const o = audio.createOscillator(), g = audio.createGain();
o.type = 'triangle'; o.frequency.setValueAtTime(freq, t);
g.gain.setValueAtTime(0.16 * volScale, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
o.connect(g).connect(masterGain); o.start(t); o.stop(t + 0.36);
});
}
$('vol').oninput = e => { if (masterGain) masterGain.gain.value = parseFloat(e.target.value); };
addEventListener('pointerdown', startAudio);
addEventListener('keydown', startAudio);
// Auth & Socket Handlers
function addChat(text, isSystem = false) {
const line = document.createElement('div');
line.className = 'chat-msg';
if (isSystem) line.style.color = '#fde047';
line.textContent = text;
$('log').append(line);
while ($('log').children.length > 6) $('log').firstChild.remove();
}
function auth(create) {
const name = $('name').value.trim();
$('error').textContent = 'Serverga ulanmoqda…';
socket.emit('auth', { name, pass: $('pass').value, create }, r => {
if (r.error) return $('error').textContent = r.error;
offset = r.time - Date.now(); pos.set(r.x, 0, r.z); unstick();
me = { id: r.id, name, car: null }; mine = makePerson(name);
$('login').hidden = true; $('hud').hidden = false; document.activeElement.blur();
addChat(Xush kelibsiz, ${name}! F yoki E tugmasi bilan mashinaga o‘tiring., true);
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
if (p.id === me?.id || !me) continue;
seen.add(p.id);
let g = others.get(p.id);
if (!g) { g = makePerson(p.name, 0x0d9488); g.position.set(p.x, p.y, p.z); others.set(p.id, g); }
g.userData.net = p;
}
for (const [id, g] of others) if (!seen.has(id)) {
scene.remove(g);
g.children.forEach(c => { if (c.isSprite) { c.material.map.dispose(); c.material.dispose(); } });
others.delete(id);
}
if (me) $('info').textContent = ${me.name} • ${s.players.length} onlayn;
});
socket.on('fix', p => { pos.x = p.x; pos.z = p.z; speed = 0; });
socket.on('disconnect', () => { if (me) { alert('Server bilan aloqa uzildi. Qayta kiring.'); location.reload(); } });
socket.on('chat', m => addChat(m.name ? ${m.name}: ${m.text} : m.text, !m.name));
function toggleCar() {
if (!me) return;
socket.emit('car', r => {
if (r.x !== undefined) pos.set(r.x, 0, r.z);
me.car = r.car; speed = 0; vy = 0;
if (r.car !== null) {
facing = heading = r.r;
addChat(Siz ${TYPES[r.car % 3].name} mashinasiga o‘tirdingiz., true);
} else unstick();
mine.visible = r.car === null;
driveUI();
});
}
function driveUI() {
const driving = me?.car != null;
document.querySelectorAll('.drive').forEach(b => b.style.visibility = driving ? 'visible' : 'hidden');
$('speedo').hidden = !driving;
$('run').disabled = driving;
$('jump').textContent = driving ? 'Drift' : 'Sakrash';
}
driveUI();
const toggleMenu = () => {
if (me) {
('menu').hidden = !('menu').hidden;
document.exitPointerLock?.();
for (const k in keys) keys[k] = false;
}
};
('menuBtn').onclick = ('resume').onclick = toggleMenu;
$('logout').onclick = () => { me = null; location.reload(); };
\(('camBtn').onclick = () => { camMode = (camMode + 1) \% 3; };\)('hornBtn').onclick = () => { if (me?.car != null) playHorn(1); };
// Input Listeners
addEventListener('keydown', e => {
if (!me) return;
if (document.activeElement === $('msg')) {
if (e.code === 'Enter') { socket.emit('chat', $('msg').value); ('msg').value = ''; ('msg').blur(); }
if (e.code === 'Escape') $('msg').blur();
return;
}
if (e.code === 'Escape') return toggleMenu();
if (e.code === 'Enter') { e.preventDefault(); return $('msg').focus(); }
if ((e.code === 'KeyF' || e.code === 'KeyE') && !e.repeat) toggleCar();
if (e.code === 'KeyH' && !e.repeat && me.car != null) playHorn(1);
if (e.code === 'KeyC' && !e.repeat) camMode = (camMode + 1) % 3;
if (e.code === 'Space') e.preventDefault();
keys[e.code] = true;
});
addEventListener('keyup', e => keys[e.code] = false);
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
document.querySelectorAll('#pad button').forEach(b => {
b.onpointerdown = e => {
b.setPointerCapture(e.pointerId);
if (b.hasAttribute('data-car')) toggleCar();
else if (b.dataset.key === 'KeyH') { if (me?.car != null) playHorn(1); }
else keys[b.dataset.key] = true;
};
b.onpointerup = b.onpointercancel = () => { if (b.dataset.key) keys[b.dataset.key] = false; };
});
let stickId = null;
const stick = $('stick');
function moveStick(e) {
if (e.pointerId !== stickId) return;
const r = stick.getBoundingClientRect();
let x = (e.clientX - r.left - 58) / 42, y = -(e.clientY - r.top - 58) / 42;
const l = Math.max(1, Math.hypot(x, y)); joy.x = x / l; joy.y = y / l;
$('knob').style.transform = translate(${joy.x * 36}px,${-joy.y * 36}px);
}
stick.onpointerdown = e => { stickId = e.pointerId; stick.setPointerCapture(stickId); moveStick(e); };
stick.onpointermove = moveStick;
stick.onpointerup = stick.onpointercancel = () => { stickId = null; joy.x = 0; joy.y = 0; $('knob').style.transform = ''; };
const cv = renderer.domElement;
let dragId = null, lx = 0, ly = 0;
const look = (dx, dy) => { yaw -= dx * 0.005; pitch = Math.max(0.06, Math.min(1.25, pitch + dy * 0.004)); lastDrag = performance.now(); };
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
// Volumetric Smoke & God Rays Post-Processing
const puffImg = document.createElement('canvas'); puffImg.width = puffImg.height = 64;
const pg = puffImg.getContext('2d'), rad = pg.createRadialGradient(32, 32, 2, 32, 32, 32);
rad.addColorStop(0, '#ffffffdd'); rad.addColorStop(1, '#ffffff00'); pg.fillStyle = rad; pg.fillRect(0, 0, 64, 64);
const puffTex = new THREE.CanvasTexture(puffImg);
const puffs = Array.from({ length: 32 }, () => {
const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false }));
p.visible = false; scene.add(p); return p;
});
let puffN = 0, puffT = 0, cubeT = 0;
function smoke(dt, drifting) {
if (drifting && (puffT -= dt) <= 0) {
puffT = 0.045; const p = puffs[puffN++ % puffs.length];
p.position.set(pos.x - Math.sin(facing) * 1.9 + (Math.random() - 0.5) * 0.8, 0.45, pos.z - Math.cos(facing) * 1.9 + (Math.random() - 0.5) * 0.8);
p.userData.age = 0; p.visible = true;
}
for (const p of puffs) if (p.visible) {
const a = p.userData.age += dt;
p.position.y += dt * 0.9; p.scale.setScalar(1 + a * 3.2);
p.material.opacity = 0.55 * (1 - a / 1.4);
if (a > 1.4) p.visible = false;
}
}
const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: isMobile ? 0 : 4, depthTexture: new THREE.DepthTexture() });
const rays = new THREE.ShaderMaterial({
uniforms: { map: { value: target.texture }, depth: { value: target.depthTexture }, sunUv: { value: new THREE.Vector2() }, power: { value: 0 } },
vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
fragmentShader: uniform sampler2D map, depth; uniform vec2 sunUv; uniform float power; varying vec2 v; void main() { vec4 col = texture2D(map, v); vec2 p = v, d = (sunUv - v) / 28.; float sum = 0., w = 1.; for (int i = 0; i < 28; i++) { p += d; sum += step(.9999, texture2D(depth, p).x) * w * smoothstep(.55, 0., distance(p, sunUv)); w *= .94; } gl_FragColor = vec4(col.rgb + vec3(1., .86, .62) * sum * power * .065, 1.); #include <tonemapping_fragment> #include <colorspace_fragment> }
});
const post = new THREE.Scene(); post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), rays));
const dir = new THREE.Vector3(), point = new THREE.Vector3(), ahead = new THREE.Vector3();
function draw(now, light) {
const level = $('quality').value;
dir.copy(sun.position).sub(sun.target.position).normalize();
if (now - cubeT > (level === 'high' ? 1200 : level === 'medium' ? 3500 : Infinity) || !cubeT) {
cubeT = now; cube.position.copy(pos).y += 1.6;
const own = me?.car != null ? cars[me.car] : null; if (own) own.visible = false;
cube.update(renderer, scene); cubeRT.texture.needsPMREMUpdate = true; if (own) own.visible = true;
}
fx.uT.value = now / 1000; fx.uP.value.copy(pos); fx.uL.value = light;
camera.updateMatrixWorld(); fx.uDir.value.copy(dir).transformDirection(camera.matrixWorldInverse);
if (level !== 'high') return renderer.render(scene, camera);
point.copy(dir).multiplyScalar(100).add(camera.position).project(camera);
rays.uniforms.sunUv.value.set(point.x * 0.5 + 0.5, point.y * 0.5 + 0.5);
rays.uniforms.power.value = light * Math.max(0, camera.getWorldDirection(ahead).dot(dir));
renderer.setRenderTarget(target); renderer.render(scene, camera);
renderer.setRenderTarget(null); renderer.render(post, camera);
}
// Quality & Performance Scaling (Low-End Android Optimization)
function quality(q) {
for (const p of carParts) p.paint.clearcoat = q === 'low' ? 0 : 1;
sun.castShadow = q !== 'low';
const size = q === 'high' ? 2048 : 1024;
if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
renderer.setPixelRatio({ low: 0.75, medium: 1, high: Math.min(devicePixelRatio, 2) }[q]);
scene.fog.density = { low: 0.007, medium: 0.0045, high: 0.0028 }[q];
camera.far = { low: 160, medium: 260, high: 440 }[q];
resize();
try { localStorage.setItem('quality', q); } catch {}
}
function resize() {
renderer.setSize(innerWidth, innerHeight);
const size = renderer.getDrawingBufferSize(new THREE.Vector2());
target.setSize(size.x, size.y);
camera.aspect = innerWidth / innerHeight;
camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
let q = isMobile ? 'low' : 'high';
try { q = localStorage.getItem('quality') || q; } catch {}
\(('quality').value = q; quality(q);\)('quality').onchange = e => quality(e.target.value);
// Collision & Radar
const blocked = (x, z, r) => Math.abs(x) > 198 || Math.abs(z) > 198 || wet(x, z, r) || walls.some(w => Math.abs(x - w.x) < w.s + r && Math.abs(z - w.z) < w.s + r);
function unstick() {
if (wet(pos.x, pos.z, 0.4)) pos.x = pos.x < 60 ? 44 : 76;
for (const w of walls) {
const dx = pos.x - w.x, dz = pos.z - w.z, e = w.s + 0.5;
if (Math.abs(dx) < e && Math.abs(dz) < e) {
if (Math.abs(dx) > Math.abs(dz)) pos.x = w.x + (Math.sign(dx) || 1) * e;
else pos.z = w.z + (Math.sign(dz) || 1) * e;
}
}
}
const radarCtx = $('radar').getContext('2d');
function drawRadar() {
radarCtx.clearRect(0, 0, 116, 116);
radarCtx.save();
radarCtx.translate(58, 58);
radarCtx.rotate(yaw);
radarCtx.scale(0.65, 0.65);
// Roads
radarCtx.strokeStyle = 'rgba(255,255,255,0.22)'; radarCtx.lineWidth = 6;
for (const r of ROADS) {
radarCtx.beginPath(); radarCtx.moveTo(r - pos.x, -200 - pos.z); radarCtx.lineTo(r - pos.x, 200 - pos.z); radarCtx.stroke();
radarCtx.beginPath(); radarCtx.moveTo(-200 - pos.x, r - pos.z); radarCtx.lineTo(200 - pos.x, r - pos.z); radarCtx.stroke();
}
// River
radarCtx.fillStyle = 'rgba(14, 165, 233, 0.55)';
radarCtx.fillRect(46 - pos.x, -200 - pos.z, 28, 400);
// Cars
radarCtx.fillStyle = '#eab308';
cars.forEach(c => { if (c) radarCtx.fillRect(c.position.x - pos.x - 3, c.position.z - pos.z - 3, 6, 6); });
// Other Players
radarCtx.fillStyle = '#22c55e';
others.forEach(g => { radarCtx.beginPath(); radarCtx.arc(g.position.x - pos.x, g.position.z - pos.z, 4, 0, Math.PI * 2); radarCtx.fill(); });
radarCtx.restore();
// Center Player Arrow
radarCtx.fillStyle = '#fff';
radarCtx.beginPath(); radarCtx.moveTo(58, 51); radarCtx.lineTo(63, 63); radarCtx.lineTo(58, 60); radarCtx.lineTo(53, 63); radarCtx.fill();
}
const day = new THREE.Color(0x9fd0ee), night = new THREE.Color(0x091226);
const angle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
let last = performance.now();
// Main Game Loop
renderer.setAnimationLoop(now => {
const dt = Math.min((now - last) / 1000, 0.05); last = now;
const smooth = Math.min(1, dt * 12);
// Update AI Pedestrians
for (const npc of npcs) {
const distToPlayer = Math.hypot(npc.g.position.x - pos.x, npc.g.position.z - pos.z);
if (distToPlayer < 6 && Math.abs(speed) > 4) {
npc.panic = 1.5;
npc.dir = Math.sign((npc.axis === 'z' ? npc.g.position.z - pos.z : npc.g.position.x - pos.x)) || 1;
}
const moveSpd = npc.panic > 0 ? npc.speed * 2.2 : npc.speed;
if (npc.panic > 0) npc.panic -= dt;
if (npc.axis === 'z') {
npc.g.position.z += npc.dir * moveSpd * dt;
if (Math.abs(npc.g.position.z) > 190) npc.dir *= -1;
npc.g.rotation.y = npc.dir > 0 ? 0 : Math.PI;
} else {
npc.g.position.x += npc.dir * moveSpd * dt;
if (Math.abs(npc.g.position.x) > 190) npc.dir *= -1;
npc.g.rotation.y = npc.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
}
swing(npc.g, Math.sin(now * 0.004 * moveSpd) * 0.65);
}
// Update AI City Traffic
for (const tr of traffic) {
const dPlayer = Math.hypot(tr.g.position.x - pos.x, tr.g.position.z - pos.z);
const stopForPlayer = dPlayer < 11;
if (stopForPlayer && tr.honkCd <= 0 && dPlayer < 8) {
tr.honkCd = 4;
if (me) playHorn(0.35);
}
if (tr.honkCd > 0) tr.honkCd -= dt;
const targetSpd = stopForPlayer ? 0 : tr.speed;
tr.curSpeed += (targetSpd - tr.curSpeed) * Math.min(1, dt * 5);
if (tr.axis === 'z') {
tr.g.position.z += tr.dir * tr.curSpeed * dt;
if (tr.g.position.z > 195) tr.g.position.z = -195;
if (tr.g.position.z < -195) tr.g.position.z = 195;
tr.g.rotation.y = tr.dir > 0 ? 0 : Math.PI;
} else {
tr.g.position.x += tr.dir * tr.curSpeed * dt;
if (tr.g.position.x > 195) tr.g.position.x = -195;
if (tr.g.position.x < -195) tr.g.position.x = 195;
tr.g.rotation.y = tr.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
}
tr.g.userData.wheels?.forEach(w => w.rotation.x += tr.curSpeed * dt * 2);
}
if (me) {
const active = $('menu').hidden;
const ix = active ? Math.max(-1, Math.min(1, joy.x + !!keys.KeyD - !!keys.KeyA)) : 0;
const iy = active ? Math.max(-1, Math.min(1, joy.y + !!keys.KeyW - !!keys.KeyS)) : 0;
if (me.car === null) {
const v = (keys.ShiftLeft || keys.ShiftRight) ? 9.5 : 4.8, l = Math.max(1, Math.hypot(ix, iy));
const mx = (-Math.sin(yaw) * iy + Math.cos(yaw) * ix) / l, mz = (-Math.cos(yaw) * iy - Math.sin(yaw) * ix) / l;
const nx = pos.x + mx * v * dt, nz = pos.z + mz * v * dt;
if (!blocked(nx, pos.z, 0.4)) pos.x = nx;
if (!blocked(pos.x, nz, 0.4)) pos.z = nz;
if (active && keys.Space && pos.y === 0) vy = 6.2;
vy -= 18 * dt; pos.y = Math.max(0, pos.y + vy * dt); if (!pos.y) vy = 0;
if (mx || mz) facing = Math.atan2(mx, mz);
swing(mine, mx || mz ? Math.sin(now * 0.0022 * v) * 0.72 : 0);
if ((mx || mz) && !pos.y && (stepT -= dt) <= 0) { playStep(); stepT = v > 5 ? 0.27 : 0.42; }
} else {
const [top, acc, steer, grip] = specs[me.car % 3], drift = keys.Space && active;
const braking = iy * speed < 0;
speed += iy * (braking ? 30 : acc * (1 - Math.abs(speed) / (top * 1.35))) * dt;
speed *= 1 - dt * (drift ? 0.75 : iy ? 0.08 : 0.85);
speed = Math.max(-8, Math.min(top, speed));
const turnFactor = Math.max(-1, Math.min(1, speed / 7));
facing -= ix * steer * (drift ? 1.45 : 1) * dt * turnFactor;
heading = angle(heading, facing, Math.min(1, dt * (drift ? 1.6 : grip)));
const nx = pos.x + Math.sin(heading) * speed * dt, nz = pos.z + Math.cos(heading) * speed * dt;
if (blocked(nx, nz, 1.5)) {
if (Math.abs(speed) > 8) camShake = 0.25;
speed *= -0.28;
} else {
pos.x = nx; pos.z = nz;
}
// Suspension Pitch/Roll & Wheel Spin
const carObj = cars[me.car];
const b = carObj?.userData.body;
if (b) {
b.rotation.x += (-iy * (braking ? -0.075 : 0.038) - b.rotation.x) * smooth * 0.5;
b.rotation.z += (ix * speed * 0.0032 - b.rotation.z) * smooth * 0.5;
b.position.y = Math.sin(now * 0.03 * Math.abs(speed)) * 0.015;
}
carObj?.userData.wheels?.forEach((w, idx) => {
w.rotation.x += speed * dt * 2.1;
if (idx === 1 || idx === 3) w.rotation.y = -ix * 0.35;
});
carObj?.userData.tailLights?.forEach(tl => tl.material.color.setHex(braking || drift ? 0xff9999 : 0xdc2626));
$('speedVal').textContent = Math.round(Math.abs(speed) * 4.2);
if (now - lastDrag > 1500 && camMode !== 2) yaw = angle(yaw, facing + Math.PI, dt * 3);
}
// Check Interactive Landmarks / Shops
const spot = interactiveSpots.find(s => Math.hypot(s.x - pos.x, s.z - pos.z) < 4);
if (spot && lastSpot !== spot.name) {
lastSpot = spot.name;
addChat(📍 ${spot.name}: ${spot.bonus}, true);
} else if (!spot) lastSpot = '';
mine.position.copy(pos); mine.rotation.y = facing;
if (now - sent > 66) { sent = now; socket.volatile.emit('move', { x: pos.x, y: pos.y, z: pos.z, r: facing }); }
// Camera System (0: Standard, 1: Cinematic Far, 2: Hood/Close)
const dists = me.car === null ? [6.5, 9.5, 4] : [10.5, 15, 6];
const d = dists[camMode], flat = Math.cos(pitch) * d;
focus.lerp(pos, focus.distanceTo(pos) > 20 ? 1 : smooth);
if (camShake > 0) camShake = Math.max(0, camShake - dt);
const sx = (Math.random() - 0.5) * camShake, sy = (Math.random() - 0.5) * camShake;
camera.position.set(focus.x + Math.sin(yaw) * flat + sx, focus.y + 1.6 + Math.sin(pitch) * d + sy, focus.z + Math.cos(yaw) * flat);
camera.lookAt(focus.x, focus.y + 1.5, focus.z);
const targetFov = 65 + (me.car === null ? 0 : Math.abs(speed) * 0.45);
if (Math.abs(camera.fov - targetFov) > 0.1) { camera.fov += (targetFov - camera.fov) * smooth; camera.updateProjectionMatrix(); }
// Dynamic Audio Update
if (audio) {
const inCar = me.car !== null;
engineGain.gain.setTargetAtTime(inCar ? 0.07 : 0, audio.currentTime, 0.08);
engineOsc.frequency.setTargetAtTime(42 + (me.car % 3) * 8 + (Math.abs(speed) % 9) * 8 + Math.abs(speed) * 2.2, audio.currentTime, 0.05);
const isDrifting = inCar && keys.Space && Math.abs(speed) > 6;
skidGain.gain.setTargetAtTime(isDrifting ? 0.08 : 0, audio.currentTime, 0.05);
}
drawRadar();
} else {
camera.position.set(Math.sin(now * 0.00006) * 95, 46, Math.cos(now * 0.00006) * 95);
camera.lookAt(0, 0, 0);
}
// Sync Other Players & Cars
for (const g of others.values()) {
const p = g.userData.net, moving = Math.hypot(p.x - g.position.x, p.z - g.position.z) > 0.1;
g.position.lerp(p, smooth); g.rotation.y = angle(g.rotation.y, p.r, smooth);
g.visible = p.car === null; swing(g, moving ? Math.sin(now * 0.012) * 0.7 : 0);
}
cars.forEach((g, i) => {
const c = g.userData.net;
if (!c) return;
if (me?.car === i) { g.position.set(pos.x, 0, pos.z); g.rotation.y = facing; return; }
g.position.x += (c.x - g.position.x) * smooth; g.position.z += (c.z - g.position.z) * smooth;
g.rotation.y = angle(g.rotation.y, c.r, smooth);
});
// 10-Minute Day/Night Cycle
const a = ((Date.now() + offset) % 600000) / 600000 * Math.PI * 2;
const light = Math.max(0, Math.min(1, Math.sin(a) + 0.5));
sun.target.position.copy(pos);
sun.position.set(pos.x + Math.cos(a) * 100, Math.max(16, Math.sin(a) * 100), pos.z + 40);
facade.emissiveIntensity = (1 - light) * 1.2;
lampBulbMat.color.setHex(light < 0.45 ? 0xfef08a : 0x475569);
sun.intensity = 2.2 * light; sky.intensity = 0.35 + light;
scene.background.lerpColors(night, day, light); scene.fog.color.copy(scene.background);
smoke(dt, me?.car != null && keys.Space && Math.abs(speed) > 6);
draw(now, light);
});
