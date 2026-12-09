<div align="center">

<img src="src/UI/images/balong-logo.png" width="88" alt="巴龙AI电商客服" />

# 巴龙AI电商客服

**把店铺、商品知识、AI 候选回复和售后接待，收进同一个桌面窗口。**

基于 Electron + Vue 3 的电商客服工作台：在一个客户端里登录多家店铺后台，维护商品与问答知识，按店铺知识生成候选回复，逐条确认后发送，并把对话记录、质检、工单与接待分析留档。

**简体中文** · [文档仓库](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc) · [正式发布](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service/releases) · [问题反馈](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service/issues)

[![Windows build](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service/actions/workflows/balong-ai-desktop.yml/badge.svg?branch=main)](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service/actions/workflows/balong-ai-desktop.yml)
![Windows x64](https://img.shields.io/badge/Windows-x64-0078D4)
![Electron](https://img.shields.io/badge/Electron-43-47848f)
![Vue](https://img.shields.io/badge/Vue-3.5-42b883)
![源码版本](https://img.shields.io/badge/source-1.0.468-2f6f6a)
[![License: Apache-2.0 (owner code)](<https://img.shields.io/badge/License-Apache--2.0%20(owner%20code)-blue>)](LICENSE)

</div>

---

> ## ⚠️ 仅供学习交流
>
> **本项目仅用于学习交流与技术研究，不构成任何商业产品、商业服务或经营承诺。**
>
> 软件按「现状」提供，不附带任何明示或默示的担保。因下载、安装、使用或无法使用本软件而产生的任何直接或间接损失（包括但不限于账号受限、店铺处罚、订单与资金争议、数据丢失、客户投诉、商誉损失），**均由使用者自行承担，项目维护者与贡献者不承担任何法律责任**。
>
> 使用者须自行确认其所在平台协议、账号授权与当地法律法规的要求。详见 [免责声明](#免责声明仅限学习交流)。
>
> **托管服务不随本仓库分发：** 软件内可选的「托管账号 / 托管模型 / 算力额度」由独立服务端仓库维护、独立运营与计费，本仓库只提供接入入口；相关账号、扣费、额度与可用性问题归该服务方处理，本仓库维护者不参与其运营与结算。

## 这是什么

巴龙AI电商客服是一个 Windows 桌面客户端，用来处理中小商家日常的客服与售后接待：

- **店铺侧**：多店铺统一登录与切换，单店 AI 开关，店铺分组与状态（在线 / 未登录）；扫码或弹窗登录平台后台，断线自动重连，冷启动保留未登录店铺。
- **知识侧**：采集平台商品详情与 SKU，整理商品知识、通用问答、素材库与尺码规则；PDF、Word、Excel、扫描件都能导入，图片走 OCR 与视觉模型；学习结果需人工审核后才参与检索。
- **回复侧**：按店铺知识生成候选回复，默认逐条人工确认后发送，也可按店铺显式选择自动发送；进店欢迎与首次 AI 正文合并批准，买家图片支持跨轮追问。
- **记录侧**：对话记录、待审核、回复监控、高级日志、对话质检、预警工单与接待分析。

模型可以填自己的 Key（任意 OpenAI 兼容接口），也可以显式使用托管账号。**托管服务由独立服务端仓库维护，不是本仓库提供的服务**，本仓库只提供接入入口，不参与其运营与结算。聊天记录、店铺登录态与模型密钥都留在本机。

当前源码版本 `1.0.468`：源码版本以 `package.json` 为准，运行版本以窗口左下角显示为准；源码交付不代表安装包已发布。

## 软件界面

以下截图取自当前源码版的 Windows 客户端（2560×1368 窗口）。数据全部来自本机模拟店铺的**测试店铺与测试商品**：3 家测试店铺、每家 2 件手写测试商品、模拟顾客会话，不含任何真实店铺或买家信息。

| 店铺与商品                                                           | 接待分析                                                            |
| -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| ![店铺与商品](src/UI/images/productScreenshots/storeManagement.webp) | ![接待分析](src/UI/images/productScreenshots/serviceAnalytics.webp) |

| 知识库                                                            | 对话记录                                                               |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| ![知识库](src/UI/images/productScreenshots/knowledgeLibrary.webp) | ![对话记录](src/UI/images/productScreenshots/conversationRecords.webp) |

| AI 训练场                                                      | 本机模拟店铺                                                    |
| -------------------------------------------------------------- | --------------------------------------------------------------- |
| ![AI 训练场](src/UI/images/productScreenshots/aiTraining.webp) | ![模拟客服台](src/UI/images/productScreenshots/simConsole.webp) |

## 主要功能

| 模块              | 现在能做什么                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| 🏪 店铺与平台     | 添加、分组、搜索与打开店铺；单店 AI 开关；通过基础设置向导完成平台登录、资料配置与接待试答。                    |
| 📚 商品与意图知识 | 采集平台商品详情与 SKU，读取商家编码与条形码来源；维护商品知识、通用问答与尺码规则，按规格检索。                |
| 🧠 学习与审核     | 商品卡片显示内联学习进度；学习、人工审核、启用三件事相互独立，未审核的知识不参与回复。                          |
| ⚙️ 模型与回复规则 | 配置自己的模型 Key 与兼容接口并测试连接；按店铺绑定规则；左下角胶囊常显当前通道（本机 Key / 已连接 / 未登录）。 |
| 💬 AI 辅助回复    | 结合店铺知识生成候选回复；默认审核发送，可按店显式选择自动发送。开启 AI 不等于批准某条具体回复。                |
| 🗂️ 对话记录与质检 | 对话记录、待审核、问题处理页签；按图定位、直达本店商品知识；消息来源五类可追溯。                                |
| 🪵 回复监控与日志 | 查看待确认与发送状态；详细日志支持清除、置顶与原生拖动，清理时保留待确认与活动请求。                            |
| 🔔 预警工单       | 主标题栏右上角独立入口与待回复角标，浮窗支持贴边并排、磨砂样式、语音/音效提醒与音量设置。                       |
| 📊 接待分析       | 本机数据看板：店铺在线情况、接待量、回复与转人工统计，数据只来源于本机业务目录。                                |
| 🧪 演练与素材     | AI 训练场、本机模拟店铺与顾客页演练、素材库、内置快捷话术；演练不会触发真实买家发送。                           |
| 🧩 跨店商品图谱   | 知识库商品卡可打开「关联其他店铺」，拖动节点、缩放画布查看跨店商品与 SKU 关系。                                 |
| 🔌 MCP 与 CLI     | 通过标准 MCP 让外部 AI 查询店铺、商品知识、任务与配置（回复间隔、欢迎语与延迟、识图开关），并可保存待审核草稿。 |

关于回复流程：一位买家的回复等待审核时，其他买家仍可继续定位与生成；同一买家保持独占。进店欢迎文字与首次 AI 正文合并批准，欢迎延迟默认 1～3 秒随机，可按店铺配置 1～3600 整数秒。

MCP 与 CLI 说明见 [AI 调用接口](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc/blob/main/docs/AI接口.md)，配置工具不返回模型密钥，也不提供开启 AI 或给买家发送消息的操作。

## 平台支持

| 平台                                             | 当前接入                                                                                                              |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| 拼多多网页版                                     | **已开放，支持正常使用**（维护者实店试用确认）。店铺登录、AI 客服接待、商品与聊天知识学习、订单采集、采购日历。       |
| 闲鱼网页版                                       | **已开放，支持正常使用**。网页版客服接待与文字/图片回复；采样打开或待回复的会话，可读取本店在售商品目录导入商品资料。 |
| 抖店、京东京麦、小红书千帆、得物、快手、微信小店 | 可在软件内打开店铺后台、维护商品与知识资料；AI 接待能力按各平台接入进度提供。                                         |
| 淘宝千牛、京东京麦消息接入                       | 私有接入组件维护在私有依赖仓库，本仓库不包含实现；公开替代为 BCP/1 回环协议 + CDP + 页面 hook。                        |
| 本机模拟店铺                                     | 在本机模拟店铺、客服台与顾客页验证消息、模型请求与发送确认流程，不连接真实平台，也不代表平台已送达。                  |

支持范围以各平台实际登录状态与 [平台接入状态](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc/blob/main/docs/平台接入状态.md) 为准；平台改版会带来适配滞后，遇到异常请附日志提 Issue。闲鱼已知行为：正常重启后先打开该店工作台等消息列表出现，再切回知识库，新消息才会入档。

## 快速使用

Windows x64 安装包与 ZIP 便携版以[正式发布页](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service/releases)为准，命名为 `BalongAI-Setup-<版本>-win-x64.exe` 与 `BalongAI-<版本>-win-x64.zip`。安装包未做代码签名，SmartScreen 提示时选择「仍要运行」；托管服务端不随安装包分发，也不自动部署。

### 从源码运行

技术栈：Vue 3、TypeScript、Electron、Vite、Pinia、Element Plus。命令在 Windows PowerShell 中执行，建议 Node.js 22 LTS 及以上 + npm 10+，并先安装 Git。

```powershell
git clone https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service.git
cd BALONG-AI-e-commerce-customer-service
npm.cmd ci
npm.cmd start
```

- 开发模式：`npm.cmd run electron:dev`；浏览器只读预览：`npm.cmd run dev`（桌面能力不可用）。
- 源码热循环：`powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File .\scripts\startSource.ps1`，首次运行自动补齐缺失依赖；只验证界面可加 `-NoBuild`。Electron 日志在 `.local/artifacts/source-live/`。
- `npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd test` 分开跑；提交前跑 `npm.cmd run check`（源码检查 + 全部测试 + 构建），打包 Release 时才做成品验收。

| 命令                        | 作用                                                  |
| --------------------------- | ----------------------------------------------------- |
| `npm run dev`               | 仅起 Vite 界面（浏览器预览，桌面能力不可用）          |
| `npm run electron:dev`      | 源码模式启动完整桌面端（日常开发用这个）              |
| `npm run build`             | 构建界面 + 主进程产物到 `.local/build/`               |
| `npm start`                 | 构建后用 Electron 打开                                |
| `npm run dist:win`          | 打 Windows 安装包与 zip 到 `.local/release/`          |
| `npm run pack:win`          | 只打免安装目录（`--dir`，调试用）                     |
| `npm test`                  | Vitest 首页冒烟用例                                   |
| `npm run test:desktop`      | 构建后跑桌面端冒烟                                    |
| `npm run test:packaged`     | 打包产物冒烟                                          |
| `npm run test:upstream`     | 跑 `vendor/balong-runtime` 自带测试                    |
| `npm run verify:cdp`        | 构建后用 CDP 校验真实窗口                             |
| `npm run check:source`      | 类型 + lint + 格式 + vendor + 契约全量源码检查         |
| `npm run check`             | 源码检查 + 全部测试 + 构建（提交前跑这个）            |
| `npm run migrate:local`     | 把旧的 `dist/`、`release/` 等目录归档到 `.local/`      |
| `npm run ai`                | 调用随包的 `balong-cli`                               |

开发约定：业务代码只走 `src/modules` 与 `src/shared` 的公开出口，跨层引用由 `scripts/checkBoundaries.mjs` 把关；主进程不持有界面类型，IPC 契约集中在 `electron/ipc.ts` 与 `src/shared/contracts`；改产物路径、契约或 vendor 内容时同步更新清单，否则 `check:vendor` / `check:contracts` 会失败。目录与模块说明见文档仓库 [项目目录结构](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc/blob/main/docs/项目目录结构.md)。

### 打包与发版

- 版本号取自 `package.json`，构建时注入界面与配置中心；安装包命名见上。
- 应用内「检查更新」读取本仓库 `releases/latest`，只认本仓库域名下的 `v<主>.<次>.<修订>` 标签，避免被重定向到仿冒仓库。
- 正式发布走手动流程：`.github/workflows/balong-ai-desktop.yml` 产出分级构建 → `.github/workflows/balong-release-assets.yml` 用已批准的构建产物与双人审批的 release PR 发布草稿。
- 云端 Actions 制品配额受限时构建会停在制品上传环节，产物可从本机 `.local/release/` 取。

### 第一次使用

1. 顶部「登录」入口选择本机 Key 或托管账号，在配置中心完成模型接口、凭证与回复规则配置，保存前先测试连接。
2. 添加店铺，按基础设置向导完成平台登录、资料配置与接待试答；右键店铺可重新打开向导。
3. 在知识库导入或维护商品与问答资料，学习完成后显式审核、启用。
4. 确认平台登录身份后再开启该店 AI，核对候选并按店铺模式处理；需要演练时用 AI 训练场或本机模拟店铺。

> **关于第 1 步的「托管账号」：** 该服务由独立服务端仓库维护、独立运营与计费，本仓库只是接入客户端。托管账号的注册、授权、扣费、额度与停服等问题请直接联系该服务方，本仓库维护者不承担任何责任。不依赖托管时，改用「本机 Key」模式即可，模型 Key 只保存在你的本机。

店铺 AI 的显式开启选择会被记住；正常启动或登录后，只有当前平台店铺与客服身份重新核验一致才会恢复。没有有效记录或记录损坏时保持关闭，旧候选、旧批准与待发送任务不会恢复。

## 数据与网络连接

- 本机模式与托管账号统一使用同一个本机 `local-runtime` 业务目录与 `local` 平台分区；同一台机器上的不同账号看到同一份本机店铺、会话、知识、工单与平台登录态。旧 `managed-workspaces/` 目录保留在磁盘上，不再读取、不自动迁移。
- 模型 Key 由 Electron 主进程通过系统加密（DPAPI）保存，界面不回显；清除时只删对应条目并原子写入。
- 生成回复与图片识别时，相关上下文会发送到你选择的模型服务；平台接入需连接对应电商平台，托管模式还会连接配置的托管域名，不自建代理、不回落第三方。
- 日志只保留本次运行的有界内存记录，不记录 HTTP 头、API Key 或服务商完整错误响应；接待日志可导出，导出前请自行脱敏。
- 构建与运行产物统一落在 `.local/`，不进版本库；本机配置、会话与日志按工作区隔离，卸载时默认保留用户数据。
- 提交问题请附版本、平台、复现步骤与脱敏日志；不要上传模型 Key、令牌、Cookie、买家资料或本机业务数据目录。

## 免责声明（仅限学习交流）

1. **用途限定。** 本项目仅用于学习交流、技术研究与本地二次适配，不是商业软件，也不构成任何商业服务承诺。请勿将其作为唯一的生产工具或交易依据。
2. **无担保。** 软件按「现状」提供，不附带任何明示或默示担保，包括适销性、特定用途适用性与不侵权担保。功能可能因平台改版、接口变更或系统更新而中断。
3. **托管服务（不随本仓库分发）。** 软件内可选用的「托管账号」「托管模型」「算力额度」及配套计费，均由独立服务端仓库维护的服务方运营和提供，本仓库只提供接入入口，不参与其运营、定价、结算与数据管理。相关账号、授权、扣费、额度、可用性与数据处理问题，请直接向该服务方主张和处理，本仓库维护者不承担任何责任。本机 Key 模式下，模型服务同样由你选择的第三方模型服务商提供，适用其自身条款。
4. **责任限制。** 使用或无法使用本软件所引起的一切后果——包括但不限于账号限制、店铺处罚、订单与资金争议、第三方服务扣费或停服、客户投诉、数据丢失或业务损失——由使用者自行承担。在法律允许的最大范围内，项目维护者与贡献者不承担任何直接、间接、附带或后果性责任。
5. **平台规则。** 部分平台接入通过本机加载项、界面辅助等技术实现，属于非官方接入。平台名称与标识仅用于说明适配对象，相关权利归各平台所有。使用者须自行遵守各平台协议与账号授权范围，不得超出自身权限操作。
6. **数据与个人信息。** 处理聊天、订单、图片等数据前，请确认合法处理依据，控制访问权限、范围与保存期限，并依法履行告知义务。启用 AI 回复、图片识别或托管模式时，请核对实际接收数据的服务与存储规则。参见[《个人信息保护法》](https://wb.flk.npc.gov.cn/flfg/PDF/f67af9f12e1b4c83a998cf5a876ce0e4.pdf)。
7. **权利反馈。** 项目由维护者开发，部分实现使用 AI 辅助。如认为仓库内容侵犯你的权利，请提供可核查的权属说明、对应版本与文件位置，维护者核实后会处理。

## 开源许可

原创代码与文档的授权范围采用 [Apache-2.0](LICENSE)，根目录 `NOTICE` 记录各部分版权与第三方边界；客户端随附的 `vendor/balong-runtime/` 同样采用 Apache-2.0，`vendor/xianyu-bridge/` 按同目录 LICENSE 提供且 `bridge.js` 字节未改动。第三方依赖与素材保留各自权利；平台名称、图标、商标与界面素材不因本仓库的软件许可而获得授权。

许可范围、第三方声明与企业合作说明见文档仓库：

[许可范围](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc/blob/main/docs/legal/LICENSE_SCOPE.md) · [第三方声明](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc/blob/main/docs/legal/THIRD_PARTY_NOTICES.md) · [企业合作](https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service-doc/blob/main/docs/legal/COMMERCIAL_LICENSE.md)

BY 巴龙

## 本地生成物

构建、验收、覆盖率与打包产物统一写入仓库根的 `.local/`（Git 忽略）：界面在 `.local/build/dist/`，主进程在 `.local/build/dist-electron/`，安装包在 `.local/release/`，各类校验与源码运行日志在 `.local/artifacts/`。新克隆直接运行正常命令即可；已有工作区若提示发现旧目录，运行 `npm run migrate:local` 归档到 `.local/archive/`。依赖由 npm 安装到 `node_modules/`。
