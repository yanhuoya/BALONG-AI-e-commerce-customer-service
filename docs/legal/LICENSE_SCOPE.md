# 许可范围说明（LICENSE_SCOPE）

本文件逐路径说明本仓库哪些部分适用 Apache-2.0、哪些部分适用各自条款。根目录 `LICENSE` 只对本文件列明的"项目原创部分"授权，不构成对第三方材料、商标或私有组件的授权。

## 1. 覆盖矩阵

| 路径 | 内容 | 许可 | 说明 |
| --- | --- | --- | --- |
| `src/` | 渲染进程（Vue 3 + TypeScript 界面、模块、共享契约） | Apache-2.0 | 项目原创代码 |
| `electron/` | 主进程、预加载、本机能力（知识库、尺寸规则、调试通道等） | Apache-2.0 | 项目原创代码 |
| `scripts/` | 构建、打包、校验、许可生成脚本 | Apache-2.0 | 项目原创代码 |
| `config/` | 构建与工具配置 | Apache-2.0 | 项目原创代码 |
| `tests/`、`tests/fixtures/` | 测试与夹具 | Apache-2.0 | 夹具中的第三方材料见 `THIRD_PARTY_NOTICES.md` |
| 根目录 `index.html`、`vite.config.ts`、`tsconfig.json`、`package.json` | 工程入口与元数据 | Apache-2.0 | — |
| `docs/`（含 `docs/legal/`） | 项目文档与许可材料 | Apache-2.0 | 其中转载的第三方声明归各权利人 |
| `vendor/balong-runtime/` | 桌面运行时（适配器、注入脚本、主进程模块、测试） | Apache-2.0（见该目录 `LICENSE`） | 来源与逐文件哈希见该目录 `PROVENANCE.md`、`source-files.json` |
| `vendor/xianyu-bridge/` | 闲鱼页面桥接脚本 `bridge.js` | Apache-2.0（见该目录 `LICENSE`） | 来源与哈希见该目录 `PROVENANCE.md` |
| `node_modules/`（打包后为 ASAR 内 `node_modules/`） | npm 依赖 | 各自许可 | 清单见 `THIRD_PARTY_NOTICES.md` |
| Electron / Chromium 运行时 | 随安装包分发的二进制 | 各自许可 | 随包附带的 `LICENSE`、`LICENSES.chromium.html` 必须保留 |
| `src/UI/images/`、`src/UI/public/` | 图标、产品截图、引导图 | 项目自制，随仓库许可 | 其中平台标识归各平台权利人 |
| 平台名称、图标、商标、界面素材 | 淘宝/天猫/千牛/闲鱼/拼多多/抖店/京东/京麦/快手/得物/微信等 | 不授权 | 仅用于说明适配对象 |
| `server/`、`message-addons/`、千牛/京麦接入组件 | 服务端与私有接入实现 | 不在本仓库 | 由独立私有仓库维护，本许可不覆盖 |
| 托管服务端中的 New API 派生代码 | 独立服务端仓库 | 上游许可 | 本仓库仅含客户端接入入口，不改变上游义务 |

## 2. 单一许可文本的说明

根目录 `LICENSE`、`vendor/balong-runtime/LICENSE`、`vendor/xianyu-bridge/LICENSE` 三份文件当前逐字节相同（SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`）。三份各自独立生效：`vendor/` 下两份约束对应目录内的代码，不因与根目录同文而把 `vendor/` 纳入根许可的"原创部分"。

## 3. 不构成法律意见

本文件是工程侧的范围说明，用于让分发、集成和二次开发者知道每一部分适用哪套条款，不构成法律意见或合规认证。
