import { describe, expect, it } from 'vitest'
import { applyCaps, parseReply } from '../src/protocol/parse'

describe('parseReply', () => {
  it('文本 + nextcard 生成带延时的气泡', () => {
    const r = parseReply('第一句*##nextcard(2s)##*第二句')
    expect(r.steps).toHaveLength(2)
    expect(r.steps[0]).toMatchObject({ kind: 'bubble', segType: 'text', content: '第一句', delay: 0 })
    expect(r.steps[1]).toMatchObject({ kind: 'bubble', segType: 'text', content: '第二句', delay: 2 })
  })

  it('nextcard 秒数 clamp 到 0.3-10', () => {
    expect(parseReply('*##nextcard(0.1s)##*x').steps[0]!.delay).toBe(0.3)
    expect(parseReply('*##nextcard(99)##*x').steps[0]!.delay).toBe(10)
  })

  it('img 成为独立图片气泡且非法链接丢弃', () => {
    const ok = parseReply('文字*##img(https://a.com/x.png)##*')
    expect(ok.steps[1]).toMatchObject({ kind: 'bubble', segType: 'image', content: 'https://a.com/x.png' })
    const bad = parseReply('*##img(ftp://a.com/x.png)##*')
    expect(bad.steps).toHaveLength(0)
  })

  it('memory/timemessage 收集请求而不产生气泡', () => {
    const r = parseReply('好*##memory(2026-11-25+她爱吃火锅)##**##timemessage(2026-11-26 08:00)(早)##*')
    expect(r.steps).toHaveLength(1)
    expect(r.memoryReqs).toEqual([{ date: '2026-11-25', content: '她爱吃火锅' }])
    expect(r.scheduleReqs).toEqual([{ time: '2026-11-26 08:00', content: '早' }])
  })

  it('frmemory 置 readMemory，silent/ok/sport 不产生内容', () => {
    expect(parseReply('*##frmemory##*').readMemory).toBe(true)
    expect(parseReply('*##silent##*').hasBubble).toBe(false)
    expect(parseReply('*##OK##*').hasBubble).toBe(false)
  })

  it('换头像控制符被静默丢弃（QQ 无此能力）', () => {
    const r = parseReply('x*##improveheadportrait(https://a.com/x.png)##**##headportraitreturn##*')
    expect(r.steps).toHaveLength(1)
    expect(r.steps[0]!.content).toBe('x')
  })

  it('未知控制符被丢弃', () => {
    const r = parseReply('a*##whatever(1)##*b')
    expect(r.steps).toHaveLength(1)
    expect(r.steps[0]!.content).toBe('ab')
  })
})

describe('applyCaps', () => {
  it('超出气泡上限的文字合并进最后一个文字气泡', () => {
    const steps = [1, 2, 3].map((n) => ({
      kind: 'bubble' as const,
      segType: 'text' as const,
      content: `第${n}句`,
      delay: 0,
      quote: null
    }))
    const out = applyCaps(steps, { maxBubbles: 1, maxChars: 800 })
    expect(out).toHaveLength(1)
    expect(out[0]!.content).toBe('第1句\n第2句\n第3句')
  })

  it('超出字数上限截断', () => {
    const steps = [
      { kind: 'bubble' as const, segType: 'text' as const, content: 'a'.repeat(900), delay: 0, quote: null }
    ]
    expect(applyCaps(steps, { maxBubbles: 4, maxChars: 800 })[0]!.content).toHaveLength(800)
  })
})
