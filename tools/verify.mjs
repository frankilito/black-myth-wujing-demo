// 无头浏览器验证：加载页面 → 等待标题界面 → 进入游戏 → 截图 + 收集控制台错误
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'shots');
const URL = 'http://localhost:8967/';

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded' });

// 等待加载完成（标题出现）或超时
try {
  await page.waitForSelector('#title-screen:not(.hidden)', { timeout: 60000 });
  console.log('TITLE OK');
} catch {
  console.log('TITLE TIMEOUT — loading stuck');
  const lt = await page.textContent('#load-text').catch(() => '?');
  console.log('load-text:', lt);
}
await page.screenshot({ path: path.join(OUT, '01_title.png') });

// 进入游戏
await page.click('#btn-start').catch(e => console.log('start click fail', e.message));
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(OUT, '02_ingame.png') });

// 前进几步 + 攻击
await page.keyboard.down('KeyW');
await page.waitForTimeout(1800);
await page.keyboard.up('KeyW');
await page.mouse.click(800, 450); // 轻攻击
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(OUT, '03_attack.png') });

// 传送到神殿前看场景
await page.evaluate(() => {
  const G = window.G;
  G.player.group.position.set(0, 1.5, -12);
  G.player.camYaw = 0; G.player.camPitch = 0.18;
});
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, '04_shrine.png') });

// 湖中涉水机位
await page.evaluate(() => {
  const G = window.G;
  G.player.group.position.set(-6, 0, 14);
  G.player.camYaw = -0.5; G.player.camPitch = 0.12;
});
await page.keyboard.down('KeyW');
await page.waitForTimeout(1400);
await page.keyboard.up('KeyW');
await page.screenshot({ path: path.join(OUT, '05_lake.png') });

// 角色近景
await page.evaluate(() => {
  const G = window.G;
  G.player.group.position.set(4, 1.5, -20);
  G.player.camYaw = 2.6; G.player.camPitch = 0.02; G.player.camDist = 2.8;
});
await page.waitForTimeout(700);
await page.screenshot({ path: path.join(OUT, '06_char.png') });
await page.evaluate(() => { window.G.player.camDist = 6.2; });

// 状态输出
const state = await page.evaluate(() => {
  const G = window.G;
  return G ? {
    state: G.state,
    player: G.player ? { x: +G.player.group.position.x.toFixed(1), z: +G.player.group.position.z.toFixed(1), hp: G.player.hp, anim: G.player.state } : null,
    enemies: G.enemies.length,
    drawcalls: G.renderer.info.render.calls,
    tris: G.renderer.info.render.triangles,
  } : 'no G';
});
console.log('STATE:', JSON.stringify(state));
console.log('ERRORS:', errors.length ? errors.slice(0, 10) : 'none');
await browser.close();
