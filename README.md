# 海上列车 · Ocean Train 3D (Route A 极致写真版)

基于 Three.js 与 WebGL2 构建的《海上列车》沉浸式 3D 场景工程，内置核显三档自适应画质、Vite 模块化分包、静态质检门禁与 GitHub Pages 自动部署。

## 核心特性

* **实时海天与倒影管线**：6 阶解析微浪 + 4 层 Gerstner 顶点海浪、跳过天空体积云的对象级平面镜像倒影（含前节联挂车厢、暖灯、灯塔光束与水上小站）、灯塔礁石/木桩/电线杆水线接触浪花、分帧更新环境立方体。
* **零画质损失后期与核显自适应**：启动自动识别 Intel Iris Xe / UHD 等核显进入「平衡 (推荐)」档，支持 `[G]` 在极致 / 平衡 / 流畅三档切换；合并 ACESFilmic 色调映射与胶片后期 Pass，空闲时跳过 Bokeh 拷贝并按需懒分配 HDR 景深缓冲。
* **第一人称车厢沉浸与互动**：拱形车顶与褶皱金边束腰窗帘、物理微晃吊灯与吊环、印刷表盘双钟同步现实时间、印刷“海上小站”站名牌、轻点茶杯（荡波与热气）/旧书（翻页与旅途短句）/前门拉手交互、`[T]` 晴朗与海雨天气切换（联动云层、水珠、窗外雨丝与雨声）、`[K]` 一键导出胶片明信片，以及无底栏的游戏式极简 HUD（自动淡出角落入口、`[Tab]` 右侧滑出菜单、中心注视准星与电影大字号字幕）。
* **Web Audio HRTF 空间声场**：双路去相关海浪、铁轨接缝节奏、晴雨敲窗声、车体摇晃木响、日落海鸥远鸣、远景灯塔雾号、小站风铃与木桩水波声、`[F]` 复古汽笛互动回响，以及可选的 `[N]` 极简生成式氛围钢琴，后台切屏自动休眠并完整清理生命周期资源。

## 目录结构

```text
ocean-train-3d/
├── .github/workflows/deploy.yml   # 推送至 main 分支自动执行质检、构建并部署 GitHub Pages
├── .vscode/                       # VS Code 推荐插件（GLSL 高亮等）与格式化配置
├── scripts/
│   └── check.mjs                  # 零依赖静态质检（V8 语法、导入导出、GLSL NaN/冲突、Uniform 与 DOM 校验）
├── index.html                     # 页面入口、无障碍标注与 HUD DOM 结构
├── package.json
├── vite.config.js                 # 相对路径 base: './' 与 vendor-three 独立分包
└── src/
    ├── main.js                    # 启动入口与 Vite HMR 生命周期回收
    ├── style.css                  # 原生无毛玻璃阻塞 HUD 样式与 prefers-reduced-motion 适配
    ├── config.js                  # 天时、车速、三档画质与沿途地标参数表
    ├── shaders/
    │   ├── ocean.js               # 6 阶解析海浪、实时平面倒影、双层尾浪、水线接触浪花与海底焦散 GLSL
    │   ├── sky.js                 # 物理大气散射、3D 体积云、银河与球面星场 GLSL
    │   ├── carriage.js            # 车窗米制水珠折射、丁达尔光束、灯塔体积光、浮尘与海鸥剪影 GLSL
    │   └── post.js                # 黄金角散景景深（Bokeh DoF）与合并 ACESFilmic 胶片后期 GLSL
    ├── scene/
    │   ├── materials.js           # 几何体合批、烘焙 Contact AO 材质与通用 GPU 资源回收
    │   ├── CarriageInterior.js    # 复古主厢、露天观景台、实例化吊环/丁达尔光束与前节联挂车厢
    │   └── SeaLandmarks.js        # 海上电线杆与动态杆影、灯塔礁石、水上木造小站与实例化盘旋海鸥
    ├── render/
    │   └── CinematicPipeline.js   # HDR 抓屏折射、空闲景深直通与合并色调映射后期管线
    ├── controls/
    │   └── FirstPersonController.js # 第一人称漫步、[E] 倚窗/凭栏、[C] 落座与动态减动效监听
    ├── audio/
    │   └── SpatialAudioEngine.js  # Web Audio HRTF 海浪、铁轨、雾号、小站风铃与气刹/发车铜铃合成
    ├── ui/
    │   └── HUDController.js       # HUD 交互、快捷键绑定、状态脏检查与 p95/Max 帧时统计
    └── app/
        └── OceanTrainApp.js       # 主循环、视锥离屏剔除与渲染编排
```

## VS Code 本地开发

1. 用 VS Code 打开 `ocean-train-3d` 文件夹，打开集成终端（`Ctrl + ~`）。
2. 安装依赖并启动热更新开发服务器：
   ```bash
   npm install
   npm run dev
   ```
3. 提交前可运行静态质检与生产构建：
   ```bash
   npm run check
   npm run build
   ```

## 部署到 GitHub Pages

1. 在 GitHub 仓库的 **Settings -> Pages** 中，将 **Build and deployment -> Source** 设为 **GitHub Actions**。
2. 推送至 `main` 分支后，Actions 会自动执行 `npm run check` -> `npm run build` 并发布到 GitHub Pages。
