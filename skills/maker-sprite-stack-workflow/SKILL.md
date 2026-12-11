---
name: maker-sprite-stack-workflow
description: 制作或复用 TapTap Maker「精灵堆叠 · 伪 3D 载具与机甲」画布模板：从正交四视图 PNG 自动切出俯视 45° Z 轴透明切片条带与横版 2.5D X 轴景深切片（含车轮/肢体分离），并按需接入 UrhoX 原生 Lua 场景。适用于像素载具、坦克、机甲和伪 3D 道具，不用于常规 3D GLB/MDL 建模或 UI 切图。
---

# 精灵堆叠 · 伪 3D 载具与机甲工作流

本 Skill 配套官方画布模板「精灵堆叠 · 俯视 45° 伪 3D」（`7e1cb6ad-732f-4dc3-a951-000000000028`）与「精灵堆叠 · 横版 2.5D（车轮分离）」（`7e1cb6ad-732f-4dc3-a951-000000000029`）。
画布负责风格设定、四视图母版确认与成品预览；本 Skill 负责确定性切片、质检和 UrhoX 原生落地。

## 1. 读取画布输入（支持 2K AI 四视图直接入参）

- **更换车型/机甲**：先在画布中替换「① 设计稿」（或直接拖入你的概念图），用画布生图或外部 AI 生成「② 正交四视图」（四视图水平并排：`顶视 | 侧视 | 正视 | 后视`，优先纯品红 `#FF00FF` 实底或透明底，车头在顶视中朝下、侧视中朝右）。
- 脚本默认开启 `--input-mode auto`，**直接兼容任意分辨率（含 2K/16:9）的 AI 生图**：自动边缘泛洪 + 品红/绿幕/纯色抠底、自动切分 4 个视图区域、按统一地平线对齐并量化到 `(W, L, H)` 像素栅格。
- 若你提供的是已对齐的精确透明母版（尺寸 `3*W + L + 12 × max(L, H)`），可用 `--input-mode exact` 走零重采样直切。

## 2. 运行确定性切片脚本（俯视 + 横版 + 自动播放预览）

使用配套脚本 `scripts/slice_sprite_stack.py`（仅需 Python 3 + Pillow；优先使用 `taptap-maker python path`）：

```bash
python3 <Skill目录>/scripts/slice_sprite_stack.py \
  --sheet <四视图PNG绝对路径> \
  --width 18 --length 40 --height 14 \
  --out <项目目录>/assets/SpriteStack/<车型名> \
  --mode both \
  --input-mode auto \
  --axles 9,31 --wheel-y 3.5 --wheel-r 3.6
```

输出产物：

- `--mode topdown`：输出俯视 45° `slices_topdown.png`（水平条带，`W*H × L`）+ 16 帧 `240×180` 自动播放预览 `preview_topdown_anim.png` + `manifest.json`。
- `--mode side`：沿 X 景深轴重切输出 `side_slices/slice_00..png`（自动挖空轮拱）、4 层独立旋转轮胎 `wheel_slices/wheel_00..03.png`、以及 36 帧 `320×240` 三车道变道预览 `preview_side_anim.png`（左变道后 3/4 → 居中侧视 → 右变道前 3/4 慢速循环）。
- `--mode both`：同时输出上述两套切片与两套预览精灵表，并写入 `manifest.json`（含推荐渲染参数与 `frameSetInfo` 自动播放配置）。
- 回导画布预览：可通过 `taptap-maker canvas import` 把生成的切片图与 `preview_*_anim.png`（配合 `manifest.json` 中的 `frameSetInfo`）导入画布对照确认。
- 对非凸复杂模型（如带独立双炮管的坦克、带盾牌/V 字天线的机甲），如发现四视图相交出现重影，应把突出部件拆为独立四视图或改用体素直接导片，不要强行用单张四视图硬切。

## 3. 切片质检（接入引擎前必查）

1. 检查 `manifest.json` 的 `warnings`、层数、透明通道与有效像素数；若出现告警（如层数过少），优先检查 AI 四视图是否带文字/边框、车头方向是否统一（顶视朝下、侧视朝右）或调整 `--bg-tolerance`。
2. 非轮式模型（如双足机甲、悬浮飞船、静态道具）在横版模式传 `--axles ""` 跳过轮拱挖空与轮胎生成；多轴载具按新车型比例调整 `--width/--length/--height` 与 `--axles`。
3. 俯视 45° 层高默认取 `0.52`（与地面 `0.55` 压缩比一致），横版 2.5D 透视相机水平 FOV 建议控制在 **38°~44°**。

## 4. 交付产物与游戏接入说明

默认交付清洗后的透明切片目录、`preview_*_anim.png` 预览图集及 `manifest.json`（含尺寸、层数、轮轴坐标与预览帧配置），不强行向用户工程注入业务框架。

当用户需要接入游戏时，由当前 AI 结合项目现有的场景、相机与控制逻辑自行设计接入方式；`assets/SpriteStackTopDown.lua` 与 `assets/SideStackVehicle.lua` 仅作为 UrhoX 最小原理参考，接入时注意以下关键点：

- **像素清晰度**：切片贴图关闭 mipmap（`SetNumLevels(1)`）并设 `FILTER_NEAREST`，防止像素发糊。
- **俯视 45°**：层高默认取 `0.52`；玩家主角可实时逐层堆叠，批量 NPC/车流建议用 16 向预烘焙图降低绘制开销。
- **横版 2.5D（车轮分离）**：车身侧视切片挂到 `Models/Plane.mdl` 沿 Z 等距排开，车轮/双腿作为独立子节点随行驶距离旋转或迈步；透视相机水平 FOV 建议控制在 **38°~44°** 防止矮车身拉伸。
- **透明材质与 Metal 兼容**：透明像素贴图使用内置 `Techniques/DiffAlpha.xml`；macOS Metal 1.40.1 下需在克隆的 `RenderPath` 上关闭 `FXAA2 / BloomHDR / AutoExposure / DOF` 以防黑屏。
