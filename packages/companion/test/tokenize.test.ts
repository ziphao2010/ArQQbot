import { describe, expect, it } from 'vitest'
import { tokenizeReply } from '../src/protocol/tokenize'

describe('tokenizeReply', () => {
  it('纯文本返回单个 text token', () => {
    expect(tokenizeReply('你好呀')).toEqual([
      { type: 'text', value: '你好呀', start: 0, end: 3 }
    ])
  })

  it('切出控制符与文本', () => {
    const tokens = tokenizeReply('前面*##nextcard(2s)##*后面')
    expect(tokens).toHaveLength(3)
    expect(tokens[1]).toMatchObject({ type: 'token', value: 'nextcard(2s)' })
    expect(tokens[2]).toMatchObject({ type: 'text', value: '后面' })
  })

  it('timemessage 内容里的括号与嵌套 img 不影响闭合定位', () => {
    const raw = '*##timemessage(2026-11-22 08:30)(醒了吗？*##img(https://a.com/x.png)##*)##*好'
    const tokens = tokenizeReply(raw)
    expect(tokens[0]).toMatchObject({ type: 'token' })
    expect((tokens[0] as { value: string }).value).toContain('timemessage')
    expect(tokens[1]).toMatchObject({ type: 'text', value: '好' })
  })

  it('memory 内容含括号可正确闭合', () => {
    const tokens = tokenizeReply('*##memory(2026-11-25+她说想吃火锅（辣的）)##*')
    expect(tokens).toHaveLength(1)
    expect(tokens[0]).toMatchObject({ type: 'token' })
  })

  it('未闭合控制符丢弃其后全部内容', () => {
    const tokens = tokenizeReply('前文*##nextcard(2s)剩余内容')
    expect(tokens).toEqual([{ type: 'text', value: '前文', start: 0, end: 2 }])
  })
})
