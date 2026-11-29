import { describe, expect, it, vi } from 'vitest'
import { createLlmClient, LlmError } from '../src/llm/client'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('createLlmClient', () => {
  it('调用 OpenAI 兼容 chat/completions 并返回文本', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      choices: [{ message: { content: '你好' } }]
    })) as unknown as typeof fetch
    const client = createLlmClient({ baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-x', model: 'deepseek-chat', fetchImpl })
    const text = await client.complete([{ role: 'user', content: 'hi' }])
    expect(text).toBe('你好')
    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions')
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer sk-x')
    const body = JSON.parse(String(init.body))
    expect(body.model).toBe('deepseek-chat')
    expect(body.stream).toBe(false)
  })

  it('401 抛 LlmError(unauthorized)', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { message: 'bad key' } }, 401)) as unknown as typeof fetch
    const client = createLlmClient({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', fetchImpl })
    await expect(client.complete([])).rejects.toMatchObject({ code: 'unauthorized' })
  })

  it('5xx 重试一次后成功', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({}, 500))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: 'ok' } }] })) as unknown as typeof fetch
    const client = createLlmClient({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', fetchImpl })
    expect(await client.complete([])).toBe('ok')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('baseUrl 去掉结尾斜杠', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: 'x' } }] })) as unknown as typeof fetch
    const client = createLlmClient({ baseUrl: 'https://x/v1/', apiKey: 'k', model: 'm', fetchImpl })
    await client.complete([])
    expect((fetchImpl as unknown as { mock: { calls: [string][] } }).mock.calls[0]![0]).toBe('https://x/v1/chat/completions')
  })
})
