# 巴龙AI电商客服

> 一套跑在自己电脑上的电商客服桌面端：接入店铺、学习商品与话术、自动接待买家，模型算力用你自己的 Key，或改用巴龙托管账号按次计费。

当前版本 `1.0.468` · Windows x64 桌面应用 · Electron + Vue 3 + TypeScript

- 本仓库：<https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service>
- 服务端（独立仓库）：<https://github.com/yanhuoya/Balong-AI-Ecom-Support-Server>
- 文档与契约：<https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc>
- 私有接入组件：<https://github.com/yanhuoya/Balong-AI-Ecom-Support-Private-Deps>
- 使用教程：<https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service#快速使用>

---

## 这是什么

巴龙AI电商客服是一个本地运行的客服工作台。它在你的电脑上打开店铺后台页面，把商品信息、图片、尺码表、历史聊天沉淀成知识库，再由大模型生成回复，按你的策略发送或等你确认。

程序不把你的聊天数据托管到别人服务器上：模型调用可以直连你自备的模型 Key（本机模式），也可以登录巴龙托管账号使用平台算力（托管模式）。两种模式在设置里随时切换，切换账号模式需要重启软件生效。

## 两种运行模式

| 模式 | 模型来源 | 计费 | 数据位置 |
| --- | --- | --- | --- |
| 本机 Key | 你在「设置」里填写的模型 Key，直连模型服务商 | 由你自己的模型账号结算 | 全部留在本机 |
| 托管账号 | 巴龙托管服务（本仓库的兄弟仓库） | 账号可用次数，按套餐充值 | 会话与账务经托管服务端 |

左下角胶囊会一直显示当前通道：`本机 Key`、`已连接`、`未登录`、`待重启`、`待核对`。看到 `本机 Key` 就说明此刻没有在消耗托管额度。

## 主要能力

- **数据看板**：当日接待量、回复成功率、转人工次数、额度消耗一屏汇总。
- **店铺与商品**：多店铺并存、账号隔离；扫码或弹窗登录平台后台，断线自动重连；商品可批量导入并按店铺归档。
- **知识库**：素材库（图片/文档）、尺码规格、意图问法、文档转意图、聊天转意图。PDF、Word、Excel、扫描件都能吃进去，图片走 OCR 与视觉模型理解。
- **图片识别**：买家发来的实拍图、截图、尺码对照表，识别后接回商品与话术。
- **接待工作台**：自动回复、发送确认、回复监控、超时兜底、转人工与转接提醒、买家图片跨轮追问。
- **会话记录与质检**：按店铺归档对话、消息归属与来源可追溯，支持人工抽检与自动质检评分。
- **AI 训练场**：用模拟对话压测知识库与话术，跑通了再上真实店铺。
- **计费与充值**：套餐、用量、充值码、支付二维码，额度变化在左下角实时可见。
- **对外接口**：随包提供 `balong-cli` 与 `balong-mcp`，可被脚本或支持 MCP 的 AI 客户端调用。

## 平台支持

- **闲鱼**：一等公民。通过 `vendor/xianyu-bridge` 桥接页面与消息流，含商品详情、素材同步、后台人工验证。
- **拼多多**：商家后台会话、商品元数据、个人订单、采购日历、店铺弹窗等适配。
- **抖店**：`vendor/balong-runtime/desk-v1` 内有 `doudian` 适配器与桥接注入脚本。
- **千牛**：代码内有相应适配与边界处理；千牛相关的私有可执行组件不进本仓库（见下文「私有组件」）。

不同平台的能力完整度并不一致，请以实际后台版本为准；平台改版会带来适配滞后，遇到异常请提 Issue 并附日志。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 桌面壳 | Electron 43（主进程 `.local/build/dist-electron/main.cjs`） |
| 界面 | Vue 3.5 + Vue Router + Pinia + Element Plus |
| 构建 | Vite 5、esbuild、electron-builder（NSIS + zip） |
| 语言 | TypeScript 5.7（界面文案中文，标识符英文） |
| 文档解析 | pdfjs-dist、mammoth、read-excel-file、papaparse |
| 图像 | @napi-rs/canvas、OCR 通道、视觉模型 |
| 检索 | MiniSearch、cytoscape（商品关系图）、js-tiktoken（token 计量） |
| 协议 | `@modelcontextprotocol/*`（MCP 服务端/客户端）、zod 校验 |
| 测试 | Vitest + jsdom（界面与契约）、`node --test`（vendor 运行时） |

## 目录结构

```
src/
  app/          应用骨架：路由、导航注册表、启动协议、侧栏状态
  modules/      业务模块：account 账号 / billing 计费 / knowledge 知识库 / quality 质检
                reception 接待 / settings 设置 / shops 店铺 / simulation 训练场 / workbench 工作台
  shared/       跨模块契约、状态、平台桥接、UI 基础件
  UI/           图标、图片、音频等静态资源
electron/       主进程模块：平台驱动（闲鱼/拼多多）、托管服务、模型引擎、IPC、计时器、日志
vendor/
  balong-runtime/   随包分发的运行时（Apache-2.0）
  xianyu-bridge/    闲鱼页面桥（Apache-2.0，字节未改动）
config/         eslint / prettier / tsconfig / electron-builder / 卸载钩子
scripts/        构建、启动、冒烟、CDP 校验、边界与契约检查
tests/          Vitest 用例与图片/文档样本
.github/       CI：桌面构建分级校验、发版资产、私有组件边界检查
```

## 快速使用

1. **拿到安装包**。Windows x64 环境下运行 `BalongAI-Setup-<版本>-win-x64.exe`，或使用免安装的 `BalongAI-<版本>-win-x64.zip`。安装包不签名，SmartScreen 提示时选择「仍要运行」。
2. **读并同意启动协议**。首次启动会展示启动协议，同意后进入主界面。
3. **选运行模式**。设置里二选一：
   - 本机 Key：填入模型 Key，点「测试连接」确认可用；
   - 托管账号：登录巴龙账号，左下角显示剩余可用次数，需要时在充值页购买套餐。
4. **加店铺**。进入「店铺与商品」→ 添加店铺，用侧栏登录或扫码登录平台后台；登录状态会保存在本机，断线后自动重连。
5. **导入商品**。按店铺导入商品清单或从后台同步，商品是后续回答的事实来源。
6. **喂知识库**。「知识库」里上传尺码表、说明文档、常见问答与素材图片；「意图问法」把文档和聊天记录转成可命中的问题。
7. **先在训练场跑**。「AI 训练场」用模拟买家对话压测，确认话术与知识命中正常。
8. **开接待**。在店铺工作台开启自动回复（可先开「发送确认」逐条过目），在「回复监控」里观察实时回复，异常时转人工。
9. **看质检与日志**。会话记录里抽检回复质量，日志页留着排障用。

> 应用内「使用教程」按钮直接跳到本节锚点（`#快速使用`），所以这一节的标题不要改名。

## 本地开发

### 环境要求

- Windows 10/11 x64（打包目标为 Windows，开发在 macOS/Linux 上仅界面部分可跑）
- Node.js 22 LTS 及以上、npm 10+
- 首次安装依赖需要能访问 npm registry；`node-pty`、`@napi-rs/canvas`、`electron` 会下载预编译二进制

```bash
npm install
```

### 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 仅起 Vite 界面（浏览器预览，桌面能力不可用） |
| `npm run electron:dev` | 源码模式启动完整桌面端（推荐日常开发） |
| `npm run build` | 构建界面 + 主进程产物到 `.local/build/` |
| `npm start` | 构建后用 Electron 打开 |
| `npm run dist:win` | 打 Windows 安装包与 zip 到 `.local/release/` |
| `npm run pack:win` | 只打免安装目录（`--dir`，调试用） |
| `npm test` | Vitest 首页冒烟用例 |
| `npm run test:desktop` | 构建后跑桌面端冒烟 |
| `npm run test:packaged` | 打包产物冒烟 |
| `npm run test:upstream` | 跑 `vendor/balong-runtime` 自带测试 |
| `npm run verify:cdp` | 构建后用 CDP 校验真实窗口 |
| `npm run typecheck` | `vue-tsc` + 主进程/工具两套 tsconfig |
| `npm run lint` | ESLint + `scripts/checkBoundaries.mjs` 分层边界检查 |
| `npm run format` / `format:check` | Prettier 格式化 / 校验 |
| `npm run check:vendor` | 校验 vendor 目录与来源清单一致 |
| `npm run check:contracts` | 校验冻结契约未被改动 |
| `npm run check:source` | 类型 + lint + 格式 + vendor + 契约全量源码检查 |
| `npm run check` | 源码检查 + 全部测试 + 构建（提交前跑这个） |
| `npm run migrate:local` | 迁移旧版本地数据到当前布局 |
| `npm run ai` | 调用随包的 `balong-cli` |

### 开发约定

- 业务代码只走 `src/modules` 与 `src/shared` 的公开出口，跨层引用由 `checkBoundaries` 把关。
- 主进程不直接持有界面类型，IPC 契约集中在 `electron/ipc.ts` 与 `src/shared/contracts`。
- 改构建产物路径、契约或 vendor 内容时，同步更新对应的清单文件，否则 `check:vendor` / `check:contracts` 会失败。

## 配置与数据

- 构建与运行产物统一落在 `.local/`（界面 `dist`、主进程 `dist-electron`、安装包 `release`），不进版本库。
- 本机配置、Key、会话与日志按工作区隔离；卸载时默认保留用户数据，重装后仍在。
- 别把 `.env`、`*.log`、`/message-addons/`、千牛私有组件提交到仓库，`.gitignore` 与 CI 的边界检查都会拦。

## 与服务端的关系

本仓库只是客户端。托管模式连的服务端（API、Web 管理后台、套餐与计费）在独立仓库 `Balong-AI-Ecom-Support-Server`，两者分别发版、分别授权。仓库里的 `/server/` 是历史位置，已废弃，服务端源码不会在本仓库出现。

## 发版与更新

- 版本号取自 `package.json`，构建时注入界面与配置中心。
- 安装包命名：`BalongAI-Setup-<version>-win-x64.exe`、`BalongAI-<version>-win-x64.zip`。
- 应用内「检查更新」读取本仓库 `releases/latest`，只认本仓库域名下的 `v<主>.<次>.<修订>` 标签，避免被重定向到仿冒仓库。
- 正式发布走手动流程：`.github/workflows/balong-ai-desktop.yml` 产出构建 → `.github/workflows/balong-release-assets.yml` 用已批准的构建产物与双人审批的 release PR 发布草稿。

## 安全与隐私

- 店铺登录态、模型 Key、支付相关凭据只存本机，不进仓库、不进日志正文。
- 托管通道的请求只发往配置的托管域名；不自建代理、不回落第三方。
- 自动发送前建议先开「发送确认」跑一段时间；涉及价格、库存、售后承诺的回答务必以商品与店铺规则为准。
- 请只接入你本人有权运营的店铺账号，平台规则与消费者权益由使用者自行遵守。

## 许可

根目录 `LICENSE` 为 Apache License 2.0，`NOTICE` 记录各部分版权与第三方边界。

- `vendor/balong-runtime/`：Apache-2.0，含 xianyu / pdd-web / doudian 三个平台适配器。
- `vendor/xianyu-bridge/`：Apache-2.0，`bridge.js` 字节未改动；来源与授权说明见根目录 `NOTICE`，该目录的 `PROVENANCE.md` 未随本次源码快照附上。
- npm 依赖、随附字体、MCP SDK 等第三方材料按各自许可处理。
- 平台名称、图标、商标与界面素材不因本仓库的软件许可而获得授权。

商业授权、再分发与私有化部署请联系维护者：<https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service/issues>

完整的许可矩阵（哪些材料在 Apache-2.0 范围内、哪些例外）、第三方权利说明与合作框架，见文档仓库 [docs/legal/](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc/tree/main/docs/legal)。

## 反馈

提 Issue 请附：版本号（配置中心左下角）、平台与店铺类型、复现步骤、`logs` 页导出的相关日志。安全相关问题请勿公开贴出 Key、店铺账号或买家隐私数据。
