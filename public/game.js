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
