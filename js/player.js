// 玩家：第三人称控制 / 体力 / 翻滚无敌帧 / 轻重攻击 / 技能"怒涛·沉沙"
import * as THREE from 'three';
import { createWujinModel, AnimCtl } from './character.js';
import { floorHeight, inWater, WATER_Y } from './world.js';
import * as FX from './fx.js';
import { sfx } from './audio.js';
import { shake } from './combat.js';
import { ui } from './ui.js';
import { NET, send } from './net.js';

const SPAWN = new THREE.Vector3(0, 0, 33);
const SPAWN2 = new THREE.Vector3(3.5, 0, 33);
const WALK = 3.1, RUN = 6.4;

// 远端同伴（镜像渲染，不做本地模拟）
export function spawnRemotePlayer(G) {
  const { model, bones, spade, mane } = createWujinModel();
  // 同伴配色区分：斗笠染青、肤色偏冷
  model.traverse(o => {
    if (o.isMesh && o.material && o.material.color && !o.material.map) return;
    if (o.isMesh && o.material && o.material.color) o.material.color.multiplyScalar(0.92);
  });
  const hat = model.getObjectByName('wujinHead');
  if (hat) hat.traverse(o => { if (o.isMesh && o.material.map) { o.material = o.material.clone(); o.material.color.setHex(0x6f8a80); } });
  const group = new THREE.Group();
  group.add(model);
  group.position.copy(SPAWN2);
  group.position.y = floorHeight(SPAWN2.x, SPAWN2.z);
  G.scene.add(group);
  const anim = new AnimCtl(model);
  anim.play('idle');
  return { group, model, anim, spade, facing: 0, hp: 100, active: true, lastAnim: 'idle' };
}

export function createPlayer(G) {
  const { model, bones, spade, mane } = createWujinModel();
  const group = new THREE.Group();
  group.add(model);
  const sp = NET.mode === 'guest' ? SPAWN2 : SPAWN;
  group.position.copy(sp);
  group.position.y = floorHeight(sp.x, sp.z);
  G.scene.add(group);

  const anim = new AnimCtl(model);
  anim.play('idle');

  const p = {
    group, model, bones, spade, anim, mane,
    spadeRing: spade.getObjectByName('spadeRing'),
    hp: 100, maxHp: 100,
    stamina: 100, maxStamina: 100,
    speed: 0,
    facing: 0,              // 角色朝向（弧度）
    camYaw: 0,              // 相机绕角色（0=看向-z，即湖与神殿）
    camPitch: 0.32,
    camDist: 6.2,
    state: 'idle',          // idle|move|dodge|attackL|attackH|skill|hit|dead
    stateT: 0,
    combo: 0,
    attackDidHit: false,
    hitApplied: false,
    hitApplied2: false,
    hitApplied3: false,
    dodgeDir: new THREE.Vector3(),
    iframes: 0,
    skills: {
      q: { cd: 0, max: 5 },   // 怒涛·沉沙
      r: { cd: 0, max: 6 },   // 卷澜·三旋
      f: { cd: 0, max: 8 },   // 崩沙·天坠
      c: { cd: 0, max: 12 },  // 妖相·怒吼
    },
    buffUntil: 0,
    spinExtra: 0,
    leapY: 0,
    leapDir: new THREE.Vector3(),
    lockTarget: null,
    lastStep: 0,
    wading: false,
    respawn() {
      p.hp = p.maxHp; p.stamina = p.maxStamina;
      p.state = 'idle'; p.stateT = 0; p.iframes = 0;
      for (const k in p.skills) p.skills[k].cd = 0;
      p.buffUntil = 0; p.spinExtra = 0; p.leapY = 0;
      group.position.copy(SPAWN);
      group.position.y = floorHeight(SPAWN.x, SPAWN.z);
      anim.play('idle', 0.05);
    },
  };
  return p;
}

const _dir = new THREE.Vector3(), _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _camPos = new THREE.Vector3(), _look = new THREE.Vector3();

export function updatePlayer(G, dt, rawDt) {
  const p = G.player;
  if (!p) return;
  const k = G.keys;

  // ----- 相机旋转 -----
  const sens = 0.0026;
  p.camYaw -= G.mouse.dx * sens;
  p.camPitch = THREE.MathUtils.clamp(p.camPitch + G.mouse.dy * sens, -0.15, 1.05);
  G.mouse.dx = G.mouse.dy = 0;

  p.stateT += dt;
  p.iframes = Math.max(0, p.iframes - dt);
  for (const k in p.skills) p.skills[k].cd = Math.max(0, p.skills[k].cd - dt);

  if (p.state === 'dead') {
    p.anim.update(dt);
    updateCamera(G, p, rawDt);
    return;
  }

  // ----- 移动输入 -----
  _fwd.set(-Math.sin(p.camYaw), 0, -Math.cos(p.camYaw));
  _right.set(-_fwd.z, 0, _fwd.x);
  _dir.set(0, 0, 0);
  if (k['KeyW']) _dir.add(_fwd);
  if (k['KeyS']) _dir.sub(_fwd);
  if (k['KeyD']) _dir.add(_right);
  if (k['KeyA']) _dir.sub(_right);
  const hasInput = _dir.lengthSq() > 0.01;
  if (hasInput) _dir.normalize();

  const wantRun = k['ShiftLeft'] || k['ShiftRight'];
  const canAct = ['idle', 'move'].includes(p.state);

  // ----- 体力 -----
  const running = hasInput && wantRun && p.stamina > 1 && canAct;
  if (running) p.stamina = Math.max(0, p.stamina - 14 * dt);
  else p.stamina = Math.min(p.maxStamina, p.stamina + 20 * dt);

  // ----- 动作触发 -----
  if (canAct) {
    if (G.keysPressed['Space'] && p.stamina >= 18) {
      G.keysPressed['Space'] = false;
      p.state = 'dodge'; p.stateT = 0;
      p.stamina -= 18;
      p.iframes = 0.42;
      p.dodgeDir.copy(hasInput ? _dir : _fwd);
      p.anim.play('jump', 0.08, 1.6);
      sfx.dodge();
      FX.burstDust(p.group.position.clone(), 8, 1.2);
    } else if (G.mouse.pressed[0] && p.stamina >= 10) {
      G.mouse.pressed[0] = false;
      p.state = 'attackL'; p.stateT = 0;
      p.stamina -= 10;
      p.hitApplied = false;
      p.anim.play('slash', 0.08, 1.35);
      sfx.whoosh(false);
      if (Math.random() < 0.6) sfx.shout('light');
      faceCamera(p, hasInput ? _dir : null);
    } else if (G.mouse.pressed[2] && p.stamina >= 22) {
      G.mouse.pressed[2] = false;
      p.state = 'attackH'; p.stateT = 0;
      p.stamina -= 22;
      p.hitApplied = false;
      p.anim.play('kick', 0.1, 1.0);
      sfx.whoosh(true);
      sfx.shout('heavy');
      faceCamera(p, hasInput ? _dir : null);
    } else if (G.keysPressed['KeyQ'] && p.skills.q.cd <= 0 && p.stamina >= 25) {
      G.keysPressed['KeyQ'] = false;
      p.state = 'skillQ'; p.stateT = 0;
      p.stamina -= 25;
      p.skills.q.cd = p.skills.q.max;
      p.hitApplied = false;
      p.anim.play('slash', 0.08, 0.9);
      sfx.skillCharge();
      sfx.shout('skill');
      faceCamera(p, hasInput ? _dir : null);
    } else if (G.keysPressed['KeyR'] && p.skills.r.cd <= 0 && p.stamina >= 20) {
      G.keysPressed['KeyR'] = false;
      p.state = 'skillR'; p.stateT = 0;
      p.stamina -= 20;
      p.skills.r.cd = p.skills.r.max;
      p.hitApplied = p.hitApplied2 = p.hitApplied3 = false;
      p.spinExtra = 0;
      p.anim.play('slash', 0.06, 1.9);
      FX.spawnSpiral(p.group.position, { ttl: 1.35, radius: 1.7, height: 3.0 });
      send({ t: 'ev', k: 'fxr', x: p.group.position.x, y: p.group.position.y, z: p.group.position.z });
      sfx.spinWhoosh(0);
      sfx.shout('heavy');
      faceCamera(p, hasInput ? _dir : null);
    } else if (G.keysPressed['KeyF'] && p.skills.f.cd <= 0 && p.stamina >= 25) {
      G.keysPressed['KeyF'] = false;
      p.state = 'skillF'; p.stateT = 0;
      p.stamina -= 25;
      p.skills.f.cd = p.skills.f.max;
      p.hitApplied = false;
      p.leapDir.copy(hasInput ? _dir : _fwd);
      p.facing = Math.atan2(p.leapDir.x, p.leapDir.z);
      p.anim.play('jump', 0.06, 1.15);
      sfx.leap();
      sfx.shout('skill');
      FX.burstDust(p.group.position.clone(), 10, 1.4);
    } else if (G.keysPressed['KeyC'] && p.skills.c.cd <= 0 && p.stamina >= 15) {
      G.keysPressed['KeyC'] = false;
      p.state = 'skillC'; p.stateT = 0;
      p.stamina -= 15;
      p.skills.c.cd = p.skills.c.max;
      p.buffUntil = G.time + 6;
      p.anim.play('impact', 0.08, 0.6);
      sfx.roar();
      FX.spawnAura(p.group.position, 6);
      send({ t: 'ev', k: 'fxc', x: p.group.position.x, y: p.group.position.y, z: p.group.position.z });
      G.combatEvents.push({ type: 'roar', range: 6.5, pos: p.group.position.clone() });
      shake.add(0.35);
      ui.msg('妖相 · 怒吼');
    }
  }

  // ----- 状态机 -----
  let moveSpeed = 0;
  switch (p.state) {
    case 'idle':
    case 'move': {
      if (hasInput) {
        p.state = 'move';
        moveSpeed = running ? RUN : WALK;
        const targetYaw = Math.atan2(_dir.x, _dir.z);
        p.facing = dampAngle(p.facing, targetYaw, 12, dt);
        p.anim.play(running ? 'run' : 'walk', 0.22);
      } else {
        p.state = 'idle';
        p.anim.play('idle', 0.3);
      }
      break;
    }
    case 'dodge': {
      const T = 0.52;
      moveSpeed = 9.5 * (1 - p.stateT / T * 0.55);
      _dir.copy(p.dodgeDir);
      p.facing = Math.atan2(p.dodgeDir.x, p.dodgeDir.z);
      if (p.stateT > T) { p.state = 'idle'; p.stateT = 0; }
      break;
    }
    case 'attackL': {
      const dur = p.anim.durationOf('slash') / 1.35;
      const t = p.stateT / dur;
      if (t > 0.28 && t < 0.5 && !p.hitApplied) {
        p.hitApplied = true;
        G.combatEvents.push({ type: 'playerHit', damage: 16, range: 2.6, arc: 1.5, heavy: false });
      }
      moveSpeed = t < 0.4 ? 1.6 : 0; // 攻击前冲
      _dir.set(Math.sin(p.facing), 0, Math.cos(p.facing));
      if (t >= 0.98) { p.state = 'idle'; p.stateT = 0; }
      break;
    }
    case 'attackH': {
      const dur = p.anim.durationOf('kick');
      const t = p.stateT / dur;
      if (t > 0.42 && t < 0.62 && !p.hitApplied) {
        p.hitApplied = true;
        G.combatEvents.push({ type: 'playerHit', damage: 34, range: 2.9, arc: 1.8, heavy: true });
      }
      if (t >= 0.98) { p.state = 'idle'; p.stateT = 0; }
      break;
    }
    case 'skillQ': {
      const dur = p.anim.durationOf('slash') / 0.9;
      const t = p.stateT / dur;
      if (t > 0.45 && !p.hitApplied) {
        p.hitApplied = true;
        const pos = p.group.position.clone();
        FX.burstSkillWave(pos.clone().add(new THREE.Vector3(0, 0.4, 0)));
        send({ t: 'ev', k: 'fxq', x: pos.x, y: pos.y, z: pos.z });
        G.combatEvents.push({ type: 'skillHit', damage: 42, range: 6.5, pos });
        sfx.skillBlast();
        shake.add(0.45);
      }
      if (t >= 0.98) { p.state = 'idle'; p.stateT = 0; }
      break;
    }
    case 'skillR': {
      const DUR = 1.35;
      const t = p.stateT;
      p.spinExtra = (t / DUR) * Math.PI * 6; // 三周旋转
      moveSpeed = 1.6;
      _dir.set(Math.sin(p.facing), 0, Math.cos(p.facing));
      const ticks = [[0.25, 'hitApplied'], [0.65, 'hitApplied2'], [1.05, 'hitApplied3']];
      for (let i = 0; i < 3; i++) {
        if (t > ticks[i][0] && !p[ticks[i][1]]) {
          p[ticks[i][1]] = true;
          G.combatEvents.push({ type: 'spinHit', damage: 15, range: 3.4 });
          sfx.spinWhoosh(i + 1);
          if (i < 2) p.anim.play('slash', 0.05, 1.9);
          FX.ringShock(p.group.position, { maxR: 3.4, dur: 0.35, color: 0x6fd8c8 });
        }
      }
      if (t >= DUR) { p.state = 'idle'; p.stateT = 0; p.spinExtra = 0; }
      break;
    }
    case 'skillF': {
      const UP = 0.55, TOTAL = 1.0;
      const t = p.stateT;
      if (t < UP) {
        moveSpeed = 7.5;
        _dir.copy(p.leapDir);
        p.leapY = Math.sin((t / UP) * Math.PI) * 2.6;
        p.iframes = Math.max(p.iframes, 0.1);
      } else {
        if (!p.hitApplied) {
          p.hitApplied = true;
          p.leapY = 0;
          const pos = p.group.position.clone();
          FX.burstSlam(pos);
          send({ t: 'ev', k: 'fxf', x: pos.x, y: pos.y, z: pos.z });
          G.combatEvents.push({ type: 'slamHit', damage: 46, range: 5.2, pos });
          sfx.slam();
          shake.add(0.8);
          G.timeScale = 0.15;
        }
      }
      if (t >= TOTAL) { p.state = 'idle'; p.stateT = 0; p.leapY = 0; }
      break;
    }
    case 'skillC': {
      if (p.stateT > 0.9) { p.state = 'idle'; p.stateT = 0; }
      break;
    }
    case 'hit': {
      if (p.stateT > 0.55) { p.state = 'idle'; p.stateT = 0; }
      break;
    }
  }

  // ----- 位移与贴地 -----
  if (moveSpeed > 0) {
    const nx = p.group.position.x + _dir.x * moveSpeed * dt;
    const nz = p.group.position.z + _dir.z * moveSpeed * dt;
    if (Math.hypot(nx, nz) < G.world.bounds) {
      p.group.position.x = nx;
      p.group.position.z = nz;
    }
  }
  const gy = floorHeight(p.group.position.x, p.group.position.z);
  if (p.state === 'skillF' && p.leapY > 0) {
    p.group.position.y = gy + p.leapY;
  } else {
    p.group.position.y += (gy - p.group.position.y) * Math.min(1, dt * 14);
  }
  p.model.rotation.y = p.facing + p.spinExtra;

  // 怒吼强化期：武器符环炽亮 + 拖尾
  const buffed = G.time < p.buffUntil;
  if (p.spadeRing) {
    p.spadeRing.material.emissiveIntensity = buffed ? 3.2 + Math.sin(G.time * 10) * 1.2 : 1.8;
  }
  if (buffed && Math.random() < 0.35) {
    const wp = new THREE.Vector3();
    p.spade.getWorldPosition(wp);
    FX.burstGhostHit(wp, 1, 0.35);
  }

  // 鬃发/胡须随速度与时间轻摆
  if (p.mane) {
    const sway = Math.sin(G.time * 2.1) * 0.035 + Math.sin(G.time * 3.7) * 0.015;
    const speedTilt = Math.min(0.22, moveSpeed * 0.028);
    p.mane.maneGroup.rotation.x = -speedTilt + sway;
    p.mane.maneGroup.rotation.z = Math.cos(G.time * 1.7) * 0.03;
    p.mane.beardGroup.rotation.x = -speedTilt * 0.5 + sway * 0.5;
  }

  // ----- 涉水反馈 -----
  const wading = inWater(p.group.position.x, p.group.position.z);
  if (wading && !p.wading) sfx.splashIn();
  p.wading = wading;

  // ----- 脚步粒子/声音 -----
  if (moveSpeed > 0.5) {
    const interval = moveSpeed > 5 ? 0.28 : 0.44;
    if (G.time - p.lastStep > interval) {
      p.lastStep = G.time;
      const pos = p.group.position.clone();
      if (wading) {
        pos.y = WATER_Y;
        FX.burstSplash(pos, 10, 0.8 + moveSpeed * 0.08);
        sfx.stepWater();
      } else {
        FX.burstDust(pos, 5, 0.7);
        sfx.stepStone();
      }
    }
  }

  p.anim.update(dt);
  updateCamera(G, p, rawDt);
}

function faceCamera(p, dir) {
  if (dir) p.facing = Math.atan2(dir.x, dir.z);
  else p.facing = Math.atan2(-Math.sin(p.camYaw), -Math.cos(p.camYaw));
}

function dampAngle(a, b, lambda, dt) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, lambda * dt);
}

function updateCamera(G, p, rawDt) {
  const target = p.group.position;
  // 锁定敌人时相机微调向敌人
  let yaw = p.camYaw, pitch = p.camPitch;
  _camPos.set(
    target.x + Math.sin(yaw) * Math.cos(pitch) * p.camDist,
    target.y + 1.6 + Math.sin(pitch) * p.camDist,
    target.z + Math.cos(yaw) * Math.cos(pitch) * p.camDist
  );
  // 相机不穿地
  const camFloor = floorHeight(_camPos.x, _camPos.z) + 0.4;
  if (_camPos.y < camFloor) _camPos.y = camFloor;

  G.camera.position.lerp(_camPos, Math.min(1, rawDt * 10));
  _look.set(target.x, target.y + 1.45, target.z);
  if (p.lockTarget && !p.lockTarget.dead) {
    _look.lerp(p.lockTarget.group.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 0.22);
  }
  G.camera.lookAt(_look);
}
