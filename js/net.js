// 双人在线（PeerJS WebRTC P2P，免服务器）：主机权威敌人 AI，客机镜像
// 房间码 = PeerJS 云端信令 id 后缀；数据走点对点可靠通道
import * as THREE from 'three';

export const NET = {
  mode: 'single',      // single | host | guest
  peer: null, conn: null,
  connected: false,
  code: '',
  sendAcc: 0,
  handlers: {},
  remoteState: null,   // 最近收到的对方玩家状态
};

const PREFIX = 'bmwj-shachen-';

function makeCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export function on(type, fn) { NET.handlers[type] = fn; }
export function send(obj) {
  if (NET.conn && NET.conn.open) {
    try { NET.conn.send(JSON.stringify(obj)); } catch (e) { /* 断线时忽略 */ }
  }
}

function wire(conn, onReady, onFail) {
  NET.conn = conn;
  conn.on('open', () => {
    NET.connected = true;
    onReady && onReady();
  });
  conn.on('data', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const h = NET.handlers[m.t];
    if (h) h(m);
  });
  conn.on('close', () => {
    NET.connected = false;
    const h = NET.handlers['bye'];
    if (h) h({});
  });
  conn.on('error', e => { onFail && onFail(e); });
}

// 主机：创建房间，等待同伴
export function host(onCode, onReady, onFail) {
  NET.mode = 'host';
  NET.code = makeCode();
  const peer = new window.Peer(PREFIX + NET.code, { debug: 1 });
  NET.peer = peer;
  peer.on('open', () => onCode(NET.code));
  peer.on('connection', conn => wire(conn, onReady, onFail));
  peer.on('error', e => {
    if (String(e.type) === 'unavailable-id') { // 撞码重试
      peer.destroy();
      host(onCode, onReady, onFail);
    } else onFail && onFail(e);
  });
}

// 客机：凭房号加入
export function join(code, onReady, onFail) {
  NET.mode = 'guest';
  NET.code = code.toLowerCase().trim();
  const peer = new window.Peer({ debug: 1 });
  NET.peer = peer;
  peer.on('open', () => {
    const conn = peer.connect(PREFIX + NET.code, { reliable: true });
    wire(conn, onReady, onFail);
    setTimeout(() => { if (!NET.connected) onFail && onFail(new Error('连接超时，请核对房号')); }, 12000);
  });
  peer.on('error', e => { if (!NET.connected) onFail && onFail(e); });
}

// ---------- 每帧同步（由 main 调用） ----------
const SEND_HZ = 12;
export function updateNet(G, rawDt) {
  if (NET.mode === 'single' || !NET.connected) return;
  const p = G.player;
  NET.sendAcc += rawDt;
  if (NET.sendAcc >= 1 / SEND_HZ) {
    NET.sendAcc = 0;
    // 我方玩家状态
    send({
      t: 'p',
      x: +p.group.position.x.toFixed(2), y: +p.group.position.y.toFixed(2), z: +p.group.position.z.toFixed(2),
      f: +p.facing.toFixed(2), a: currentAnim(p), hp: Math.round(p.hp),
      sp: p.spinExtra ? +p.spinExtra.toFixed(2) : 0,
    });
    // 主机广播敌人权威状态
    if (NET.mode === 'host') {
      send({
        t: 'e',
        arr: G.enemies.map(e => [
          +e.group.position.x.toFixed(2), +e.group.position.z.toFixed(2),
          +e.facing.toFixed(2), Math.round(e.hp), e.state, e.dead ? 1 : 0,
        ]),
      });
    }
  }

  // 远端玩家插值
  const r = G.remote;
  if (r && r.active && NET.remoteState) {
    const s = NET.remoteState;
    r.group.position.lerp(_tmp.set(s.x, s.y, s.z), Math.min(1, rawDt * 10));
    r.facing = dampAngle(r.facing, s.f, 10, rawDt);
    r.model.rotation.y = r.facing + (s.sp || 0);
    r.hp = s.hp;
    if (s.a && s.a !== r.lastAnim) {
      r.lastAnim = s.a;
      const speed = { slash: 1.35, kick: 1.0, impact: 1.2, jump: 1.3, death: 1 }[s.a] || 1;
      r.anim.play(s.a, 0.15, speed);
    }
    r.anim.update(rawDt);
  }
}

const _tmp = new THREE.Vector3();

function currentAnim(p) {
  // 根据状态机推断展示动画
  switch (p.state) {
    case 'move': return p.stateAnim || 'walk';
    case 'dodge': return 'jump';
    case 'attackL': case 'skillQ': case 'skillR': return 'slash';
    case 'attackH': return 'kick';
    case 'skillF': return 'jump';
    case 'skillC': case 'hit': return 'impact';
    case 'dead': return 'death';
    default: return 'idle';
  }
}

function dampAngle(a, b, lambda, dt) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, lambda * dt);
}
