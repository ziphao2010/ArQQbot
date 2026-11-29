import type { QuotaState, ScheduleEntry, SessionState, StoredMessage } from '../types'

export interface StorageLike {
  get<T>(key: string): Promise<T | undefined>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
}

const SESSIONS_KEY = 'companion:sessions'
const MAX_MEMORY_ENTRY = 1200
const MAX_MEMORY_FILE = 60000

const DEFAULT_STATE: SessionState = {
  lastUserMessageAt: 0,
  lastBubbleAt: 0,
  turnCount: 0,
  lastSportCheckAt: 0
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export class CompanionStore {
  constructor(
    private readonly storage: StorageLike,
    private readonly options: { historyLimit: number }
  ) {}

  private key(openid: string, part: string): string {
    return `companion:${openid}:${part}`
  }

  async listSessions(): Promise<string[]> {
    return (await this.storage.get<string[]>(SESSIONS_KEY)) ?? []
  }

  async touchSession(openid: string): Promise<void> {
    const list = await this.listSessions()
    if (list.includes(openid)) return
    list.push(openid)
    await this.storage.set(SESSIONS_KEY, list)
  }

  async getHistory(openid: string): Promise<StoredMessage[]> {
    return (await this.storage.get<StoredMessage[]>(this.key(openid, 'history'))) ?? []
  }

  async appendMessage(openid: string, message: StoredMessage): Promise<void> {
    const list = await this.getHistory(openid)
    list.push(message)
    const limit = Math.max(1, this.options.historyLimit)
    await this.storage.set(this.key(openid, 'history'), list.slice(-limit))
  }

  async readMemory(openid: string): Promise<string> {
    return (await this.storage.get<string>(this.key(openid, 'memory'))) ?? ''
  }

  async appendMemory(openid: string, entry: string): Promise<void> {
    const trimmed = entry.slice(0, MAX_MEMORY_ENTRY)
    const prev = await this.readMemory(openid)
    const next = (prev ? `${prev}\n` : '') + trimmed
    await this.storage.set(this.key(openid, 'memory'), next.slice(-MAX_MEMORY_FILE))
  }

  async clearMemory(openid: string): Promise<void> {
    await this.storage.delete(this.key(openid, 'memory'))
  }

  async getSchedule(openid: string): Promise<ScheduleEntry | undefined> {
    return this.storage.get<ScheduleEntry>(this.key(openid, 'schedule'))
  }

  async setSchedule(openid: string, at: string, content: string): Promise<void> {
    await this.storage.set(this.key(openid, 'schedule'), { at, content })
  }

  async clearSchedule(openid: string): Promise<void> {
    await this.storage.delete(this.key(openid, 'schedule'))
  }

  async getQuota(openid: string, now: Date): Promise<QuotaState> {
    const raw = await this.storage.get<QuotaState>(this.key(openid, 'quota'))
    const day = dayKey(now)
    const month = monthKey(now)
    if (!raw) return { dailyDate: day, dailyCount: 0, monthlyKey: month, monthlyCount: 0 }
    return {
      dailyDate: raw.dailyDate === day ? raw.dailyDate : day,
      dailyCount: raw.dailyDate === day ? raw.dailyCount : 0,
      monthlyKey: raw.monthlyKey === month ? raw.monthlyKey : month,
      monthlyCount: raw.monthlyKey === month ? raw.monthlyCount : 0
    }
  }

  async bumpActiveQuota(openid: string, now: Date): Promise<QuotaState> {
    const q = await this.getQuota(openid, now)
    q.dailyCount += 1
    q.monthlyCount += 1
    await this.storage.set(this.key(openid, 'quota'), q)
    return q
  }

  async getState(openid: string): Promise<SessionState> {
    const raw = await this.storage.get<SessionState>(this.key(openid, 'state'))
    return raw ? { ...DEFAULT_STATE, ...raw } : { ...DEFAULT_STATE }
  }

  async patchState(openid: string, patch: Partial<SessionState>): Promise<SessionState> {
    const next = { ...(await this.getState(openid)), ...patch }
    await this.storage.set(this.key(openid, 'state'), next)
    return next
  }
}
