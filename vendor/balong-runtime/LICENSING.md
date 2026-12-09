# 运行时许可（LICENSING）

本文件说明 `vendor/balong-runtime/` 这一组件的许可状态。全工程范围见根目录 `docs/legal/LICENSE_SCOPE.md`。

## 1. 当前许可

- 自 **2026-12-04** 起，本目录代码按 **Apache-2.0** 提供。
- 目录内 `LICENSE` 是与根目录 `LICENSE` 逐字节相同的副本（SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`）。
- `desk-v1/package.json` 与目录内 `package.json` 不含独立的许可字段冲突；许可以本文件与 `LICENSE` 为准。

## 2. 再许可依据

- 本目录代码的版权归其权利人所有；再许可由权利人在原来源工程内作出，并由本维护副本随附记录（`source-files.json` 中 `localPatch` 字段、`PROVENANCE.md`）。
- 更早版本的许可状态按其当时的条款处理，**不因本次变更而撤回**已经有效授予的许可。

## 3. Apache-2.0 义务（分发本目录时）

1. 随附 `LICENSE` 副本；
2. 保留 `NOTICE` 中的归属声明；
3. 对修改过的文件加显著改动说明——本目录以 `source-files.json` 的 `localPatch` 记录；
4. 保留第三方材料（见同目录 `THIRD_PARTY_NOTICES.md`）的声明；
5. 不将 "Balong" 名称与标识用于背书性宣传（Apache-2.0 第 6 条不授予商标许可）。

## 4. 与宿主工程的关系

- 本目录不携带 `node_modules`；运行所需依赖由宿主工程的 `dependencies` 提供，其许可与义务见根目录 `docs/legal/THIRD_PARTY_NOTICES.md`。
- 本目录随宿主安装包一并分发，因此宿主打包流程中的许可材料清单同时适用于本目录。

## 5. 不可再许可的情形

- 本目录内的平台适配器、注入脚本只承载与本地客户端交互的技术实现，不包含任何平台官方 SDK、私有协议文档或平台素材的再分发授权。
- 平台名称与商标不因本目录的 Apache-2.0 而获得授权。

## 6. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-04 | 按 Apache-2.0 提供，许可文本换为与根 `LICENSE` 相同的副本 |
| 2026-12-09 | 本地重建本文件与 `THIRD_PARTY_NOTICES.md`（上游原文待回填），补入再许可依据、义务清单与商标边界 |
