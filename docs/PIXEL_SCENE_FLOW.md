# 横版 2.5D 景深、分层雾、光影与部件分离堆叠（UrhoX 原生方案）

本文件记录如何在 UrhoX 中直接复用引擎原生能力实现 6 层丝滑景深、分层雾、实时光影与横版 2.5D 切片堆叠，
面向游戏开发者与 AI 快速复刻；不引入重型自定义 2D 渲染框架。

控制台在线演示路径：

- `/sprite-stacking`：精灵堆叠工作台（5 款模型 × 俯视 45° 分层拆解 + 横版 2.5D 车轮/双腿分离）
- `/pixel-scene`：横版 2.5D 景深与光影（6 层实时效果对比 + 斜向 6 层深度栈拆解）

## 一、为什么直接用 UrhoX 原生能力

| 效果                         | UrhoX 原生实现                                                                                                                 | 优势                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| 6 层丝滑视差与 Z 遮挡        | 将 `FILTER_NEAREST` 像素图挂到 `Models/Plane.mdl`，按真实 Z（`-5 / 0 / 9.5 / 22 / 38 / 46`）排布，用原生透视 `Camera` 平滑移动 | 天生 60fps 丝滑无跳格、天然前后遮挡、无需手写亚像素滚动    |
| 分层雾（空气透视）           | `Zone` 的 `fogStart / fogEnd / fogColor`                                                                                       | 随真实 Z 距离自动淡化远景，开关只需调整雾距离              |
| 实时光影与投影               | 原生 `LIGHT_DIRECTIONAL` / `LIGHT_POINT` / `LIGHT_SPOT` + `castShadows = true`                                                 | 零手写 Raymarch，路灯、车头灯与实体桥墩实时联动            |
| 发光窗点与透明图层           | 内置 `Techniques/DiffAlpha.xml` / `Techniques/DiffEmissiveAlpha.xml`                                                           | 预编译在引擎 shader cache 中，无需复杂自定义着色器         |
| 横版 2.5D 切片堆叠与车轮分离 | 同一份四视图沿景深轴（X）重切为 12 层侧视切片挂在 `chassisNode` 的 Z 轴；4 个轮胎各自 4 层切片独立成子节点按 `v / R` 自转      | 纯 2D 图即可呈现前/中/后透视厚度、独立轮辐旋转与加减速俯仰 |

## 二、4 步 UrhoX 最小复刻步骤

1. **像素贴图关闭过滤**：对所有 2D 图层与切片贴图调用 `tex:SetFilterMode(FILTER_NEAREST)` 与 `ADDRESS_CLAMP`。
2. **用内置 `Models/Plane.mdl` 摆 6 层深度**：将 `Plane.mdl` 绕 X 轴旋 `-90°` 立起朝向相机（自带完整 Position/Normal/Tangent/UV），远景放 `Z = 38/22/9.5`，主舞台放 `Z = 0`，前景遮挡放 `Z = -5`。
3. **配置 `Zone` 环境光与深度雾**：设置 `zone.ambientSource = AMBIENT_COLOR`、`fogStart = 20`、`fogEnd = 82`。
4. **挂光源与分离部件节点**：路灯挂 `LIGHT_POINT`，车头挂 `LIGHT_SPOT`；车身切片与 4 个车轮各自独立挂到 `carRoot` 下，每帧只更新位置、俯仰角和 `wheelNode.rotation = Quaternion(0, 0, -wheelAngle)`。

## 三、已实测的引擎避坑（macOS Metal Runtime 1.40.1）

- **避免 `renderer.hdrRendering = true` + 透明 SurfaceShader 混用**：在 macOS Metal 1.40.1 上会触发 `BloomHDR` 管线 `user(locn1)` 报错导致 3D 画面黑屏。
- **推荐做法**：透明像素图层优先使用内置 `Techniques/DiffAlpha.xml` / `Techniques/DiffEmissiveAlpha.xml`，在 `Viewport` 克隆的 `RenderPath` 中关闭 `FXAA2`、`AutoExposure`、`DOF` 与 `BloomHDR*`，可保持硬朗像素边缘且零报错稳跑。
