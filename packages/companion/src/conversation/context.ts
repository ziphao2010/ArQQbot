import type { StoredMessage } from '../types'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function formatTimePrefix(date: Date): string {
  return `*##${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}##*`
}

export function buildMessages(
  history: StoredMessage[],
  options?: { systemPrompt?: string; memory?: string }
): ChatMessage[] {
  const messages: ChatMessage[] = []
  if (options?.systemPrompt) {
    const memory = options.memory?.trim()
    messages.push({
      role: 'system',
      content: memory ? `${options.systemPrompt}\n\n【记忆文件】\n${memory}` : options.systemPrompt
    })
  }
  for (const item of history) {
    messages.push({
      role: item.role,
      content: item.role === 'user' ? `${formatTimePrefix(new Date(item.ts))} ${item.text}` : item.text
    })
  }
  return messages
}
