---
name: maker-hd2d-scene-workflow
description: 制作或复用 TapTap Maker「横版 2.5D · 6 层景深、分层雾与光影」画布模板：把 6 张独立透明像素图层直接接入 UrhoX 原生透视相机、Models/Plane.mdl 真 Z 轴视差、Zone 分层雾与 PointLight/SpotLight 实时光影（含 macOS Metal 1.40.1 安全渲染配置）。适用于横版动作/驾驶/探索类 HD-2D 像素场景，不用于复杂离线光追或 UI 布局。
---

# 横版 2.5D · 6 层景深、分层雾与光影工作流

本 Skill 配套官方画布模板「横版 2.5D · 6 层景深、分层雾与光影」（`7e1cb6ad-732f-4dc3-a951-000000000030`）。
核心理念：**不造轮子，直接复用 UrhoX 原生 3D 透视相机 + `Models/Plane.mdl` 真 Z 摆片 + `Zone` 分层雾 + 实时点光/聚光灯**，让新手与 AI 都能 10 分钟复刻出 60fps 丝滑景深与氛围光影。

## 1. 从画布准备 6 层独立素材

按深度由远到近整理 6 张像素 PNG（建议高度统一 140~180 px、无缝循环横向拼接，前景与中景务必保持透明背景）：

| 层级               | 建议 Z 坐标 | UrhoX 材质技术                                     | 作用                                   |
| ------------------ | ----------- | -------------------------------------------------- | -------------------------------------- |
| L1 天空/远月       | `+46`       | `Techniques/NoTextureUnlit.xml` 或 `DiffUnlit.xml` | 免受雾和灯光影响，锁定天空色           |
| L2 远山/天际线     | `+38`       | `Techniques/DiffAlpha.xml`                         | 自动吃满 `Zone` 远景雾                 |
| L3 中景地标/桥梁   | `+22`       | `Techniques/DiffAlpha.xml`                         | 中度雾 + 稳定视差过渡                  |
| L4 近景建筑/霓虹   | `+9.5`      | `Techniques/DiffEmissiveAlpha.xml`                 | 窗光/霓虹在夜雾中保持自发光            |
| L5 主舞台公路/角色 | `0`         | `Techniques/DiffAlpha.xml`                         | 吃路灯 `PointLight` 与车头 `SpotLight` |
| L6 前景镂空遮挡    | `-5`        | `Techniques/DiffAlpha.xml`                         | 位于主角前方，产生高速反向遮挡感       |

更换主题（如赛博雨夜、奇幻森林、荒漠落日）时，只需在画布中替换「① 场景风格与成品参考」并重绘 L1~L6 六张图片卡：**L1 填满不透明天空，L2~L6 统一采用纯品红 `#FF00FF` 实底（无阴影、无文字）方便无损自动抠底**。

## 2. 运行自动抠底与打包脚本（支持 2K AI 图层直接入参）

使用配套脚本 `scripts/build_hd2d_assets.py`（仅需 Python 3 + Pillow；优先使用 `taptap-maker python path`）：

```bash
python3 <Skill目录>/scripts/build_hd2d_assets.py \
  --l1 <L1天空PNG> --l2 <L2远山PNG> --l3 <L3中景PNG> \
  --l4 <L4近景PNG> --l5 <L5主舞台PNG> --l6 <L6前景PNG> \
  --out <项目目录>/assets/HD2D/<主题名>
```

脚本会自动完成：

1. 对 L2~L6 执行边缘泛洪 + `#FF00FF` 品红/纯色抠底并输出真透明 RGBA 图层 `layers/l1..l6.png`（默认规范化至 `384×180`，支持 `--width / --height` 调整）；
2. 质检每层不透明占比并输出 `warnings`（若前景 L6 > 0.35 遮挡过重、或中景 L2~L5 < 0.03 / > 0.92 抠底异常会自动提示），连同推荐相机/雾参数写入 `manifest.json`；
3. 合成 36 帧 `320×180` 整数周期无缝循环的视差+雾预览精灵表 `preview_hd2d_anim.png`（含 `frameSetInfo`）；
4. 默认不生成引擎业务配置（如需示例 Lua 配置参考，可显式附加 `--emit-lua-config`）。

## 3. 交付产物与游戏接入说明

默认交付 6 张规范化透明图层（`layers/l1..l6.png`）、`preview_hd2d_anim.png` 视差预览图集与 `manifest.json`（含各层 Z 深度、材质建议与透明占比），不强行向用户工程注入固定业务框架。

当用户需要接入游戏时，由当前 AI 结合项目现有的场景、相机与玩法自行设计接入方式；`assets/HD2DStage.lua` 与脚本输出的 `HD2DStageConfig.lua` 仅作为 UrhoX 原生实现参考，核心要点如下：

1. **相机平滑移动**：使用透视相机（`fov = 38`~`42`，`camZ = -13`），每帧按 `dt` 平滑追随主角，天然获得 60fps 丝滑视差，**不要**把图层强行吸附到低分辨率虚拟网格（否则会导致跳帧卡顿）。
2. **原生 Zone 分层雾**：设置 `zone.ambientSource = AMBIENT_COLOR`、`zone.fogColor`、`zone.fogStart = 20`、`zone.fogEnd = 82`，远景层自然渐入夜雾。
3. **实时灯光**：在主舞台 Z=0 沿途挂 `LIGHT_POINT` 路灯，给主角车头挂 `LIGHT_SPOT` 聚光灯，无需手写逐像素光影着色器。
4. **组合车轮分离堆叠车**：如需在 L5 主舞台放置伪 3D 载具，可直接挂到 `Z = 0` 与 6 层景深同场受光。

## 4. macOS Metal 1.40.1 必查避坑项

- 透明 2D 切片统一使用内置 `Techniques/DiffAlpha.xml` / `Techniques/DiffEmissiveAlpha.xml` + `Models/Plane.mdl`（自带完整法线/切线/UV），不要用缺切线的 `CustomGeometry` 配 PBR 透明材质。
- `HD2DStage.configureSafeRenderPath(viewport)` 会自动克隆 `RenderPath` 并禁用 `FXAA2 / AutoExposure / DOF / BloomHDR*`，避免 Metal 环境下 `hdrRendering=true` + `blend_mix` 触发管线报错黑屏。
- 像素贴图统一设置 `tex:SetFilterMode(FILTER_NEAREST)` 与 `tex:SetNumLevels(1)`，保持锐利像素边缘。
