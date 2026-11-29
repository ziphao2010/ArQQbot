export interface QuoteRef {
  text: string
  time: string
  role: 'user' | 'ai'
}

export type ReplyStep =
  | { kind: 'bubble'; segType: 'text' | 'image'; content: string; delay: number; quote: QuoteRef | null }

export interface ParseResult {
  steps: ReplyStep[]
  scheduleReqs: Array<{ time: string; content: string }>
  memoryReqs: Array<{ date: string; content: string }>
  readMemory: boolean
  hasBubble: boolean
}

export interface StoredMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  ts: number
  msgId?: string
}

export interface SessionState {
  lastUserMessageAt: number
  lastBubbleAt: number
  turnCount: number
  lastSportCheckAt: number
}

export interface ScheduleEntry {
  at: string
  content: string
}

export interface QuotaState {
  dailyDate: string
  dailyCount: number
  monthlyKey: string
  monthlyCount: number
}

/** runtime 注入的 QQ 发送能力（adapter 解耦点） */
export interface Sender {
  sendText(input: { openid: string; text: string; replyTo?: string }): Promise<{ msgId: string }>
  sendImage(input: { openid: string; url: string; replyTo?: string }): Promise<{ msgId: string }>
  sendActive(input: { openid: string; text: string }): Promise<{ msgId: string }>
  /** 该用户消息（msgId）剩余的可回复条数 */
  passiveQuotaLeft(replyTo: string): number
}

export interface CompanionStats {
  messagesHandled: number
  bubblesSent: number
  activeSent: number
  llmErrors: number
  lastError?: string
}

export type CompanionHookName = 'beforeReply' | 'afterReply' | 'onBubble'

export interface CompanionHookPayload {
  openid: string
  text?: string
  steps?: ReplyStep[]
}

export type CompanionHook = (payload: CompanionHookPayload) => void | string | Promise<void | string>
