import type { ParseResult, QuoteRef, ReplyStep } from '../types'
import { tokenizeReply } from './tokenize'

export const MAX_VISIBLE_CHARS = 800
export const MAX_BUBBLES_PER_REPLY = 4
export const MAX_SCHEDULE_AHEAD_MS = 12 * 60 * 60 * 1000
export const MAX_SCHEDULE_CONTENT = 300

type Command =
  | { kind: 'nextcard'; seconds: number }
  | { kind: 'img'; url: string }
  | { kind: 'quote'; time: string }
  | { kind: 'yinyong'; content: string }
  | { kind: 'silent' }
  | { kind: 'ok' }
  | { kind: 'sport' }
  | { kind: 'timemessage'; time: string; content: string }
  | { kind: 'memory'; date: string; content: string }
  | { kind: 'frmemory' }

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

export function parseTokenBody(body: string): Command | null {
  const t = String(body || '').trim()
  let m: RegExpMatchArray | null
  if ((m = t.match(/^nextcard\s*\(\s*([0-9]*\.?[0-9]+)\s*s?\s*\)$/i))) return { kind: 'nextcard', seconds: parseFloat(m[1]!) }
  if ((m = t.match(/^img\s*\(\s*([\s\S]*?)\s*\)$/i))) return { kind: 'img', url: m[1]!.trim() }
  if ((m = t.match(/^quote\s*\(\s*([^)]*?)\s*\)$/i))) return { kind: 'quote', time: m[1]!.trim() }
  if ((m = t.match(/^yinyong\s*\(([\s\S]*)\)$/i))) return { kind: 'yinyong', content: m[1]! }
  if (/^silent\s*$/i.test(t)) return { kind: 'silent' }
  if (/^ok\s*$/i.test(t)) return { kind: 'ok' }
  if (/^sport\s*$/i.test(t)) return { kind: 'sport' }
  if ((m = t.match(/^timemessage\s*\(\s*([^)]*?)\s*\)\s*\(([\s\S]*)\)$/i))) return { kind: 'timemessage', time: m[1]!.trim(), content: m[2]! }
  if ((m = t.match(/^memory\s*\(\s*([^+)]*?)\s*\+\s*([\s\S]*)\)$/i))) return { kind: 'memory', date: m[1]!.trim(), content: m[2]! }
  if (/^frmemory\s*$/i.test(t)) return { kind: 'frmemory' }
  return null
}

export function normalizeImageUrl(raw: string): string | null {
  let url = String(raw || '').trim()
  url = url.replace(/^[<"']+|[>"']+$/g, '').trim()
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return null
  if (url.length > 2000) return null
  return url
}

export function sanitizeQuoteText(raw: string): string {
  let text = String(raw ?? '')
    .replace(/\*##[\s\S]*?##\*/g, ' ')
    .replace(/##\*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length > 100) text = text.slice(0, 100) + '…'
  return text
}

export interface ParseOptions {
  registerSchedule?: boolean
  resolveQuotes?: boolean
  maxBubbles?: number
  maxChars?: number
}

export function parseReply(raw: string, options: ParseOptions = {}): ParseResult {
  const opts = {
    registerSchedule: true,
    resolveQuotes: true,
    maxBubbles: MAX_BUBBLES_PER_REPLY,
    maxChars: MAX_VISIBLE_CHARS,
    ...options
  }
  const steps: ReplyStep[] = []
  const scheduleReqs: ParseResult['scheduleReqs'] = []
  const memoryReqs: ParseResult['memoryReqs'] = []
  let readMemory = false
  let buf = ''
  let pendingDelay = 0
  let pendingQuote: QuoteRef | null = null

  const flushText = (): void => {
    const content = buf.replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '')
    buf = ''
    if (!content) return
    steps.push({ kind: 'bubble', segType: 'text', content, delay: pendingDelay, quote: pendingQuote })
    pendingQuote = null
    pendingDelay = 0
  }

  for (const token of tokenizeReply(String(raw || ''))) {
    if (token.type === 'text') {
      buf += token.value
      continue
    }
    const cmd = parseTokenBody(token.value)
    if (!cmd) continue
    switch (cmd.kind) {
      case 'nextcard':
        flushText()
        pendingDelay = clamp(cmd.seconds, 0.3, 10)
        break
      case 'img': {
        const url = normalizeImageUrl(cmd.url)
        const hadTextBefore = buf.trim().length > 0
        flushText()
        if (!url) break
        steps.push({ kind: 'bubble', segType: 'image', content: url, delay: hadTextBefore ? 0.2 : pendingDelay, quote: null })
        pendingDelay = 0.2
        break
      }
      case 'quote': {
        // v1 不做 message_reference，「引用」降级为普通发送；保留解析便于后续启用
        if (opts.resolveQuotes) pendingQuote = { text: '', time: cmd.time, role: 'user' }
        break
      }
      case 'yinyong': {
        const quoted = sanitizeQuoteText(cmd.content)
        if (quoted) pendingQuote = { text: quoted, time: '', role: 'ai' }
        break
      }
      case 'silent':
      case 'ok':
      case 'sport':
        break
      case 'memory':
        if (opts.registerSchedule) memoryReqs.push({ date: cmd.date, content: cmd.content })
        break
      case 'frmemory':
        readMemory = true
        break
      case 'timemessage':
        if (opts.registerSchedule) scheduleReqs.push({ time: cmd.time, content: cmd.content })
        break
      default:
        break
    }
  }
  flushText()

  const hasBubble = steps.some((s) => s.kind === 'bubble')
  return { steps: applyCaps(steps, opts), scheduleReqs, memoryReqs, readMemory, hasBubble }
}

/** 安全阀：气泡数上限（超出文字合并）+ 可见字数上限 */
export function applyCaps(
  steps: ReplyStep[],
  caps: { maxBubbles: number; maxChars: number }
): ReplyStep[] {
  const out: ReplyStep[] = []
  let bubbleCount = 0
  let charCount = 0
  const lastTextBubble = (): ReplyStep | null => {
    for (let i = out.length - 1; i >= 0; i--) {
      const s = out[i]!
      if (s.kind === 'bubble' && s.segType === 'text') return s
    }
    return null
  }
  for (const step of steps) {
    if (step.kind !== 'bubble') continue
    if (step.segType === 'text') {
      if (bubbleCount >= caps.maxBubbles) {
        const last = lastTextBubble()
        if (last && last.kind === 'bubble') last.content += (last.content ? '\n' : '') + step.content
        continue
      }
      const remain = caps.maxChars - charCount
      if (remain <= 0) continue
      if (step.content.length > remain) step.content = step.content.slice(0, remain)
      charCount += step.content.length
      bubbleCount++
      out.push(step)
    } else {
      if (bubbleCount >= caps.maxBubbles) continue
      bubbleCount++
      out.push(step)
    }
  }
  return out
}
