import type { CompanionConfig } from '@arqqbot/shared'
import type {
  CompanionHook,
  CompanionHookName,
  CompanionStats,
  ReplyStep,
  Sender
} from './types'
import { CompanionStore } from './conversation/store'
import { buildMessages } from './conversation/context'
import { parseReply } from './protocol/parse'
import { deliverSteps } from './outbox/queue'
import { runTick } from './scheduler/scheduler'
import type { TickResult } from './scheduler/scheduler'

export interface CompanionMessageLike {
  id: string
  scene: string
  userId: string
  content: string
  timestamp?: string
}

export interface CompanionLlm {
  complete(messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>): Promise<string>
}

export interface CompanionServiceDeps {
  config: CompanionConfig
  store: CompanionStore
  sender: Sender
  llm: CompanionLlm
  sleep?: (ms: number) => Promise<void>
  now?: () => Date
  onLog?: (message: string) => void
}

const ERROR_REPLY = '嗯……刚刚走神了，你再说一遍？'
const SPORT_MESSAGE = '*##SPORT##*'
const SEEN_LIMIT = 1000

const defaultSleep = (ms: number): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function createCompanionService(deps: CompanionServiceDeps) {
  let config = deps.config
  const stats: CompanionStats = { messagesHandled: 0, bubblesSent: 0, activeSent: 0, llmErrors: 0 }
  const hooks = new Map<CompanionHookName, Set<CompanionHook>>()
  const seen = new Set<string>()
  const seenOrder: string[] = []
  const queues = new Map<string, Promise<void>>()

  const now = (): Date => (deps.now ? deps.now() : new Date())
  const log = (message: string): void => deps.onLog?.(message)

  function rememberId(id: string): boolean {
    if (seen.has(id)) return false
    seen.add(id)
    seenOrder.push(id)
    if (seenOrder.length > SEEN_LIMIT) {
      const old = seenOrder.shift()
      if (old) seen.delete(old)
    }
    return true
  }

  /** 依次调用 hook，返回（可能被改写的）文本；后注册的 hook 可继续覆盖 */
  async function fireHooks(
    name: CompanionHookName,
    payload: { openid: string; text?: string }
  ): Promise<string | undefined> {
    let text = payload.text
    for (const hook of hooks.get(name) ?? []) {
      const out = await hook({ ...payload, text })
      if (typeof out === 'string') text = out
    }
    return text
  }

  function joinText(steps: ReplyStep[]): string {
    return steps
      .filter((s) => s.kind === 'bubble' && s.segType === 'text')
      .map((s) => s.content)
      .join('\n')
  }

  async function replyOnce(openid: string, userText: string, replyTo?: string): Promise<void> {
    await deps.store.touchSession(openid)
    const ts = now().getTime()
    await deps.store.appendMessage(openid, {
      id: `u-${ts}-${Math.random().toString(36).slice(2, 8)}`,
      role: 'user',
      text: userText,
      ts,
      msgId: replyTo
    })
    await deps.store.patchState(openid, {
      lastUserMessageAt: ts,
      turnCount: (await deps.store.getState(openid)).turnCount + 1
    })

    const memory = await deps.store.readMemory(openid)
    const history = await deps.store.getHistory(openid)
    const messages = buildMessages(history, {
      systemPrompt: config.systemPrompt,
      memory: memory || undefined
    })

    let raw: string
    try {
      raw = await deps.llm.complete(messages)
    } catch (error) {
      stats.llmErrors += 1
      stats.lastError = (error as Error).message
      log(`LLM 失败 ${openid}: ${(error as Error).message}`)
      await deps.store.appendMessage(openid, {
        id: `a-${ts}`,
        role: 'assistant',
        text: ERROR_REPLY,
        ts: ts + 1
      })
      if (replyTo) {
        await deps.sender.sendText({ openid, text: ERROR_REPLY, replyTo })
        stats.bubblesSent += 1
      }
      return
    }

    let parsed = parseReply(raw, { maxBubbles: config.maxBubbles })

    // frmemory：带记忆重新生成一次（最多 1 次）
    if (parsed.readMemory && memory) {
      const withMemory = buildMessages(history, {
        systemPrompt: config.systemPrompt,
        memory: `${memory}\n\n（用户刚要求你回忆记忆文件，上一条回复只输出了 frmemory 标记，请自然回应。）`
      })
      try {
        raw = await deps.llm.complete(withMemory)
        parsed = parseReply(raw, { maxBubbles: config.maxBubbles })
      } catch (error) {
        stats.llmErrors += 1
        log(`frmemory 重生成失败 ${openid}: ${(error as Error).message}`)
      }
    }

    for (const req of parsed.memoryReqs) {
      await deps.store.appendMemory(openid, `${req.date} ${req.content}`)
    }
    for (const req of parsed.scheduleReqs) {
      const at = new Date(`${req.time.replace(' ', 'T')}:00`)
      const ahead = at.getTime() - now().getTime()
      if (Number.isFinite(ahead) && ahead > 0 && ahead <= 12 * 3600_000) {
        await deps.store.setSchedule(openid, req.time, req.content.slice(0, 300))
      }
    }

    if (!parsed.hasBubble) return

    let textBefore = joinText(parsed.steps)
    if (textBefore) {
      const rewritten = await fireHooks('beforeReply', { openid, text: textBefore })
      if (typeof rewritten === 'string' && rewritten !== textBefore) {
        let replaced = false
        for (const step of parsed.steps) {
          if (step.kind === 'bubble' && step.segType === 'text' && !replaced) {
            step.content = rewritten
            replaced = true
          }
        }
        textBefore = rewritten
      }
    }

    const delivered = replyTo
      ? await deliverSteps({ sender: deps.sender, openid, replyTo }, parsed.steps, { sleep: deps.sleep })
      : await deliverActive(openid, parsed.steps)

    stats.bubblesSent += delivered.length
    await deps.store.patchState(openid, { lastBubbleAt: now().getTime() })
    const assistantText = joinText(parsed.steps)
    if (assistantText) {
      await deps.store.appendMessage(openid, {
        id: `a-${now().getTime()}`,
        role: 'assistant',
        text: assistantText,
        ts: now().getTime(),
        msgId: delivered[0]?.msgId
      })
    }
    await fireHooks('afterReply', { openid, text: assistantText })
  }

  /** 无被动窗口时（chat()/SPORT）走主动消息逐条发送 */
  async function deliverActive(openid: string, steps: ReplyStep[]) {
    const sleep = deps.sleep ?? defaultSleep
    const out: Array<{ msgId: string; segType: 'text' | 'image' }> = []
    for (const step of steps) {
      if (step.kind !== 'bubble') continue
      if (step.segType === 'image') {
        try {
          const sent = await deps.sender.sendImage({ openid, url: step.content })
          out.push({ msgId: sent.msgId, segType: 'image' })
        } catch (error) {
          log(`图片发送失败 ${openid}: ${(error as Error).message}`)
        }
      } else {
        const text = await fireHooks('onBubble', { openid, text: step.content })
        const sent = await deps.sender.sendActive({ openid, text: text ?? step.content })
        out.push({ msgId: sent.msgId, segType: 'text' })
        if (step.delay > 0) await sleep(step.delay * 1000)
      }
    }
    return out
  }

  async function handleMessage(message: CompanionMessageLike): Promise<void> {
    if (!config.enabled) return
    if (message.scene !== 'c2c') return
    if (!rememberId(message.id)) return
    stats.messagesHandled += 1
    const previous = queues.get(message.userId) ?? Promise.resolve()
    const task = previous
      .then(() => replyOnce(message.userId, message.content, message.id))
      .catch((error) => {
        log(`处理消息失败 ${message.userId}: ${(error as Error).message}`)
      })
    queues.set(message.userId, task)
    await task
  }

  return {
    get config() {
      return config
    },
    applyConfig(next: CompanionConfig): void {
      config = next
    },
    handleMessage,
    listSessions: () => deps.store.listSessions(),
    getSession: (openid: string) => deps.store.getState(openid),
    async chat(openid: string, text: string): Promise<void> {
      if (!config.enabled) return
      await replyOnce(openid, text)
    },
    async sendActive(openid: string, text: string): Promise<void> {
      const quota = await deps.store.getQuota(openid, now())
      if (
        quota.dailyCount >= config.activeDailyLimit ||
        quota.monthlyCount >= config.activeMonthlyLimit
      ) {
        throw new Error('主动消息配额已用尽')
      }
      await deps.sender.sendActive({ openid, text })
      await deps.store.bumpActiveQuota(openid, now())
      stats.activeSent += 1
    },
    memory: {
      read: (openid: string) => deps.store.readMemory(openid),
      append: (openid: string, entry: string) => deps.store.appendMemory(openid, entry),
      clear: (openid: string) => deps.store.clearMemory(openid)
    },
    hooks: {
      on(name: CompanionHookName, fn: CompanionHook): () => void {
        const set = hooks.get(name) ?? new Set<CompanionHook>()
        set.add(fn)
        hooks.set(name, set)
        return () => {
          set.delete(fn)
        }
      }
    },
    stats(): CompanionStats {
      return { ...stats }
    },
    async tick(): Promise<TickResult> {
      return runTick({
        store: deps.store,
        sender: deps.sender,
        config: {
          activeDailyLimit: config.activeDailyLimit,
          activeMonthlyLimit: config.activeMonthlyLimit,
          sportEnabled: config.sportEnabled,
          sportIntervalMin: config.sportIntervalMin,
          historyLimit: config.historyLimit
        },
        now: now(),
        onLog: log,
        askSport: async (openid: string) => {
          const memory = await deps.store.readMemory(openid)
          const history = await deps.store.getHistory(openid)
          const messages = buildMessages(
            [...history, { id: 'sport', role: 'user', text: SPORT_MESSAGE, ts: now().getTime() }],
            { systemPrompt: config.systemPrompt, memory: memory || undefined }
          )
          return deps.llm.complete(messages)
        }
      })
    }
  }
}

export type CompanionService = ReturnType<typeof createCompanionService>
