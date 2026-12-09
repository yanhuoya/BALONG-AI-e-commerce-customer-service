# 第三方组件与许可声明

> 本文件由 `scripts/generateThirdPartyNotices.mjs` 根据 `package-lock.json` 生成，请勿手工编辑。
> 许可变更后执行 `npm run licenses:gen` 重新生成，并随安装包分发本文件。

## 1. 适用范围

本文件覆盖随桌面端安装包（ASAR）与 ZIP 便携版一并分发的第三方软件组成部分，包括：

- npm 生产依赖（`package.json` 的 `dependencies` 及其传递依赖，见第 2 节）；
- 随包分发的 Electron / Chromium 运行时（见第 3 节）；
- `vendor/` 下内嵌的上游源码（见第 4 节）；
- 图标、截图与其他界面素材（见第 5、6 节）。

本文件不涵盖未随包分发的开发依赖（`devDependencies`，例如构建工具、测试框架、`electron-builder`）；这些组件仅在本机开发与打包阶段使用，不进入交付物，其许可义务不因本仓库的 Apache-2.0 声明而改变。

## 2. npm 生产依赖

随包分发的生产依赖共 **130** 个（去重后的 `name@version` 计数），许可分布如下。

| 许可证 | 组件数 |
| --- | ---: |
| MIT | 104 |
| ISC | 11 |
| BSD-2-Clause | 5 |
| Apache-2.0 | 4 |
| BSD-3-Clause | 3 |
| (MIT AND Zlib) | 1 |
| (MIT OR GPL-3.0-or-later) | 1 |
| BSD | 1 |

### 2.1 明细

| 组件 | 版本 | 许可证 | 可选 |
| --- | --- | --- | --- |
| @babel/helper-string-parser | 7.29.13 | MIT |  |
| @babel/helper-validator-identifier | 7.29.7 | MIT |  |
| @babel/parser | 7.29.13 | MIT |  |
| @babel/types | 7.29.11 | MIT |  |
| @ctrl/tinycolor | 3.6.1 | MIT |  |
| @element-plus/icons-vue | 2.3.2 | MIT |  |
| @floating-ui/core | 1.8.0 | MIT |  |
| @floating-ui/dom | 1.8.0 | MIT |  |
| @floating-ui/utils | 0.2.12 | MIT |  |
| @jridgewell/sourcemap-codec | 1.6.0 | MIT |  |
| @modelcontextprotocol/core | 2.4.0 | Apache-2.0 |  |
| @modelcontextprotocol/server | 2.4.0 | Apache-2.0 |  |
| @napi-rs/canvas | 1.1.1 | MIT |  |
| @napi-rs/canvas-android-arm64 | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-darwin-arm64 | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-darwin-x64 | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-linux-arm-gnueabihf | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-linux-arm64-gnu | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-linux-arm64-musl | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-linux-riscv64-gnu | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-linux-x64-gnu | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-linux-x64-musl | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-win32-arm64-msvc | 1.1.1 | MIT | 是 |
| @napi-rs/canvas-win32-x64-msvc | 1.1.1 | MIT | 是 |
| @sxzz/popperjs-es | 2.11.8 | MIT |  |
| @types/lodash | 4.17.27 | MIT |  |
| @types/lodash-es | 4.17.12 | MIT |  |
| @types/web-bluetooth | 0.0.16 | MIT |  |
| @vue/compiler-core | 3.5.11 | MIT |  |
| @vue/compiler-dom | 3.5.11 | MIT |  |
| @vue/compiler-sfc | 3.5.11 | MIT |  |
| @vue/compiler-ssr | 3.5.11 | MIT |  |
| @vue/devtools-api | 6.6.4 | MIT |  |
| @vue/reactivity | 3.5.11 | MIT |  |
| @vue/runtime-core | 3.5.11 | MIT |  |
| @vue/runtime-dom | 3.5.11 | MIT |  |
| @vue/server-renderer | 3.5.11 | MIT |  |
| @vue/shared | 3.5.11 | MIT |  |
| @vueuse/core | 9.13.0 | MIT |  |
| @vueuse/metadata | 9.13.0 | MIT |  |
| @vueuse/shared | 9.13.0 | MIT |  |
| @xmldom/xmldom | 0.8.15 | MIT |  |
| ansi-regex | 5.0.1 | MIT |  |
| ansi-styles | 4.3.0 | MIT |  |
| argparse | 1.0.10 | MIT |  |
| async-validator | 4.2.5 | MIT |  |
| base64-js | 1.5.1 | MIT |  |
| camelcase | 5.3.1 | MIT |  |
| cliui | 6.0.0 | ISC |  |
| color-convert | 2.0.1 | MIT |  |
| color-name | 1.1.4 | MIT |  |
| core-util-is | 1.0.3 | MIT |  |
| csstype | 3.2.3 | MIT |  |
| cytoscape | 3.35.0 | MIT |  |
| dayjs | 1.11.23 | MIT |  |
| decamelize | 1.2.0 | MIT |  |
| dijkstrajs | 1.0.3 | MIT |  |
| dingbat-to-unicode | 1.0.2 | BSD-2-Clause |  |
| duck | 0.1.12 | BSD |  |
| element-plus | 2.8.8 | MIT |  |
| emoji-regex | 8.0.0 | MIT |  |
| entities | 4.5.0 | BSD-2-Clause |  |
| escape-html | 1.0.3 | MIT |  |
| estree-walker | 2.0.2 | MIT |  |
| fflate | 0.8.3 | MIT |  |
| find-up | 4.1.0 | MIT |  |
| get-caller-file | 2.0.5 | ISC |  |
| graceful-fs | 4.2.11 | ISC |  |
| immediate | 3.0.6 | MIT |  |
| inherits | 2.0.4 | ISC |  |
| is-fullwidth-code-point | 3.0.0 | MIT |  |
| isarray | 1.0.0 | MIT |  |
| js-tiktoken | 1.0.21 | MIT |  |
| jsonrepair | 3.15.0 | ISC |  |
| jszip | 3.10.2 | (MIT OR GPL-3.0-or-later) |  |
| lie | 3.3.0 | MIT |  |
| locate-path | 5.0.0 | MIT |  |
| lodash | 4.18.1 | MIT |  |
| lodash-es | 4.18.1 | MIT |  |
| lodash-unified | 1.0.3 | MIT |  |
| lop | 0.4.2 | BSD-2-Clause |  |
| magic-string | 0.30.21 | MIT |  |
| mammoth | 1.13.0 | BSD-2-Clause |  |
| memoize-one | 6.0.0 | MIT |  |
| minisearch | 7.2.0 | MIT |  |
| nanoid | 3.3.20 | MIT |  |
| node-int64 | 0.4.0 | MIT |  |
| normalize-wheel-es | 1.2.0 | BSD-3-Clause |  |
| option | 0.2.4 | BSD-2-Clause |  |
| p-limit | 2.3.0 | MIT |  |
| p-locate | 4.1.0 | MIT |  |
| p-try | 2.2.0 | MIT |  |
| pako | 1.0.11 | (MIT AND Zlib) |  |
| papaparse | 5.7.1 | MIT |  |
| path-exists | 4.0.0 | MIT |  |
| pdfjs-dist | 6.5.438 | Apache-2.0 |  |
| picocolors | 1.1.1 | ISC |  |
| pinia | 2.2.8 | MIT |  |
| pngjs | 5.0.0 | MIT |  |
| postcss | 8.5.32 | MIT |  |
| process-nextick-args | 2.0.1 | MIT |  |
| qrcode | 1.5.4 | MIT |  |
| read-excel-file | 9.3.17 | MIT |  |
| readable-stream | 2.3.8 | MIT |  |
| require-directory | 2.1.1 | MIT |  |
| require-main-filename | 2.0.0 | ISC |  |
| safe-buffer | 5.1.2 | MIT |  |
| saxen | 11.2.0 | MIT |  |
| set-blocking | 2.0.0 | ISC |  |
| setimmediate | 1.0.5 | MIT |  |
| source-map-js | 1.2.2 | BSD-3-Clause |  |
| sprintf-js | 1.0.3 | BSD-3-Clause |  |
| string_decoder | 1.1.1 | MIT |  |
| string-width | 4.2.3 | MIT |  |
| strip-ansi | 6.0.1 | MIT |  |
| typescript | 5.7.3 | Apache-2.0 |  |
| underscore | 1.13.8 | MIT |  |
| unzipper-esm | 0.13.3 | MIT |  |
| util-deprecate | 1.0.2 | MIT |  |
| vue | 3.5.11 | MIT |  |
| vue-demi | 0.14.10 | MIT |  |
| vue-router | 4.4.5 | MIT |  |
| which-module | 2.0.1 | ISC |  |
| worker-f | 0.1.24 | MIT |  |
| wrap-ansi | 6.2.0 | MIT |  |
| xmlbuilder | 10.1.1 | MIT |  |
| y18n | 4.0.3 | ISC |  |
| yargs | 15.4.1 | MIT |  |
| yargs-parser | 18.1.3 | ISC |  |
| zod | 4.6.7 | MIT |  |

各组件完整许可原文位于 `node_modules/<组件>/LICENSE*` 或随包附带的同类文件；分发时须保留这些版权声明与许可文本。

双许可组件按下述方式择一履行，本仓库选择宽松分支：

- `jszip`（MIT OR GPL-3.0-or-later）→ 按 **MIT** 履行；
- `type-fest`（MIT OR CC0-1.0）→ 按 **MIT** 履行；
- `utf8-byte-length`、`sanitize-filename`（WTFPL 分支）→ 按 **WTFPL/ISC** 履行；
- `pako`（MIT AND Zlib）→ 两份许可均保留。

## 3. Electron 与 Chromium

安装包内含 Electron 运行时，其中捆绑 Chromium 及其第三方组件。相关许可文本由 Electron 自身随包提供（`LICENSES.chromium.html`、`LICENSE`、`version` 等文件），分发时须原样保留，不得删除或改写。

## 4. vendor/ 内嵌组件

| 目录 | 内容 | 许可 | 来源与完整性 |
| --- | --- | --- | --- |
| `vendor/balong-runtime/` | 桌面运行时（适配器、注入脚本、主进程模块） | Apache-2.0 | `vendor/balong-runtime/PROVENANCE.md`、`source-files.json`（逐文件 SHA-256） |
| `vendor/xianyu-bridge/` | 闲鱼页面桥接脚本 `bridge.js` | Apache-2.0（见该目录 `LICENSE`） | `vendor/xianyu-bridge/PROVENANCE.md` |

## 5. 平台名称、图标与商标

淘宝、天猫、千牛、闲鱼、拼多多、抖店、京东、京麦、快手、得物、微信等平台名称、图标、界面截图与商标归各权利人所有。仓库的软件许可不构成对这些标识的任何授权；界面中出现的平台标识仅用于说明适配对象。

### 5.1 仓库内的平台官方标识

以下文件是各平台的官方 App 标识，属第三方商标与美术作品，**不是本项目自制素材**：

| 文件 | 引用平台 | 格式 | 大小 |
| --- | --- | --- | ---: |
| `src/UI/images/workbenchPlatformDewu.png` | 得物 | PNG | 6 KB |
| `src/UI/images/workbenchPlatformDoudian.png` | 抖店 | PNG | 59 KB |
| `src/UI/images/workbenchPlatformJd.png` | 京东 | PNG | 202 KB |
| `src/UI/images/workbenchPlatformJingmai.png` | 京麦 | PNG | 18 KB |
| `src/UI/images/workbenchPlatformKuaishou.png` | 快手 | PNG | 36 KB |
| `src/UI/images/workbenchPlatformPdd.png` | 拼多多 | PNG | 54 KB |
| `src/UI/images/workbenchPlatformQianfan.png` | 千帆 | PNG | 44 KB |
| `src/UI/images/workbenchPlatformQianniu.png` | 千牛 | PNG | 57 KB |
| `src/UI/images/workbenchPlatformWechat.png` | 微信 | PNG | 96 KB |
| `src/UI/images/workbenchPlatformXianyu.png` | 闲鱼 | PNG | 169 KB |

使用边界：仅用于在界面中指明适配对象，不得用于应用图标、商标注册、宣传背书或暗示平台合作。对外发布前建议替换为自绘的中性图形或纯文字标签；保留时须在应用内一并提供"平台标识归各权利人所有"的说明。

## 6. 素材与字体

项目自制素材（8 个）：`alertTicketMark.png`、`assistSoundIcon.png`、`balong-logo.png`、`homeAddIcon.svg`、`homeAssistIcon.svg`、`homeBackgroundGlowSide.svg`、`homeBackgroundGlowWide.svg`、`homeStoreIcon.svg`。这些素材随代码许可提供，但不构成对第三方复用的授权。

仓库不含平台客户端界面截图：二次开发的引导与说明改用文字步骤或本项目界面自截，避免把第三方软件界面、系统界面与他人品牌一并分发。

仓库当前不内嵌第三方字体文件；如后续引入字体，须在本节补充字体名称、权利人与许可。

## 7. 应用内入口

软件内「配置中心 → 关于 → 开源许可」（等价地址 `#/licenses`）可离线查阅本清单的机器可读版本：组件、版本、许可证与原文逐条可搜索。该页面数据由 `scripts/collectLicenses.mjs` 生成到 `src/generated/licenses.json`，随构建产物进入安装包，运行时不联网。

## 8. 维护要求

1. 新增或升级依赖后执行 `npm run licenses:gen`，把生成结果与 `package-lock.json` 一并提交。
2. 引入 copyleft 许可（GPL/AGPL/LGPL/SSPL 等）或来源不明代码前，先评估分发义务，不得直接合入。
3. `scripts/packageSmoke.ts` 会校验本文件与打包产物中的副本逐字节一致、以及许可数据 chunk 是否随包，不一致即视为发布阻断。

