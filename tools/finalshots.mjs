// 最终展示：录屏一段完整流程 + 多角度精选截图
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'shots');

const b = await chromium.launch({ headless: false, args: ['--window-position=40,40'] });
const ctx = await b.newContext({
  viewport: { width: 1600, height: 900 },
  recordVideo: { dir: path.join(OUT, 'video'), size: { width: 1600, height: 900 } },
});
const p = await ctx.newPage();
try {
await p.goto('http://localhost:8967/');
await p.waitForSelector('#title-screen:not(.hidden)', { timeout: 60000 });
await p.screenshot({ path: path.join(OUT, 'f01_title.png') });
await p.waitForTimeout(1200);
await p.click('#btn-start');
await p.waitForTimeout(1000);

// —— 开场全景（出生点看向神殿）
await p.evaluate(() => {
  const G = window.G;
  G.player.camPitch = 0.12; G.player.camYaw = 0; G.player.camDist = 7;
});
await p.waitForTimeout(600);
await p.screenshot({ path: path.join(OUT, 'f02_vista.png') });

// —— 向湖边走 + 涉水
await p.keyboard.down('KeyW');
await p.waitForTimeout(2600);
await p.screenshot({ path: path.join(OUT, 'f03_wading.png') });
await p.waitForTimeout(1400);
await p.keyboard.up('KeyW');

// —— 敌人战斗：诱敌 + 攻击
await p.evaluate(() => {
  const G = window.G;
  const e = G.enemies.find(e => !e.dead);
  if (e) { // 把一个敌人放到玩家面前3米
    const V = G.player.group.position.constructor;
    e.group.position.copy(G.player.group.position).add(new V(0, 0, -4));
    e.state = 'chase'; e.stateT = 0;
  }
});
await p.waitForTimeout(700);
await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up(); // 轻击
await p.waitForTimeout(320);
await p.screenshot({ path: path.join(OUT, 'f04_combat_hit.png') });
await p.waitForTimeout(500);
await p.mouse.down({ button: 'right' }); await p.waitForTimeout(40); await p.mouse.up({ button: 'right' }); // 重击
await p.waitForTimeout(700);
await p.screenshot({ path: path.join(OUT, 'f05_heavy.png') });

// —— 技能连段展示：C 怒吼强化 → R 三旋 → F 天坠 → Q 怒涛
await p.evaluate(() => {
  const G = window.G;
  G.player.hp = 300; G.player.maxHp = 300;
  G.enemies.forEach((e, i) => { if (!e.dead) e.group.position.copy(G.player.group.position).add(new (G.player.group.position.constructor)((i - 1) * 2.6, 0, -3.5)); });
});
await p.keyboard.press('KeyC');
await p.waitForTimeout(800);
await p.screenshot({ path: path.join(OUT, 'f11_roar.png') });
await p.waitForTimeout(400);
await p.keyboard.press('KeyR');
await p.waitForTimeout(600);
await p.screenshot({ path: path.join(OUT, 'f12_spin.png') });
await p.waitForTimeout(1000);
await p.keyboard.press('KeyF');
await p.waitForTimeout(640);
await p.screenshot({ path: path.join(OUT, 'f13_slam.png') });
await p.waitForTimeout(800);

// —— 技能
await p.waitForTimeout(600);
await p.keyboard.press('KeyQ');
await p.waitForTimeout(900);
await p.screenshot({ path: path.join(OUT, 'f06_skill.png') });
await p.waitForTimeout(1500);

// —— 上平台：神殿正景
await p.evaluate(() => {
  const G = window.G;
  G.player.group.position.set(0, 1.5, -19);
  G.player.facing = Math.PI;
  G.player.camYaw = Math.PI; G.player.camPitch = 0.22; G.player.camDist = 9;
});
await p.waitForTimeout(800);
await p.screenshot({ path: path.join(OUT, 'f07_shrine_front.png') });

// —— 点燃火盆特写
await p.evaluate(() => {
  const G = window.G;
  const it = G.world.interactables.find(i => i.type === 'brazier' && !i.brazier.lit);
  if (it) {
    G.player.group.position.set(it.pos.x + 1.4, it.pos.y, it.pos.z + 0.5);
    G.player.facing = -Math.PI / 2;
    G.player.camYaw = -Math.PI / 2 + 0.5; G.player.camPitch = 0.1; G.player.camDist = 3.4;
  }
});
await p.waitForTimeout(500);
await p.keyboard.press('KeyE');
await p.waitForTimeout(900);
await p.screenshot({ path: path.join(OUT, 'f08_ignite.png') });

// —— 打碎陶罐
await p.evaluate(() => {
  const G = window.G;
  G.enemies.forEach(e => { if (!e.dead) { e.group.position.set(35, 0, 35); e.patrolC.set(35, 0, 35); e.state = 'patrol'; } });
  const d = G.world.destructibles.find(d => !d.broken && d.type === 'pot');
  G.player.group.position.set(d.pos.x, d.pos.y, d.pos.z + 1.6);
  G.player.facing = Math.PI;
  G.player.camYaw = 0.4; G.player.camPitch = 0.12; G.player.camDist = 3.6;
  G.player.state = 'idle';
});
await p.waitForTimeout(400);
await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up();
await p.waitForTimeout(420);
await p.screenshot({ path: path.join(OUT, 'f09_potbreak.png') });

// —— 巨链与光柱仰拍
await p.evaluate(() => {
  const G = window.G;
  G.player.group.position.set(-4, 0, 8);
  G.player.camYaw = 2.4; G.player.camPitch = 0.85; G.player.camDist = 8;
});
await p.waitForTimeout(800);
await p.screenshot({ path: path.join(OUT, 'f10_chains_godray.png') });

// 结束录屏
await p.waitForTimeout(800);
} catch (e) {
  console.log('interrupted:', e.message.split('\n')[0]);
}
try { await ctx.close(); } catch {}
try { await b.close(); } catch {}
console.log('final shots + video done');
