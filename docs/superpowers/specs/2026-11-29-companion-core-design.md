# Companion Core 设计：大肥鱼 Chat 能力内置到 ArQQbot

- 日期：2026-11-29
- 状态：待审阅
- 来源客户端：`D:/Inspiration/DS-CHAT/dafeiyu-chat/`（APK 内明文前端，作者 ParkerStudio）
- 相关代码：`packages/companion`（新建）、`packages/runtime`、`packages/shared`、`packages/control`、`apps/desktop`、`apps/server`

## 1. 背景与目标

ArQQbot 是 QQ 官方机器人 API v2 的多实例运行时。本设计把「大肥鱼 Chat」单页客户端积累的对话体验——人格 system prompt、控制符协议、AI 自管记忆、主动智能——移植为 ArQQbot 的**核心内置能力**：

- 每个实例启动即具备完整聊天能力，不依赖任何插件挂载。
- 实例之间天然隔离：各自的人格、模型、API Key、记忆与配额互不影响。
- 多实例 = 多个不同人格的 QQ 机器人。
- 插件系统保留：核心以 `ctx.companion` 服务暴露，并提供钩子供插件扩展。

**v1 范围：仅 C2C 单聊。** 群聊/频道后续迭代。

## 2. 非目标（v1 明确不做）

- 群聊、群 @、频道消息。
- `improveheadportrait` / `headportraitreturn` 换头像控制符（QQ 官方 API 无修改机器人头像的端点）。移植 prompt 时删除对应章节。
- 微信聊天记录导入（`CHATLOG_IMPORT`）。替代路径：直接编辑人格 prompt。
- 流式回复（QQ 消息不可编辑）。
- Web 聊天前端（dafeiyu-chat 不接入）。
- 人格模板市场 / 角色卡导入。

## 3. 架构

### 3.1 新核心包 `packages/companion`

不依赖 `adapter-qq`：通过 `Sender` 接口与 QQ 解耦，`runtime` 负责接线。

```ts
// 由 runtime 用 adapter-qq 的实现注入
interface Sender {
  sendText(openid: string, text: string): Promise<{ msgId: string }>
  replyText(openid: string, text: string, msgId: string): Promise<{ msgId: string }>
  sendImage(openid: string, url: string): Promise<{ msgId: string }>
  sendActive(openid: string, text: string): Promise<{ msgId: string }>  // 主动消息
  passiveQuotaLeft(openid: string): number                            // 剩余被动回复额度
}
```

```
packages/companion/src/
├── index.ts                导出 createCompanion / 类型
├── service.ts              Cordis Service（name: 'companion'），装配各模块
├── types.ts                CompanionConfig / BubblePlan / SessionState 等
├── protocol/
│   ├── tokenize.ts         控制符词法（从 dafeiyu app.js tokenizeReply 移植）
│   ├── parse.ts            parseReply → BubblePlan[]（纯函数，零 IO）
│   └── defaults.ts         内置人格 prompt（从 app.js:154-305 移植，删除换头像章节）
├── conversation/
│   ├── context.ts          组装 LLM 上下文（prompt + memory + history + 时间戳）
│   ├── store.ts            按 openid 隔离的持久化（基于 ctx.storage）
│   └── memory.ts           memory 追加 / frmemory 读取 / 长度上限
├── llm/client.ts           OpenAI 兼容客户端（非流式，超时 120s）
├── outbox/queue.ts         节奏发送队列：nextcard 间隔 + 被动配额闸门 + 图片上传
└── scheduler/scheduler.ts  预约投递 + SPORT 保活 + 配额翻篇
```

### 3.2 runtime 接线

- `bootstrap.ts`：实例启动时创建 `CompanionService` 注入 `ctx.companion`；订阅 `qq/message` 进入聊天循环；启动调度器。
- `shared`：`InstanceRecord` 增加 `companion` 配置段；`declare module 'cordis'` 暴露 `ctx.companion` 类型。
- `control`：companion 配置的读写与 `apiKey` 加密（沿用 secrets codec，掩码 `******`）。
- `desktop` / `server` / `cli`：实例详情新增「聊天」配置入口。

### 3.3 插件接口（`ctx.companion`）

```ts
interface CompanionService {
  config: CompanionConfig
  getSession(openid: string): SessionView
  listSessions(): SessionSummary[]
  chat(openid: string, text: string): Promise<void>       // 程序化触发一轮对话
  sendActive(openid: string, text: string): Promise<void> // 主动消息（走配额）
  memory: {
    read(openid: string): Promise<string>
    append(openid: string, entry: string): Promise<void>
    clear(openid: string): Promise<void>
  }
  hooks: {
    on(event: 'beforeReply' | 'afterReply' | 'onBubble', fn: CompanionHook): () => void
  }
  stats(): CompanionStats   // 消息量 / 配额用量 / 错误计数
}
```

插件可拦截改写回复（`beforeReply`）、旁听气泡（`onBubble`）、程序化互动（`chat`）、读写记忆。

## 4. 控制符 → QQ 协议映射

| 控制符 | 处置 | 实现 |
|---|---|---|
| `nextcard(秒)` | 改造 | 发送队列按间隔投递；气泡数受被动回复配额约束 |
| `img(直链)` | 保留 | 下载（≤20MB，仅 http/https，禁内网地址防 SSRF）→ `media.upload` → 富媒体发送；失败降级文字 |
| `timemessage(时间)(内容)` | 保留 | 每用户仅存最新预约；调度器 tick 到点走主动消息 |
| `quote(时间)` | 改造 | 按时间查历史消息 msgId → `reply` 引用；找不到降级普通发送 |
| `yinyong(内容)` | 条件 | 依赖 adapter 解析 C2C 引用字段；拿不到则 v1 不做 |
| `memory` / `frmemory` | 保留 | 按 openid 存储；frmemory 带记忆重生成一次（最多 1 次防循环） |
| `SPORT` / `silent` | 保留 | 调度器周期触发；活跃判定：最后一条用户消息 < 90s 跳过 |
| `improveheadportrait` / `headportraitreturn` | 删除 | QQ 无头像 API；prompt 同步删除 |
| `CHATLOG_IMPORT` | 删除 | 替代：编辑人格 prompt |
| `OK` | 保留 | 无可见输出的确认 |
| 时间戳前缀 `*##YYYY-MM-DD HH:mm##*` | 保留 | context 组装时给用户消息加真实时间 |
| 开发者视图 | 删除 | 由实例日志替代 |

量化改动：

- `MAX_BUBBLES_PER_REPLY = 12` → 动态 `min(config.maxBubbles, 剩余被动配额)`，默认上限 4。
- 流式 → 非流式：整段生成后交发送队列节奏化投递。
- 可见文字上限沿用 800 字/轮。

## 5. 数据模型

### 5.1 实例配置 `InstanceRecord.companion`

```ts
interface CompanionConfig {
  enabled: boolean
  baseUrl: string           // 默认 https://api.deepseek.com/v1
  apiKey: string            // 加密存储，UI 掩码
  model: string             // 默认 deepseek-chat
  personaName: string       // 默认「大肥鱼」
  systemPrompt: string      // 默认内置人设（删除换头像章节）
  replyDelayMs: number      // 默认 1000
  maxBubbles: number        // 默认 4
  sportEnabled: boolean     // 默认 true
  sportIntervalMin: number  // 默认 5
  activeDailyLimit: number  // 主动消息日配额（默认保守值，待实测校准）
  activeMonthlyLimit: number
  historyLimit: number      // 默认 40
  visionEnabled: boolean    // 默认 true
}
```

### 5.2 每用户存储（`ctx.storage`，实例级隔离）

```
companion:sessions               会话索引（openid 列表）
companion:<openid>:history       最近消息环形缓冲 [{id, role, text, ts, msgId?}]
companion:<openid>:memory        AI 记忆文本（单条 ≤1200 字，总量 ≤60K）
companion:<openid>:schedule      预约 {at, content}（仅保留最新一条）
companion:<openid>:quota         主动消息用量 {daily:{date,count}, monthly:{month,count}}
companion:<openid>:state         {lastUserMessageAt, lastBubbleAt, turnCount}
```

### 5.3 配额策略

- 被动配额以 adapter 的 `PassiveReplyQuota` 为准；outbox 发送前查询剩余额度，不足则合并/截断气泡，不硬撞 API 报错。
- 主动配额在 `quota` 记录记账，发送前检查；耗尽时预约顺延、SPORT 跳过。

### 5.4 控制台 / API / CLI

- 桌面端实例详情新增「聊天」页签：API 地址/Key/模型（含测试连接）、人格 prompt 编辑（字数 + 恢复默认）、节奏滑杆、气泡上限、主动消息开关/间隔/配额、vision 开关。
- server API：`PATCH /api/instances/:id` 支持 `companion` 字段；配置热更新，不需重启。
- CLI：`arqqbot instance update <id>` 增加常用聊天参数（`--chat-model`、`--chat-prompt-file` 等）。

### 5.5 上下文组装

```
system  = 人格 prompt + 记忆文本（非空时换行拼接）
messages = 最近 historyLimit 条历史（user 消息带时间前缀）+ 本轮用户消息
图片：visionEnabled 时 ≤4 张、压至 1024 边、下载转 base64 走多模态
```

## 6. 消息生命周期与调度器

```
qq/message（C2C）
  → 过滤：仅单聊、非自身、msgId 去重（FIFO 1000）
  → 每 openid 串行队列（全局 LLM 并发上限 3）
  → 记录用户消息（时间前缀 + msgId）+ state.lastUserMessageAt
  → 组装上下文 → LLM（超时 120s）
  → 控制符解析 → BubblePlan[]
  → 副作用：memory 写入 / frmemory 重生成 / timemessage 落预约 / silent 终止
  → outbox 逐气泡投递（nextcard 间隔 + 被动配额闸门；quote 命中则 reply）
  → 每个气泡落 history（assistant + msgId）
```

调度器（每分钟 tick）：

- 预约：`schedule.at <= now` → 查主动配额 → 发送 → 清除预约。
- SPORT：开关开启且间隔到期、用户 12h 内有对话、最后用户消息 > 90s → 问 LLM → `silent` 跳过，否则按主动消息配额发送。
- 配额翻篇：日/月切换重置。
- 会话遍历：超过 N 天不活跃的会话不再参与 tick。

生命周期：实例 start → init（读配置/索引、订阅事件、启动 tick）；配置热更新即时生效；stop → 停 tick、清队列（超时 10s）、flush；崩溃重启后预约/配额/历史继续有效。

## 7. 错误处理

| 场景 | 处理 |
|---|---|
| LLM 超时 / 5xx | 重试 1 次（退避 2s）；仍失败 → 用户侧一句人格式文案（可配置），日志记录 |
| 401 / 403 | 控制台标记 `companionError`；用户侧一句固定文案 |
| 图片下载/上传失败 | 跳过该气泡，日志 warning |
| 被动配额耗尽 | 合并剩余气泡（截断至 800 字），日志 warning |
| 主动配额耗尽 | 预约顺延，SPORT 跳过 |
| frmemory 循环 | 最多重试 1 次 |
| 存储写失败 | 日志 error，内存态继续，不阻断聊天 |
| 消息重复 | msgId FIFO 去重 |

原则：技术细节只进日志；用户可见内容始终符合人格口吻。

## 8. 测试策略

| 模块 | 方式 |
|---|---|
| protocol | 纯函数单测：全部控制符、嵌套括号、非法输入、长度截断 |
| conversation | 上下文组装：记忆拼接、历史截断、时间前缀 |
| store | openid 隔离、配额记账、索引维护 |
| outbox | fake timers：间隔、配额闸门、气泡合并 |
| scheduler | fake timers：预约到点、SPORT 判定、配额翻篇 |
| llm | stub fetch（参照现有测试风格） |
| runtime 集成 | bootstrap 装配 + 事件进入的端到端（fake sender） |

## 9. 风险与待验证

1. **QQ 主动消息真实额度**（单聊/月）：官方口径与实测可能有差异，先做可配置配额器，默认保守值。
2. **adapter 主动消息端点**：需确认 `POST /v2/users/{openid}/messages` 已在 endpoint-catalog 中；没有则补齐（47 → 48）。
3. **C2C 事件引用字段**：确认 adapter 是否解析用户引用机器人的内容；否则 `yinyong` 置为不做。
4. **单条消息长度限制**：确认 QQ 文本上限（按 2000 字保守），可见文字 800 字约束不变。
5. **图片直链可达性**：AI 生成的图片链接可能失效，失败降级已覆盖，但体验会打折。
6. **`PassiveReplyQuota` 剩余额度接口**：现有 `quota.ts` 可能未暴露"剩余额度查询"，实现时确认；若无则补 `remaining(target)` 方法（不改变限流语义）。

## 10. 实施顺序概览

1. `shared`：`CompanionConfig` 类型 + 内置人格 prompt（移植并裁剪）
2. `packages/companion` 骨架 + protocol（纯函数 + 单测）
3. store + conversation + memory
4. llm client
5. outbox（含 adapter 被动配额对接）
6. scheduler
7. runtime 装配 + `ctx.companion` + hooks
8. `control` 实例配置读写 + 加密
9. desktop「聊天」页签
10. server API + CLI
11. 文档、集成测试、端到端验证

（详细任务拆分见后续 implementation plan。）
