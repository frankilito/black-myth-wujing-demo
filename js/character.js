// 悟净角色：Mixamo castle_guard 骨架 + 苦行僧材质改造 + 月牙铲 + 动画状态机
import * as THREE from 'three';
import { charFBX, bruteFBX, anims, normalizeClip } from './assets.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Mixamo FBX 单位是 cm，模型 ~180cm
const CHAR_SCALE = 0.011;

export function createWujinModel() {
  const model = SkeletonUtils.clone(bruteFBX);
  model.scale.setScalar(CHAR_SCALE);

  // 壮汉半妖化：青灰皮肤压色 + 隐藏自带战斧
  model.traverse(o => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = true;
      o.receiveShadow = false;
      if (/BattleAxe/i.test(o.name)) { o.visible = false; return; }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const out = mats.map(m => {
        const nm = new THREE.MeshStandardMaterial({
          map: m.map || null,
          normalMap: m.normalMap || null,
          color: new THREE.Color(0x87939c),   // 半妖青灰
          roughness: 0.72,
          metalness: 0.06,
          envMapIntensity: 0.5,
          transparent: m.transparent || false,
          opacity: m.opacity ?? 1,
        });
        if (nm.map) nm.map.colorSpace = THREE.SRGBColorSpace;
        return nm;
      });
      o.material = Array.isArray(o.material) ? out : out[0];
    }
  });

  // 骨骼引用：以最大 SkinnedMesh（身体）所属骨架为准，规避同名多骨架
  let bodyMesh = null;
  model.traverse(o => {
    if (o.isSkinnedMesh && (!bodyMesh || o.geometry.attributes.position.count > bodyMesh.geometry.attributes.position.count)) bodyMesh = o;
  });
  const bones = {};
  if (bodyMesh) for (const b of bodyMesh.skeleton.bones) bones[b.name] = b;
  else model.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const handR = bones['RightHand'] || bones['mixamorigRightHand'];
  const spine = bones['Spine1'] || bones['mixamorigSpine1'];
  const head = bones['Head'] || bones['mixamorigHead'];

  let mane = null;
  if (head) {
    const hat = buildWujinHat();
    head.add(hat.group);
    hat.group.scale.setScalar((1 / CHAR_SCALE) * 0.01);
    mane = hat;
  }

  // 月牙铲（降妖宝杖）绑右手
  const spade = buildSpade();
  if (handR) {
    handR.add(spade);
    // 骨骼空间随根节点缩放(0.011)，反缩放使武器保持米制尺寸
    spade.scale.setScalar(1 / CHAR_SCALE);
    spade.position.set(0, 8, 2);
    spade.rotation.set(0.25, 0, -Math.PI / 2);
  }

  // 骷髅念珠
  if (spine) {
    const beads = buildSkullBeads();
    spine.add(beads);
    beads.scale.setScalar(1 / CHAR_SCALE);
    beads.position.set(0, -3, 13);
  }

  return { model, bones, spade, mane };
}

// 将权重主要绑在 Head 骨上的顶点塌缩到颈部一点（视觉上移除头盔/头）
function hideHelmet(model, headBone) {
  if (!headBone) return;
  model.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const headIdx = o.skeleton.bones.indexOf(headBone);
    if (headIdx < 0) return;
    o.geometry = o.geometry.clone(); // clone 共享几何，避免影响敌人模型
    // 颈顶塌缩点：从绑定矩阵取 Head 骨绑定位置
    const bindInv = o.skeleton.boneInverses[headIdx];
    const bind = new THREE.Matrix4().copy(bindInv).invert();
    const hx = bind.elements[12], hy = bind.elements[13], hz = bind.elements[14];
    const geo = o.geometry;
    const pos = geo.attributes.position;
    const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        if (si.getComponent(i, k) === headIdx) w += sw.getComponent(i, k);
      }
      if (w > 0.55) pos.setXYZ(i, hx, hy - 2, hz);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  });
}

// 斗笠 + 虬髯：壮汉行者头饰（单位：骨骼空间 cm，Head 骨 +Y 上 +Z 前）
function buildWujinHat() {
  const group = new THREE.Group();
  group.name = 'wujinHead';

  const hairDark = new THREE.MeshStandardMaterial({ color: 0x2e1710, roughness: 0.88 });
  const hairMid = new THREE.MeshStandardMaterial({ color: 0x47221a, roughness: 0.84 });

  // 斗笠：竹编纹理（Canvas 放射篾条 + 同心圈）
  const straw = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#6b5838'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(60,44,22,0.55)';
    for (let i = 0; i < 64; i++) {  // 放射篾条
      g.lineWidth = 1 + (i % 3 === 0 ? 1 : 0);
      g.beginPath(); g.moveTo(128, 128);
      const a = (i / 64) * Math.PI * 2;
      g.lineTo(128 + Math.cos(a) * 128, 128 + Math.sin(a) * 128); g.stroke();
    }
    g.strokeStyle = 'rgba(112,88,50,0.7)';
    for (let r = 12; r < 128; r += 9) { g.lineWidth = 2; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push(new THREE.Vector2(Math.sin(t * Math.PI / 2) * 35, (1 - t) * 12 - t * 3.5)); // 缓弧斗笠面
  }
  const hatMat = new THREE.MeshStandardMaterial({ map: straw, roughness: 0.92, side: THREE.DoubleSide, color: 0x9a8a70 });
  const hat = new THREE.Mesh(new THREE.LatheGeometry(pts, 36), hatMat);
  hat.position.set(0, 16.5, 1.5);
  hat.rotation.x = 0.1;   // 微前倾遮目
  group.add(hat);
  // 笠顶结
  const knob = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), hairDark);
  knob.position.set(0, 29.5, 1.2);
  group.add(knob);
  // 系带
  for (const sgn of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 14, 5), hairDark);
    strap.position.set(sgn * 8.2, 8.5, 5.5);
    strap.rotation.z = sgn * 0.5;
    strap.rotation.x = 0.25;
    group.add(strap);
  }

  // 虬髯（自带八字须之外的络腮垂须，可轻摆）
  const beardGroup = new THREE.Group();
  beardGroup.position.set(0, 3.5, 4.5);
  const M = 14;
  for (let i = 0; i < M; i++) {
    const t = i / (M - 1);
    const a = (-62 + t * 124) * Math.PI / 180;
    const len = 12 - Math.abs(a) * 5 + ((i * 5) % 3) * 1.6;
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.5, len, 1.2), i % 2 ? hairMid : hairDark);
    b.position.set(Math.sin(a) * 6.2, -2 - len / 2, Math.cos(a) * 6.2 + 1.4);
    b.rotation.y = a;
    b.rotation.x = 0.2;
    beardGroup.add(b);
  }
  group.add(beardGroup);

  group.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return { group, maneGroup: beardGroup, beardGroup };
}

function buildSpade() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.75, metalness: 0.05 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9c4c6, roughness: 0.32, metalness: 0.95, envMapIntensity: 1.2 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x1f4a46, emissive: 0x2fd8c0, emissiveIntensity: 1.8, roughness: 0.4 });

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 1.9, 10), wood);
  g.add(pole);

  // 上端月牙铲头
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 0.21, Math.PI * 0.06, Math.PI * 0.94, false);
  shape.absarc(0, 0.085, 0.148, Math.PI * 0.92, Math.PI * 0.08, true);
  const cres = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.016, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 }), metal);
  cres.scale.setScalar(1.35);
  cres.position.set(0, 0.99, -0.008);
  g.add(cres);
  const collar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.05, 10), metal);
  collar1.position.y = 0.93;
  g.add(collar1);

  // 下端窄铲
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.055, 0); bladeShape.lineTo(0.055, 0);
  bladeShape.lineTo(0.075, -0.16); bladeShape.quadraticCurveTo(0, -0.24, -0.075, -0.16);
  bladeShape.closePath();
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(bladeShape, { depth: 0.014, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.004 }), metal);
  blade.position.set(0, -0.95, -0.007);
  g.add(blade);
  const collar2 = collar1.clone();
  collar2.position.y = -0.93;
  g.add(collar2);

  // 符环
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.011, 8, 18), glow);
  ring.name = 'spadeRing';
  ring.position.y = 0.78;
  ring.rotation.x = Math.PI / 2;
  g.add(ring);

  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.name = 'spade';
  return g;
}

function buildSkullBeads() {
  const g = new THREE.Group();
  const boneMat = new THREE.MeshStandardMaterial({ color: 0x9a8f7c, roughness: 0.75 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1a16, roughness: 0.9 });
  const N = 9;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 1.35 + Math.PI * 0.325 + Math.PI;
    const skull = new THREE.Group();
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), boneMat);
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.019, 0.032), boneMat);
    jaw.position.set(0, -0.032, 0.005);
    const eL = new THREE.Mesh(new THREE.SphereGeometry(0.0092, 6, 5), dark);
    const eR = eL.clone();
    eL.position.set(-0.0128, 0.004, 0.031); eR.position.set(0.0128, 0.004, 0.031);
    skull.add(head, jaw, eL, eR);
    const r = 0.165;
    skull.position.set(Math.sin(a) * r, Math.cos(a) * r * 0.72 - 0.03, 0.075 + Math.abs(Math.sin(a)) * 0.03);
    skull.lookAt(skull.position.clone().multiplyScalar(2).add(new THREE.Vector3(0, 0, 0.35)));
    g.add(skull);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ---------- 动画控制器 ----------
export class AnimCtl {
  constructor(model) {
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    this.current = null;
    const boneNames = [];
    model.traverse(o => { if (o.isBone) boneNames.push(o.name); });
    for (const [name, clip] of Object.entries(anims)) {
      const a = this.mixer.clipAction(normalizeClip(clip, boneNames));
      if (['slash', 'kick', 'impact', 'death', 'jump'].includes(name)) {
        a.setLoop(THREE.LoopOnce);
        a.clampWhenFinished = true;
      }
      this.actions[name] = a;
    }
  }
  play(name, fade = 0.18, timeScale = 1) {
    const next = this.actions[name];
    if (!next) return null;
    this.currentName = name;
    if (this.current === next && !['slash', 'kick', 'impact', 'jump'].includes(name)) return next;
    next.reset();
    next.timeScale = timeScale;
    next.enabled = true;
    if (this.current && this.current !== next) {
      next.crossFadeFrom(this.current, fade, false);
    }
    next.play();
    this.current = next;
    return next;
  }
  isPlaying(name) {
    const a = this.actions[name];
    return a && a.isRunning();
  }
  timeOf(name) {
    const a = this.actions[name];
    return a ? a.time : 0;
  }
  durationOf(name) {
    const a = this.actions[name];
    return a ? a.getClip().duration : 0;
  }
  update(dt) { this.mixer.update(dt); }
}
