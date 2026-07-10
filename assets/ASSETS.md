# 资产来源与授权清单（ASSETS）

本项目仅使用合法授权资产。三类来源：

## 1. Poly Haven — CC0 1.0（公有领域，可自由使用）

来源：https://polyhaven.com （每项资产页 = `https://polyhaven.com/a/<id>`）

**扫描模型（assets/models/，gltf + 2k/1k 贴图）**

| 资产 ID | 用途 |
|---|---|
| namaqualand_cliff_01 / 02, rock_face_01 / 02 | 洞窟环形崖壁 |
| namaqualand_boulder_02 / 03 / 05, coast_rocks_01, namaqualand_rocks_01, namaqualand_stones_01, sand_rocks_small_01 | 巨石、浅滩石堆 |
| horse_statue_01 | 水府神驹石像 ×2 |
| gothic_statue | 跪姿守卫石像 ×2 |
| ceramic_vase_01/02/03, antique_ceramic_vase_01, jug_01 | 可破坏陶瓷器 |
| brass_pot_01 | 祭坛青铜器 |
| wooden_barrels_01 | 可破坏木桶 |
| wooden_lantern_01 | 入口木灯笼 |
| stone_fire_pit | 火盆（可点燃） |
| dead_quiver_trunk, dead_tree_trunk_02, dry_branches_medium_01 | 沉木枯枝 |

**PBR 贴图（assets/textures/，2k jpg：Diffuse / nor_gl / arm / Displacement）**

| 贴图集 | 用途 |
|---|---|
| ganges_river_pebbles | 湖床与滩地 |
| cobblestone_floor_08 | 神殿高台石板 |
| coral_stone_wall | 祭坛/石柱/残碑 |
| dark_rock | 穹顶、钟乳石 |
| cliff_side, damp_sand | 备用（当前未直接引用） |

**HDRI**：the_sky_is_on_fire（已下载，最终版未使用——色调不合，保留存档）

下载脚本：`tools/download_assets.mjs`、`tools/download_textures.mjs`（含逐文件 URL）。
机读清单：`assets/ASSET_MANIFEST.json`。

## 2. Adobe Mixamo — 免费授权（可用于个人/商业项目，不可二次分发原始资产）

来源：https://www.mixamo.com （目录内附原始 readme.txt 声明）

- `assets/models/wujin_src/brute.fbx` + `MaleBruteA_*.png` — 主角悟净基体（壮汉，运行时半妖化换色、隐藏自带战斧、加程序化斗笠）
- `assets/models/wujin_src/castle_guard_01.fbx` — 敌人（水府亡卒）模型与骨架
- `Sword And Shield {Idle, Walk, Run, Slash, Kick, Impact, Death, Jump}.fbx` — 基础 8 组骨骼动画
- `skill_wave / slash2 / skill_slam / skill_power / skill_cast.fbx` — 非 Mixamo 标准骨架（自定义 rig），与 Brute 不兼容，已弃用存档
- `warrok.fbx + tex_warrok_*` / `mremireh.fbx` — 备选角色基体（当前未使用，存档）

本项目为非商业学术演示，符合 Mixamo 使用条款；FBX 原文件仅作为本地演示运行所需，不单独二次分发。

## 3. 程序化自制（本项目代码生成，无外部素材）

- 沙悟净头部造型（蓝黑面容/怒目/红鬃发裙发罩/虬髯/金头箍，`js/character.js buildWujinHead`）
- 月牙铲（降妖宝杖）、巨型纪念碑、骷髅念珠、石柱/台阶/残碑几何
- 残碑刻字/幡旗符文（Canvas 绘制）、水面法线图、伪焦散贴图（Canvas 程序生成）
- 全部粒子特效（鬼火/水花/尘土/火星/碎片/光尘）
- 全部音效（WebAudio 合成器实时生成，无音频文件）

## 明确不包含

- 任何《黑神话：悟空》或其他商业游戏的模型、贴图、音频、UI、Logo、拆包资源
- 任何需付费或未授权素材
