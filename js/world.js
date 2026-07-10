// 沉沙水府 —— 场景构建：石窟穹顶 / 幽潭 / 神殿平台 / 神像 / 锁链 / 幡旗 / 鬼火
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { models, textures, prepModel, prepTexSet } from './assets.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as FX from './fx.js';

// ---------- 地形高度（解析函数，玩家/敌人贴地都用它） ----------
const LAKE_C = new THREE.Vector2(0, 4);
const LAKE_R = 24;
const PLAT_C = new THREE.Vector2(0, -30);
const PLAT_R = 13.5;
export const WATER_Y = 0;

function sstep(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function n2(x, z) { return Math.sin(x * 0.31 + z * 0.17) * Math.cos(z * 0.23 - x * 0.11) + Math.sin(x * 0.71) * Math.cos(z * 0.53) * 0.5; }

export function floorHeight(x, z) {
  const dLake = Math.hypot(x - LAKE_C.x, z - LAKE_C.y);
  const dPlat = Math.hypot(x - PLAT_C.x, z - PLAT_C.y);
  // 基础岸滩 0.5，向洞壁略抬升
  const rC = Math.hypot(x, z);
  let h = 0.5 + sstep(34, 48, rC) * 1.6;
  h += n2(x, z) * 0.14;
  // 湖盆
  h = THREE.MathUtils.lerp(-0.55 + n2(x * 0.6, z * 0.6) * 0.08, h, sstep(LAKE_R - 7, LAKE_R + 3, dLake));
  // 神殿平台（高台，带台阶坡）
  const plat = 1.5;
  h = THREE.MathUtils.lerp(plat, h, sstep(PLAT_R - 1.5, PLAT_R + 5.5, dPlat));
  return h;
}
export function inWater(x, z) {
  return floorHeight(x, z) < WATER_Y - 0.06 && Math.hypot(x - LAKE_C.x, z - LAKE_C.y) < LAKE_R + 4;
}

// ---------- 工具 ----------
const _box = new THREE.Box3();
// size: 目标最大尺寸(米)，按包围盒自动缩放；落地按包围盒底对齐地面
function place(root, id, x, z, { s = null, size = null, ry = Math.random() * Math.PI * 2, y = null, rx = 0, rz = 0, sink = 0 } = {}) {
  const src = models[id];
  if (!src) return null;
  const m = src.clone(true);
  if (size != null) {
    _box.setFromObject(m);
    const dim = _box.getSize(new THREE.Vector3());
    const maxDim = Math.max(dim.x, dim.y, dim.z) || 1;
    m.scale.setScalar(size / maxDim);
  } else {
    m.scale.setScalar(s ?? 1);
  }
  m.rotation.set(rx, ry, rz);
  m.position.set(x, 0, z);
  m.updateMatrixWorld(true);
  _box.setFromObject(m);
  const groundY = (y ?? floorHeight(x, z));
  m.position.y = groundY - (_box.min.y) - sink;
  prepModel(m);
  root.add(m);
  return m;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// 水面法线贴图（程序生成）
function waterNormalTex() {
  const s = 256;
  const c = document.createElement('canvas'); c.width = c.height = s;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4;
    const f = (u, v) => Math.sin(u * 0.11 + Math.sin(v * 0.07) * 2) + Math.sin((u + v) * 0.05) + Math.sin(Math.hypot(u - 128, v - 128) * 0.09) * 0.6;
    const e = 1.2;
    const hx = f(x + e, y) - f(x - e, y);
    const hy = f(x, y + e) - f(x, y - e);
    img.data[i] = 128 + hx * 40;
    img.data[i + 1] = 128 + hy * 40;
    img.data[i + 2] = 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------- 主构建 ----------
export function buildWorld(G) {
  const scene = G.scene;
  const world = {
    root: new THREE.Group(),
    chains: [], banners: [], braziers: [], flames: [], godrays: [],
    destructibles: [], interactables: [],
    caustics: null, water: null,
    floorHeight, inWater, WATER_Y,
    bounds: 44,
  };
  scene.add(world.root);
  const R = world.root;

  // ----- 雾与环境 -----
  scene.fog = new THREE.FogExp2(0x08161c, 0.026);
  scene.background = new THREE.Color(0x04090c);
  {
    // 中性环境反射（火焰 HDRI 会把洞窟染红，弃用）
    const pmrem = new THREE.PMREMGenerator(G.renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.25;
    pmrem.dispose();
  }

  // ----- 灯光 -----
  const hemi = new THREE.HemisphereLight(0x2a4e5c, 0x141a1c, 1.0);
  scene.add(hemi);

  const moon = new THREE.DirectionalLight(0x9fd0e0, 2.4); // 顶窍天光
  moon.position.set(6, 40, -22);
  moon.target.position.set(0, 0, -28);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.left = -40; moon.shadow.camera.right = 40;
  moon.shadow.camera.top = 45; moon.shadow.camera.bottom = -45;
  moon.shadow.camera.far = 90;
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.02;
  scene.add(moon, moon.target);

  const rim = new THREE.DirectionalLight(0x2a5e6e, 0.7);
  rim.position.set(-20, 12, 30);
  scene.add(rim);

  // ----- 地面 -----
  const SIZE = 120, SEG = 200;
  const floorGeo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  floorGeo.rotateX(-Math.PI / 2);
  {
    const p = floorGeo.attributes.position;
    const colors = new Float32Array(p.count * 3);
    const cDry = new THREE.Color(0x9b8d76);
    const cWet = new THREE.Color(0x4d5850);
    const cDeep = new THREE.Color(0x2c3a3c);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const h = floorHeight(x, z);
      p.setY(i, h);
      const dLake = Math.hypot(x - LAKE_C.x, z - LAKE_C.y);
      const wet = 1 - sstep(LAKE_R - 4, LAKE_R + 7, dLake);
      const deep = 1 - sstep(-0.4, 0.25, h);
      const col = cDry.clone().lerp(cWet, wet * 0.85).lerp(cDeep, deep * 0.8);
      const v = 0.92 + n2(x * 2.3, z * 2.3) * 0.08;
      colors[i * 3] = col.r * v; colors[i * 3 + 1] = col.g * v; colors[i * 3 + 2] = col.b * v;
    }
    floorGeo.computeVertexNormals();
    floorGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const pebbles = textures['ganges_river_pebbles'];
  const floorMat = new THREE.MeshStandardMaterial({
    ...pebbles, vertexColors: true, roughness: 1, metalness: 0,
  });
  floorMat.map.repeat.set(26, 26);
  floorMat.normalMap.repeat.set(26, 26);
  floorMat.aoMap.repeat.set(26, 26);
  floorMat.normalScale = new THREE.Vector2(1.2, 1.2);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  floor.name = 'floor';
  R.add(floor);
  world.floorMesh = floor;

  // ----- 水面 -----
  const waterGeo = new THREE.CircleGeometry(LAKE_R + 6.5, 64);
  waterGeo.rotateX(-Math.PI / 2);
  const water = new Water(waterGeo, {
    textureWidth: 1024, textureHeight: 1024,
    waterNormals: waterNormalTex(),
    sunDirection: new THREE.Vector3(0.2, 1, -0.4).normalize(),
    sunColor: 0x9fd0e0,
    waterColor: 0x0e3d3d,
    distortionScale: 2.2,
    fog: true,
    alpha: 0.96,
  });
  water.position.set(LAKE_C.x, WATER_Y, LAKE_C.y);
  water.material.uniforms.size.value = 6;
  R.add(water);
  world.water = water;

  // 湖底伪焦散
  const causTex = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(140,220,210,0.55)';
    for (let i = 0; i < 90; i++) {
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      const x = Math.random() * w, y = Math.random() * h, r = 14 + Math.random() * 46;
      ctx.arc(x, y, r, Math.random() * Math.PI * 2, Math.random() * Math.PI * 1.5);
      ctx.stroke();
    }
  });
  causTex.wrapS = causTex.wrapT = THREE.RepeatWrapping;
  const caust = new THREE.Mesh(
    new THREE.CircleGeometry(LAKE_R + 2, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: causTex, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  caust.position.set(LAKE_C.x, -0.42, LAKE_C.y);
  R.add(caust);
  world.caustics = caust;

  // ----- 洞窟穹顶与岩壁 -----
  const domeMat = new THREE.MeshStandardMaterial({
    ...prepTexSet('dark_rock', 10), side: THREE.BackSide, roughness: 1,
    color: 0x777c80,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(62, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.52), domeMat);
  dome.scale.y = 0.6;
  dome.position.y = 2;
  R.add(dome);

  // 岩壁圈（扫描崖壁模型，围一圈）
  const cliffIds = ['namaqualand_cliff_01', 'namaqualand_cliff_02', 'rock_face_01', 'rock_face_02'];
  const NWALL = 14;
  for (let i = 0; i < NWALL; i++) {
    const a = (i / NWALL) * Math.PI * 2 + (i % 2) * 0.12;
    const r = 47 + (i % 3) * 4;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const id = cliffIds[i % cliffIds.length];
    const m = place(R, id, x, z, {
      size: 26 + (i % 3) * 8,
      ry: -a + Math.PI / 2 + (Math.random() - 0.5) * 0.5,
      sink: 2.5,
    });
    if (m) m.traverse(o => {
      if (o.isMesh) {
        o.castShadow = false; // 岩壁不投影，省开销
        if (o.material) {
          o.material = o.material.clone();
          o.material.color.multiply(new THREE.Color(0x7f9aa0)); // 压成青灰水府色调
          o.material.envMapIntensity = 0.25;
        }
      }
    });
  }

  // 钟乳石
  const stalMat = new THREE.MeshStandardMaterial({ ...prepTexSet('dark_rock', 2), roughness: 1, color: 0x8a9094 });
  const stalGeo = new THREE.ConeGeometry(1, 5, 7, 3);
  {
    const p = stalGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const w = 1 + Math.sin(y * 2.1) * 0.14;
      p.setX(i, p.getX(i) * w); p.setZ(i, p.getZ(i) * w);
    }
    stalGeo.computeVertexNormals();
  }
  const stal = new THREE.InstancedMesh(stalGeo, stalMat, 46);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 12 + Math.random() * 40;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const ceilY = 26 - (r * r) * 0.004 + Math.random() * 5;
    dummy.position.set(x, ceilY, z);
    dummy.rotation.set(Math.PI + (Math.random() - 0.5) * 0.25, Math.random() * Math.PI, 0);
    const s = 0.5 + Math.random() * 2.4;
    dummy.scale.set(s, s * (1 + Math.random()), s);
    dummy.updateMatrix();
    stal.setMatrixAt(i, dummy.matrix);
  }
  R.add(stal);

  // ----- 神殿平台 -----
  const cobble = prepTexSet('cobblestone_floor_08', 6);
  const platMat = new THREE.MeshStandardMaterial({ ...cobble, roughness: 0.95, color: 0xb8bcb6 });
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(PLAT_R, PLAT_R + 1.2, 1.9, 48), platMat);
  plat.position.set(PLAT_C.x, 0.62, PLAT_C.y);
  plat.receiveShadow = true; plat.castShadow = false;
  R.add(plat);
  // 台阶（朝湖）
  for (let i = 0; i < 4; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(7 - i * 0.4, 0.34, 1.5), platMat);
    step.position.set(PLAT_C.x, 0.25 + i * 0.32, PLAT_C.y + PLAT_R + 2.6 - i * 1.15);
    step.receiveShadow = step.castShadow = true;
    R.add(step);
  }

  // 中央祭坛 + 巨型月牙铲纪念碑
  const wallTex = prepTexSet('coral_stone_wall', 2);
  const altarMat = new THREE.MeshStandardMaterial({ ...wallTex, roughness: 0.9, color: 0xb0b4ae });
  const altar = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 1.6, 10), altarMat);
  altar.position.set(PLAT_C.x, 2.3, PLAT_C.y - 3);
  altar.castShadow = altar.receiveShadow = true;
  R.add(altar);

  const monument = buildGiantSpade();
  monument.position.set(PLAT_C.x, 3.1, PLAT_C.y - 3);
  R.add(monument);
  world.monument = monument;

  // 神像：石马 + 石像守卫
  const horse1 = place(R, 'horse_statue_01', PLAT_C.x - 8.5, PLAT_C.y - 5, { size: 5.2, ry: Math.PI * 0.22, y: 1.55 });
  const horse2 = place(R, 'horse_statue_01', PLAT_C.x + 8.5, PLAT_C.y - 5, { size: 5.2, ry: -Math.PI * 0.22, y: 1.55 });
  for (const hs of [horse1, horse2]) {
    if (!hs) continue;
    hs.traverse(o => {
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        o.material.color.multiply(new THREE.Color(0x7e8a84)); // 做旧青石
        o.material.roughness = 0.9;
      }
    });
  }
  const ped1 = new THREE.Mesh(new THREE.BoxGeometry(3, 1.4, 3), altarMat);
  ped1.position.set(PLAT_C.x - 8.5, 0.85, PLAT_C.y - 5); ped1.castShadow = ped1.receiveShadow = true;
  const ped2 = ped1.clone(); ped2.position.x = PLAT_C.x + 8.5;
  R.add(ped1, ped2);
  place(R, 'gothic_statue', PLAT_C.x - 10.5, PLAT_C.y + 6, { size: 3.0, ry: Math.PI * 0.85, y: 1.5 });
  place(R, 'gothic_statue', PLAT_C.x + 10.5, PLAT_C.y + 6, { size: 3.0, ry: -Math.PI * 0.85, y: 1.5 });

  // 残碑
  buildStele(R, new THREE.Vector3(-5.5, 0, PLAT_C.y + 10.5), 0.3, '沉沙水府');
  buildStele(R, new THREE.Vector3(6.2, 0, PLAT_C.y + 11), -0.2, '卷帘旧地');

  // ----- 断裂石柱环 -----
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.15 + i * 0.24);
    const r = LAKE_R + 6 + (i % 2) * 3;
    const x = LAKE_C.x + Math.cos(a) * r, z = LAKE_C.y + Math.sin(a) * r;
    const broken = i % 3 !== 1;
    const h = broken ? 2.5 + Math.random() * 3 : 8 + Math.random() * 2;
    const col = buildColumn(h, wallTex);
    col.position.set(x, floorHeight(x, z) - 0.2, z);
    col.rotation.y = Math.random() * Math.PI;
    if (broken && i % 2 === 0) col.rotation.z = (Math.random() - 0.5) * 0.14;
    R.add(col);
    if (broken && Math.random() > 0.4) {
      // 倒下的柱段
      const seg = buildColumnSegment(2 + Math.random() * 2.4, wallTex);
      const sx = x + (Math.random() - 0.5) * 5, sz = z + 3 + Math.random() * 2;
      seg.position.set(sx, floorHeight(sx, sz) + 0.55, sz);
      seg.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.3, 0, Math.random() * Math.PI);
      R.add(seg);
    }
  }

  // ----- 悬空锁链 -----
  const chainAnchors = [
    [PLAT_C.x - 4, PLAT_C.y - 1, 12, true],
    [PLAT_C.x + 4.4, PLAT_C.y - 2, 12, true],
    [LAKE_C.x - 9, LAKE_C.y + 3, 30, false],
    [LAKE_C.x + 12, LAKE_C.y - 4, 32, false],
    [LAKE_C.x + 2, LAKE_C.y + 12, 26, false],
    [-18, 18, 28, false],
  ];
  for (const [cx, cz, links, toMonument] of chainAnchors) {
    const ch = buildChain(cx, cz, links, toMonument ? 3.2 : 1.6);
    R.add(ch.group);
    world.chains.push(ch);
  }

  // ----- 幡旗 -----
  const bannerSpots = [
    [PLAT_C.x - 12, PLAT_C.y - 1, '淨'],
    [PLAT_C.x + 12, PLAT_C.y - 1, '沙'],
    [PLAT_C.x - 6, PLAT_C.y + 12.5, '水'],
    [PLAT_C.x + 6.5, PLAT_C.y + 12.5, '府'],
  ];
  for (const [x, z, ch] of bannerSpots) {
    const b = buildBanner(ch);
    b.group.position.set(x, floorHeight(x, z), z);
    R.add(b.group);
    world.banners.push(b);
  }

  // ----- 火盆（可点燃交互） -----
  const brazierSpots = [
    { x: PLAT_C.x - 5.5, z: PLAT_C.y + 4.5, lit: true, ghost: true },
    { x: PLAT_C.x + 5.5, z: PLAT_C.y + 4.5, lit: true, ghost: true },
    { x: PLAT_C.x - 9, z: PLAT_C.y - 9.5, lit: false, ghost: true },
    { x: PLAT_C.x + 9, z: PLAT_C.y - 9.5, lit: false, ghost: true },
    { x: 14, z: 30, lit: true, ghost: false },
    { x: -13, z: 26, lit: false, ghost: false },
  ];
  for (const s of brazierSpots) {
    const y = floorHeight(s.x, s.z);
    const mesh = place(R, 'stone_fire_pit', s.x, s.z, { size: 1.7, y });
    const brazier = {
      pos: new THREE.Vector3(s.x, y + 0.55, s.z),
      lit: false, ghost: s.ghost, mesh,
      light: new THREE.PointLight(s.ghost ? 0x3fd8c0 : 0xff9a3c, 0, 17, 1.8),
      flame: null,
    };
    brazier.light.position.copy(brazier.pos).add(new THREE.Vector3(0, 0.7, 0));
    scene.add(brazier.light);
    world.braziers.push(brazier);
    world.interactables.push({
      type: 'brazier', pos: brazier.pos, radius: 2.6, brazier,
      prompt: s.ghost ? 'E · 点燃鬼火盆' : 'E · 点燃火盆',
      available: () => !brazier.lit,
    });
    if (s.lit) igniteBrazier(brazier);
  }
  world.igniteBrazier = igniteBrazier;

  // ----- 可破坏器物 -----
  const potIds = ['ceramic_vase_01', 'ceramic_vase_02', 'ceramic_vase_03', 'antique_ceramic_vase_01', 'jug_01'];
  const potSpots = [
    [PLAT_C.x - 11, PLAT_C.y + 9], [PLAT_C.x - 10.2, PLAT_C.y + 8.2], [PLAT_C.x + 11.4, PLAT_C.y + 8.8],
    [PLAT_C.x + 10.4, PLAT_C.y + 9.8], [PLAT_C.x - 2, PLAT_C.y - 8.6], [PLAT_C.x + 2.2, PLAT_C.y - 8.4],
    [-12, 20], [-11, 21.4], [13, 24], [14.2, 25], [16, 33], [-3, 36], [-4.4, 35.2],
    [LAKE_C.x - 16, LAKE_C.y + 14], [LAKE_C.x + 17, LAKE_C.y + 10],
  ];
  potSpots.forEach(([x, z], i) => {
    const id = potIds[i % potIds.length];
    const m = place(R, id, x, z, { size: 0.85 + (i % 3) * 0.28 });
    if (m) {
      world.destructibles.push({
        type: 'pot', mesh: m, hp: 1, radius: 1.0,
        pos: new THREE.Vector3(x, floorHeight(x, z) + 0.4, z),
        colorHex: id.includes('jug') ? 0x8a5f3f : 0x9a7a58,
        broken: false,
      });
    }
  });
  // 木桶
  const barrelSpots = [[3, 34], [4.6, 33.2], [-14.5, 30]];
  barrelSpots.forEach(([x, z]) => {
    const m = place(R, 'wooden_barrels_01', x, z, { size: 2.0 });
    if (m) world.destructibles.push({
      type: 'barrel', mesh: m, hp: 2, radius: 1.4,
      pos: new THREE.Vector3(x, floorHeight(x, z) + 0.5, z),
      colorHex: 0x6f5638, broken: false,
    });
  });

  // ----- 装饰散布 -----
  const boulderIds = ['namaqualand_boulder_02', 'namaqualand_boulder_03', 'namaqualand_boulder_05', 'coast_rocks_01', 'namaqualand_rocks_01', 'sand_rocks_small_01', 'namaqualand_stones_01'];
  for (let i = 0; i < 20; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 33 + Math.random() * 11;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x - PLAT_C.x, z - PLAT_C.y) < PLAT_R + 4) continue;
    if (Math.hypot(x, z - 33) < 9) continue; // 出生点走廊留空
    place(R, boulderIds[i % boulderIds.length], x, z, { size: 3 + Math.random() * 5, sink: 0.35 });
  }
  // 浅滩小石
  for (let i = 0; i < 8; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = LAKE_R - 3 + Math.random() * 7;
    const x = LAKE_C.x + Math.cos(a) * r, z = LAKE_C.y + Math.sin(a) * r;
    place(R, ['sand_rocks_small_01', 'namaqualand_stones_01'][i % 2], x, z, { size: 2.4 + Math.random() * 1.6, sink: 0.3 });
  }
  // 沉木
  place(R, 'dead_quiver_trunk', -8, 30, { size: 6.5, rz: 0.35, sink: 0.4 });
  place(R, 'dead_tree_trunk_02', 15, 18, { size: 5.5, rz: 0.15, sink: 0.5 });
  place(R, 'dry_branches_medium_01', 6, 28, { size: 3 });
  place(R, 'dry_branches_medium_01', -15, 14, { size: 3.4 });

  // 青铜器（祭坛周围）
  place(R, 'brass_pot_01', PLAT_C.x - 3.4, PLAT_C.y - 5.5, { size: 1.0, y: 1.5 });
  place(R, 'brass_pot_01', PLAT_C.x + 3.6, PLAT_C.y - 5.2, { size: 0.8, y: 1.5 });

  // 木灯笼（入口栈道）
  for (const [x, z] of [[-2.5, 40], [3, 40.5]]) {
    const lm = place(R, 'wooden_lantern_01', x, z, { size: 1.3 });
    const pl = new THREE.PointLight(0xffb45e, 14, 10, 2);
    pl.position.set(x, floorHeight(x, z) + 1.1, z);
    scene.add(pl);
    world.flames.push({ light: pl, base: 14, seed: Math.random() * 10 });
    if (lm) FX.addEmberFlame(new THREE.Vector3(x, floorHeight(x, z) + 0.95, z), 0.3);
  }

  // ----- 天光光柱 + 光尘 -----
  world.godrays.push(buildGodray(R, new THREE.Vector3(PLAT_C.x + 3, 0, PLAT_C.y + 1), 26, 3.2, 8.5));
  world.godrays.push(buildGodray(R, new THREE.Vector3(LAKE_C.x - 4, 0, LAKE_C.y + 6), 30, 2.4, 7));
  FX.addMotesInBox(new THREE.Vector3(PLAT_C.x + 3, 8, PLAT_C.y + 1), new THREE.Vector3(7, 16, 7), 40);
  FX.addMotesInBox(new THREE.Vector3(LAKE_C.x - 4, 9, LAKE_C.y + 6), new THREE.Vector3(6, 18, 6), 30);
  FX.addMotesInBox(new THREE.Vector3(0, 4, 0), new THREE.Vector3(70, 10, 70), 40);

  // 滴水
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 30;
    FX.addDrip(new THREE.Vector3(Math.cos(a) * r, 14 + Math.random() * 8, Math.sin(a) * r));
  }

  return world;

  // ===== 内部构建函数 =====

  function igniteBrazier(b) {
    if (b.lit) return;
    b.lit = true;
    b.light.intensity = b.ghost ? 26 : 20;
    b.flame = b.ghost ? FX.addGhostFlame(b.pos, 1.1) : FX.addEmberFlame(b.pos, 1.1);
    world.flames.push({ light: b.light, base: b.light.intensity, seed: Math.random() * 10 });
  }

  function buildColumn(h, texSet) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ ...texSet, roughness: 0.92, color: 0xa8aca6 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.3, 0.7, 10), mat);
    base.position.y = 0.35;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.85, h, 12), mat);
    shaft.position.y = 0.7 + h / 2;
    // 断口
    const shaftP = shaft.geometry.attributes.position;
    for (let i = 0; i < shaftP.count; i++) {
      if (shaftP.getY(i) > h * 0.42) {
        shaftP.setX(i, shaftP.getX(i) * (0.75 + Math.random() * 0.3));
        shaftP.setZ(i, shaftP.getZ(i) * (0.75 + Math.random() * 0.3));
        shaftP.setY(i, shaftP.getY(i) + (Math.random() - 0.5) * 0.4);
      }
    }
    shaft.geometry.computeVertexNormals();
    for (const m of [base, shaft]) { m.castShadow = m.receiveShadow = true; }
    g.add(base, shaft);
    return g;
  }

  function buildColumnSegment(len, texSet) {
    const mat = new THREE.MeshStandardMaterial({ ...texSet, roughness: 0.92, color: 0x9aa09a });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.74, len, 12), mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  function buildStele(root, pos, tilt, text) {
    const g = new THREE.Group();
    const tex = canvasTex(256, 512, (ctx, w, h) => {
      ctx.fillStyle = '#565c58'; ctx.fillRect(0, 0, w, h);
      // 风化噪点
      for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = `rgba(${30 + Math.random() * 40},${34 + Math.random() * 40},${30 + Math.random() * 36},${Math.random() * 0.25})`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 2 + Math.random() * 4);
      }
      ctx.textAlign = 'center';
      ctx.font = 'bold 74px "Songti SC", serif';
      const chars = text.split('');
      chars.forEach((c, i) => {
        const y = 105 + i * 105;
        ctx.fillStyle = 'rgba(20,24,22,0.85)';
        ctx.fillText(c, w / 2 + 2, y + 2);
        ctx.fillStyle = 'rgba(120,130,124,0.5)';
        ctx.fillText(c, w / 2 - 1, y - 1);
        ctx.fillStyle = 'rgba(34,40,36,0.9)';
        ctx.fillText(c, w / 2, y);
      });
    });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, color: 0xcfd4ce, ...{
      normalMap: textures['coral_stone_wall'].normalMap, aoMap: textures['coral_stone_wall'].aoMap } });
    mat.normalMap = mat.normalMap.clone(); mat.normalMap.repeat.set(1, 2); mat.normalMap.needsUpdate = true;
    const stele = new THREE.Mesh(new THREE.BoxGeometry(1.7, 3.6, 0.42), mat);
    stele.position.y = 2.0;
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.7, 1.1), new THREE.MeshStandardMaterial({ ...prepTexSet('coral_stone_wall', 1), color: 0x9aa09a, roughness: 0.95 }));
    base.position.y = 0.35;
    for (const m of [stele, base]) { m.castShadow = m.receiveShadow = true; }
    g.add(base, stele);
    g.position.set(pos.x, floorHeight(pos.x, pos.z), pos.z);
    g.rotation.set((Math.random() - 0.5) * 0.06, Math.random() * Math.PI * 0.3 - 0.1, tilt * 0.35);
    root.add(g);
  }

  function buildGiantSpade() {
    // 巨型降妖宝杖纪念碑：石化的月牙铲插在祭坛
    const g = new THREE.Group();
    const stoneMat = new THREE.MeshStandardMaterial({ ...prepTexSet('coral_stone_wall', 1.4), color: 0xb4b8b2, roughness: 0.85, metalness: 0.08 });
    const glowMat = new THREE.MeshStandardMaterial({ color: 0x2a6a66, emissive: 0x2fd8c0, emissiveIntensity: 1.5, roughness: 0.5 });

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 9.5, 10), stoneMat);
    pole.position.y = 4.75;
    g.add(pole);

    // 月牙头（Extrude 弯月形）
    const shape = new THREE.Shape();
    const R1 = 2.1, R2 = 1.5;
    shape.absarc(0, 0, R1, Math.PI * 0.08, Math.PI * 0.92, false);
    shape.absarc(0, 0.75, R2, Math.PI * 0.9, Math.PI * 0.1, true);
    const cres = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.07 }), stoneMat);
    cres.position.set(0, 9.6, -0.11);
    g.add(cres);

    // 符文光环
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.07, 10, 40), glowMat);
    ring.position.y = 9.85;
    g.add(ring);
    world.monumentRing = ring;

    const rl = new THREE.PointLight(0x2fd8c0, 18, 16, 1.9);
    rl.position.set(0, 9.8, 0);
    g.add(rl);
    world.flames.push({ light: rl, base: 18, seed: 3.3 });

    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  function buildChain(cx, cz, nLinks, thick) {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x3c3f42, roughness: 0.55, metalness: 0.85 });
    const linkGeo = new THREE.TorusGeometry(0.26 * thick, 0.07 * thick, 8, 14);
    const topY = 24 - Math.hypot(cx, cz) * 0.06;
    const group2 = new THREE.Group(); // 摆动锚点在顶端
    group2.position.set(cx, topY, cz);
    for (let i = 0; i < nLinks; i++) {
      const link = new THREE.Mesh(linkGeo, mat);
      link.position.y = -i * 0.42 * thick;
      link.rotation.y = (i % 2) * Math.PI / 2;
      link.rotation.x = Math.PI / 2 * 0.06 * Math.sin(i);
      link.castShadow = i < 8;
      group2.add(link);
    }
    group.add(group2);
    return { group, swing: group2, seed: Math.random() * 10, amp: 0.05 + Math.random() * 0.05, impulse: 0 };
  }

  function buildBanner(charText) {
    const group = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2e2a24, roughness: 0.85 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 6.4, 8), poleMat);
    pole.position.y = 3.2;
    pole.castShadow = true;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 6), poleMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(0.62, 6.1, 0);
    group.add(pole, arm);

    const tex = canvasTex(128, 384, (ctx, w, h) => {
      ctx.fillStyle = '#101b1e'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(90,190,180,0.75)';
      ctx.lineWidth = 3;
      ctx.strokeRect(9, 9, w - 18, h - 18);
      ctx.textAlign = 'center';
      ctx.font = 'bold 84px "Songti SC", serif';
      ctx.fillStyle = 'rgba(140,225,212,0.92)';
      ctx.fillText(charText, w / 2, h * 0.42);
      ctx.font = '25px "Songti SC", serif';
      ctx.fillStyle = 'rgba(110,170,164,0.6)';
      '沉沙镇河'.split('').forEach((c, i) => ctx.fillText(c, w / 2, h * 0.62 + i * 30));
    });
    const W = 1.24, H = 3.6, SX = 6, SY = 14;
    const cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H, SX, SY),
      new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9, transparent: true })
    );
    cloth.position.set(0.62, 6.1 - H / 2 - 0.06, 0);
    cloth.castShadow = true;
    group.add(cloth);
    return { group, cloth, base: cloth.geometry.attributes.position.array.slice(), seed: Math.random() * 10, W, H, SX, SY };
  }

  function buildGodray(root, at, height, r1, r2) {
    const geo = new THREE.CylinderGeometry(r1, r2, height, 24, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uOp: { value: 0.16 } },
      vertexShader: `
        varying vec2 vUv; varying vec3 vPos;
        void main(){ vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform float uOp;
        varying vec2 vUv; varying vec3 vPos;
        void main(){
          float edge = sin(vUv.x * 3.14159);
          float v = pow(vUv.y, 1.6);
          float flick = 0.85 + 0.15 * sin(uTime * 0.7 + vUv.x * 12.0);
          vec3 col = vec3(0.55, 0.85, 0.82);
          gl_FragColor = vec4(col, uOp * edge * v * flick);
        }`,
    });
    const cone = new THREE.Mesh(geo, mat);
    cone.position.set(at.x, height / 2 + 1, at.z);
    cone.rotation.y = Math.random();
    root.add(cone);
    return { mesh: cone, mat };
  }
}

// ---------- 每帧更新 ----------
const _v = new THREE.Vector3();
export function updateWorld(G, dt) {
  const w = G.world;
  if (!w) return;
  const t = G.time;

  if (w.water) w.water.material.uniforms.time.value = t * 0.5;
  if (w.caustics) {
    w.caustics.material.map.offset.set(Math.sin(t * 0.05) * 0.2, t * 0.014);
    w.caustics.material.opacity = 0.13 + Math.sin(t * 1.7) * 0.035;
  }

  // 锁链摆动
  for (const ch of w.chains) {
    ch.impulse *= Math.max(0, 1 - dt * 1.2);
    const a = ch.amp + ch.impulse;
    ch.swing.rotation.x = Math.sin(t * 0.5 + ch.seed) * a;
    ch.swing.rotation.z = Math.cos(t * 0.42 + ch.seed * 1.7) * a * 0.8;
  }

  // 幡旗布料波动
  for (const b of w.banners) {
    const p = b.cloth.geometry.attributes.position;
    const base = b.base;
    for (let i = 0; i < p.count; i++) {
      const bx = base[i * 3], by = base[i * 3 + 1];
      const hang = (b.H / 2 - by) / b.H; // 0顶 1底
      const wave = Math.sin(t * 2.1 + b.seed + by * 2.2 + bx * 1.5) * 0.16
                 + Math.sin(t * 3.7 + b.seed * 2 + by * 4.1) * 0.06;
      p.setZ(i, wave * hang * hang * 2.2);
      p.setX(i, bx + Math.sin(t * 1.2 + b.seed + by) * 0.05 * hang);
    }
    p.needsUpdate = true;
    b.cloth.geometry.computeVertexNormals();
  }

  // 火光闪烁
  for (const f of w.flames) {
    f.light.intensity = f.base * (0.82 + Math.sin(t * 9 + f.seed) * 0.1 + Math.sin(t * 23 + f.seed * 2.7) * 0.08);
  }

  // 光柱
  for (const g of w.godrays) g.mat.uniforms.uTime.value = t;

  // 纪念碑光环
  if (w.monumentRing) {
    w.monumentRing.rotation.z = t * 0.4;
    w.monumentRing.material.emissiveIntensity = 1.2 + Math.sin(t * 2.2) * 0.5;
  }
}
