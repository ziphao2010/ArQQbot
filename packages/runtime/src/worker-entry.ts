import type { ErrorInfo, WorkerEvent, WorkerRequest } from '@arqqbot/shared'
import { bootstrapInstance, type BootstrapResult } from './bootstrap'

interface ParentPortLike {
  on(event: 'message', listener: (event: { data: unknown }) => void): void
  postMessage(message: unknown): void
}

interface NodeProcessLike {
  parentPort?: ParentPortLike
  send?(message: unknown): boolean
  on(event: 'message', listener: (message: unknown) => void): void
}

function getParentPort(): ParentPortLike {
  const proc = process as unknown as NodeProcessLike
  if (proc.parentPort) return proc.parentPort

  if (typeof proc.send === 'function') {
    return {
      postMessage: (message) => {
        proc.send!(message)
      },
      on: (_event, listener) => {
        proc.on('message', (message) => listener({ data: message }))
      }
    }
  }

  throw new Error('Worker 必须通过 Electron utilityProcess 或 Node IPC 启动')
}

function toErrorInfo(error: unknown, code = 'WORKER_ERROR'): ErrorInfo {
  return {
    code,
    message: error instanceof Error ? error.message : String(error)
  }
}

async function main(): Promise<void> {
  const port = getParentPort()
  const post = (event: WorkerEvent): void => port.postMessage(event)
  let runtime: BootstrapResult | undefined
  let starting = false

  const respond = (requestId: string, error?: unknown): void => {
    if (error === undefined) {
      post({ type: 'response', requestId, ok: true })
    } else {
      post({ type: 'response', requestId, ok: false, error: toErrorInfo(error) })
    }
  }

  const respondResult = (requestId: string, result: unknown): void => {
    post({ type: 'response', requestId, ok: true, result })
  }

  port.on('message', (event) => {
    const request = event.data as WorkerRequest
    if (!request || typeof request !== 'object' || !('type' in request)) return

    if (request.type === 'start') {
      if (starting || runtime) {
        respond(request.requestId, new Error('实例已启动'))
        return
      }
      starting = true
      bootstrapInstance(request.config, { post })
        .then((result) => {
          runtime = result
          starting = false
          post({ type: 'ready' })
          post({ type: 'status', status: result.getStatus() })
          respond(request.requestId)
        })
        .catch((error) => {
          starting = false
          respond(request.requestId, error)
        })
      return
    }

    if (!runtime) {
      respond(request.requestId, new Error('实例尚未启动'))
      return
    }

    if (request.type === 'getStatus') {
      post({ type: 'status', status: runtime.getStatus() })
      respond(request.requestId)
      return
    }

    if (request.type === 'getCapabilities') {
      respondResult(request.requestId, runtime.adapter.service?.capabilities.list() ?? [])
      return
    }

    if (request.type === 'applyCompanionConfig') {
      const companion = runtime.companion
      if (!companion) {
        respond(request.requestId, new Error('companion 未启用：请启用后重启实例'))
        return
      }
      try {
        companion.applyConfig(request.config)
        respond(request.requestId)
      } catch (error) {
        respond(request.requestId, error)
      }
      return
    }

    if (request.type === 'applyPluginConfig') {
      runtime.host
        .applyConfig(request.pluginId, request.config)
        .then(() => respond(request.requestId))
        .catch((error) => respond(request.requestId, error))
      return
    }

    if (request.type === 'setPluginEnabled') {
      runtime.host
        .setEnabled(request.pluginId, request.enabled)
        .then(() => respond(request.requestId))
        .catch((error) => respond(request.requestId, error))
      return
    }

    if (request.type === 'stop') {
      runtime
        .stop()
        .then(() => {
          post({ type: 'status', status: { ...runtime!.getStatus(), state: 'stopped' } })
          respond(request.requestId)
          setTimeout(() => process.exit(0), 50)
        })
        .catch((error) => respond(request.requestId, error))
    }
  })
}

void main()
