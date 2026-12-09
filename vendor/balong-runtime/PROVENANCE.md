# 来源与完整性（PROVENANCE）

## 1. 上游锚点

| 项 | 值 |
| --- | --- |
| 上游仓库 | `https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service` |
| 固定提交 | `5b6293cc9c75e6e25fdaa16d6187effb0a9d1a5e` |
| 上游许可 | Apache-2.0 |
| 逐文件清单 | `vendor/balong-runtime/source-files.json`（81 条，含 `upstreamGitBlob` 与本地 `sha256`） |
| 本地再许可 | 2026-12-04 起按 Apache-2.0 提供，许可文本换为与根 `LICENSE` 逐字节相同的副本（SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`） |

## 2. 当前完整性状态（2026-12-09 实测）

执行 `npm run check:vendor` 逐条比对 `sha256`：

| 项 | 数量 |
| --- | ---: |
| 清单条目 | 81 |
| 哈希通过 | 81 |
| 哈希不符 | 0 |
| 清单有条目但本地文件缺失 | 0 |

原本缺失的三项已按本地重建回填，并在清单中以 `localPatch` 说明：

1. `desk-v1/src/shared/adapter-contract.md` —— 依据本地 `adapter-contract.js`（`CONTRACT_VERSION = 2`）重建契约文档。
2. `LICENSING.md` —— 重建本目录的许可说明。
3. `THIRD_PARTY_NOTICES.md` —— 重建本目录的第三方声明。

三项的 `upstreamGitBlob` 保留上游原始 blob 标识，`sha256` 为**本地重建后**的值。上游原文尚未回填，因此这三项不能声称"与上游一致"；其余 78 项无 `localPatch`，代表与上游字节一致。

同时核对：该固定提交在公开仓库不可查（GitHub API 返回 `No commit found for the ref 5b6293cc…`），上游锚点目前只能靠私有归档支撑，外部无法独立验证。

## 3. 本地修改记录

`source-files.json` 中带 `localPatch` 说明的条目共 23 个，覆盖适配器、注入脚本、主进程模块与部分测试。每条 `localPatch` 记录改了什么、为何改；哈希为**本地修改后**的值，因此"与上游一致"只对没有 `localPatch` 的条目成立。

核对方式：

```powershell
node scripts/checkVendor.mjs
```

## 4. 目录内第三方材料

- 本目录不含 `node_modules`，运行所需依赖由宿主工程的 `dependencies` 提供，其许可见根目录 `docs/legal/THIRD_PARTY_NOTICES.md`。
- 本目录的 `THIRD_PARTY_NOTICES.md`（清单缺失项之一）用于记录运行时自身引用的第三方材料；回填时须与根目录版本不冲突：根版本覆盖全工程，本目录版本只覆盖运行时。

## 5. 维护要求

- 升级上游：拉取新提交 → 更新 `source-files.json` 的 `commit`、`upstreamGitBlob`、`sha256` → 重放 `localPatch` 并逐条记录原因 → 跑 `npm run check:vendor` 与 `npm run test:upstream`。
- 不得为了让校验通过而删除清单条目或改写哈希；需要偏离上游时必须新增 `localPatch` 说明。
- 分发安装包时，`vendor/balong-runtime/LICENSE`、`PROVENANCE.md`、`source-files.json`、`LICENSING.md`、`THIRD_PARTY_NOTICES.md` 一并随包（见 `config/electronBuilder.json`）。
