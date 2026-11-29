import type { ReplyStep, Sender } from '../types'

export interface DeliverContext {
  sender: Sender
  openid: string
  replyTo: string
}

export interface DeliverOptions {
  sleep?: (ms: number) => Promise<void>
}

export interface DeliveredBubble {
  msgId: string
  segType: 'text' | 'image'
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

type BubbleStep = Extract<ReplyStep, { kind: 'bubble' }>

/** 依据被动配额裁剪气泡：文字合并、图片丢弃 */
export function planBubbles(steps: ReplyStep[], quotaLeft: number): ReplyStep[] {
  const bubbles = steps.filter((s): s is BubbleStep => s.kind === 'bubble')
  if (quotaLeft <= 0) return []
  if (bubbles.length <= quotaLeft) return bubbles
  const kept: ReplyStep[] = bubbles.slice(0, quotaLeft)
  const overflow = bubbles.slice(quotaLeft)
  const lastText = [...kept].reverse().find((s): s is BubbleStep => s.segType === 'text')
  const extraText = overflow.filter((s) => s.segType === 'text').map((s) => s.content)
  if (lastText && extraText.length) {
    lastText.content += `\n${extraText.join('\n')}`
  }
  return kept
}

export async function deliverSteps(
  ctx: DeliverContext,
  steps: ReplyStep[],
  options: DeliverOptions = {}
): Promise<DeliveredBubble[]> {
  const sleep = options.sleep ?? defaultSleep
  const quotaLeft = ctx.sender.passiveQuotaLeft(ctx.replyTo)
  const bubbles = planBubbles(steps, quotaLeft)
  const delivered: DeliveredBubble[] = []
  for (const bubble of bubbles) {
    const delayMs = Math.max(0, bubble.delay * 1000)
    await sleep(delayMs)
    if (bubble.segType === 'image') {
      const result = await ctx.sender.sendImage({ openid: ctx.openid, url: bubble.content, replyTo: ctx.replyTo })
      delivered.push({ msgId: result.msgId, segType: 'image' })
    } else {
      const result = await ctx.sender.sendText({ openid: ctx.openid, text: bubble.content, replyTo: ctx.replyTo })
      delivered.push({ msgId: result.msgId, segType: 'text' })
    }
  }
  return delivered
}
