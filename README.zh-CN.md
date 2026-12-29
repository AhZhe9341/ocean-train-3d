<!-- 主视觉图（放入 ./docs/screenshots/hero-sunset.png 后取消注释即可）：
<p align="center">
  <img src="./docs/screenshots/hero-sunset.png" alt="海上列车 3D — 驶过落日海面的复古木质车厢与远处灯塔" width="100%" />
</p>
-->

<h1 align="center">海上列车 · Ocean Train 3D</h1>

<p align="center">
  在浏览器里搭乘一列驶过浅海的复古列车，从粉金日落穿行至月光星海，由 Three.js 与 WebGL2 实时渲染。
</p>

<p align="center">
  <a href="https://ahzhe9341.github.io/ocean-train-3d/">在线体验</a> &middot;
  <a href="#内部实现">内部实现</a> &middot;
  <a href="#操作方式">操作方式</a> &middot;
  <a href="./README.md">English</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Three.js-WebGL2-1a1f2e?style=flat-square" alt="Three.js WebGL2" />
  <img src="https://img.shields.io/badge/JavaScript-ESM%20%C2%B7%2015%20modules-1a1f2e?style=flat-square" alt="JavaScript ESM 15 modules" />
  <img src="https://img.shields.io/badge/Assets-100%25%20procedural-1a1f2e?style=flat-square" alt="纯代码程序化生成" />
  <img src="https://img.shields.io/badge/Audio-Web%20Audio%20HRTF-1a1f2e?style=flat-square" alt="Web Audio HRTF" />
  <img src="https://img.shields.io/badge/Live-GitHub%20Pages-8e522a?style=flat-square" alt="GitHub Pages 在线运行" />
</p>

---

你登上了一列红木海滨列车的末节车厢，铁轨浸在没过脚踝的浅海里。你可以在走廊间漫步，落座墨绿丝绒长椅，轻点窗边尚温的红茶杯与摊开的旧书，也可以推开后门走上车尾露天观景台。窗外电线杆的影子掠过地板，远方灯塔的光束扫进车厢，驶过左侧水上木造小站时，你可以减速停靠在站台边听一会儿风铃与潮声。

整个工程由 15 个纯 JavaScript 模块构成，基于 Three.js、WebGL2 与 Web Audio API，使用 Vite 打包。没有游戏引擎，没有 UI 框架，也没有任何外部 3D 模型、贴图或音频文件——所有几何体、材质纹理、着色器与空间声场都在浏览器启动时由代码实时生成。

## 场景与片刻

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>日落主厢</strong><br />
      低斜暖光穿过金边亚麻窗帘落在红木壁板上，郁金香吊灯随铁轨轻晃，壁钟与你设备的本地时间同步走动。
    </td>
    <td width="50%" valign="top">
      <strong>星海观景台</strong><br />
      走出后门倚在车尾护栏边，可以俯视双层破水白沫、夜间浮游蓝光与没入浅海的枕木铁轨。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>暮光海雨</strong><br />
      切换至海雨天气后，云层收厚，全景车窗布满实时折射水珠，窗外飘落细密雨丝并响起雨点敲窗声。
    </td>
    <td width="50%" valign="top">
      <strong>海上小站</strong><br />
      将车速从 60 km/h 降至 0 km/h 停靠在木造站台旁，气刹泄压声落下后是风铃与浪声，重新启程时响起发车铜铃。
    </td>
  </tr>
</table>

## 内部实现

**海面、倒影与浅海折射。** 经过距离非线性拉伸的 `600 × 600 m` 海面网格结合 4 层 Gerstner 顶点海浪与 6 阶解析微浪法线。平面镜像通道沿 `y = 0` 渲染前节联挂车厢、暖灯、电线杆、灯塔光束与海上小站，跳过体积云天空并由 `128 × 128` 分帧环境立方体（每帧更新 1 个面）兜底。独立的浅海折射通道附带深度纹理，呈现水下枕木、铁轨与波形焦散，礁石、木桩与电线杆水线周围叠加接触浪花。

**程序化车厢与离屏 Canvas 材质。** 红木木纹、烘焙地板接触阴影（Contact AO）、墨绿丝绒织纹、亚麻窗帘、双钟表盘与“海上小站”搪瓷站名牌都在启动时由 2D Canvas 实时绘制。静态几何体经归一化后按材质使用 `mergeGeometries` 合批，吊环、丁达尔光束、沿途电线杆与盘旋海鸥则通过 `InstancedMesh` 实例化渲染，控制 Draw Call 数量。

**车窗水珠折射与合并胶片后期。** 全景窗玻璃抓取离屏 HDR 画面对米制水珠做折射；当你站在车尾阳台面向车尾海面时，该抓取通道会被自动跳过。ACESFilmic 色调映射、暗角、色散与胶片颗粒合并为单次全屏 Pass，景深（Bokeh DoF）在焦点静止时直接跳过冗余拷贝。

**纯 Web Audio HRTF 空间声场。** 全部声音由 `AudioContext` 与 HRTF 空间定位节点实时合成（自动化测试环境下自动回退 `equalpower`）：左右去相关海浪、随车速联动镜头微震的铁轨接缝声、车体木响、敲窗雨声、日落海鸥、远景灯塔雾号、小站风铃以及可触发灯塔与小站回响的列车汽笛。开启氛围钢琴后，系统按天时即时演奏 D 五声音阶（日落）、Bm9（暮光）与稀疏 Am/Cmaj9（月夜）。

**游戏式极简界面与胶片明信片。** 封面采用左下不对称电影片头构图与专属日落机位，带柔和鼠标视差，点击登车后经 1.35 秒三次缓动落回走廊站姿。画面底部不留常驻控制栏，右上角两枚入口静止 3.8 秒后自动淡化，按 `Tab` 从右侧滑出旅程菜单，锁屏漫步时中心微点准星提示可互动的茶杯、旧书与门把，按 `K` 可将当前帧合成为带画框与天时戳的 PNG 明信片。

## 操作方式

| 按键 / 交互 | 功能 |
| :--- | :--- |
| `W` `A` `S` `D` / 方向键 | 在主车厢与车尾露天观景台漫步（`Shift` 加快；落座时移动自动起身） |
| 鼠标 / 触屏拖拽 | 环顾四周；轻点红茶杯、旧书或前门拉手触发互动 |
| `Tab` | 打开或关闭右侧旅程菜单（`Esc` 关闭菜单或释放鼠标锁） |
| `E` | 倚窗看海，或在车尾阳台凭栏俯视尾浪 |
| `C` | 在主车厢墨绿丝绒椅落座或起身 |
| `1` / `2` / `3` | 切换粉金日落 / 紫罗兰暮光 / 月光星海 |
| `Space` | 暂停或恢复天时自动流动 |
| `T` | 切换晴朗 / 海雨天气 |
| `Q` / `R` | 循环调速（`60 km/h` / `22 km/h` / `0 km/h` 停靠） |
| `L` | 切换车厢暖灯 / 观星微光 |
| `F` | 鸣响复古汽笛（临近灯塔或小站时触发回响） |
| `M` / `N` | 开关空间声场 / 生成式氛围钢琴 |
| `K` | 导出当前画面的胶片明信片（PNG） |
| `G` / `H` / `P` | 切换画质档位 / 纯净拍照模式 / 性能诊断面板 |

## 本地运行

```bash
git clone https://github.com/AhZhe9341/ocean-train-3d.git
cd ocean-train-3d
npm install
npm run dev
```

打包前运行 `npm run check` 执行零依赖静态质检（`scripts/check.mjs`），依次校验 15 个 JS 模块的 V8 语法、相对 ESM 导入导出、GLSL `pow(max(...))` NaN 防护、9 组着色器 Uniform 对齐与 HTML DOM ID 一致性。`npm run build` 将静态站点输出至 `dist/`（采用相对路径 `base: './'` 并独立拆分 `vendor-three` 依赖包）；推送至 `main` 分支后，`.github/workflows/deploy.yml` 会自动执行质检、构建并部署到 GitHub Pages。

## 性能与画质档位

启动时读取 WebGL 渲染器信息：检测到核显或软渲染（Intel Iris Xe、Intel UHD、SwiftShader 等）自动进入**平衡**档，独显默认进入**极致**档。运行中按 `G` 可实时切换三档画质，按 `P` 打开基于 120 帧环形缓冲区的性能诊断面板（实时 FPS、均帧耗时、p95 / Max 帧时间、Draw Calls、三角面数与反射 RT 分辨率）。

| 画质档位 | DPR 上限 | 主渲染比例 | 平面反射 / 折射比例 | 阴影贴图 | 体积云步数 | 海面网格 | FXAA |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 极致（`Route A`） | `1.35` | `1.00×` | `0.52×` / `0.44×` | `2048 px` | `12` | `128 × 128` | 开 |
| 平衡（核显推荐） | `1.00` | `0.85×` | `0.42×` / `0.34×` | `1024 px` | `9` | `96 × 96` | 开 |
| 流畅（核显） | `1.00` | `0.72×` | `0.34×` / `0.28×` | `1024 px` | `7` | `80 × 80` | 关 |

> [TODO: 使用 `[P]` 性能诊断面板补充实机测试数据——记录 GPU 型号、视口分辨率、稳定帧率、p95 帧时间（ms）、Draw Calls 与三角面数。]

## 目录结构

```text
ocean-train-3d/
├── index.html                           页面入口、电影片头封面、右侧菜单与诊断 DOM
├── package.json                         脚本（dev / check / build）与依赖声明
├── vite.config.js                       相对路径 base 与 vendor-three 独立分包
├── .gitattributes                       跨平台 LF 换行规范
├── .github/workflows/deploy.yml         CI 静态质检、Vite 构建与 GitHub Pages 部署
├── scripts/
│   └── check.mjs                        静态质检：V8 语法、ESM、GLSL 安全、Uniform 与 DOM ID
└── src/
    ├── main.js                          启动入口与 Vite HMR 生命周期回收
    ├── style.css                        游戏式 HUD 样式、电影字幕与减动效适配（零模糊阻塞）
    ├── config.js                        天时预设、车速档位、三档画质与地标参数
    ├── app/
    │   └── OceanTrainApp.js             主循环、离屏通道编排、视锥剔除与明信片导出
    ├── shaders/
    │   ├── ocean.js                     Gerstner 海浪、平面倒影、尾浪与水线浪花、海底焦散
    │   ├── sky.js                       大气散射、3D 体积云、银河与球面星场
    │   ├── carriage.js                  车窗水珠折射、雨丝、丁达尔光束、海鸥剪影与茶雾
    │   └── post.js                      散景景深与合并 ACESFilmic 胶片后期
    ├── scene/
    │   ├── materials.js                 几何体合批、程序化 Canvas PBR 纹理与 GPU 回收工具
    │   ├── CarriageInterior.js          复古主厢、露天阳台、双钟、互动道具与前节联挂车厢
    │   └── SeaLandmarks.js              海上电线杆、灯塔礁石、木造小站、浮标、渔船与海鸥
    ├── render/
    │   └── CinematicPipeline.js         HDR 抓屏折射、空闲景深直通与合并色调映射管线
    ├── controls/
    │   └── FirstPersonController.js     封面运镜切入、第一人称漫步、倚窗凭栏与落座控制
    ├── audio/
    │   └── SpatialAudioEngine.js        Web Audio HRTF 海浪、铁轨、汽笛、海雨与氛围钢琴
    └── ui/
        └── HUDController.js             自动淡出角落入口、Tab 菜单、准星与 p95 帧时统计
```

## 致谢与协议

视觉与交互灵感源自海滨水上列车意象，以及 [billpwchan/sakura-fantasy](https://github.com/billpwchan/sakura-fantasy) 等原生浏览器 WebGL 作品的克制呈现方式。

运行时依赖 [Three.js](https://threejs.org/)（MIT），构建依赖 [Vite](https://vite.dev/)（MIT）。项目内所有 3D 几何体、程序化 Canvas 纹理、GLSL 着色器与 Web Audio 合成声场均为本仓库源码实时生成，未引入外部第三方音视频或模型素材。

开源协议：[TODO: 确认仓库开源协议，如需对外授权建议补充根目录 `LICENSE` 文件（如 MIT）。]
