// 粒子特效引擎：鬼火 / 水花 / 尘土 / 火星 / 碎片 / 漂浮光尘 / 滴水
import * as THREE from 'three';

const MAX_ADD = 4000;   // 加法混合粒子（火、光、火星）
const MAX_ALPHA = 3000; // 普通混合粒子（尘、水花）

function makePointsSystem(max, additive) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  const sz = new Float32Array(max);
  const op = new Float32Array(max);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  geo.setAttribute('aOpacity', new THREE.BufferAttribute(op, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {},
    vertexShader: `
      attribute vec3 aColor; attribute float aSize; attribute float aOpacity;
      varying vec3 vColor; varying float vOp;
      void main() {
        vColor = aColor; vOp = aOpacity;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (240.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vColor; varying float vOp;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        float a = smoothstep(0.5, 0.05, d) * vOp;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor, a);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return {
    points, max,
    // 粒子数据
    px: pos, cols: col, sizes: sz, ops: op,
    vx: new Float32Array(max), vy: new Float32Array(max), vz: new Float32Array(max),
    life: new Float32Array(max), maxLife: new Float32Array(max),
    grav: new Float32Array(max), drag: new Float32Array(max),
    shrink: new Float32Array(max), fadeIn: new Float32Array(max),
    baseSize: new Float32Array(max), baseOp: new Float32Array(max),
    r: new Float32Array(max), g: new Float32Array(max), b: new Float32Array(max),
    r2: new Float32Array(max), g2: new Float32Array(max), b2: new Float32Array(max),
    head: 0, active: 0,
  };
}

let ADD = null, ALPHA = null;
const emitters = [];   // 发射器 {rate, acc, fn, alive, ttl?, state?}
const rings = [];      // 冲击环池
const arcs = [];       // 挥砍光弧池
const dmgNums = [];    // 伤害数字池
let scene = null;
let debrisPool = [];

export function initFX(sceneRef) {
  scene = sceneRef;
  ADD = makePointsSystem(MAX_ADD, true);
  ALPHA = makePointsSystem(MAX_ALPHA, false);
  scene.add(ADD.points, ALPHA.points);

  // 冲击环池（额定 6 个同时存在）
  const ringGeo = new THREE.TorusGeometry(1, 0.045, 8, 48);
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0x7fe8d8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    scene.add(m);
    rings.push({ mesh: m, t: 99, dur: 1, maxR: 5 });
  }

  // 挥砍光弧池
  const arcTex = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const g = c.getContext('2d');
    g.translate(128, 118);
    for (let i = 0; i < 40; i++) {
      const a0 = -Math.PI * 0.85 + (i / 40) * Math.PI * 0.7;
      g.strokeStyle = `rgba(210,255,245,${0.02 + 0.9 * Math.pow(Math.sin((i / 40) * Math.PI), 2)})`;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(0, 0, 100 - i * 0.4, a0, a0 + Math.PI * 0.16);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    return t;
  })();
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 1.3),
      new THREE.MeshBasicMaterial({ map: arcTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    m.visible = false;
    scene.add(m);
    arcs.push({ mesh: m, t: 99, dur: 0.2 });
  }

  // 伤害数字池（Sprite）
  for (let i = 0; i < 14; i++) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const tex = new THREE.CanvasTexture(c);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false }));
    sp.scale.set(1.1, 0.55, 1);
    sp.visible = false;
    scene.add(sp);
    dmgNums.push({ sp, tex, canvas: c, t: 99, dur: 0.8, vy: 0 });
  }

  // 碎片池
  const geos = [
    new THREE.TetrahedronGeometry(0.09),
    new THREE.DodecahedronGeometry(0.07),
    new THREE.BoxGeometry(0.1, 0.06, 0.08),
  ];
  for (let i = 0; i < 60; i++) {
    const m = new THREE.Mesh(geos[i % 3], new THREE.MeshStandardMaterial({ color: 0x8a6f52, roughness: 0.9 }));
    m.visible = false; m.castShadow = true;
    scene.add(m);
    debrisPool.push({ mesh: m, v: new THREE.Vector3(), rv: new THREE.Vector3(), life: 0 });
  }
}

function spawn(S, o) {
  const i = S.head; S.head = (S.head + 1) % S.max;
  S.px[i * 3] = o.x; S.px[i * 3 + 1] = o.y; S.px[i * 3 + 2] = o.z;
  S.vx[i] = o.vx || 0; S.vy[i] = o.vy || 0; S.vz[i] = o.vz || 0;
  S.life[i] = S.maxLife[i] = o.life || 1;
  S.grav[i] = o.grav || 0; S.drag[i] = o.drag ?? 0.5;
  S.baseSize[i] = o.size || 1; S.shrink[i] = o.shrink ?? 1;
  S.baseOp[i] = o.op ?? 1; S.fadeIn[i] = o.fadeIn || 0.05;
  S.r[i] = o.c1.r; S.g[i] = o.c1.g; S.b[i] = o.c1.b;
  const c2 = o.c2 || o.c1;
  S.r2[i] = c2.r; S.g2[i] = c2.g; S.b2[i] = c2.b;
}

function updateSystem(S, dt) {
  for (let i = 0; i < S.max; i++) {
    if (S.life[i] <= 0) { S.ops[i] = 0; continue; }
    S.life[i] -= dt;
    if (S.life[i] <= 0) { S.ops[i] = 0; S.sizes[i] = 0; continue; }
    const t = 1 - S.life[i] / S.maxLife[i]; // 0→1
    const dragF = Math.max(0, 1 - S.drag[i] * dt);
    S.vx[i] *= dragF; S.vz[i] *= dragF;
    S.vy[i] = S.vy[i] * dragF - S.grav[i] * dt;
    S.px[i * 3] += S.vx[i] * dt;
    S.px[i * 3 + 1] += S.vy[i] * dt;
    S.px[i * 3 + 2] += S.vz[i] * dt;
    const fadeIn = Math.min(1, t / Math.max(0.01, S.fadeIn[i]));
    const fadeOut = Math.min(1, (1 - t) / 0.35);
    S.ops[i] = S.baseOp[i] * fadeIn * fadeOut;
    S.sizes[i] = S.baseSize[i] * (1 - (1 - S.shrink[i]) * t);
    S.cols[i * 3] = S.r[i] + (S.r2[i] - S.r[i]) * t;
    S.cols[i * 3 + 1] = S.g[i] + (S.g2[i] - S.g[i]) * t;
    S.cols[i * 3 + 2] = S.b[i] + (S.b2[i] - S.b[i]) * t;
  }
  S.points.geometry.attributes.position.needsUpdate = true;
  S.points.geometry.attributes.aColor.needsUpdate = true;
  S.points.geometry.attributes.aSize.needsUpdate = true;
  S.points.geometry.attributes.aOpacity.needsUpdate = true;
}

const C = (h) => new THREE.Color(h);
const COL = {
  ghost1: C(0x59e6c8), ghost2: C(0x0d5a68),
  ember1: C(0xffc46b), ember2: C(0xa83a12),
  spark1: C(0xffe9b0), spark2: C(0xc25a1e),
  dust1: C(0x6b6154), dust2: C(0x3a352c),
  splash1: C(0xbfe3e8), splash2: C(0x5d8a96),
  mote1: C(0x9fd8c8), mote2: C(0x3d6e66),
  blood1: C(0x7de0c0), blood2: C(0x1a4a44), // 妖异绿血
};

// ---------- 持续发射器 ----------
export function addGhostFlame(pos, scale = 1) {
  const e = {
    alive: true, rate: 46 * scale, acc: 0, pos,
    fn: () => spawn(ADD, {
      x: pos.x + (Math.random() - 0.5) * 0.34 * scale,
      y: pos.y + Math.random() * 0.08,
      z: pos.z + (Math.random() - 0.5) * 0.34 * scale,
      vx: (Math.random() - 0.5) * 0.22, vy: 0.85 + Math.random() * 0.9 * scale, vz: (Math.random() - 0.5) * 0.22,
      life: 0.55 + Math.random() * 0.65, size: (0.75 + Math.random() * 0.7) * scale,
      shrink: 0.15, op: 0.85, grav: -0.25, drag: 0.6,
      c1: COL.ghost1, c2: COL.ghost2,
    }),
  };
  emitters.push(e);
  return e;
}

export function addEmberFlame(pos, scale = 1) {
  const e = {
    alive: true, rate: 40 * scale, acc: 0, pos,
    fn: () => spawn(ADD, {
      x: pos.x + (Math.random() - 0.5) * 0.3 * scale,
      y: pos.y + Math.random() * 0.06,
      z: pos.z + (Math.random() - 0.5) * 0.3 * scale,
      vx: (Math.random() - 0.5) * 0.2, vy: 0.8 + Math.random() * 0.8 * scale, vz: (Math.random() - 0.5) * 0.2,
      life: 0.5 + Math.random() * 0.6, size: (0.7 + Math.random() * 0.6) * scale,
      shrink: 0.12, op: 0.9, grav: -0.3, drag: 0.6,
      c1: COL.ember1, c2: COL.ember2,
    }),
  };
  emitters.push(e);
  return e;
}

export function addDrip(pos) {
  const e = {
    alive: true, rate: 0.4 + Math.random() * 0.5, acc: Math.random() * 2, pos,
    fn: () => spawn(ALPHA, {
      x: pos.x, y: pos.y, z: pos.z,
      vy: -0.5, life: 1.6, size: 0.28, shrink: 0.9, op: 0.7,
      grav: 9.5, drag: 0, c1: COL.splash1, c2: COL.splash2,
    }),
  };
  emitters.push(e);
  return e;
}

export function addMotesInBox(center, size, count = 60) {
  const e = {
    alive: true, rate: count / 6, acc: 0, pos: center,
    fn: () => spawn(ADD, {
      x: center.x + (Math.random() - 0.5) * size.x,
      y: center.y + (Math.random() - 0.5) * size.y,
      z: center.z + (Math.random() - 0.5) * size.z,
      vx: (Math.random() - 0.5) * 0.1, vy: 0.02 + Math.random() * 0.07, vz: (Math.random() - 0.5) * 0.1,
      life: 4 + Math.random() * 4, size: 0.14 + Math.random() * 0.2,
      shrink: 1, op: 0.35, grav: 0, drag: 0.05, fadeIn: 0.3,
      c1: COL.mote1, c2: COL.mote2,
    }),
  };
  emitters.push(e);
  return e;
}

// ---------- 爆发 ----------
export function burstSplash(pos, n = 14, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * power;
    spawn(ALPHA, {
      x: pos.x, y: pos.y + 0.03, z: pos.z,
      vx: Math.cos(a) * r * 1.6, vy: (1.2 + Math.random() * 1.8) * power, vz: Math.sin(a) * r * 1.6,
      life: 0.5 + Math.random() * 0.4, size: 0.3 + Math.random() * 0.35,
      shrink: 0.5, op: 0.75, grav: 7.5, drag: 0.4,
      c1: COL.splash1, c2: COL.splash2,
    });
  }
}

export function burstDust(pos, n = 10, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random();
    spawn(ALPHA, {
      x: pos.x + Math.cos(a) * 0.15, y: pos.y + 0.05, z: pos.z + Math.sin(a) * 0.15,
      vx: Math.cos(a) * r * 1.2 * power, vy: 0.3 + Math.random() * 0.7 * power, vz: Math.sin(a) * r * 1.2 * power,
      life: 0.6 + Math.random() * 0.7, size: 0.5 + Math.random() * 0.8,
      shrink: 2.2, op: 0.4, grav: 0.4, drag: 1.6, fadeIn: 0.15,
      c1: COL.dust1, c2: COL.dust2,
    });
  }
}

export function burstSparks(pos, n = 18, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.2) * Math.PI * 0.6;
    const sp = (2.5 + Math.random() * 4) * power;
    spawn(ADD, {
      x: pos.x, y: pos.y, z: pos.z,
      vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp + 1, vz: Math.sin(a) * Math.cos(e) * sp,
      life: 0.25 + Math.random() * 0.35, size: 0.18 + Math.random() * 0.22,
      shrink: 0.3, op: 1, grav: 6, drag: 1.2, fadeIn: 0.01,
      c1: COL.spark1, c2: COL.spark2,
    });
  }
}

export function burstGhostHit(pos, n = 22, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.3) * Math.PI * 0.7;
    const sp = (1.8 + Math.random() * 3.2) * power;
    spawn(ADD, {
      x: pos.x, y: pos.y, z: pos.z,
      vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp + 0.8, vz: Math.sin(a) * Math.cos(e) * sp,
      life: 0.3 + Math.random() * 0.4, size: 0.3 + Math.random() * 0.4,
      shrink: 0.25, op: 0.95, grav: 2.5, drag: 1.5, fadeIn: 0.01,
      c1: COL.blood1, c2: COL.blood2,
    });
  }
}

// 挥砍光弧：在命中点朝随机滚转角闪现
export function slashArc(pos, facing, heavy = false) {
  const a = arcs.reduce((x, y) => (x.t / x.dur > y.t / y.dur ? x : y));
  a.mesh.position.copy(pos);
  a.mesh.rotation.set(0, facing + Math.PI, (Math.random() - 0.5) * 1.8);
  a.mesh.scale.setScalar(heavy ? 1.5 : 1.0);
  a.mesh.material.color.setHex(heavy ? 0xcfffe8 : 0x9fe8dc);
  a.t = 0; a.dur = heavy ? 0.24 : 0.17;
  a.mesh.visible = true;
}

// 伤害数字：命中点上浮
export function damageNumber(pos, dmg, heavy = false) {
  const d = dmgNums.reduce((x, y) => (x.t / x.dur > y.t / y.dur ? x : y));
  const g = d.canvas.getContext('2d');
  g.clearRect(0, 0, 128, 64);
  g.font = `bold ${heavy ? 44 : 34}px "Songti SC", serif`;
  g.textAlign = 'center';
  g.strokeStyle = 'rgba(10,20,18,0.9)';
  g.lineWidth = 6;
  g.strokeText(String(Math.round(dmg)), 64, 46);
  g.fillStyle = heavy ? '#ffd98a' : '#d8f4ea';
  g.fillText(String(Math.round(dmg)), 64, 46);
  d.tex.needsUpdate = true;
  d.sp.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.4, (Math.random() - 0.5) * 0.5));
  d.sp.scale.set(heavy ? 1.5 : 1.05, heavy ? 0.75 : 0.52, 1);
  d.t = 0; d.dur = 0.85; d.vy = 1.6;
  d.sp.visible = true;
}

// 冲击环（扩散光环）
export function ringShock(pos, { maxR = 5, dur = 0.55, color = 0x7fe8d8, y = 0.12 } = {}) {
  const r = rings.reduce((a, b) => (a.t / a.dur > b.t / b.dur ? a : b));
  r.mesh.material.color.setHex(color);
  r.mesh.position.set(pos.x, pos.y + y, pos.z);
  r.mesh.visible = true;
  r.t = 0; r.dur = dur; r.maxR = maxR;
}

// 沙水龙卷（跟随 posRef 的上升螺旋，ttl 秒后自动结束）
export function spawnSpiral(posRef, { ttl = 1.3, radius = 1.6, height = 3.2, rate = 220, ghost = true } = {}) {
  const e = {
    alive: true, rate, acc: 0, ttl, state: { ang: Math.random() * Math.PI * 2 },
    fn: (self) => {
      self.state.ang += 0.55;
      const a = self.state.ang;
      const h = Math.random();
      const r = radius * (0.5 + h * 0.8);
      spawn(ADD, {
        x: posRef.x + Math.cos(a) * r,
        y: posRef.y + 0.15 + h * height,
        z: posRef.z + Math.sin(a) * r,
        vx: -Math.sin(a) * 2.4, vy: 1.6 + h * 1.5, vz: Math.cos(a) * 2.4,
        life: 0.35 + Math.random() * 0.35, size: 0.4 + Math.random() * 0.5,
        shrink: 0.25, op: 0.85, grav: 0.5, drag: 0.7, fadeIn: 0.03,
        c1: ghost ? COL.ghost1 : COL.dust1, c2: ghost ? COL.ghost2 : COL.dust2,
      });
      if (Math.random() < 0.3) spawn(ALPHA, {
        x: posRef.x + Math.cos(a) * r * 1.15, y: posRef.y + 0.1 + h * height * 0.6, z: posRef.z + Math.sin(a) * r * 1.15,
        vx: -Math.sin(a) * 1.8, vy: 1, vz: Math.cos(a) * 1.8,
        life: 0.5, size: 0.6 + Math.random() * 0.6, shrink: 1.8, op: 0.35, grav: 0.3, drag: 1, fadeIn: 0.1,
        c1: COL.dust1, c2: COL.dust2,
      });
    },
  };
  emitters.push(e);
  return e;
}

// 崩沙·天坠 落地冲击
export function burstSlam(pos) {
  ringShock(pos, { maxR: 6.5, dur: 0.6, color: 0x9fe8d0 });
  ringShock(pos, { maxR: 3.6, dur: 0.42, color: 0xd8c9a0, y: 0.06 });
  // 环形溅射（沙石+妖气）
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2;
    const sp = 5 + Math.random() * 4;
    spawn(ADD, {
      x: pos.x + Math.cos(a) * 0.5, y: pos.y + 0.1, z: pos.z + Math.sin(a) * 0.5,
      vx: Math.cos(a) * sp, vy: 1 + Math.random() * 2.6, vz: Math.sin(a) * sp,
      life: 0.4 + Math.random() * 0.35, size: 0.45 + Math.random() * 0.5,
      shrink: 0.3, op: 0.9, grav: 5, drag: 1.4, fadeIn: 0.01,
      c1: COL.ghost1, c2: COL.ghost2,
    });
  }
  // 中央土柱
  for (let i = 0; i < 26; i++) {
    spawn(ALPHA, {
      x: pos.x + (Math.random() - 0.5) * 0.8, y: pos.y, z: pos.z + (Math.random() - 0.5) * 0.8,
      vx: (Math.random() - 0.5) * 1.5, vy: 3.5 + Math.random() * 3.5, vz: (Math.random() - 0.5) * 1.5,
      life: 0.6 + Math.random() * 0.5, size: 0.7 + Math.random() * 0.9,
      shrink: 2.0, op: 0.5, grav: 6, drag: 0.8, fadeIn: 0.04,
      c1: COL.dust1, c2: COL.dust2,
    });
  }
  burstDebris(pos, 0x6a6a62, 10);
  burstSparks(pos, 20, 1.4);
}

// 妖相怒吼光环（跟随引用位置）
export function spawnAura(posRef, ttl = 6) {
  ringShock(posRef, { maxR: 4, dur: 0.7, color: 0x59e6c8 });
  const e = {
    alive: true, rate: 60, acc: 0, ttl,
    fn: () => {
      const a = Math.random() * Math.PI * 2;
      const r = 0.55 + Math.random() * 0.35;
      spawn(ADD, {
        x: posRef.x + Math.cos(a) * r, y: posRef.y + 0.1 + Math.random() * 0.3, z: posRef.z + Math.sin(a) * r,
        vx: Math.cos(a) * 0.3, vy: 1.4 + Math.random() * 1.2, vz: Math.sin(a) * 0.3,
        life: 0.6 + Math.random() * 0.5, size: 0.3 + Math.random() * 0.35,
        shrink: 0.2, op: 0.7, grav: -0.4, drag: 0.8, fadeIn: 0.08,
        c1: COL.ghost1, c2: COL.ghost2,
      });
    },
  };
  emitters.push(e);
  return e;
}

// 技能：怒涛·沉沙 环形水沙冲击
export function burstSkillWave(pos, radius = 5) {
  ringShock(pos, { maxR: radius + 1.5, dur: 0.6, color: 0x7fe8d8 });
  const n = 140;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.1;
    const sp = 6 + Math.random() * 3;
    spawn(ADD, {
      x: pos.x + Math.cos(a) * 0.6, y: pos.y + 0.15 + Math.random() * 0.4, z: pos.z + Math.sin(a) * 0.6,
      vx: Math.cos(a) * sp, vy: 1.2 + Math.random() * 2.2, vz: Math.sin(a) * sp,
      life: 0.5 + Math.random() * 0.45, size: 0.5 + Math.random() * 0.6,
      shrink: 0.3, op: 0.9, grav: 4, drag: 1.3, fadeIn: 0.02,
      c1: COL.ghost1, c2: COL.ghost2,
    });
  }
  burstDust(pos, 30, 2.2);
  burstSplash(pos, 26, 2.0);
}

// 碎片（陶罐等）
export function burstDebris(pos, colorHex = 0x9a7a58, n = 8) {
  let used = 0;
  for (const d of debrisPool) {
    if (d.life > 0) continue;
    d.mesh.material.color.setHex(colorHex);
    d.mesh.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.3, Math.random() * 0.3, (Math.random() - 0.5) * 0.3));
    const a = Math.random() * Math.PI * 2;
    d.v.set(Math.cos(a) * (1 + Math.random() * 2), 2 + Math.random() * 2.5, Math.sin(a) * (1 + Math.random() * 2));
    d.rv.set(Math.random() * 8, Math.random() * 8, Math.random() * 8);
    d.life = 2.2 + Math.random();
    d.groundY = pos.y - 0.2;
    d.mesh.visible = true;
    const s = 0.6 + Math.random() * 1.1;
    d.mesh.scale.set(s, s, s);
    if (++used >= n) break;
  }
}

export function updateFX(G, dt) {
  if (!ADD) return;
  for (let i = emitters.length - 1; i >= 0; i--) {
    const e = emitters[i];
    if (e.ttl != null) { e.ttl -= dt; if (e.ttl <= 0) e.alive = false; }
    if (!e.alive) { emitters.splice(i, 1); continue; }
    e.acc += e.rate * dt;
    let guard = 60;
    while (e.acc >= 1 && guard-- > 0) { e.fn(e); e.acc -= 1; }
  }
  // 挥砍光弧
  for (const a of arcs) {
    if (a.t >= a.dur) { a.mesh.visible = false; continue; }
    a.t += dt;
    const k = Math.min(1, a.t / a.dur);
    a.mesh.material.opacity = 0.95 * (1 - k * k);
    a.mesh.scale.multiplyScalar(1 + dt * 5);
  }
  // 伤害数字
  for (const d of dmgNums) {
    if (d.t >= d.dur) { d.sp.visible = false; continue; }
    d.t += dt;
    const k = Math.min(1, d.t / d.dur);
    d.sp.position.y += d.vy * dt;
    d.vy *= (1 - dt * 2.5);
    d.sp.material.opacity = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
  }
  // 冲击环
  for (const r of rings) {
    if (r.t >= r.dur) continue;
    r.t += dt;
    const k = Math.min(1, r.t / r.dur);
    const rad = r.maxR * (1 - Math.pow(1 - k, 2.2));
    r.mesh.scale.set(rad, rad, rad);
    r.mesh.material.opacity = 0.85 * (1 - k);
    r.mesh.visible = r.t < r.dur;
  }
  updateSystem(ADD, dt);
  updateSystem(ALPHA, dt);

  for (const d of debrisPool) {
    if (d.life <= 0) continue;
    d.life -= dt;
    if (d.life <= 0) { d.mesh.visible = false; continue; }
    d.v.y -= 9.8 * dt;
    d.mesh.position.addScaledVector(d.v, dt);
    d.mesh.rotation.x += d.rv.x * dt; d.mesh.rotation.y += d.rv.y * dt;
    if (d.mesh.position.y < (d.groundY ?? 0)) {
      d.mesh.position.y = d.groundY ?? 0;
      d.v.y *= -0.35; d.v.x *= 0.6; d.v.z *= 0.6;
      d.rv.multiplyScalar(0.5);
    }
    if (d.life < 0.5) d.mesh.scale.multiplyScalar(1 - dt * 2);
  }
}
