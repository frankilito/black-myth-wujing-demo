// 资产加载：Poly Haven GLTF / Mixamo FBX / PBR 贴图 / HDRI
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

export const manager = new THREE.LoadingManager();
const gltfLoader = new GLTFLoader(manager);
const fbxLoader = new FBXLoader(manager);
const texLoader = new THREE.TextureLoader(manager);
const rgbeLoader = new RGBELoader(manager);

const loadFill = document.getElementById('load-fill');
const loadText = document.getElementById('load-text');
manager.onProgress = (url, loaded, total) => {
  if (loadFill) loadFill.style.width = `${Math.round((loaded / total) * 100)}%`;
  if (loadText) loadText.textContent = `唤醒沉沙 ${loaded}/${total}`;
};

export const models = {};   // id -> THREE.Group (gltf.scene)
export const anims = {};    // name -> AnimationClip
export const textures = {}; // id -> {map, normalMap, aoMap...}
export let charFBX = null;   // castle_guard rig（敌人用）
export let bruteFBX = null;  // MaleBruteA 壮汉（主角悟净）
export let envHDR = null;

const GLTF_FILES = {
  namaqualand_cliff_01: 'namaqualand_cliff_01_2k.gltf',
  namaqualand_cliff_02: 'namaqualand_cliff_02_2k.gltf',
  rock_face_01: 'rock_face_01_2k.gltf',
  rock_face_02: 'rock_face_02.gltf',
  namaqualand_boulder_02: 'namaqualand_boulder_02_2k.gltf',
  namaqualand_boulder_03: 'namaqualand_boulder_03_2k.gltf',
  namaqualand_boulder_05: 'namaqualand_boulder_05_2k.gltf',
  namaqualand_stones_01: 'namaqualand_stones_01_2k.gltf',
  namaqualand_rocks_01: 'namaqualand_rocks_01.gltf',
  coast_rocks_01: 'coast_rocks_01_2k.gltf',
  sand_rocks_small_01: 'sand_rocks_small_01_2k.gltf',
  horse_statue_01: 'horse_statue_01.gltf',
  gothic_statue: 'gothic_statue_2k.gltf',
  ceramic_vase_01: 'ceramic_vase_01_1k.gltf',
  ceramic_vase_02: 'ceramic_vase_02_1k.gltf',
  ceramic_vase_03: 'ceramic_vase_03_1k.gltf',
  antique_ceramic_vase_01: 'antique_ceramic_vase_01_1k.gltf',
  jug_01: 'jug_01.gltf',
  brass_pot_01: 'brass_pot_01_1k.gltf',
  wooden_barrels_01: 'wooden_barrels_01_1k.gltf',
  wooden_lantern_01: 'wooden_lantern_01_1k.gltf',
  stone_fire_pit: 'stone_fire_pit_2k.gltf',
  dead_quiver_trunk: 'dead_quiver_trunk_2k.gltf',
  dead_tree_trunk_02: 'dead_tree_trunk_02_2k.gltf',
  dry_branches_medium_01: 'dry_branches_medium_01_1k.gltf',
};

async function loadGLTF(id) {
  const url = `assets/models/${id}/${GLTF_FILES[id]}`;
  try {
    const g = await gltfLoader.loadAsync(url);
    return g.scene;
  } catch (e) {
    console.warn('模型加载失败:', id, e.message || e);
    return null;
  }
}

const TEXTURE_SETS = ['ganges_river_pebbles', 'dark_rock', 'cobblestone_floor_08', 'coral_stone_wall'];

const ANIM_FILES = {
  idle:  'Sword And Shield Idle.fbx',
  walk:  'Sword And Shield Walk.fbx',
  run:   'Sword And Shield Run.fbx',
  slash: 'Sword And Shield Slash.fbx',
  kick:  'Sword And Shield Kick.fbx',
  impact:'Sword And Shield Impact.fbx',
  death: 'Sword And Shield Death.fbx',
  jump:  'Sword And Shield Jump.fbx',
  // skill_*.fbx / slash2.fbx 为非 Mixamo 标准骨架（R_leg/chest 等自定义命名），
  // 与 Brute 骨架不兼容，弃用；技能动作用标准剪辑变速组合实现
};

// 技能剪辑带根骨位移（非 in-place 导出），与代码位移叠加会"飘"。
// 拍平 Hips.position：XZ 固定为首帧；flattenY 时高度也固定（跳跃弧线由代码驱动）。
function stripRootMotion(clip, flattenY = false) {
  for (const t of clip.tracks) {
    if (!/hips\.position$/i.test(t.name)) continue;
    const v = t.values;
    const x0 = v[0], y0 = v[1], z0 = v[2];
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0;
      if (flattenY) v[i + 1] = y0;
      v[i + 2] = z0;
    }
  }
  return clip;
}
const ROOT_MOTION_FIX = { wave: false, slash2: false, power: false, cast: false, slam: true };

// 不同来源的 Mixamo 剪辑骨骼命名大小写不一（hips/Hips/mixamorigHips）。
// 以目标骨架实际名字为准，重写轨道名；无对应骨骼的轨道剔除。
export function normalizeClip(clip, boneNames) {
  const map = new Map();
  for (const n of boneNames) {
    map.set(n.toLowerCase(), n);
    map.set(('mixamorig' + n).toLowerCase(), n);
  }
  const tracks = [];
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf('.');
    const node = t.name.slice(0, dot), prop = t.name.slice(dot);
    const real = map.get(node.toLowerCase());
    if (!real) continue;
    const nt = t.clone();
    nt.name = real + prop;
    tracks.push(nt);
  }
  const c = clip.clone();
  c.tracks = tracks;
  return c;
}

function gltfPath(id) { return `assets/models/${id}/${GLTF_FILES[id]}`; }

export function prepTexSet(id, repeat = 4) {
  const dir = `assets/textures/${id}`;
  const map = texLoader.load(`${dir}/Diffuse.jpg`);
  const normalMap = texLoader.load(`${dir}/nor_gl.jpg`);
  const armMap = texLoader.load(`${dir}/arm.jpg`);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normalMap, armMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
  }
  return { map, normalMap, aoMap: armMap, roughnessMap: armMap, metalnessMap: armMap };
}

export async function loadAll() {
  const jobs = [];

  for (const id of Object.keys(GLTF_FILES)) {
    jobs.push(loadGLTF(id).then(s => { if (s) models[id] = s; }));
  }

  jobs.push(fbxLoader.loadAsync('assets/models/wujin_src/castle_guard_01.fbx').then(f => { charFBX = f; }));
  jobs.push(fbxLoader.loadAsync('assets/models/wujin_src/brute.fbx').then(f => { bruteFBX = f; }));

  for (const [name, file] of Object.entries(ANIM_FILES)) {
    jobs.push(fbxLoader.loadAsync(`assets/models/wujin_src/${file}`).then(f => {
      if (f.animations && f.animations.length) {
        let clip = f.animations[0];
        if (name in ROOT_MOTION_FIX) clip = stripRootMotion(clip, ROOT_MOTION_FIX[name]);
        anims[name] = clip;
      }
    }));
  }

  // HDRI 弃用（火焰色调不适合水府场景），保留下载文件与清单记录

  for (const id of TEXTURE_SETS) textures[id] = prepTexSet(id);

  await Promise.all(jobs);
}

// 通用：给加载好的 GLTF 设置阴影与材质微调
export function prepModel(root, { castShadow = true, receiveShadow = true, envMapIntensity = 1 } = {}) {
  root.traverse(o => {
    if (o.isMesh) {
      o.castShadow = castShadow;
      o.receiveShadow = receiveShadow;
      if (o.material) {
        o.material.envMapIntensity = envMapIntensity;
        if (o.material.map) o.material.map.anisotropy = 8;
      }
    }
  });
  return root;
}
