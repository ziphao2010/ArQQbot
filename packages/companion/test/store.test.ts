import { beforeEach, describe, expect, it } from 'vitest'
import { CompanionStore } from '../src/conversation/store'

function memoryStorage() {
  const map = new Map<string, unknown>()
  return {
    get: async <T>(key: string) => map.get(key) as T | undefined,
    set: async (key: string, value: unknown) => { map.set(key, value) },
    delete: async (key: string) => { map.delete(key) },
    dump: map
  }
}

describe('CompanionStore', () => {
  let storage: ReturnType<typeof memoryStorage>
  let store: CompanionStore

  beforeEach(() => {
    storage = memoryStorage()
    store = new CompanionStore(storage, { historyLimit: 3 })
  })

  it('history 环形缓冲保留最近 N 条', async () => {
    for (let i = 0; i < 5; i++) {
      await store.appendMessage('u1', { id: `m${i}`, role: 'user', text: `t${i}`, ts: i })
    }
    const list = await store.getHistory('u1')
    expect(list.map((m) => m.text)).toEqual(['t2', 't3', 't4'])
  })

  it('会话索引去重累积', async () => {
    await store.touchSession('u1')
    await store.touchSession('u2')
    await store.touchSession('u1')
    expect((await store.listSessions()).sort()).toEqual(['u1', 'u2'])
  })

  it('memory 追加并限制单条与总量', async () => {
    await store.appendMemory('u1', 'a'.repeat(1300))
    const text = await store.readMemory('u1')
    expect(text.length).toBe(1200)
  })

  it('schedule 覆盖保留最新一条', async () => {
    await store.setSchedule('u1', '2026-11-30 08:00', '早')
    await store.setSchedule('u1', '2026-11-30 09:00', '早2')
    expect(await store.getSchedule('u1')).toEqual({ at: '2026-11-30 09:00', content: '早2' })
  })

  it('quota 按日/月翻篇', async () => {
    await store.bumpActiveQuota('u1', new Date('2026-11-29T10:00:00'))
    await store.bumpActiveQuota('u1', new Date('2026-11-29T11:00:00'))
    let q = await store.getQuota('u1', new Date('2026-11-29T12:00:00'))
    expect(q.dailyCount).toBe(2)
    q = await store.getQuota('u1', new Date('2026-11-30T00:10:00'))
    expect(q.dailyCount).toBe(0)
    expect(q.monthlyCount).toBe(2)
    q = await store.getQuota('u1', new Date('2026-12-01T00:10:00'))
    expect(q.monthlyCount).toBe(0)
  })

  it('state 读写与默认值', async () => {
    const s = await store.getState('u1')
    expect(s).toEqual({ lastUserMessageAt: 0, lastBubbleAt: 0, turnCount: 0, lastSportCheckAt: 0 })
    await store.patchState('u1', { lastUserMessageAt: 123 })
    expect((await store.getState('u1')).lastUserMessageAt).toBe(123)
  })
})
