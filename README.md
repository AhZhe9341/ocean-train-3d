# 海上列车 · Ocean Train 3D (Route A 极致写真版)

基于 Three.js 与 WebGL2 构建的《海上列车》沉浸式 3D 场景工程，已配置好 **Vite 模块化开发结构** 与 **GitHub Pages 自动部署工作流**。

## 目录结构

```text
ocean-train-3d/
├── .github/workflows/deploy.yml   # 推送至 main 分支自动构建并部署到 GitHub Pages
├── .vscode/                       # VS Code 推荐插件（GLSL 语法高亮等）与格式化配置
├── index.html                     # 页面入口与 HUD DOM 结构
├── package.json
├── vite.config.js                 # 使用相对路径 base: './'，兼容任意 GitHub 仓库名
└── src/
    ├── main.js                    # 启动入口
    ├── style.css                  # 原生无毛玻璃阻塞 HUD 样式
    ├── config.js                  # 天时、车速、画质档位与沿途地标参数表
    ├── shaders/
    │   ├── ocean.js               # 8 阶解析海浪、实时平面倒影、双层尾浪与海底焦散 GLSL
    │   ├── sky.js                 # 物理大气散射、3D 体积云、银河与星场 GLSL
    │   ├── carriage.js            # 车窗米制微透镜折射、丁达尔光束、灯塔体积光与浮尘 GLSL
    │   └── post.js                # 黄金角散景景深（Bokeh DoF）与胶片后期 GLSL
    ├── scene/
    │   ├── materials.js           # 几何体合批与烘焙接触阴影（Contact AO）PBR 材质
    │   ├── CarriageInterior.js    # 复古主厢、常开阳台门、实例化摇摆吊环与前节联挂车厢
    │   └── SeaLandmarks.js        # 海上电线杆与下垂电缆、旋转探照灯塔与水上木造小站
    ├── render/
    │   └── CinematicPipeline.js   # HDR 双阶段抓屏折射与后期管线
    ├── controls/
    │   └── FirstPersonController.js # 第一人称漫步、[E] 倚窗/凭栏与 [C] 丝绒落座
    ├── audio/
    │   └── SpatialAudioEngine.js  # Web Audio HRTF 双路去相关海浪、铁轨接缝与木甲板脚步声
    └── app/
        └── OceanTrainApp.js       # 主循环与渲染编排
```

## VS Code 本地开发

1. 用 VS Code 打开 `ocean-train-3d` 文件夹，打开集成终端（`Ctrl + ~`）。
2. 安装依赖并启动热更新开发服务器：
   ```bash
   npm install
   npm run dev
   ```
3. 浏览器自动打开 `http://localhost:5173`，修改 `src/` 下任意模块或 GLSL 着色器即可实时热更新。

## 部署到 GitHub Pages

1. 在 GitHub 新建一个仓库（例如 `ocean-train-3d`）。
2. 在项目根目录执行：
   ```bash
   git init
   git add .
   git commit -m "feat: initialize Ocean Train 3D Vite project"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/<你的仓库名>.git
   git push -u origin main
   ```
3. 打开 GitHub 仓库的 **Settings -> Pages**，将 **Build and deployment -> Source** 改为 **GitHub Actions**。
4. 等待 Actions 中的 `Deploy Ocean Train 3D to GitHub Pages` 运行完成，即可通过 `https://<你的用户名>.github.io/<你的仓库名>/` 访问线上版本。
