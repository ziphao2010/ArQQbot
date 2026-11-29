import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_COMPANION } from '@arqqbot/shared'
import type { PluginCatalogItem, WorkerEvent, WorkerStartConfig } from '@arqqbot/shared'
import type { QQService } from '@arqqbot/shared'
import { bootstrapInstance } from '../src/bootstrap'
import type { AdapterHandle } from '@arqqbot/adapter-qq'

function catalogItem(): PluginCatalogItem {
  return {
    manifest: {
      id: 'demo',
      name: 'demo',
      version: '0.1.0',
      displayName: 'Demo',
      description: '',
      schema: { type: 'object', properties: {} },
      defaultConfig: {}
    },
    entryPath: '/fake/demo.js',
    source: 'builtin'
  }
}

describe('bootstrapInstance', () => {
  it('启动适配器、挂载插件、上报日志并可停止', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'arqqbot-worker-'))
    const config: WorkerStartConfig = {
      instanceId: 'inst-1',
      appId: 'app',
      appSecret: 'secret',
      env: 'sandbox',
      dataDir,
      catalog: [catalogItem()],
      plugins: [{ id: 'demo', enabled: true, config: {} }]
    }

    const events: WorkerEvent[] = []
    const disconnect = vi.fn(async () => undefined)
    const service: QQService = {
      send: vi.fn(async () => ({})),
      message: {
        send: vi.fn(async () => ({})),
        reply: vi.fn(async () => ({})),
        sendStream: vi.fn(async () => ({
          write: async () => undefined,
          end: async () => undefined
        })),
        recall: vi.fn(async () => undefined)
      },
      media: {
        upload: vi.fn(async () => ({ fileInfo: '' })),
        uploadChunked: vi.fn(async () => ({ fileInfo: '' })),
        prepareUpload: vi.fn(async () => ({
          uploadId: '',
          blockSize: 0,
          parts: [],
          raw: {}
        })),
        finishUpload: vi.fn(async () => ({ fileInfo: '' }))
      },
      group: {
        info: vi.fn(async () => ({})),
        botState: vi.fn(async () => ({})),
        members: vi.fn(async () => ({ members: [] })),
        member: vi.fn(async () => ({ member_openid: '' })),
        removeMembers: vi.fn(async () => undefined),
        joinRequests: vi.fn(async () => ({ list: [] })),
        approveJoinRequest: vi.fn(async () => undefined),
        createJoinStrategy: vi.fn(async () => ({})),
        updateJoinStrategy: vi.fn(async () => ({})),
        executeJoinStrategy: vi.fn(async () => undefined),
        setJoinStrategyWhitelist: vi.fn(async () => undefined),
        listJoinStrategies: vi.fn(async () => []),
        deleteJoinStrategy: vi.fn(async () => undefined),
        blacklist: vi.fn(async () => []),
        updateBlacklist: vi.fn(async () => undefined),
        muteSetting: vi.fn(async () => ({})),
        setMute: vi.fn(async () => undefined)
      },
      guild: {
        get: vi.fn(async () => ({})),
        channels: vi.fn(async () => []),
        channel: vi.fn(async () => ({})),
        createChannel: vi.fn(async () => ({})),
        updateChannel: vi.fn(async () => ({})),
        deleteChannel: vi.fn(async () => undefined)
      },
      interaction: {
        respond: vi.fn(async () => undefined)
      },
      menu: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => undefined)
      },
      panels: {
        list: vi.fn(async () => []),
        create: vi.fn(async () => ({})),
        get: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        delete: vi.fn(async () => undefined),
        updateTarget: vi.fn(async () => undefined)
      },
      bot: {
        me: vi.fn(async () => ({})),
        guilds: vi.fn(async () => []),
        gateway: vi.fn(async () => ''),
        generateUrlLink: vi.fn(async () => '')
      },
      request: vi.fn() as unknown as QQService['request'],
      capabilities: {
        list: () => [],
        has: () => false
      },
      getStats: () => ({ connected: true, received: 1, sent: 0 })
    }
    const adapter: AdapterHandle & { service: QQService } = {
      service,
      connect: vi.fn(async () => undefined),
      disconnect
    }

    const result = await bootstrapInstance(
      config,
      { post: (event) => events.push(event) },
      {
        createAdapter: async () => adapter,
        loadModule: async () => (ctx: any) => {
          ctx.on('dispose', () => undefined)
        }
      }
    )

    expect(adapter.connect).toHaveBeenCalledTimes(1)
    expect(events.some((event) => event.type === 'log')).toBe(true)
    expect(events.some((event) => event.type === 'pluginState')).toBe(true)
    expect(result.getStatus().state).toBe('running')
    expect(result.getStatus().connected).toBe(true)

    await result.stop()
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(result.getStatus().state).toBe('stopped')
  })

  it('适配器连接失败时不挂载插件', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'arqqbot-worker-fail-'))
    const config: WorkerStartConfig = {
      instanceId: 'inst-2',
      appId: 'app',
      appSecret: 'bad',
      env: 'production',
      dataDir,
      catalog: [catalogItem()],
      plugins: [{ id: 'demo', enabled: true, config: {} }]
    }

    const connect = vi.fn(async () => {
      throw new Error('鉴权失败')
    })

    await expect(
      bootstrapInstance(config, { post: () => undefined }, {
        createAdapter: async () => ({
          connect,
          disconnect: vi.fn(async () => undefined)
        })
      })
    ).rejects.toThrow('鉴权失败')
    expect(connect).toHaveBeenCalledTimes(1)
  })

  it('companion 配置存在时注册 ctx.companion 并订阅 qq/message', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'arqqbot-worker-companion-'))
    const config: WorkerStartConfig = {
      instanceId: 'inst-3',
      appId: 'app',
      appSecret: 'secret',
      env: 'sandbox',
      dataDir,
      catalog: [],
      plugins: [],
      companion: {
        ...DEFAULT_COMPANION,
        apiKey: 'test-key',
        systemPrompt: '你是测试人格',
        replyDelayMs: 0,
        maxBubbles: 1
      }
    }

    const send = vi.fn(async () => ({ messageId: 'out-1' }))
    const service = {
      message: {
        send,
        sendActive: vi.fn(async () => ({ messageId: 'a-1' })),
        passiveQuotaLeft: vi.fn(() => 3)
      },
      media: { upload: vi.fn(async () => ({ fileInfo: '' })) },
      getStats: () => ({ connected: true, received: 0, sent: 0 })
    } as unknown as QQService
    const adapter: AdapterHandle & { service: QQService } = {
      service,
      connect: vi.fn(async () => undefined),
      disconnect: vi.fn(async () => undefined)
    }

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: '收到啦' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await bootstrapInstance(
      config,
      { post: () => undefined },
      { createAdapter: async () => adapter }
    )

    try {
      expect(result.companion).toBeDefined()
      expect(result.ctx.companion).toBeDefined()
      expect(result.ctx.companion.config.model).toBe(DEFAULT_COMPANION.model)

      result.ctx.emit('qq/message', {
        id: 'm1',
        scene: 'c2c',
        userId: 'u1',
        content: '在吗',
        mentions: [],
        attachments: [],
        timestamp: new Date().toISOString(),
        raw: {}
      })

      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))
      expect(send).toHaveBeenCalledWith({
        target: { scene: 'c2c', userId: 'u1' },
        content: { type: 'text', text: '收到啦' },
        replyTo: 'm1'
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      await result.stop()
      vi.unstubAllGlobals()
    }

    expect(result.getStatus().state).toBe('stopped')
  })
})
