import { describe, expect, it, vi } from 'vitest'
import { createSender } from '../src/companion-bridge'

describe('createSender', () => {
  it('sendText 走 qq.message.send（c2c + replyTo）', async () => {
    const send = vi.fn(async () => ({ messageId: 'out-1' }))
    const sender = createSender({
      message: {
        send,
        sendActive: vi.fn(async () => ({ messageId: 'a-1' })),
        passiveQuotaLeft: vi.fn(() => 3)
      }
    } as never)
    const result = await sender.sendText({ openid: 'u1', text: 'hi', replyTo: 'm1' })
    expect(result.msgId).toBe('out-1')
    expect(send).toHaveBeenCalledWith({
      target: { scene: 'c2c', userId: 'u1' },
      content: { type: 'text', text: 'hi' },
      replyTo: 'm1'
    })
  })

  it('sendText 不带 replyTo 时不传该字段', async () => {
    const send = vi.fn(async () => ({ messageId: 'out-2' }))
    const sender = createSender({
      message: { send, sendActive: vi.fn(), passiveQuotaLeft: vi.fn(() => 3) }
    } as never)
    await sender.sendText({ openid: 'u1', text: 'hi' })
    expect(send).toHaveBeenCalledWith({
      target: { scene: 'c2c', userId: 'u1' },
      content: { type: 'text', text: 'hi' }
    })
  })

  it('sendText 在 adapter 未回执 messageId 时回退为空串', async () => {
    const sender = createSender({
      message: {
        send: vi.fn(async () => ({})),
        sendActive: vi.fn(async () => ({})),
        passiveQuotaLeft: vi.fn(() => 3)
      }
    } as never)
    expect((await sender.sendText({ openid: 'u1', text: 'hi', replyTo: 'm1' })).msgId).toBe('')
  })

  it('sendActive 走 message.sendActive', async () => {
    const sendActive = vi.fn(async () => ({ messageId: 'a-2' }))
    const sender = createSender({
      message: { send: vi.fn(), sendActive, passiveQuotaLeft: vi.fn(() => 3) }
    } as never)
    expect((await sender.sendActive({ openid: 'u1', text: '早' })).msgId).toBe('a-2')
    expect(sendActive).toHaveBeenCalledWith('u1', '早')
  })

  it('sendImage 上传后发送 media 消息', async () => {
    const upload = vi.fn(async () => ({ fileInfo: 'info-1', fileUuid: 'f1' }))
    const send = vi.fn(async () => ({ messageId: 'img-1' }))
    const sender = createSender({
      media: { upload },
      message: { send, sendActive: vi.fn(), passiveQuotaLeft: vi.fn(() => 3) }
    } as never)
    const result = await sender.sendImage({ openid: 'u1', url: 'https://x/y.png', replyTo: 'm1' })
    expect(upload).toHaveBeenCalledWith({
      scene: 'c2c',
      targetId: 'u1',
      fileType: 1,
      url: 'https://x/y.png'
    })
    expect(send).toHaveBeenCalledWith({
      target: { scene: 'c2c', userId: 'u1' },
      content: { type: 'media', fileInfo: 'info-1' },
      replyTo: 'm1'
    })
    expect(result.msgId).toBe('img-1')
  })

  it('passiveQuotaLeft 透传', () => {
    const sender = createSender({
      message: { send: vi.fn(), sendActive: vi.fn(), passiveQuotaLeft: vi.fn(() => 2) }
    } as never)
    expect(sender.passiveQuotaLeft('m1')).toBe(2)
  })
})
