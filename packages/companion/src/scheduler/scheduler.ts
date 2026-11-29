import type { CompanionStore } from '../conversation/store'
import type { Sender } from '../types'
import { parseReply } from '../protocol/parse'

export interface SchedulerConfig {
  activeDailyLimit: number
  activeMonthlyLimit: number
  sportEnabled: boolean
  sportIntervalMin: number
  historyLimit: number
}

export interface TickDeps {
  store: CompanionStore
  sender: Sender
  config: SchedulerConfig
  now: Date
  /** 返回 SPORT 的 LLM 原始输出；供 service 注入 */
  askSport?: (openid: string) => Promise<string>
  onLog?: (message: string) => void
}

export interface TickResult {
  activeSent: number
  sportTriggered: number
}

const SPORT_IDLE_SKIP_MS = 90_000

function parseLocal(dateStr: string): Date | null {
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const dt = new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, 0, 0)
  if (dt.getFullYear() !== +m[1]! || dt.getMonth() !== +m[2]! - 1 || dt.getDate() !== +m[3]!) return null
  return dt
}

async function hasActiveQuota(deps: TickDeps, openid: string): Promise<boolean> {
  const quota = await deps.store.getQuota(openid, deps.now)
  return quota.dailyCount < deps.config.activeDailyLimit && quota.monthlyCount < deps.config.activeMonthlyLimit
}

export async function runTick(deps: TickDeps): Promise<TickResult> {
  const result: TickResult = { activeSent: 0, sportTriggered: 0 }
  const sessions = await deps.store.listSessions()
  for (const openid of sessions) {
    // 1) 预约投递
    const schedule = await deps.store.getSchedule(openid)
    if (schedule) {
      const at = parseLocal(schedule.at)
      if (at && at.getTime() <= deps.now.getTime() && (await hasActiveQuota(deps, openid))) {
        try {
          await deps.sender.sendActive({ openid, text: schedule.content })
          await deps.store.bumpActiveQuota(openid, deps.now)
          await deps.store.clearSchedule(openid)
          result.activeSent += 1
        } catch (error) {
          deps.onLog?.(`预约发送失败 ${openid}: ${(error as Error).message}`)
        }
      }
    }

    if (!deps.config.sportEnabled || !deps.askSport) continue

    // 2) SPORT 保活
    const state = await deps.store.getState(openid)
    const intervalMs = deps.config.sportIntervalMin * 60_000
    if (deps.now.getTime() - state.lastSportCheckAt < intervalMs) continue
    if (!state.lastUserMessageAt) continue
    if (deps.now.getTime() - state.lastUserMessageAt > 12 * 3600_000) continue
    if (deps.now.getTime() - state.lastUserMessageAt < SPORT_IDLE_SKIP_MS) continue
    if (!(await hasActiveQuota(deps, openid))) continue

    let raw: string
    try {
      raw = await deps.askSport(openid)
    } catch (error) {
      deps.onLog?.(`SPORT 请求失败 ${openid}: ${(error as Error).message}`)
      await deps.store.patchState(openid, { lastSportCheckAt: deps.now.getTime() })
      continue
    }
    result.sportTriggered += 1
    await deps.store.patchState(openid, { lastSportCheckAt: deps.now.getTime() })
    const parsed = parseReply(raw)
    if (!parsed.hasBubble) continue
    const text = parsed.steps
      .filter((s) => s.kind === 'bubble' && s.segType === 'text')
      .map((s) => s.content)
      .join('\n')
    if (!text) continue
    try {
      await deps.sender.sendActive({ openid, text })
      await deps.store.bumpActiveQuota(openid, deps.now)
      result.activeSent += 1
    } catch (error) {
      deps.onLog?.(`SPORT 发送失败 ${openid}: ${(error as Error).message}`)
    }
  }
  return result
}
