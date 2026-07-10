// 战斗结算：命中判定 / 打击感（hit-stop、震屏、粒子、音效）/ 死亡处理
import * as THREE from 'three';
import * as FX from './fx.js';
import { sfx } from './audio.js';
import { ui } from './ui.js';
import { NET, send } from './net.js';

// ---------- 相机震动 ----------
export const shake = {
  power: 0,
  add(p) { this.power = Math.min(1.2, this.power + p); },
  apply(camera, rawDt) {
    if (this.power > 0.001) {
      camera.position.x += (Math.random() - 0.5) * this.power * 0.22;
      camera.position.y += (Math.random() - 0.5) * this.power * 0.18;
      camera.rotation.z += (Math.random() - 0.5) * this.power * 0.012;
      this.power *= Math.max(0, 1 - rawDt * 7);
    } else this.power = 0;
  },
};

const _v = new THREE.Vector3();

function inArc(srcPos, facing, targetPos, range, arc) {
  _v.subVectors(targetPos, srcPos); _v.y = 0;
  const d = _v.length();
  if (d > range) return false;
  const ang = Math.atan2(_v.x, _v.z);
  let diff = ang - facing;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) < arc / 2 + 0.2;
}

export function updateCombat(G, dt, rawDt) {
  const p = G.player;
  const events = G.combatEvents;
  G.combatEvents = [];
  const buffMul = G.time < p.buffUntil ? 1.6 : 1;

  for (const ev of events) {
    if (ev.type === 'playerHit') {
      let hitAny = false;
      for (const e of G.enemies) {
        if (e.dead) continue;
        if (!inArc(p.group.position, p.facing, e.group.position, ev.range, ev.arc)) continue;
        hitAny = true;
        damageEnemy(G, e, ev.damage * buffMul, ev.heavy);
      }
      // 攻击也能打碎器物
      for (const d of G.world.destructibles) {
        if (d.broken) continue;
        if (!inArc(p.group.position, p.facing, d.pos, ev.range + 0.4, ev.arc + 0.6)) continue;
        breakDestructible(G, d);
      }
      if (hitAny) {
        G.timeScale = ev.heavy ? 0.12 : 0.3;   // hit-stop
        shake.add(ev.heavy ? 0.5 : 0.24);
      }
    }
    else if (ev.type === 'skillHit') {
      for (const e of G.enemies) {
        if (e.dead) continue;
        _v.subVectors(e.group.position, ev.pos); _v.y = 0;
        if (_v.length() < ev.range) {
          damageEnemy(G, e, ev.damage * buffMul, true);
          // 击退
          _v.normalize();
          e.group.position.addScaledVector(_v, 1.6);
        }
      }
      for (const d of G.world.destructibles) {
        if (d.broken) continue;
        _v.subVectors(d.pos, ev.pos); _v.y = 0;
        if (_v.length() < ev.range) breakDestructible(G, d);
      }
      G.timeScale = 0.25;
      shake.add(0.5);
    }
    else if (ev.type === 'spinHit') {
      for (const e of G.enemies) {
        if (e.dead) continue;
        _v.subVectors(e.group.position, p.group.position); _v.y = 0;
        if (_v.length() > ev.range) continue;
        damageEnemy(G, e, ev.damage * buffMul, false);
        _v.normalize();
        e.group.position.addScaledVector(_v, 0.5);
      }
      for (const d of G.world.destructibles) {
        if (d.broken) continue;
        _v.subVectors(d.pos, p.group.position); _v.y = 0;
        if (_v.length() < ev.range) breakDestructible(G, d);
      }
    }
    else if (ev.type === 'slamHit') {
      let hitAny = false;
      for (const e of G.enemies) {
        if (e.dead) continue;
        _v.subVectors(e.group.position, ev.pos); _v.y = 0;
        if (_v.length() > ev.range) continue;
        hitAny = true;
        damageEnemy(G, e, ev.damage * buffMul, true);
        _v.normalize();
        e.group.position.addScaledVector(_v, 2.4);
        if (!e.dead) {
          e.state = 'stagger'; e.stateT = -0.35; // 击倒硬直更久
          e.anim.play('impact', 0.05, 0.8);
        }
      }
      for (const d of G.world.destructibles) {
        if (d.broken) continue;
        _v.subVectors(d.pos, ev.pos); _v.y = 0;
        if (_v.length() < ev.range) breakDestructible(G, d);
      }
      if (hitAny) G.timeScale = Math.min(G.timeScale, 0.2);
    }
    else if (ev.type === 'roar') {
      const src = ev.pos || p.group.position;
      for (const e of G.enemies) {
        if (e.dead) continue;
        _v.subVectors(e.group.position, src); _v.y = 0;
        if (_v.length() > ev.range) continue;
        e.state = 'stagger'; e.stateT = -0.4;
        e.anim.play('impact', 0.08, 0.9);
        _v.normalize();
        e.group.position.addScaledVector(_v, 1.0);
      }
    }
    else if (ev.type === 'enemyHit') {
      const e = ev.enemy;
      if (p.state === 'dead' || p.iframes > 0) continue;
      if (!inArc(e.group.position, e.facing, p.group.position, ev.range, ev.arc)) continue;
      p.hp = Math.max(0, p.hp - ev.damage);
      sfx.playerHurt();
      ui.damageFlash();
      shake.add(0.4);
      FX.burstSparks(p.group.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 10, 0.8);
      if (p.hp <= 0) {
        p.state = 'dead';
        p.anim.play('death', 0.15);
        sfx.playerDie();
        setTimeout(() => {
          if (p.state === 'dead') {
            document.getElementById('death-screen').classList.remove('hidden');
            document.exitPointerLock?.();
          }
        }, 1800);
        G.state = 'dead';
      } else {
        p.state = 'hit'; p.stateT = 0;
        p.anim.play('impact', 0.06, 1.2);
      }
    }
  }
}

export function damageEnemy(G, e, dmg, heavy) {
  // 客机：本地只出表现，权威伤害发给主机
  if (NET.mode === 'guest' && NET.connected) {
    const hitPos = e.group.position.clone().add(new THREE.Vector3(0, 1.3, 0));
    FX.burstSparks(hitPos, heavy ? 22 : 12, heavy ? 1.3 : 0.9);
    FX.burstGhostHit(hitPos, heavy ? 26 : 14, heavy ? 1.2 : 0.9);
    FX.slashArc(hitPos, G.player.facing, heavy);
    FX.damageNumber(hitPos, dmg, heavy);
    e.flashUntil = G.time + (heavy ? 0.14 : 0.09);
    G.fovKick = Math.min(6, (G.fovKick || 0) + (heavy ? 3.2 : 1.5));
    sfx.hitFlesh(heavy);
    if (!e.dead && Math.random() < 0.8) sfx.hurtEnemy();
    ui.showEnemy(e);
    send({ t: 'dmg', i: G.enemies.indexOf(e), dmg: Math.round(dmg), heavy: heavy ? 1 : 0 });
    return;
  }
  e.hp = Math.max(0, e.hp - dmg);
  const hitPos = e.group.position.clone().add(new THREE.Vector3(0, 1.3, 0));
  FX.burstSparks(hitPos, heavy ? 22 : 12, heavy ? 1.3 : 0.9);
  FX.burstGhostHit(hitPos, heavy ? 26 : 14, heavy ? 1.2 : 0.9);
  FX.slashArc(hitPos, G.player.facing, heavy);
  FX.damageNumber(hitPos, dmg, heavy);
  e.flashUntil = G.time + (heavy ? 0.14 : 0.09);   // 受击白闪
  G.fovKick = Math.min(6, (G.fovKick || 0) + (heavy ? 3.2 : 1.5)); // 镜头冲击
  // 轻击小位移，重击大位移
  _v.subVectors(e.group.position, G.player.group.position); _v.y = 0; _v.normalize();
  e.group.position.addScaledVector(_v, heavy ? 0.55 : 0.22);
  sfx.hitFlesh(heavy);
  if (!e.dead && Math.random() < 0.8) sfx.hurtEnemy();
  ui.showEnemy(e);

  if (e.hp <= 0) {
    e.dead = true;
    e.fade = 0;
    e.anim.play('death', 0.1);
    sfx.enemyDie();
    FX.burstGhostHit(hitPos, 30, 1.5);
    ui.hideEnemyLater(e);
    ui.msg(e.elite ? '统领已伏诛' : '亡卒归于河沙');
  } else if (!heavy && Math.random() < 0.4 || heavy) {
    if (['chase', 'windup', 'patrol'].includes(e.state)) {
      e.state = 'stagger'; e.stateT = 0;
      e.anim.play('impact', 0.06, 1.25);
    }
  }
}

export function breakDestructible(G, d, fromNet = false) {
  if (d.broken) return;
  if (!fromNet && NET.connected) send({ t: 'ev', k: 'break', i: G.world.destructibles.indexOf(d) });
  d.broken = true;
  d.mesh.visible = false;
  FX.burstDebris(d.pos, d.colorHex, d.type === 'barrel' ? 12 : 8);
  FX.burstDust(d.pos, 8, 1);
  sfx.shatter(d.type === 'barrel');
  shake.add(0.12);
}


// 网络：本机玩家受击（主机判定后下发）
export function applyNetHurt(G, dmg) {
  const p = G.player;
  if (p.state === 'dead' || p.iframes > 0) return;
  p.hp = Math.max(0, p.hp - dmg);
  sfx.playerHurt();
  ui.damageFlash();
  shake.add(0.4);
  FX.burstSparks(p.group.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 10, 0.8);
  if (p.hp <= 0) {
    p.state = 'dead';
    p.anim.play('death', 0.15);
    sfx.playerDie();
    setTimeout(() => {
      if (p.state === 'dead') {
        document.getElementById('death-screen').classList.remove('hidden');
        document.exitPointerLock?.();
      }
    }, 1800);
    G.state = 'dead';
  } else {
    p.state = 'hit'; p.stateT = 0;
    p.anim.play('impact', 0.06, 1.2);
  }
}
