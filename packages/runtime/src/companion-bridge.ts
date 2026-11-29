import type { QQMediaUploadInput, QQSendMessageInput, QQSendResult, QQService, QQUploadedMedia } from '@arqqbot/shared'
import type { Sender } from '@arqqbot/companion'

/**
 * adapter-qq 的 QQMessageModule 在运行时暴露了主动消息与被动配额方法，
 * 但 @arqqbot/shared 的 QQService 公共接口尚未声明它们，这里只声明 companion 需要的最小面。
 */
interface QQCompanionSurface {
  message: {
    send(input: QQSendMessageInput): Promise<QQSendResult>
    sendActive(openid: string, text: string): Promise<QQSendResult>
    passiveQuotaLeft(msgId: string): number
  }
  media: {
    upload(input: QQMediaUploadInput): Promise<QQUploadedMedia>
  }
}

/** adapter 未返回回执时（如网络异常重试场景）用空串占位，保持 Sender.msgId 非空 */
function toMsgId(result: QQSendResult): string {
  return result.messageId ?? ''
}

/** 用 ctx.qq 实现 companion 的 Sender 接口 */
export function createSender(qq: QQService): Sender {
  const surface = qq as unknown as QQCompanionSurface
  return {
    async sendText({ openid, text, replyTo }) {
      const result = await surface.message.send({
        target: { scene: 'c2c', userId: openid },
        content: { type: 'text', text },
        ...(replyTo ? { replyTo } : {})
      })
      return { msgId: toMsgId(result) }
    },
    async sendImage({ openid, url, replyTo }) {
      const uploaded = await surface.media.upload({
        scene: 'c2c',
        targetId: openid,
        fileType: 1,
        url
      })
      const result = await surface.message.send({
        target: { scene: 'c2c', userId: openid },
        content: { type: 'media', fileInfo: uploaded.fileInfo },
        ...(replyTo ? { replyTo } : {})
      })
      return { msgId: toMsgId(result) }
    },
    async sendActive({ openid, text }) {
      const result = await surface.message.sendActive(openid, text)
      return { msgId: toMsgId(result) }
    },
    passiveQuotaLeft(replyTo) {
      return surface.message.passiveQuotaLeft(replyTo)
    }
  }
}
