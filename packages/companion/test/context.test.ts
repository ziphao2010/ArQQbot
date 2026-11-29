import { describe, expect, it } from 'vitest'
import { buildMessages, formatTimePrefix } from '../src/conversation/context'

describe('formatTimePrefix', () => {
  it('输出大肥鱼时间戳前缀', () => {
    const prefix = formatTimePrefix(new Date('2026-11-29T08:05:00'))
    expect(prefix).toBe('*##2026-11-29 08:05##*')
  })
})

describe('buildMessages', () => {
  it('用户消息带时间前缀，assistant 不带', () => {
    const messages = buildMessages([
      { id: '1', role: 'user', text: '在吗', ts: new Date('2026-11-29T08:00:00').getTime() },
      { id: '2', role: 'assistant', text: '在', ts: new Date('2026-11-29T08:01:00').getTime() }
    ])
    expect(messages[0]).toEqual({ role: 'user', content: '*##2026-11-29 08:00##* 在吗' })
    expect(messages[1]).toEqual({ role: 'assistant', content: '在' })
  })

  it('system = prompt + memory', () => {
    const messages = buildMessages([], { systemPrompt: '你是大肥鱼', memory: '2026-11-25 她爱吃火锅' })
    expect(messages[0]).toEqual({
      role: 'system',
      content: '你是大肥鱼\n\n【记忆文件】\n2026-11-25 她爱吃火锅'
    })
  })

  it('无记忆时不拼接记忆块', () => {
    const messages = buildMessages([], { systemPrompt: '你是大肥鱼', memory: '' })
    expect(messages[0]).toEqual({ role: 'system', content: '你是大肥鱼' })
  })
})
