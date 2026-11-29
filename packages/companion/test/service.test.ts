import { describe, expect, it, vi } from 'vitest'
import { createCompanionService } from '../src/service'
import { CompanionStore } from '../src/conversation/store'
import type { Sender } from '../src/types'

function memoryStorage() {
  const map = new Map<string, unknown>()
  return {
    get: async <T>(key: string) => map.get(key) as T | undefined,
    set: async (key: string, value: unknown) => { map.set(key, value) },
    delete: async (key: string) => { map.delete(key) }
  }
}

function makeSender() {
  return {
    sendText: vi.fn(async () => ({ msgId: 'out1' })),
    sendImage: vi.fn(async () => ({ msgId: 'img1' })),
    sendActive: vi.fn(async () => ({ msgId: 'act1' })),
    passiveQuotaLeft: () => 4
  } satisfies Sender
}

function makeService(responses: string[]) {
  const storage = memoryStorage()
  const store = new CompanionStore(storage, { historyLimit: 40 })
  const sender = makeSender()
  const llmCalls: unknown[] = []
  let i = 0
  const service = createCompanionService({
    config: {
      enabled: true,
      baseUrl: 'https://x/v1',
      apiKey: 'k',
      model: 'm',
      personaName: '大肥鱼',
      systemPrompt: '你是大肥鱼',
      replyDelayMs: 0,
      maxBubbles: 4,
      sportEnabled: false,
      sportIntervalMin: 5,
      activeDailyLimit: 1,
      activeMonthlyLimit: 4,
      historyLimit: 40,
      visionEnabled: false
    },
    store,
    sender,
    llm: {
      complete: vi.fn(async (messages: unknown) => {
        llmCalls.push(messages)
        return responses[Math.min(i++, responses.length - 1)]!
      })
    },
    sleep: async () => {},
    now: () => new Date('2026-11-29T09:00:00')
  })
  return { service, store, sender, llmCalls }
}

const userMessage = (text: string) => ({
  id: 'msg-1', scene: 'c2c' as const, userId: 'u1', content: text,
  mentions: [], attachments: [], timestamp: '2026-11-29T09:00:00Z', raw: {}
})

describe('CompanionService', () => {
  it('处理一条用户消息：调 LLM、发气泡、写历史', async () => {
    const { service, store, sender } = makeService(['好的'])
    await service.handleMessage(userMessage('在吗'))
    expect(sender.sendText).toHaveBeenCalled()
    const history = await store.getHistory('u1')
    expect(history.map((m) => m.role)).toEqual(['user', 'assistant'])
  })

  it('忽略非 c2c 场景', async () => {
    const { service, sender } = makeService(['x'])
    await service.handleMessage({ ...userMessage('hi'), scene: 'group' as never, groupId: 'g1' })
    expect(sender.sendText).not.toHaveBeenCalled()
  })

  it('msgId 去重', async () => {
    const { service, sender } = makeService(['a', 'b'])
    await service.handleMessage(userMessage('1'))
    await service.handleMessage(userMessage('1'))
    expect(sender.sendText).toHaveBeenCalledTimes(1)
  })

  it('silent 不发送但写助手历史为空', async () => {
    const { service, sender, store } = makeService(['*##silent##*'])
    await service.handleMessage(userMessage('在吗'))
    expect(sender.sendText).not.toHaveBeenCalled()
    const history = await store.getHistory('u1')
    expect(history.filter((m) => m.role === 'assistant')).toHaveLength(0)
  })

  it('memory 控制符写入记忆', async () => {
    const { service, store } = makeService(['好*##memory(2026-11-29+她爱吃火锅)##*'])
    await service.handleMessage(userMessage('记一下'))
    expect(await store.readMemory('u1')).toContain('她爱吃火锅')
  })

  it('frmemory 触发第二次 LLM 调用且带上记忆', async () => {
    const { service, store, llmCalls } = makeService(['*##frmemory##*', '想起来了'])
    await store.appendMemory('u1', '2026-11-25 她爱吃火锅')
    await service.handleMessage(userMessage('记得我爱吃啥吗'))
    expect(llmCalls).toHaveLength(2)
    const second = llmCalls[1] as Array<{ role: string; content: string }>
    expect(second[0]!.content).toContain('她爱吃火锅')
  })

  it('LLM 错误时发送人格式文案并计数', async () => {
    const storage = memoryStorage()
    const store = new CompanionStore(storage, { historyLimit: 40 })
    const sender = makeSender()
    const service = createCompanionService({
      config: { enabled: true, baseUrl: 'x', apiKey: 'k', model: 'm', personaName: '大肥鱼', systemPrompt: 'p', replyDelayMs: 0, maxBubbles: 4, sportEnabled: false, sportIntervalMin: 5, activeDailyLimit: 1, activeMonthlyLimit: 4, historyLimit: 40, visionEnabled: false },
      store, sender,
      llm: { complete: vi.fn(async () => { throw new Error('boom') }) },
      sleep: async () => {},
      now: () => new Date('2026-11-29T09:00:00')
    })
    await service.handleMessage(userMessage('在吗'))
    expect(sender.sendText).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('走神') }))
    expect(service.stats().llmErrors).toBe(1)
  })

  it('beforeReply hook 可改写输出', async () => {
    const { service, sender } = makeService(['原文'])
    service.hooks.on('beforeReply', () => '改写后')
    await service.handleMessage(userMessage('在吗'))
    expect(sender.sendText).toHaveBeenCalledWith(expect.objectContaining({ text: '改写后' }))
  })
})
