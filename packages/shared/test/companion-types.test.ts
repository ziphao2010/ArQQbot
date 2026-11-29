import { describe, expect, it } from 'vitest'
import { DEFAULT_COMPANION } from '../src/types'

describe('DEFAULT_COMPANION', () => {
  it('提供完整默认值', () => {
    expect(DEFAULT_COMPANION.enabled).toBe(true)
    expect(DEFAULT_COMPANION.baseUrl).toBe('https://api.deepseek.com/v1')
    expect(DEFAULT_COMPANION.model).toBe('deepseek-chat')
    expect(DEFAULT_COMPANION.replyDelayMs).toBe(1000)
    expect(DEFAULT_COMPANION.maxBubbles).toBe(4)
    expect(DEFAULT_COMPANION.sportEnabled).toBe(true)
    expect(DEFAULT_COMPANION.sportIntervalMin).toBe(5)
    expect(DEFAULT_COMPANION.activeDailyLimit).toBe(1)
    expect(DEFAULT_COMPANION.activeMonthlyLimit).toBe(4)
    expect(DEFAULT_COMPANION.historyLimit).toBe(40)
    expect(DEFAULT_COMPANION.visionEnabled).toBe(false)
    expect(DEFAULT_COMPANION.apiKey).toBe('')
    expect(typeof DEFAULT_COMPANION.systemPrompt).toBe('string')
  })
})
