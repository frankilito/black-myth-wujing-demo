// 水府亡卒：溺亡武士 AI —— 巡游 / 追击 / 攻击 / 硬直 / 死亡消散
import * as THREE from 'three';
import { charFBX } from './assets.js';
import { AnimCtl } from './character.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { floorHeight, inWater, WATER_Y } from './world.js';
import * as FX from './fx.js';
import { sfx } from './audio.js';
import { NET, send } from './net.js';

const CHAR_SCALE = 0.011;

const SPAWNS = [
  { x: -6, z: 12, name: '水府亡卒' },
  { x: 9, z: 2, name: '水府亡卒' },
  { x: -2, z: -14, name: '水府亡卒·统领', elite: true },
];

export function spawnEnemies(G) {
  for (const s of SPAWNS) {
    const model = SkeletonUtils.clone(charFBX);
    model.scale.setScalar(CHAR_SCALE * (s.elite ? 1.14 : 1));

    // 溺亡妖化材质：深青尸变 + 铜绿锈甲
    model.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const out = mats.map(m => new THREE.MeshStandardMaterial({
        map: m.map || null,
        normalMap: m.normalMap || null,
        color: new THREE.Color(s.elite ? 0x4a6a5e : 0x47585c),
        roughness: 0.7,
        metalness: 0.35,
        emissive: new THREE.Color(0x0a3a34),
        emissiveIntensity: 0.12,
        envMapIntensity: 0.4,
      }));
      o.material = Array.isArray(o.material) ? out : out[0];
    });

    // 妖瞳
    let head = null;
    model.traverse(o => { if (o.isBone && /Head$/.test(o.name)) head = o; });
    if (head) {
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x59ffd8 });
      const eL = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 6), eyeMat);
      const eR = eL.clone();
      eL.position.set(-3.2, 9.5, 10.5);
      eR.position.set(3.2, 9.5, 10.5);
      head.add(eL, eR);
    }

    const group = new THREE.Group();
    group.add(model);
    group.position.set(s.x, floorHeight(s.x, s.z), s.z);
    G.scene.add(group);

    const anim = new AnimCtl(model);
    anim.play('idle');

    const flashMats = [];
    model.traverse(o => {
      if (o.isMesh && o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => flashMats.push(m));
      }
    });

    G.enemies.push({
      group, model, anim, flashMats, flashUntil: 0,
      name: s.name, elite: !!s.elite,
      hp: s.elite ? 160 : 90, maxHp: s.elite ? 160 : 90,
      state: 'patrol', stateT: Math.random() * 3,
      facing: Math.random() * Math.PI * 2,
      patrolC: new THREE.Vector3(s.x, 0, s.z),
      patrolT: new THREE.Vector3(s.x, 0, s.z),
      speed: s.elite ? 4.6 : 4.1,
      dead: false, fade: 0,
      hitApplied: false,
      lastSplash: 0,
    });
  }
}

const _d = new THREE.Vector3();
const STATE_ANIM = { patrol: 'walk', chase: 'run', windup: 'idle', attack: 'slash', stagger: 'impact' };

// 客机：不跑 AI，镜像主机下发状态
function mirrorEnemies(G, dt) {
  const arr = G.enemyMirror;
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    if (e.gone) continue;
    const m = arr && arr[i];
    if (m) {
      const [x, z, f, hp, st, dead] = m;
      e.group.position.x += (x - e.group.position.x) * Math.min(1, dt * 10);
      e.group.position.z += (z - e.group.position.z) * Math.min(1, dt * 10);
      e.facing += (() => { let d = f - e.facing; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; })() * Math.min(1, dt * 10);
      e.hp = hp;
      if (dead && !e.dead) { e.dead = true; e.fade = 0; e.anim.play('death', 0.1); sfx.enemyDie(); }
      if (!e.dead && st !== e.state) {
        e.state = st;
        e.anim.play(STATE_ANIM[st] || 'idle', 0.2, st === 'attack' ? 1.15 : 1);
        if (st === 'attack') sfx.whoosh(false);
      }
    }
    // 受击白闪
    const flashing = G.time < (e.flashUntil || 0);
    if (flashing !== e._flashOn) {
      e._flashOn = flashing;
      for (const mm of e.flashMats) {
        if (!mm.emissive) continue;
        if (flashing) { mm.emissive.setHex(0xfff2dc); mm.emissiveIntensity = 1.4; }
        else { mm.emissive.setHex(0x0a3a34); mm.emissiveIntensity = 0.12; }
      }
    }
    if (e.dead) {
      e.fade += dt;
      if (e.fade > 1.2 && e.fade < 3.2) {
        const op = 1 - (e.fade - 1.2) / 2;
        e.model.traverse(o => {
          if (o.isMesh && o.material) {
            (Array.isArray(o.material) ? o.material : [o.material]).forEach(mm => { mm.transparent = true; mm.opacity = Math.max(0, op); });
          }
        });
      }
      if (e.fade > 3.4) { G.scene.remove(e.group); e.gone = true; }
    } else {
      e.model.rotation.y = e.facing;
      const gy = floorHeight(e.group.position.x, e.group.position.z);
      e.group.position.y += (gy - e.group.position.y) * Math.min(1, dt * 12);
    }
    e.anim.update(dt);
  }
  G.enemies = G.enemies.filter(e => !e.gone);
}

export function updateEnemies(G, dt) {
  if (NET.mode === 'guest' && NET.connected) { mirrorEnemies(G, dt); return; }
  const p = G.player;
  const r = G.remote;
  for (const e of G.enemies) {
    if (e.dead) {
      e.fade += dt;
      if (e.fade > 1.2 && e.fade < 3.2) {
        // 消散
        const op = 1 - (e.fade - 1.2) / 2;
        e.model.traverse(o => {
          if (o.isMesh && o.material) {
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            ms.forEach(m => { m.transparent = true; m.opacity = Math.max(0, op); });
          }
        });
        if (Math.random() < 0.35) {
          FX.burstGhostHit(e.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5), 0.8 + Math.random(), (Math.random() - 0.5))), 3, 0.5);
        }
      }
      if (e.fade > 3.4) { G.scene.remove(e.group); e.gone = true; }
      e.anim.update(dt);
      continue;
    }

    e.stateT += dt;
    // 选就近存活目标（本机玩家 / 远端同伴）
    let target = p.group.position, targetRemote = false;
    let pAlive = p.state !== 'dead';
    if (r && r.active && r.hp > 0) {
      const dLocal = pAlive ? e.group.position.distanceTo(p.group.position) : 1e9;
      const dRemote = e.group.position.distanceTo(r.group.position);
      if (dRemote < dLocal) { target = r.group.position; targetRemote = true; pAlive = true; }
    }
    const toP = _d.subVectors(target, e.group.position);
    toP.y = 0;
    const dist = toP.length();
    e.targetRemote = targetRemote;

    switch (e.state) {
      case 'patrol': {
        if (dist < 11 && pAlive) { e.state = 'chase'; e.stateT = 0; sfx.alert(); break; }
        if (e.stateT > 3.5) {
          e.stateT = 0;
          const a = Math.random() * Math.PI * 2;
          e.patrolT.set(e.patrolC.x + Math.cos(a) * 5, 0, e.patrolC.z + Math.sin(a) * 5);
        }
        const toT = _d.subVectors(e.patrolT, e.group.position); toT.y = 0;
        if (toT.length() > 0.6) {
          toT.normalize();
          e.facing = dampAngle(e.facing, Math.atan2(toT.x, toT.z), 5, dt);
          moveEnemy(G, e, toT, 1.4, dt);
          e.anim.play('walk', 0.3);
        } else {
          e.anim.play('idle', 0.4);
        }
        break;
      }
      case 'chase': {
        if (!pAlive || dist > 24) { e.state = 'patrol'; e.stateT = 0; e.anim.play('idle', 0.4); break; }
        if (dist < 2.3) { e.state = 'windup'; e.stateT = 0; e.anim.play('idle', 0.15); break; }
        toP.normalize();
        e.facing = dampAngle(e.facing, Math.atan2(toP.x, toP.z), 8, dt);
        moveEnemy(G, e, toP, e.speed, dt);
        e.anim.play('run', 0.22);
        break;
      }
      case 'windup': {
        // 攻击前摇（给玩家反应时间）
        e.facing = dampAngle(e.facing, Math.atan2(toP.x, toP.z), 6, dt);
        if (e.stateT > 0.42) {
          e.state = 'attack'; e.stateT = 0;
          e.hitApplied = false;
          e.anim.play('slash', 0.06, 1.15);
          sfx.whoosh(false);
          if (Math.random() < 0.7) sfx.shout('enemy');
        }
        break;
      }
      case 'attack': {
        const dur = e.anim.durationOf('slash') / 1.15;
        const t = e.stateT / dur;
        if (t > 0.32 && t < 0.52 && !e.hitApplied) {
          e.hitApplied = true;
          if (e.targetRemote && G.remote) {
            const rp = G.remote.group.position;
            _d.subVectors(rp, e.group.position); _d.y = 0;
            const ang = Math.atan2(_d.x, _d.z);
            let diff = ang - e.facing;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (_d.length() < 2.7 && Math.abs(diff) < 0.9) send({ t: 'hurt', dmg: e.elite ? 22 : 14 });
          } else {
            G.combatEvents.push({ type: 'enemyHit', enemy: e, damage: e.elite ? 22 : 14, range: 2.7, arc: 1.4 });
          }
        }
        if (t >= 1) { e.state = dist < 3 ? 'windup' : 'chase'; e.stateT = 0; }
        break;
      }
      case 'stagger': {
        if (e.stateT > 0.5) { e.state = 'chase'; e.stateT = 0; }
        break;
      }
    }

    // 受击白闪
    const flashing = G.time < e.flashUntil;
    if (flashing !== e._flashOn) {
      e._flashOn = flashing;
      for (const m of e.flashMats) {
        if (!m.emissive) continue;
        if (flashing) { m.emissive.setHex(0xfff2dc); m.emissiveIntensity = 1.4; }
        else { m.emissive.setHex(0x0a3a34); m.emissiveIntensity = 0.12; }
      }
    }

    e.model.rotation.y = e.facing;
    const gy = floorHeight(e.group.position.x, e.group.position.z);
    e.group.position.y += (gy - e.group.position.y) * Math.min(1, dt * 12);

    // 涉水泛起水花
    if (inWater(e.group.position.x, e.group.position.z) && ['chase', 'patrol'].includes(e.state)) {
      if (G.time - e.lastSplash > 0.5) {
        e.lastSplash = G.time;
        const pos = e.group.position.clone(); pos.y = WATER_Y;
        FX.burstSplash(pos, 6, 0.7);
      }
    }

    e.anim.update(dt);
  }
  // 清理
  G.enemies = G.enemies.filter(e => !e.gone);
}

function moveEnemy(G, e, dir, speed, dt) {
  const nx = e.group.position.x + dir.x * speed * dt;
  const nz = e.group.position.z + dir.z * speed * dt;
  if (Math.hypot(nx, nz) < G.world.bounds) {
    e.group.position.x = nx;
    e.group.position.z = nz;
  }
  // 敌人间简单排斥
  for (const o of G.enemies) {
    if (o === e || o.dead) continue;
    const dx = e.group.position.x - o.group.position.x;
    const dz = e.group.position.z - o.group.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.4 && d > 0.01) {
      e.group.position.x += (dx / d) * (1.4 - d) * 0.5;
      e.group.position.z += (dz / d) * (1.4 - d) * 0.5;
    }
  }
}

function dampAngle(a, b, lambda, dt) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, lambda * dt);
}
