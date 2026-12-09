# 许可政策（LICENSING）

本文件规定本项目的入站贡献、出站分发、第三方引入与许可变更规则。范围说明见 `LICENSE_SCOPE.md`，第三方清单见 `THIRD_PARTY_NOTICES.md`。

## 1. 对外许可

- 项目原创代码与文档：**Apache-2.0**（根目录 `LICENSE`）。
- `vendor/balong-runtime/`、`vendor/xianyu-bridge/`：各自目录内的 `LICENSE`，当前同为 Apache-2.0，来源见各自 `PROVENANCE.md`。
- 第三方依赖与素材：各自许可，不因收录进本仓库而改变。

## 2. 入站贡献（Inbound = Outbound）

- 除提交时明确书面声明"Not a Contribution"外，任何提交到本项目的贡献按 Apache-2.0 第 5 条以 Apache-2.0 授权，不附加额外条款。
- 提交者须保证其有权提交该内容；引入他人代码时必须同时提供来源、版本/提交、许可证原文与改动说明。
- 不接受来源不明、无许可证（All rights reserved）或与 Apache-2.0 冲突的代码。确需参考无许可项目的，只能参考公开行为与数据格式，独立实现，并在代码注释中标注参考来源，不得复制其代码或注释文本。

## 3. 出站分发义务（Apache-2.0 第 4 条）

分发安装包、ZIP 便携版或源码时须同时满足：

1. 随附 `LICENSE` 副本；
2. 保留 `NOTICE` 中的归属声明；
3. 对修改过的文件加显著改动说明（本仓库以 `vendor/*/source-files.json` 的 `localPatch` 字段记录）；
4. 保留第三方组件的版权声明与许可文本，`docs/legal/THIRD_PARTY_NOTICES.md` 为其索引；
5. 保留 Electron / Chromium 随包许可文件；
6. 不使用项目名称、图标作背书性宣传（Apache-2.0 第 6 条不授予商标许可）。

许可原文的落地方式：`scripts/collectLicenses.mjs` 在构建时读取 `package-lock.json` 与各依赖包内的 `LICENSE*`，去重后生成 `src/generated/licenses.json` 并打进安装包；软件内「配置中心 → 关于 → 开源许可」（`#/licenses`）可离线逐条查阅。上游发包没带许可文件的组件，原文归档在 `docs/legal/third-party/`。

`scripts/packageSmoke.ts` 会把上述许可材料在 ASAR 内与源字节逐份比对、并检查许可数据 chunk 是否随包，缺失或不一致即视为发布阻断。

## 4. 第三方引入流程

新增或升级依赖时：

1. 先查许可证：允许 MIT、ISC、BSD-2/3、Apache-2.0、0BSD、CC0、Unlicense、Zlib、BlueOak、Python-2.0、MIT-0、WTFPL。
2. **禁止**引入 GPL、AGPL、LGPL（静态链接/打包场景）、SSPL、BUSL、Commons-Clause、Elastic-2.0 或"仅限非商业"条款的组件；双许可组件只能选择宽松分支履行（例如 `jszip` 选 MIT）。
3. 来源不明的包、私有 registry 包、无 `license` 字段的包，一律不得进入 `dependencies`。
4. 执行 `npm run licenses:gen` 重新生成 `docs/legal/THIRD_PARTY_NOTICES.md` 并随 `package-lock.json` 一并提交。
5. 新增 `vendor/` 组件时须同时提交：`LICENSE`、`PROVENANCE.md`（上游地址、固定提交、逐文件 SHA-256）、授权凭证位置。

## 5. 许可变更规则

- 只有版权权利人才能变更本项目许可；变更只对变更后的版本生效，**不撤回**此前版本已授予的许可。
- `vendor/` 组件的再许可必须由该组件权利人作出，并在对应 `PROVENANCE.md` 中记录依据与日期；维护者不能替上游改许可。
- 变更许可时同步更新：根 `LICENSE`、`NOTICE`、本文件、`THIRD_PARTY_NOTICES.md`、`README.md` 的许可段。

## 6. 数据与凭据分离

客户聊天记录、平台账号凭据、支付密钥、数据库文件、私有运行配置不属于软件源码，不得进入仓库或交付包。`.gitignore` 与打包排除规则共同保证这一点；数据分离不替代任何许可要求的源码或安装材料义务。

## 7. 已知缺口（截至 2026-12-09）

| 缺口 | 影响 | 处理 |
| --- | --- | --- |
| `vendor/balong-runtime/` 的 `LICENSING.md`、`THIRD_PARTY_NOTICES.md`、`desk-v1/src/shared/adapter-contract.md` 为本地重建件 | 内容可用，但字节与上游不同，不能声称"与上游一致" | 从上游固定提交回填原文，回填后更新 `sha256` 并清除对应 `localPatch` |
| `vendor/balong-runtime/source-files.json` 固定的提交 `5b6293cc…` 在公开仓库不可查 | 上游来源无法外部独立核验 | 保留私有仓库归档，或改为可公开核验的提交 |
| `vendor/xianyu-bridge/` 的授权确认目前只有 NOTICE 叙述 | 该文件前身 `package.json` 标注 UNLICENSED，再许可依据需书面凭证 | 把权利人书面确认归档到私有文档仓库并在 `PROVENANCE.md` 记录存放位置与哈希 |
| npm 依赖许可原文的随包分发 | — | 已闭环：构建期生成 `src/generated/licenses.json` 打进安装包，界面「配置中心 → 关于 → 开源许可」可查；上游缺原文的组件归档在 `docs/legal/third-party/` |
