# 第三方许可原文归档（third-party）

`npm` 上游有些包在发包时没有带 `LICENSE` 文件（例如 `element-plus`、`js-tiktoken`、`@vue/devtools-api` 的 npm tarball 里只有 README），而 MIT / Apache-2.0 都要求分发时"保留版权声明与许可文本"。本目录用来归档这些**缺失但必须随包提供**的原文。

## 收录规则

1. 文件名固定为 `<包名>@<版本>.txt`，作用域包的 `/` 写成 `__`（如 `@vue__devtools-api@6.6.4.txt`）。
2. 内容必须是上游仓库该版本 `LICENSE` 的**原文**，不得改写、翻译或补写条款。
3. `scripts/collectLicenses.mjs` 生成许可数据集时优先读取本目录：只有当组件包内确实没有许可文件时才回退到这里。
4. 组件升级后旧文件不再匹配新版本号，需要同步归档新版本原文并删除旧文件。

## 当前归档

| 文件 | 组件 | 许可 | 上游来源 | 归档日期 |
| --- | --- | --- | --- | --- |
| `element-plus@2.8.8.txt` | element-plus 2.8.8 | MIT | `raw.githubusercontent.com/element-plus/element-plus/dev/LICENSE` | 2026-12-10 |
| `js-tiktoken@1.0.21.txt` | js-tiktoken 1.0.21 | MIT | `raw.githubusercontent.com/dqbd/tiktoken/main/LICENSE` | 2026-12-10 |
| `isarray@1.0.0.txt` | isarray 1.0.0 | MIT | `raw.githubusercontent.com/juliangruber/isarray/master/LICENSE` | 2026-12-10 |
| `@vue__devtools-api@6.6.4.txt` | @vue/devtools-api 6.6.4 | MIT | `raw.githubusercontent.com/vuejs/devtools/main/LICENSE` | 2026-12-10 |
| `worker-f@0.1.24.txt` | worker-f 0.1.24 | MIT | 作者 `catamphetamine` 的标准 MIT 文本（同作者 `read-excel-file` 包内 `LICENSE` 原文）；`worker-f` 自身未随包提供许可文件 | 2026-12-10 |

## 待复核

- `worker-f@0.1.24.txt` 用的是同作者其他包的 MIT 原文，版权行为 `gitlab.com/catamphetamine`。若上游后续补发带许可文件的新版本，应改为直接取包内原文。
- `@napi-rs/canvas-*` 平台分包不单独带许可文件，由 `@napi-rs/canvas` 主包的原文覆盖（脚本按包名逐级回退继承），无需在本目录重复归档。
