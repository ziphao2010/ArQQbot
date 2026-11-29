import { Context } from 'cordis'
import path from 'node:path'
import type {
  CompanionConfig,
  InstanceStatus,
  PluginRuntimeState,
  QQIntentName,
  WorkerStartConfig
} from '@arqqbot/shared'
import { DEFAULT_SYSTEM_PROMPT, type Sender } from '@arqqbot/companion'
import { createAdapter, type AdapterHandle } from '@arqqbot/adapter-qq'
import { StorageService } from './services/storage'
import { PluginHost, type ModuleLoader } from './plugin-host'
import { createSender } from './companion-bridge'
import { CompanionService, type CompanionServiceLike } from './companion-service'

export interface BootstrapBridge {
  post(event: unknown): void
}

export interface BootstrapDeps {
  createAdapter?: (ctx: Context, config: {
    appId: string
    appSecret: string
    env: WorkerStartConfig['env']
    intents?: QQIntentName[]
  }) => Promise<AdapterHandle>
  /**
   * 注入 companion 服务工厂（测试/定制用）。工厂需自行把实例注册到 ctx（例如 new CompanionService(ctx, options)），
   * 否则插件侧拿不到 ctx.companion。
   */
  createCompanion?: (ctx: Context, options: { config: CompanionConfig; sender: Sender }) => CompanionServiceLike
  loadModule?: ModuleLoader
}

export interface BootstrapResult {
  ctx: Context
  host: PluginHost
  adapter: AdapterHandle
  companion?: CompanionServiceLike
  getStatus(): InstanceStatus
  stop(): Promise<void>
}

export async function bootstrapInstance(
  config: WorkerStartConfig,
  bridge: BootstrapBridge,
  deps: BootstrapDeps = {}
): Promise<BootstrapResult> {
  const ctx = new Context()
  const forks: Array<{ dispose(): void }> = []
  const startedAt = new Date().toISOString()

  interface LoggerExporter {
    export(message: {
      ts: number
      type: 'error' | 'info' | 'warn' | 'debug'
      name?: string
      args: unknown[]
    }): void
  }

  const loggerService = ctx.logger as unknown as {
    exporter(exporter: LoggerExporter): () => void
  }
  const stopLogger = loggerService.exporter({
    export(message) {
      bridge.post({
        type: 'log',
        entry: {
          time: new Date(message.ts).toISOString(),
          level: message.type,
          message: message.args.map((arg) => String(arg)).join(' '),
          ...(message.name ? { pluginId: message.name } : {})
        }
      })
    }
  })
  ctx.logger.info('实例开始启动')

  forks.push(await ctx.plugin(StorageService, {
    dir: path.join(config.dataDir, 'storage')
  }))

  const adapterConfig = {
    appId: config.appId,
    appSecret: config.appSecret,
    env: config.env,
    intents: config.intents
  }

  const adapter = deps.createAdapter
    ? await deps.createAdapter(ctx, adapterConfig)
    : await createAdapter(ctx, adapterConfig)

  await adapter.connect()

  const companionConfig = config.companion
  let companion: CompanionServiceLike | undefined
  if (companionConfig?.enabled && adapter.service) {
    const options = {
      config: {
        ...companionConfig,
        systemPrompt: companionConfig.systemPrompt || DEFAULT_SYSTEM_PROMPT
      },
      sender: createSender(adapter.service)
    }
    companion = deps.createCompanion
      ? deps.createCompanion(ctx, options)
      : new CompanionService(ctx, {
          ...options,
          log: (message: string) => {
            bridge.post({
              type: 'log',
              entry: { time: new Date().toISOString(), level: 'info', message }
            })
          }
        })
    ctx.on('qq/message', (message) => {
      void companion?.handleMessage(message)
    })
    companion.start()
  }

  const catalog = new Map(config.catalog.map((item) => [item.manifest.id, item]))
  const records = config.catalog.map((item) => {
    const existing = config.plugins.find((record) => record.id === item.manifest.id)
    return existing ?? { id: item.manifest.id, enabled: false, config: item.manifest.defaultConfig }
  })
  for (const record of config.plugins) {
    if (!catalog.has(record.id)) records.push(record)
  }

  const host = new PluginHost({
    ctx,
    catalog,
    records,
    loadModule: deps.loadModule,
    onState: (pluginId: string, state: PluginRuntimeState, error?: string) => {
      bridge.post({ type: 'pluginState', pluginId, state, error })
    }
  })
  await host.mountAll()

  let state: InstanceStatus['state'] = 'running'
  let lastError: InstanceStatus['lastError']

  const getStatus = (): InstanceStatus => {
    const stats = adapter.service?.getStats() ?? {
      connected: false,
      received: 0,
      sent: 0
    }
    return {
      id: config.instanceId,
      state,
      connected: stats.connected,
      startedAt,
      sent: stats.sent,
      received: stats.received,
      ...(lastError ? { lastError } : {})
    }
  }

  const statusTimer = setInterval(() => {
    bridge.post({ type: 'status', status: getStatus() })
  }, 5000)

  return {
    ctx,
    host,
    adapter,
    ...(companion ? { companion } : {}),
    getStatus,
    async stop() {
      state = 'stopping'
      clearInterval(statusTimer)
      companion?.stop()
      await host.disposeAll()
      await adapter.disconnect()
      stopLogger()
      for (const fork of forks) await fork.dispose()
      state = 'stopped'
    }
  }
}
