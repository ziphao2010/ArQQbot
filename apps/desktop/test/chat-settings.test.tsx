// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CompanionConfig, DesktopApi, InstanceSummary } from '@arqqbot/shared'
import { ChatSettings } from '../src/renderer/src/components/ChatSettings'
import { InstanceDetail } from '../src/renderer/src/pages/InstanceDetail'

const companion: CompanionConfig = {
  enabled: true,
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '******',
  model: 'deepseek-chat',
  personaName: '大肥鱼',
  systemPrompt: '你是一条会聊天的鱼',
  replyDelayMs: 1000,
  maxBubbles: 4,
  sportEnabled: true,
  sportIntervalMin: 5,
  activeDailyLimit: 1,
  activeMonthlyLimit: 4,
  historyLimit: 40,
  visionEnabled: false
}

const FIELD_LABELS = [
  '启用聊天核心',
  'API 地址',
  'API Key',
  '模型',
  '人格名',
  '人格提示词',
  '回复前停顿（ms）',
  '单轮气泡上限',
  '主动智能',
  '保活间隔（分钟）',
  '主动消息日上限',
  '主动消息月上限',
  '上下文条数'
]

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ChatSettings', () => {
  it('渲染全部配置字段并保存修改后的草稿', async () => {
    const onSave = vi.fn(async () => undefined)
    render(<ChatSettings value={companion} onSave={onSave} />)

    for (const label of FIELD_LABELS) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
    expect((screen.getByLabelText('模型') as HTMLInputElement).value).toBe('deepseek-chat')
    expect((screen.getByLabelText('上下文条数') as HTMLInputElement).value).toBe('40')

    const model = screen.getByLabelText('模型')
    await userEvent.clear(model)
    await userEvent.type(model, 'deepseek-reasoner')

    const maxBubbles = screen.getByLabelText('单轮气泡上限')
    await userEvent.clear(maxBubbles)
    await userEvent.type(maxBubbles, '6')

    await userEvent.click(screen.getByLabelText('主动智能'))
    await userEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'deepseek-reasoner',
        maxBubbles: 6,
        sportEnabled: false
      })
    )
    expect(await screen.findByText('已保存')).toBeTruthy()
  })

  it('保存失败时展示错误信息', async () => {
    const onSave = vi.fn(async () => {
      throw new Error('接口拒绝了保存')
    })
    render(<ChatSettings value={{ model: 'deepseek-chat' }} onSave={onSave} />)

    await userEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByText('接口拒绝了保存')).toBeTruthy()
  })
})

function makeApi(
  summary: InstanceSummary,
  update = vi.fn(async () => summary)
): DesktopApi {
  return {
    instances: {
      list: vi.fn(async () => [summary]),
      status: vi.fn(async () => ({
        id: summary.id,
        state: 'running' as const,
        connected: true,
        sent: 0,
        received: 0
      })),
      update
    },
    plugins: { list: vi.fn(async () => []) },
    logs: {
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
      onEntry: vi.fn(() => () => undefined)
    },
    qq: {
      capabilities: vi.fn(async () => ({
        instanceId: summary.id,
        intents: summary.intents,
        running: true,
        capabilities: []
      }))
    }
  } as unknown as DesktopApi
}

describe('InstanceDetail 聊天页签', () => {
  it('从 instances.list() 读取 companion 并经 instances.update 保存', async () => {
    const summary: InstanceSummary = {
      id: 'inst-1',
      name: '测试实例',
      appId: '10001',
      env: 'sandbox',
      intents: ['public_messages'],
      createdAt: '2026-10-31T00:00:00.000Z',
      updatedAt: '2026-10-31T00:00:00.000Z',
      state: 'running',
      requiresRestart: false,
      companion
    }
    const update = vi.fn(async () => ({
      ...summary,
      companion: { ...companion, model: 'deepseek-reasoner' }
    }))
    window.arqqbot = makeApi(summary, update)

    const { unmount } = render(<InstanceDetail instanceId="inst-1" onBack={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('实例详情')).toBeTruthy())

    await userEvent.click(screen.getByRole('button', { name: '聊天' }))

    const model = (await screen.findByLabelText('模型')) as HTMLInputElement
    expect(model.value).toBe('deepseek-chat')
    expect((screen.getByLabelText('人格名') as HTMLInputElement).value).toBe('大肥鱼')

    await userEvent.clear(model)
    await userEvent.type(model, 'deepseek-reasoner')
    await userEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('inst-1', {
        companion: expect.objectContaining({ model: 'deepseek-reasoner' })
      })
    )
    expect(await screen.findByText('已保存')).toBeTruthy()
    expect((screen.getByLabelText('模型') as HTMLInputElement).value).toBe('deepseek-reasoner')

    unmount()
  })
})
