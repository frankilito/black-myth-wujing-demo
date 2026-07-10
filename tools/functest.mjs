// 功能测试：命中敌人 / 打碎陶罐 / 点燃火盆 / FPS
import { chromium } from 'playwright';

const b = await chromium.launch({ headless: false, args: ['--window-position=50,50'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
p.on('pageerror', e => console.log('PAGEERROR:', e.message.slice(0, 120)));
await p.goto('http://localhost:8967/');
await p.waitForSelector('#title-screen:not(.hidden)', { timeout: 60000 });
await p.click('#btn-start');
await p.waitForTimeout(800);

// 1) FPS 测量（3秒）
const fps = await p.evaluate(() => new Promise(res => {
  let n = 0; const t0 = performance.now();
  const tick = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(tick); else res((n / 3).toFixed(1)); };
  requestAnimationFrame(tick);
}));
console.log('FPS:', fps);

// 2) 攻击敌人测试
const combat = await p.evaluate(() => {
  const G = window.G;
  const e = G.enemies[0];
  const hp0 = e.hp;
  // 站到敌人面前
  G.player.group.position.copy(e.group.position).add(new (G.player.group.position.constructor)(0, 0, 2));
  G.player.facing = Math.PI; // 面向 -z 即敌人
  return { hp0, name: e.name };
});
await p.mouse.click(640, 400); // 轻击
await p.waitForTimeout(900);
const afterL = await p.evaluate(() => window.G.enemies[0].hp);
console.log(`轻击: ${combat.hp0} -> ${afterL} ${afterL < combat.hp0 ? 'HIT-OK' : 'MISS!'}`);

// 3) 打碎陶罐（先移开敌人避免干扰）
const pot = await p.evaluate(() => {
  const G = window.G;
  G.enemies.forEach(e => { e.group.position.set(35, 0, 35); e.state = 'patrol'; e.patrolC.set(35, 0, 35); });
  const d = G.world.destructibles.find(d => !d.broken && d.type === 'pot');
  G.player.group.position.set(d.pos.x, d.pos.y, d.pos.z + 1.5);
  G.player.facing = Math.PI;
  G.player.hp = 100; G.player.state = 'idle'; G.player.stateT = 0;
  return d.pos;
});
await p.mouse.click(640, 400);
await p.waitForTimeout(900);
const broken = await p.evaluate(() => window.G.world.destructibles.filter(d => d.broken).length);
console.log('已碎器物:', broken, broken > 0 ? 'BREAK-OK' : 'FAIL');

// 4) 点燃火盆
const brazier = await p.evaluate(() => {
  const G = window.G;
  const it = G.world.interactables.find(i => i.type === 'brazier' && !i.brazier.lit);
  if (!it) return null;
  G.player.group.position.set(it.pos.x + 1.2, it.pos.y, it.pos.z);
  return true;
});
if (brazier) {
  await p.waitForTimeout(300);
  await p.keyboard.press('KeyE');
  await p.waitForTimeout(500);
  const lit = await p.evaluate(() => window.G.world.braziers.filter(b => b.lit).length);
  console.log('已点燃火盆数:', lit, lit >= 4 ? 'IGNITE-OK' : '(初始3个)');
}

// 5) 技能测试
await p.keyboard.press('KeyQ');
await p.waitForTimeout(1500);
console.log('技能后状态:', await p.evaluate(() => window.G.player.state));

await p.screenshot({ path: 'shots/07_functest.png' });
await b.close();
console.log('functest done');
