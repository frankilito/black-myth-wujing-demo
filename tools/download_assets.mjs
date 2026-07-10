// Poly Haven CC0 asset downloader — fetches .gltf + referenced buffers/textures
import { mkdir, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = path.join(ROOT, 'assets/models');
const HDRI_DIR = path.join(ROOT, 'assets/hdri');

// [id, resolution]
const MODELS = [
  ['namaqualand_boulder_02', '2k'],
  ['namaqualand_boulder_03', '2k'],
  ['namaqualand_boulder_05', '2k'],
  ['namaqualand_cliff_01', '2k'],
  ['namaqualand_cliff_02', '2k'],
  ['coast_rocks_01', '2k'],
  ['sand_rocks_small_01', '2k'],
  ['namaqualand_stones_01', '2k'],
  ['rock_face_01', '2k'],
  ['dead_quiver_trunk', '2k'],
  ['dead_tree_trunk_02', '2k'],
  ['dead_quiver_branch_01', '1k'],
  ['tree_stump_01', '1k'],
  ['dry_branches_medium_01', '1k'],
  ['ceramic_vase_01', '1k'],
  ['ceramic_vase_02', '1k'],
  ['ceramic_vase_03', '1k'],
  ['antique_ceramic_vase_01', '1k'],
  ['wooden_lantern_01', '1k'],
  ['wooden_barrels_01', '1k'],
  ['stone_fire_pit', '2k'],
  ['gothic_statue', '2k'],
  ['brass_pot_01', '1k'],
  ['grass_bermuda_01', '1k'],
];

const HDRIS = [
  ['the_sky_is_on_fire', '2k'],
];

async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
async function download(url, dest) {
  if (existsSync(dest)) return 'skip';
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const buf = Buffer.from(await r.arrayBuffer());
  await writeFile(dest, buf);
  return `${(buf.length / 1e6).toFixed(1)}MB`;
}

const manifest = [];

for (const [id, res] of MODELS) {
  try {
    const files = await fetchJSON(`https://api.polyhaven.com/files/${id}`);
    const entry = files.gltf?.[res]?.gltf;
    if (!entry) { console.log(`!! no gltf ${res} for ${id}`); continue; }
    const dir = path.join(MODELS_DIR, id);
    await mkdir(dir, { recursive: true });
    const gltfUrl = entry.url;
    const base = gltfUrl.slice(0, gltfUrl.lastIndexOf('/') + 1);
    const gltfName = gltfUrl.slice(gltfUrl.lastIndexOf('/') + 1);
    const r = await fetch(gltfUrl);
    if (!r.ok) throw new Error(`${r.status} ${gltfUrl}`);
    const gltfText = await r.text();
    await writeFile(path.join(dir, gltfName), gltfText);
    JSON.parse(gltfText); // validate
    // include map: local relative path -> { url } with the authoritative location
    const inc = new Map(Object.entries(entry.include || {}).map(([k, v]) => [k, v.url]));
    for (const [rel, url] of inc) {
      const dest = path.join(dir, decodeURIComponent(rel));
      await mkdir(path.dirname(dest), { recursive: true });
      const s = await download(url, dest);
      process.stdout.write(`  ${id}/${rel}: ${s}\n`);
    }
    manifest.push({ id, res, file: `${id}/${gltfName}`, source: `https://polyhaven.com/a/${id}`, license: 'CC0' });
    console.log(`OK ${id}`);
  } catch (e) {
    console.log(`FAIL ${id}: ${e.message}`);
  }
}

for (const [id, res] of HDRIS) {
  try {
    const files = await fetchJSON(`https://api.polyhaven.com/files/${id}`);
    const entry = files.hdri?.[res]?.hdr;
    if (!entry) { console.log(`!! no hdr ${res} for ${id}`); continue; }
    await mkdir(HDRI_DIR, { recursive: true });
    const dest = path.join(HDRI_DIR, `${id}_${res}.hdr`);
    const s = await download(entry.url, dest);
    console.log(`OK hdri ${id}: ${s}`);
    manifest.push({ id, res, file: `hdri/${id}_${res}.hdr`, source: `https://polyhaven.com/a/${id}`, license: 'CC0' });
  } catch (e) {
    console.log(`FAIL hdri ${id}: ${e.message}`);
  }
}

await writeFile(path.join(ROOT, 'assets/ASSET_MANIFEST.json'), JSON.stringify(manifest, null, 2));
console.log('manifest written,', manifest.length, 'assets');
