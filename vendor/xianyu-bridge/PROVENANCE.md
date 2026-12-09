# 来源与完整性（PROVENANCE）

## 1. 文件

| 项 | 值 |
| --- | --- |
| 路径 | `vendor/xianyu-bridge/bridge.js` |
| 字节数 | 457441 |
| SHA-256 | `b742bd195257ce8d758ea31e4d25edf09dd436a0a988cf6992b1101acf545856` |
| 形态 | 单文件 IIFE 桥接脚本，注入第三方页面上下文，由 Electron 宿主通过 `window.balongXianyuBridge.handle("<JSON>")` 调用 |
| 本地改动 | 无。本文件按"字节未改动"维护，任何改动都会破坏下列哈希并阻断 `npm run check:vendor` 之外的发布检查 |

核验命令：

```powershell
(Get-FileHash vendor/xianyu-bridge/bridge.js -Algorithm SHA256).Hash.ToLower()
```

## 2. 来源

- 来源工程：内部工程 `kb-port`（非公开仓库）。
- 历史标注：来源工程的 `package.json` 曾标注 `UNLICENSED`。该历史标注保留在本文件中，不追认来源工程过去的许可状态。
- 授权：来源权利人在 2026-11-17 确认该代码由其本人所有，并授权公开分发（根目录 `NOTICE` 第 2 条记载）。
- 本维护副本：按同目录 `LICENSE`（Apache-2.0，与根 `LICENSE` 逐字节相同）提供。

## 3. 授权凭证

书面确认目前存放在**私有文档仓库**（与 `docs/legal/` 的权威版一并维护），不在本公开仓库内。为让授权链可核验，须补充归档信息：

| 项 | 值 |
| --- | --- |
| 凭证名称 | `[AUTHORIZATION_DOC_NAME]` |
| 存放位置 | `[ARCHIVE_LOCATION_OR_URL]` |
| 归档日期 | `[ARCHIVE_DATE]` |
| 凭证 SHA-256 | `[AUTHORIZATION_DOC_SHA256]` |

在凭证信息填入之前，本目录的许可依据只有 `NOTICE` 的叙述，外部无法独立验证。这是当前最需要补齐的一项。

## 4. 第三方参考说明

`bridge.js` 中有两处对外部来源的引用，均不构成对第三方代码的复制：

1. 第 1520 行注释：协议字段的类型归类参考 `github.com/JC0v0/Customer-Agent` 的抓包整理。该仓库当前**未提供任何许可证**（GitHub `license: null`），默认保留所有权利。本项目只借鉴其公开可见的字段分类结论，未复制其源码或注释文本；后续如需再引用，须在提交说明中记录来源与引用范围。
2. 第 5987 行注释："老工程 `parseAttributes` 的移植"——指同一来源工程 `kb-port` 内的实现，属本目录授权范围。

## 5. 维护要求

- 不得在本目录内加入从无许可证项目复制的代码、注释或素材。
- 升级 `bridge.js` 时必须同步更新本文件的 SHA-256 与字节数，并在提交说明中写明变更来源。
- 分发安装包时，`vendor/xianyu-bridge/LICENSE` 与 `vendor/xianyu-bridge/PROVENANCE.md` 一并随包（见 `config/electronBuilder.json`）。
