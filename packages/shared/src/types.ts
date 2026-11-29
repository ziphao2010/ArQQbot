export type InstanceEnv = 'sandbox' | 'production'

export type QQScene = 'c2c' | 'group' | 'guild' | 'dm'

export type QQIntentName =
  | 'public_messages'
  | 'interaction'
  | 'guilds'
  | 'guild_members'
  | 'guild_messages'
  | 'direct_message'

export type InstanceRuntimeState =
  | 'created'
  | 'starting'
  | 'running'
  | 'stopping'
  | 'stopped'
  | 'error'
  | 'crashed'

export type PluginRuntimeState =
  | 'discovered'
  | 'enabled'
  | 'activating'
  | 'active'
  | 'error'
  | 'disabled'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface InstanceRecord {
  id: string
  name: string
  appId: string
  secretRef: string
  env: InstanceEnv
  intents: QQIntentName[]
  createdAt: string
  updatedAt: string
  companion?: CompanionRecord
}

export interface InstanceSummary {
  id: string
  name: string
  appId: string
  env: InstanceEnv
  intents: QQIntentName[]
  createdAt: string
  updatedAt: string
  state: InstanceRuntimeState
  requiresRestart: boolean
  /** 返回给控制台的配置，apiKey 已掩码 */
  companion?: CompanionRecord
}

export type JsonSchemaType = 'string' | 'number' | 'boolean' | 'object' | 'array'

export interface JsonSchema {
  type: JsonSchemaType
  title?: string
  description?: string
  default?: unknown
  enum?: Array<string | number>
  minimum?: number
  maximum?: number
  format?: 'password' | 'textarea' | 'select'
  secret?: boolean
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
}

export interface PluginManifest {
  id: string
  name: string
  version: string
  displayName: string
  description: string
  schema: JsonSchema
  defaultConfig: Record<string, unknown>
}

export interface PluginRecord {
  id: string
  enabled: boolean
  config: Record<string, unknown>
}

export interface PluginSummary {
  id: string
  displayName: string
  description: string
  version: string
  enabled: boolean
  runtimeState: PluginRuntimeState
  error?: string
  schema: JsonSchema
  config: Record<string, unknown>
  defaultConfig: Record<string, unknown>
}

export interface LogEntry {
  time: string
  level: LogLevel
  message: string
  pluginId?: string
  data?: unknown
}

export interface ErrorInfo {
  code: string
  message: string
  details?: unknown
}

export interface CreateInstanceInput {
  name: string
  appId: string
  appSecret: string
  env: InstanceEnv
  intents?: QQIntentName[]
}

export interface UpdateInstanceInput {
  name?: string
  appId?: string
  appSecret?: string
  env?: InstanceEnv
  intents?: QQIntentName[]
  companion?: Partial<CompanionConfig>
}

export interface InstanceStatus {
  id: string
  state: InstanceRuntimeState
  connected: boolean
  startedAt?: string
  sent: number
  received: number
  lastError?: ErrorInfo
}

export interface PluginCatalogItem {
  manifest: PluginManifest
  entryPath: string
  source: 'builtin' | 'external'
}

export interface PluginMarketEntry {
  id: string
  packageName: string
  displayName: string
  description: string
  version: string
  repo?: string
  commit?: string
  downloadUrl: string
  homepage?: string
  tags?: string[]
  sha256?: string | null
}

export interface PluginMarketSnapshot {
  indexUrl: string
  generatedAt?: string
  plugins: PluginMarketEntry[]
  installedIds: string[]
  error?: string
}

export interface WorkerStartConfig {
  instanceId: string
  appId: string
  appSecret: string
  env: InstanceEnv
  intents?: QQIntentName[]
  dataDir: string
  catalog: PluginCatalogItem[]
  plugins: PluginRecord[]
  companion?: CompanionConfig
}

export type WorkerRequest =
  | { type: 'start'; requestId: string; config: WorkerStartConfig }
  | { type: 'stop'; requestId: string }
  | { type: 'applyPluginConfig'; requestId: string; pluginId: string; config: Record<string, unknown> }
  | { type: 'applyCompanionConfig'; requestId: string; config: CompanionConfig }
  | { type: 'setPluginEnabled'; requestId: string; pluginId: string; enabled: boolean }
  | { type: 'getStatus'; requestId: string }
  | { type: 'getCapabilities'; requestId: string }

export type WorkerEvent =
  | { type: 'ready' }
  | { type: 'status'; status: InstanceStatus }
  | { type: 'log'; entry: LogEntry }
  | { type: 'pluginState'; pluginId: string; state: PluginRuntimeState; error?: string }
  | { type: 'response'; requestId: string; ok: true; result?: unknown }
  | { type: 'response'; requestId: string; ok: false; error: ErrorInfo }

export interface QQMessage {
  id: string
  scene: QQScene
  userId: string
  groupId?: string
  guildId?: string
  channelId?: string
  content: string
  mentions: string[]
  attachments: Array<{ contentType: string; url: string; filename?: string; size?: number }>
  timestamp: string
  author?: { id: string; name?: string; bot?: boolean }
  raw: unknown
}

export interface QQSendInput {
  scene: 'c2c' | 'group'
  targetId: string
  content: string
  msgId?: string
}

export interface QQSendResult {
  messageId?: string
}

export interface QQStats {
  connected: boolean
  received: number
  sent: number
}

/** 实例级 AI 聊天核心配置（运行态：apiKey 为明文） */
export interface CompanionConfig {
  enabled: boolean
  baseUrl: string
  apiKey: string
  model: string
  personaName: string
  systemPrompt: string
  replyDelayMs: number
  maxBubbles: number
  sportEnabled: boolean
  sportIntervalMin: number
  activeDailyLimit: number
  activeMonthlyLimit: number
  historyLimit: number
  visionEnabled: boolean
}

/** 持久化态：apiKey 可能是 secrets codec 的密文对象 */
export interface CompanionRecord extends Omit<CompanionConfig, 'apiKey'> {
  apiKey: string | { $secret: string }
}

export const DEFAULT_COMPANION: CompanionConfig = {
  enabled: true,
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  personaName: '大肥鱼',
  systemPrompt: '', // 真实默认值由 @arqqbot/companion 的 DEFAULT_SYSTEM_PROMPT 在启动时补全
  replyDelayMs: 1000,
  maxBubbles: 4,
  sportEnabled: true,
  sportIntervalMin: 5,
  activeDailyLimit: 1,
  activeMonthlyLimit: 4,
  historyLimit: 40,
  visionEnabled: false
}
