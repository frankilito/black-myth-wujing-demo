// 交互：E 点燃火盆 / 靠近提示 / 攻击震动锁链
import * as THREE from 'three';
import { sfx } from './audio.js';
import { ui } from './ui.js';
import * as FX from './fx.js';
import { NET, send } from './net.js';

const _v = new THREE.Vector3();

export function updateInteract(G, dt) {
  const p = G.player;
  const w = G.world;
  if (!p || !w || p.state === 'dead') { ui.interactTip(null); return; }

  // 最近可交互物
  let best = null, bestD = 1e9;
  for (const it of w.interactables) {
    if (it.available && !it.available()) continue;
    _v.subVectors(it.pos, p.group.position); _v.y = 0;
    const d = _v.length();
    if (d < it.radius && d < bestD) { best = it; bestD = d; }
  }
  ui.interactTip(best ? best.prompt : null);

  if (best && G.keysPressed['KeyE']) {
    G.keysPressed['KeyE'] = false;
    if (best.type === 'brazier') {
      if (NET.connected) send({ t: 'ev', k: 'ignite', i: w.braziers.indexOf(best.brazier) });
      w.igniteBrazier(best.brazier);
      sfx.ignite();
      FX.burstSparks(best.brazier.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 16, 1);
      ui.msg(best.brazier.ghost ? '鬼火复燃' : '火盆已燃');
    }
  }

  // 玩家攻击/技能时，附近锁链晃动
  if (['attackL', 'attackH', 'skill'].includes(p.state) && p.stateT < 0.05) {
    for (const ch of w.chains) {
      const cx = ch.swing.position.x, cz = ch.swing.position.z;
      const d = Math.hypot(cx - p.group.position.x, cz - p.group.position.z);
      if (d < 8) ch.impulse = Math.min(0.3, ch.impulse + 0.12);
    }
  }
}
