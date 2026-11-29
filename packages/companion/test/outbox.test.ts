import { describe, expect, it, vi } from 'vitest'
import { deliverSteps } from '../src/outbox/queue'
import type { Sender, ReplyStep } from '../src/types'

function makeSender(quota = 4) {
  let n = 0
  const sent: Array<{ type: 'text' | 'image'; text?: string; replyTo?: string }> = []
  const sender: Sender = {
    sendText: vi.fn(async ({ text, replyTo }) => {
      sent.push({ type: 'text', text, replyTo })
      return { msgId: `m${++n}` }
    }),
    sendImage: vi.fn(async ({ url }) => {
      sent.push({ type: 'image', text: url })
      return { msgId: `m${++n}` }
    }),
    sendActive: vi.fn(async () => ({ msgId: `m${++n}` })),
    passiveQuotaLeft: () => quota
  }
  return { sender, sent }
}

const textStep = (content: string, delay = 0): ReplyStep => ({
  kind: 'bubble', segType: 'text', content, delay, quote: null
})

describe('deliverSteps', () => {
  it('按 delay 依次发送并返回每条 msgId', async () => {
    const sleeps: number[] = []
    const { sender } = makeSender()
    const delivered = await deliverSteps(
      { sender, replyTo: 'r1', openid: 'u1' },
      [textStep('a'), textStep('b', 2)],
      { sleep: async (ms) => { sleeps.push(ms) } }
    )
    expect(delivered).toHaveLength(2)
    expect(sleeps).toEqual([0, 2000])
    expect(sender.sendText).toHaveBeenCalledTimes(2)
  })

  it('配额不足时合并剩余文字气泡', async () => {
    const { sender, sent } = makeSender(2)
    await deliverSteps(
      { sender, replyTo: 'r1', openid: 'u1' },
      [textStep('a'), textStep('b'), textStep('c'), textStep('d')],
      { sleep: async () => {} }
    )
    expect(sent).toHaveLength(2)
    expect(sent[1]!.text).toBe('b\nc\nd')
  })

  it('配额不足时丢弃多余图片', async () => {
    const { sender, sent } = makeSender(1)
    await deliverSteps(
      { sender, replyTo: 'r1', openid: 'u1' },
      [textStep('a'), { kind: 'bubble', segType: 'image', content: 'https://x/y.png', delay: 0, quote: null }],
      { sleep: async () => {} }
    )
    expect(sent).toHaveLength(1)
    expect(sender.sendImage).not.toHaveBeenCalled()
  })

  it('quote 命中时作为 replyTo 传入（v1 等价普通发送）', async () => {
    const { sender, sent } = makeSender()
    await deliverSteps(
      { sender, replyTo: 'r1', openid: 'u1' },
      [{ kind: 'bubble', segType: 'text', content: 'x', delay: 0, quote: { text: 'q', time: 't', role: 'user' } }],
      { sleep: async () => {} }
    )
    expect(sent[0]!.replyTo).toBe('r1')
  })

  it('配额为 0 时不发送任何内容', async () => {
    const { sender, sent } = makeSender(0)
    await deliverSteps({ sender, replyTo: 'r1', openid: 'u1' }, [textStep('a')], { sleep: async () => {} })
    expect(sent).toHaveLength(0)
  })
})
