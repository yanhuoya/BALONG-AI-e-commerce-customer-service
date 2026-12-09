# 适配器契约（CONTRACT_VERSION = 2）

本文件与 `adapter-contract.js` 成对维护：`adapter-contract.js` 是唯一实现，本文件说明语义与变更流程。契约变更需同改两处并通知 platform-hooks。

## 1. 定位

- 本契约是 core 与 adapter 之间**唯一**的耦合点；core 不得依赖任何平台特有结构。
- 一个适配器实例绑定**一个店铺**，方法上不再传 `store`，避免各平台各自解释 `store` 结构。
- 平台 id、入口地址、hook 全局名都属适配器内部细节，core 只经契约成员访问。

## 2. 接入方式与托管映射

| accessMode | 含义 | hosting |
| --- | --- | --- |
| `webview` | core 建 `WebContentsView` 并 `loadURL(entryUrlFor)` | `webcontents-view` |
| `client-inject` | 外部客户端已运行，core 只提供注入口，不建页面窗口 | `external-client` |
| `dual-hook` | 外部客户端加两条 hook（如 IM 列表与卖家 IM），同样不建页面窗口 | `external-client` |

`hostingForAccessMode(mode)` 对未知接入方式返回 `null`，由调用方拒绝启动；不得假定每个平台都有入口 URL。

平台工厂可选能力：`entryUrlFor(store)` 仅 `webview` 接入需要；缺失表示该平台由外部客户端提供页面。

## 3. 成员表（2 个属性 + 14 个方法 = 16）

属性：

| 成员 | 约定 |
| --- | --- |
| `id` | 非空字符串，平台 id |
| `accessMode` | 必须是三个枚举值之一 |

方法：

| 方法 | 语义 |
| --- | --- |
| `supports(platformId)` | 是否支持该平台 id；返回布尔 |
| `ensure()` | 确保注入口就绪；hook 未注入必须返回 `hook_not_ready`，**不得抛异常** |
| `preparePending()` | 准备/读取待处理队列，不消费 |
| `popPending()` | 原子领取一条待处理会话；无内容返回 `null` |
| `pendingSnapshot()` | 只读快照，不修改队列 |
| `conversationHistory(uid)` | 读取该会话历史 |
| `sendText(uid, text)` | 发送文本；`uid`/`text` 为空抛 `TypeError` |
| `sendImage(uid, payload)` | 发送图片；`payload` 需含 `url`/`base64`/`dataUrl`/`payload` 之一 |
| `sendVideo(uid, payload)` | 发送视频；载荷校验同上，视频支持情况以平台实际能力为准 |
| `release(uid)` | 归还领取（claim），幂等；无 claim 时返回 `ok({released:false})` |
| `discard(uid, opts)` | 丢弃待发内容，返回 `beforeTs` |
| `popMerchantSent()` | 取卖家已发送记录，用于自发送回环识别；无内容返回 `[]` |
| `syncAiEnabled()` | 把 AI 开关状态同步到平台侧 |
| `focusConversation(uid)` | 聚焦指定会话（人工接管、调试用） |

## 4. 自发送回环

- 卖家侧发送后，平台消息流会回灌自己发的消息。识别以 `msgId` **精确匹配**为准。
- `msgId` 缺失时允许 8 秒内文本兜底匹配；兜底属保底手段，不得拿来替代 `msgId` 匹配做业务去重。
- 回环识别只用于"这条消息是我发的"，不承担业务去重职责。

## 5. 返回值与失败枚举

业务结果只有两种形态：

- 成功：`{ ok: true, ... }`，可带附加字段。
- 失败：`{ ok: false, reason: <枚举> }`，可带 `detail`（最多 300 字符）。

失败原因枚举固定为四项：

| reason | 含义 |
| --- | --- |
| `hook_not_ready` | 注入口未就绪 |
| `input_not_found` | 输入框/目标会话找不到 |
| `input_busy` | 输入框被占用 |
| `send_unconfirmed` | 已发出但未确认 |

约定：**未接入等于未发送**，只能返回 `hook_not_ready`，不得返回 `send_unconfirmed`。未知错误请抛出，由引擎按异常处理，不进入业务枚举。

## 6. 校验与错误码

- `validateAdapter(adapter)` 返回 `{ ok, missing, invalid }`，不抛错。
- `assertAdapterShape(adapter)` 抛 `Error`，`code = 'adapter_contract_violation'`，`details` 带 `missing`/`invalid`。
- `assertResult(result, method)` 校验返回值形态：非对象或缺布尔 `ok` 抛 `adapter_result_invalid:<method>`；`ok:false` 且 `reason` 不在枚举内抛 `adapter_result_reason_invalid:<method>:<reason>`。
- `fail(reason, detail)` 对非法枚举直接抛 `adapter_failure_reason_invalid:<reason>`。

## 7. 页面重载与水位

页面重载后按 `uid` 持久化 `msgId` 水位，避免把历史会话整体重放进 pending。水位持久化属适配器职责，core 不保存平台消息标识。

## 8. 变更流程

1. 修改 `adapter-contract.js` 并递增 `CONTRACT_VERSION`。
2. 同步本文件与 `desk-v1/test/adapter-contract.test.js`。
3. 通知 platform-hooks 与各适配器维护方，逐平台回归 `popPending`/`sendText` 的失败枚举。
4. 跑 `npm run check:vendor` 与 `npm run test:upstream`。
