import { Service, type Context } from 'cordis'
import type { CompanionConfig, CompanionContextService } from '@arqqbot/shared'
import type { Sender } from '@arqqbot/companion'
import {
  CompanionStore,
  createCompanionService,
  createLlmClient,
  type CompanionService as CompanionCore
} from '@arqqbot/companion'

export interface CompanionServiceOptions {
  config: CompanionConfig
  sender: Sender
  log?: (message: string) => void
  now?: () => Date
}

/** bootstrap 与 worker-entry 依赖的最小服务面（含生命周期） */
export interface CompanionServiceLike extends CompanionContextService {
  start(intervalMs?: number): void
  stop(): void
  handleMessage(message: {
    id: string
    scene: string
    userId: string
    content: string
  }): Promise<void>
}

/**
 * Cordis Service 壳：把 @arqqbot/companion 的纯函数核心挂到 ctx.companion，
 * 并负责调度 tick 定时器与生命周期。
 */
export class CompanionService extends Service implements CompanionServiceLike {
  private readonly core: CompanionCore
  private timer?: ReturnType<typeof setInterval>

  constructor(ctx: Context, options: CompanionServiceOptions) {
    super(ctx, 'companion')
    const store = new CompanionStore(ctx.storage, {
      historyLimit: options.config.historyLimit
    })
    const llm = createLlmClient({
      baseUrl: options.config.baseUrl,
      apiKey: options.config.apiKey,
      model: options.config.model
    })
    this.core = createCompanionService({
      config: options.config,
      store,
      sender: options.sender,
      llm,
      onLog: options.log,
      now: options.now
    })
    ctx.effect(() => () => this.stop(), 'companion.timer')
  }

  start(intervalMs = 60_000): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.core.tick().catch(() => undefined)
    }, intervalMs)
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  get config(): CompanionConfig {
    return this.core.config
  }

  applyConfig(next: CompanionConfig): void {
    this.core.applyConfig(next)
  }

  handleMessage(message: Parameters<CompanionCore['handleMessage']>[0]): Promise<void> {
    return this.core.handleMessage(message)
  }

  chat(openid: string, text: string): Promise<void> {
    return this.core.chat(openid, text)
  }

  sendActive(openid: string, text: string): Promise<void> {
    return this.core.sendActive(openid, text)
  }

  get memory(): CompanionCore['memory'] {
    return this.core.memory
  }

  get hooks(): CompanionCore['hooks'] {
    return this.core.hooks
  }

  stats(): ReturnType<CompanionCore['stats']> {
    return this.core.stats()
  }

  tick(): ReturnType<CompanionCore['tick']> {
    return this.core.tick()
  }

  listSessions(): ReturnType<CompanionCore['listSessions']> {
    return this.core.listSessions()
  }

  getSession(openid: string): ReturnType<CompanionCore['getSession']> {
    return this.core.getSession(openid)
  }
}
