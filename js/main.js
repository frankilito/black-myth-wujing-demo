// 黑神话·悟净 — 沉沙水府 · 主循环与渲染管线
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

import { loadAll } from './assets.js';
import { buildWorld, updateWorld } from './world.js';
import { createPlayer, updatePlayer, spawnRemotePlayer } from './player.js';
import { spawnEnemies, updateEnemies } from './enemy.js';
import { updateCombat, shake, damageEnemy, applyNetHurt, breakDestructible } from './combat.js';
import { NET, host as netHost, join as netJoin, on as netOn, updateNet } from './net.js';
import { updateFX, initFX } from './fx.js';
import * as FX from './fx.js';
import { updateInteract } from './interact.js';
import { initAudio, amb } from './audio.js';
import { ui } from './ui.js';

export const G = {
  state: 'loading',        // loading | title | play | dead
  scene: null, camera: null, renderer: null, composer: null,
  clock: new THREE.Clock(),
  time: 0,
  timeScale: 1,            // hit-stop 用
  player: null,
  enemies: [],
  combatEvents: [],
  world: null,
  keys: {},
  keysPressed: {},
  mouse: { dx: 0, dy: 0, down: [false, false, false], pressed: [false, false, false] },
  locked: false,
  quality: { pixelRatio: Math.min(devicePixelRatio, 2) },
};
window.G = G; // 调试用

const canvas = document.getElementById('game');

function setupRenderer() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(G.quality.pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  G.renderer = renderer;

  G.scene = new THREE.Scene();
  G.camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);
  G.camera.position.set(0, 3, 8);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(G.scene, G.camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.9, 0.82);
  composer.addPass(bloom);
  const fxaa = new ShaderPass(FXAAShader);
  fxaa.material.uniforms.resolution.value.set(1 / (innerWidth * G.quality.pixelRatio), 1 / (innerHeight * G.quality.pixelRatio));
  composer.addPass(fxaa);
  composer.addPass(new OutputPass());
  G.composer = composer;
  G.bloom = bloom;
  G.fxaa = fxaa;
}

addEventListener('resize', () => {
  if (!G.renderer) return;
  G.camera.aspect = innerWidth / innerHeight;
  G.camera.updateProjectionMatrix();
  G.renderer.setSize(innerWidth, innerHeight);
  G.composer.setSize(innerWidth, innerHeight);
  G.fxaa.material.uniforms.resolution.value.set(1 / (innerWidth * G.quality.pixelRatio), 1 / (innerHeight * G.quality.pixelRatio));
});

// ---------- 输入 ----------
addEventListener('keydown', e => {
  G.keys[e.code] = true;
  if (!e.repeat) G.keysPressed[e.code] = performance.now();
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => { G.keys[e.code] = false; });
canvas.addEventListener('mousedown', e => { G.mouse.down[e.button] = true; G.mouse.pressed[e.button] = performance.now(); });
addEventListener('mouseup', e => { G.mouse.down[e.button] = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => {
  if (G.locked) { G.mouse.dx += e.movementX; G.mouse.dy += e.movementY; }
});
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === canvas;
});

function requestLock() { if (!G.locked) canvas.requestPointerLock(); }

// ---------- 流程 ----------
async function boot() {
  setupRenderer();
  await loadAll();
  initFX(G.scene);
  G.world = buildWorld(G);
  G.player = createPlayer(G);
  spawnEnemies(G);

  document.getElementById('loading').classList.add('hidden');
  document.getElementById('title-screen').classList.remove('hidden');
  G.state = 'title';

  const mpStatus = document.getElementById('mp-status');

  function startGame(mp) {
    initAudio();
    amb.start();
    document.getElementById('title-screen').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    G.state = 'play';
    if (mp && !G.remote) G.remote = spawnRemotePlayer(G);
    requestLock();
  }

  // 网络消息
  netOn('p', m => { NET.remoteState = m; });
  netOn('e', m => { G.enemyMirror = m.arr; });
  netOn('dmg', m => {
    const e = G.enemies[m.i];
    if (e && !e.dead) damageEnemy(G, e, m.dmg, !!m.heavy);
  });
  netOn('hurt', m => applyNetHurt(G, m.dmg));
  netOn('ev', m => {
    if (m.k === 'break') {
      const d = G.world.destructibles[m.i];
      if (d) breakDestructible(G, d, true);
    } else if (m.k === 'ignite') {
      const b = G.world.braziers[m.i];
      if (b) G.world.igniteBrazier(b);
    } else if (m.k === 'fxq') {
      FX.burstSkillWave(new THREE.Vector3(m.x, m.y + 0.4, m.z));
    } else if (m.k === 'fxr' && G.remote) {
      FX.spawnSpiral(G.remote.group.position, { ttl: 1.35, radius: 1.7, height: 3.0 });
    } else if (m.k === 'fxf') {
      FX.burstSlam(new THREE.Vector3(m.x, m.y, m.z));
      shake.add(0.4);
    } else if (m.k === 'fxc') {
      if (G.remote) FX.spawnAura(G.remote.group.position, 6);
      if (NET.mode === 'host') G.combatEvents.push({ type: 'roar', range: 6.5, pos: new THREE.Vector3(m.x, m.y, m.z) });
    }
  });
  netOn('bye', () => {
    ui.msg('同伴已离线');
    if (G.remote) { G.remote.active = false; G.remote.group.visible = false; }
  });

  document.getElementById('btn-start').addEventListener('click', () => startGame(false));
  document.getElementById('btn-host').addEventListener('click', () => {
    mpStatus.innerHTML = '正在开房……';
    netHost(
      code => { mpStatus.innerHTML = `房号 <span class="code">${code}</span> · 把房号发给同伴，等待入伙……`; },
      () => { mpStatus.textContent = '同伴已入伙！'; setTimeout(() => startGame(true), 600); },
      err => { mpStatus.textContent = '开房失败：' + (err.message || err.type || err); }
    );
  });
  document.getElementById('btn-join').addEventListener('click', () => {
    const code = document.getElementById('join-code').value.trim();
    if (code.length < 4) { mpStatus.textContent = '请输入 6 位房号'; return; }
    mpStatus.textContent = '正在入伙……';
    netJoin(
      code,
      () => { mpStatus.textContent = '已连上主机！'; setTimeout(() => startGame(true), 600); },
      err => { mpStatus.textContent = '入伙失败：' + (err.message || err.type || err); }
    );
  });
  canvas.addEventListener('click', () => { if (G.state === 'play') requestLock(); });

  document.getElementById('btn-respawn').addEventListener('click', () => {
    document.getElementById('death-screen').classList.add('hidden');
    G.player.respawn();
    G.state = 'play';
    requestLock();
  });

  requestAnimationFrame(loop);
}

let lastT = 0;
function loop(t) {
  requestAnimationFrame(loop);
  const rawDt = Math.min((t - lastT) / 1000 || 0.016, 0.05);
  lastT = t;
  const dt = rawDt * G.timeScale;
  G.time += dt;

  // hit-stop 恢复
  G.timeScale += (1 - G.timeScale) * Math.min(1, rawDt * 8);

  if (G.state === 'play' || G.state === 'dead') {
    updatePlayer(G, dt, rawDt);
    updateEnemies(G, dt);
    updateCombat(G, dt, rawDt);
    updateInteract(G, dt);
  }
  updateWorld(G, dt);
  updateFX(G, dt);
  updateNet(G, rawDt);
  // 命中 FOV 冲击（瞬间收窄再回弹）
  G.fovKick = Math.max(0, (G.fovKick || 0) - rawDt * 26);
  const fov = 55 - G.fovKick;
  if (Math.abs(G.camera.fov - fov) > 0.01) {
    G.camera.fov = fov;
    G.camera.updateProjectionMatrix();
  }
  shake.apply(G.camera, rawDt);
  ui.update(G, rawDt);

  // 边沿输入 0.3s 缓冲窗口：受击/技能后仍能吃到刚按下的键（连招手感）
  const nowMs = performance.now();
  for (const k in G.keysPressed) if (nowMs - G.keysPressed[k] > 300) delete G.keysPressed[k];
  for (let i = 0; i < 3; i++) if (G.mouse.pressed[i] && nowMs - G.mouse.pressed[i] > 300) G.mouse.pressed[i] = false;

  G.composer.render();
}

boot().catch(e => {
  console.error(e);
  const lt = document.getElementById('load-text');
  if (lt) lt.textContent = '加载出错: ' + (e.message || e);
});
