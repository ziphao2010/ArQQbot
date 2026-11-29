import { describe, expect, it, vi } from 'vitest'
import { runTick } from '../src/scheduler/scheduler'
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
    sendText: vi.fn(async () => ({ msgId: 'x' })),
    sendImage: vi.fn(async () => ({ msgId: 'y' })),
    sendActive: vi.fn(async () => ({ msgId: 'z' })),
    passiveQuotaLeft: () => 4
  } satisfies Sender
}

const baseConfig = {
  activeDailyLimit: 1,
  activeMonthlyLimit: 4,
  sportEnabled: true,
  sportIntervalMin: 5,
  historyLimit: 40
}

describe('runTick', () => {
  it('预约到点后发送主动消息并清除预约', async () => {
    const store = new CompanionStore(memoryStorage(), { historyLimit: 40 })
    await store.touchSession('u1')
    await store.setSchedule('u1', '2026-11-29 09:00', '早')
    const sender = makeSender()
    const res = await runTick({ store, sender, config: baseConfig, now: new Date('2026-11-29T09:01:00') })
    expect(sender.sendActive).toHaveBeenCalledWith({ openid: 'u1', text: '早' })
    expect(res.activeSent).toBe(1)
    expect(await store.getSchedule('u1')).toBeUndefined()
  })

  it('预约未到点不发送', async () => {
    const store = new CompanionStore(memoryStorage(), { historyLimit: 40 })
    await store.touchSession('u1')
    await store.setSchedule('u1', '2026-11-29 10:00', '早')
    const sender = makeSender()
    await runTick({ store, sender, config: baseConfig, now: new Date('2026-11-29T09:01:00') })
    expect(sender.sendActive).not.toHaveBeenCalled()
  })

  it('主动配额耗尽时预约顺延不发送', async () => {
    const store = new CompanionStore(memoryStorage(), { historyLimit: 40 })
    await store.touchSession('u1')
    await store.setSchedule('u1', '2026-11-29 09:00', '早')
    await store.bumpActiveQuota('u1', new Date('2026-11-29T08:00:00'))
    const sender = makeSender()
    await runTick({ store, sender, config: baseConfig, now: new Date('2026-11-29T09:01:00') })
    expect(sender.sendActive).not.toHaveBeenCalled()
    expect(await store.getSchedule('u1')).toBeDefined()
  })

  it('SPORT 对活跃用户跳过（最后消息 < 90s）', async () => {
    const store = new CompanionStore(memoryStorage(), { historyLimit: 40 })
    await store.touchSession('u1')
    await store.patchState('u1', { lastUserMessageAt: new Date('2026-11-29T09:00:30').getTime() })
    const sender = makeSender()
    const res = await runTick({
      store, sender, config: baseConfig,
      now: new Date('2026-11-29T09:01:00'),
      askSport: vi.fn(async () => '你好')
    })
    expect(res.sportTriggered).toBe(0)
  })

  it('SPORT 间隔到期且用户空闲时触发', async () => {
    const store = new CompanionStore(memoryStorage(), { historyLimit: 40 })
    await store.touchSession('u1')
    await store.patchState('u1', {
      lastUserMessageAt: new Date('2026-11-29T08:00:00').getTime(),
      lastSportCheckAt: 0
    })
    const sender = makeSender()
    const askSport = vi.fn(async () => '*##silent##*')
    const res = await runTick({
      store, sender, config: baseConfig,
      now: new Date('2026-11-29T08:10:00'),
      askSport
    })
    expect(askSport).toHaveBeenCalledTimes(1)
    expect(res.sportTriggered).toBe(1)
    expect(sender.sendActive).not.toHaveBeenCalled()
  })
})
