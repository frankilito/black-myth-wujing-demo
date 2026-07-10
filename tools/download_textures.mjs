// Poly Haven CC0 texture downloader
import { mkdir, writeFile, appendFile } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEX_DIR = path.join(ROOT, 'assets/textures');

const TEXTURES = [
  ['ganges_river_pebbles', '2k'],
  ['damp_sand', '2k'],
  ['cliff_side', '2k'],
  ['dark_rock', '2k'],
  ['cobblestone_floor_08', '2k'],
  ['coral_stone_wall', '2k'],
];
const MAPS = ['Diffuse', 'nor_gl', 'arm', 'Displacement'];

for (const [id, res] of TEXTURES) {
  const r = await fetch(`https://api.polyhaven.com/files/${id}`);
  const files = await r.json();
  const dir = path.join(TEX_DIR, id);
  await mkdir(dir, { recursive: true });
  for (const m of MAPS) {
    const e = files[m]?.[res]?.jpg;
    if (!e) { console.log(`  (no ${m} for ${id})`); continue; }
    const dest = path.join(dir, `${m}.jpg`);
    if (existsSync(dest)) { console.log(`  skip ${id}/${m}`); continue; }
    const rr = await fetch(e.url);
    if (!rr.ok) { console.log(`  FAIL ${id}/${m} ${rr.status}`); continue; }
    await writeFile(dest, Buffer.from(await rr.arrayBuffer()));
    console.log(`  ok ${id}/${m}`);
  }
  console.log(`OK ${id}`);
}
console.log('textures done');
