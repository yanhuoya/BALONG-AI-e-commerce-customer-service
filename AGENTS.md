# AGENTS.md

本文件给在本仓库里工作的 AI 编码代理（Codex 等）看。人类开发说明见 [README.md](README.md)。

## 项目是什么

巴龙AI电商客服：Electron + Vue 3 的 Windows 桌面客户端，把多店铺登录、商品知识、AI 候选回复、售后接待收进一个工作台。渲染层在 `src/`，主进程在 `electron/`，私有运行时在 `vendor/`。

## 目录边界

| 位置             | 放什么                                                                      |
| ---------------- | --------------------------------------------------------------------------- |
| `src/modules/**` | 业务模块（店铺、知识库、接待、质检、工单、设置…），只通过各自的公开出口对外 |
| `src/shared/**`  | 跨模块共享的契约、UI 基元、label                                            |
| `src/UI/**`      | 图标、图片素材、公共样式                                                    |
| `electron/**`    | 主进程：窗口、IPC、平台适配、审计脚本                                       |
| `scripts/**`     | 构建、清单、门禁脚本                                                        |
| `vendor/**`      | 上游随包运行时，改动需同步 `source-files.json` 与 `PROVENANCE.md`           |
| `.local/**`      | 构建/验收/日志产物，**Git 忽略，不要提交**                                  |

硬性约定：模块之间不跨层引用内部文件（`scripts/checkBoundaries.mjs` 会把关）；主进程不持有界面类型；IPC 契约集中在 `electron/ipc.ts` 与 `src/shared/contracts/`。

## 常用命令

```bash
npm run dev            # 只起 Vite 界面（浏览器预览，桌面能力不可用）
npm run electron:dev   # 源码模式起完整桌面端（热更新）
npm run build          # 构建界面 + 主进程到 .local/build/
npm run typecheck      # vue-tsc + electron/tools 两套 tsc
npm run lint           # eslint + 边界检查
npm run format         # prettier 全仓写入
npm test               # vitest 首页冒烟
npm run check:source   # 提交前门禁：typecheck + lint + format:check + vendor/license/contract 校验
npm run dist:win       # 出 Windows 安装包到 .local/release/
npm run codex          # 在本仓库启动 Codex CLI
```

改产物路径、契约或 vendor 内容时同步更新对应清单，否则 `check:vendor` / `check:contracts` 会失败；依赖变更后跑 `npm run licenses:gen`，发布前跑 `npm run check:licenses`。

## 代码风格

- Prettier 配置 `config/prettier.json`，ESLint 配置 `config/eslint.config.mjs`；提交前跑 `npm run format:check`。
- TypeScript strict，Vue 单文件组件用 `<script setup lang="ts">`。
- 注释写“为什么”，不写“做了什么”；中文注释与中文文案保持全角标点，与现有文件一致。
- 不新增未使用素材；图片入 `src/UI/images/`，公共静态文件入 `src/UI/public/`。

## 提交

- 提交身份统一为 `BaLong <133106809+yanhuoya@users.noreply.github.com>`，由 `scripts/git-hooks/pre-commit` 校验 author/committer 的姓名与邮箱，不一致时提示修正。
- 钩子随 `npm install`（`prepare`）自动安装到 `core.hooksPath`；手动安装用 `npm run hooks:install`。装完可用 `npm run check:identity` 查看当前身份。
- 提交信息用 `type(scope): 中文概述`，与现有历史一致（如 `fix(reply): 修正候选回复上下文丢失`）。
- 不要提交 `.local/` 下的任何产物、日志、截图。

## 在本仓库跑 Codex

`@openai/codex` 已是 devDependency（`0.150.1`），首次使用先登录：

```bash
npx codex login          # 或用 OPENAI_API_KEY 环境变量
npx codex                # 进入交互式会话，默认工作目录为本仓库
npx codex exec "跑 npm run typecheck 并修掉报错"
```

Codex 会读本文件作为项目指令；改完代码后按上面的门禁命令自检，再交回人工确认。
