import type { ChatMessage } from '../conversation/context'

export class LlmError extends Error {
  constructor(public readonly code: 'unauthorized' | 'http' | 'network' | 'timeout' | 'bad-response', message: string) {
    super(message)
    this.name = 'LlmError'
  }
}

export interface LlmClientOptions {
  baseUrl: string
  apiKey: string
  model: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export interface LlmClient {
  complete(messages: ChatMessage[]): Promise<string>
}

export function createLlmClient(options: LlmClientOptions): LlmClient {
  const base = options.baseUrl.replace(/\/+$/, '')
  const timeoutMs = options.timeoutMs ?? 120_000
  const doFetch = options.fetchImpl ?? fetch

  async function once(messages: ChatMessage[]): Promise<string> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await doFetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${options.apiKey}`
        },
        body: JSON.stringify({ model: options.model, messages, stream: false }),
        signal: controller.signal
      })
      if (response.status === 401 || response.status === 403) {
        throw new LlmError('unauthorized', `模型服务拒绝鉴权（${response.status}）`)
      }
      if (!response.ok) {
        throw new LlmError('http', `模型服务返回 ${response.status}`)
      }
      const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> }
      const text = payload.choices?.[0]?.message?.content
      if (typeof text !== 'string') throw new LlmError('bad-response', '模型响应缺少 content')
      return text
    } catch (error) {
      if (error instanceof LlmError) throw error
      if ((error as Error).name === 'AbortError') throw new LlmError('timeout', '模型请求超时')
      throw new LlmError('network', (error as Error).message)
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    async complete(messages) {
      try {
        return await once(messages)
      } catch (error) {
        if (error instanceof LlmError && error.code === 'http') {
          await new Promise((resolve) => setTimeout(resolve, 2000))
          return once(messages)
        }
        throw error
      }
    }
  }
}
