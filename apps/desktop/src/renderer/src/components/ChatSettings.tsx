import { useEffect, useState, type FormEvent } from 'react'
import { DEFAULT_COMPANION, type CompanionConfig } from '@arqqbot/shared'

interface ChatSettingsProps {
  value: Partial<CompanionConfig>
  onSave(patch: Partial<CompanionConfig>): Promise<void>
}

/**
 * 实例级聊天核心配置表单：OpenAI 兼容接口、人格提示词与主动消息配额。
 * apiKey 展示为 ****** 时提交会被服务端识别为「保持原密钥」。
 */
export function ChatSettings({ value, onSave }: ChatSettingsProps) {
  const [draft, setDraft] = useState<Partial<CompanionConfig>>(value)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setDraft(value)
  }, [value])

  function set<K extends keyof CompanionConfig>(key: K, next: CompanionConfig[K]): void {
    setDraft((previous) => ({ ...previous, [key]: next }))
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    setBusy(true)
    setMessage(undefined)
    setFailed(false)
    try {
      await onSave(draft)
      setMessage('已保存')
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause))
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="max-w-3xl space-y-5 rounded-3xl bg-white/70 p-6 shadow-sm ring-1 ring-black/5"
      onSubmit={(event) => void submit(event)}
    >
      <div>
        <h3 className="font-semibold">聊天核心</h3>
        <p className="mt-1 text-sm text-neutral-500">
          配置 OpenAI 兼容接口、人格设定与主动消息配额
        </p>
      </div>

      <CheckField
        label="启用聊天核心"
        checked={draft.enabled ?? DEFAULT_COMPANION.enabled}
        onChange={(next) => set('enabled', next)}
      />

      <TextField
        label="API 地址"
        value={draft.baseUrl ?? DEFAULT_COMPANION.baseUrl}
        placeholder="https://api.deepseek.com/v1"
        onChange={(next) => set('baseUrl', next)}
      />

      <TextField
        label="API Key"
        type="password"
        value={draft.apiKey ?? ''}
        placeholder="sk-..."
        hint="显示为 ****** 表示已保存密钥；保持 ****** 或留空不会覆盖原密钥。"
        onChange={(next) => set('apiKey', next)}
      />

      <TextField
        label="模型"
        value={draft.model ?? DEFAULT_COMPANION.model}
        placeholder="deepseek-chat"
        onChange={(next) => set('model', next)}
      />

      <TextField
        label="人格名"
        value={draft.personaName ?? DEFAULT_COMPANION.personaName}
        onChange={(next) => set('personaName', next)}
      />

      <label className="block text-sm">
        <span className="font-medium">人格提示词</span>
        <textarea
          className="mt-1 w-full"
          rows={10}
          value={draft.systemPrompt ?? DEFAULT_COMPANION.systemPrompt}
          onChange={(event) => set('systemPrompt', event.target.value)}
        />
      </label>

      <div className="grid gap-4 md:grid-cols-2">
        <NumberField
          label="回复前停顿（ms）"
          value={draft.replyDelayMs ?? DEFAULT_COMPANION.replyDelayMs}
          min={0}
          max={10000}
          step={100}
          onChange={(next) => set('replyDelayMs', next)}
        />
        <NumberField
          label="单轮气泡上限"
          value={draft.maxBubbles ?? DEFAULT_COMPANION.maxBubbles}
          min={1}
          max={8}
          onChange={(next) => set('maxBubbles', next)}
        />
        <NumberField
          label="保活间隔（分钟）"
          value={draft.sportIntervalMin ?? DEFAULT_COMPANION.sportIntervalMin}
          min={1}
          max={60}
          onChange={(next) => set('sportIntervalMin', next)}
        />
        <NumberField
          label="上下文条数"
          value={draft.historyLimit ?? DEFAULT_COMPANION.historyLimit}
          min={4}
          max={200}
          onChange={(next) => set('historyLimit', next)}
        />
        <NumberField
          label="主动消息日上限"
          value={draft.activeDailyLimit ?? DEFAULT_COMPANION.activeDailyLimit}
          min={0}
          max={20}
          onChange={(next) => set('activeDailyLimit', next)}
        />
        <NumberField
          label="主动消息月上限"
          value={draft.activeMonthlyLimit ?? DEFAULT_COMPANION.activeMonthlyLimit}
          min={0}
          max={100}
          onChange={(next) => set('activeMonthlyLimit', next)}
        />
      </div>

      <CheckField
        label="主动智能"
        checked={draft.sportEnabled ?? DEFAULT_COMPANION.sportEnabled}
        onChange={(next) => set('sportEnabled', next)}
      />

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-[#0071e3] px-5 py-2.5 text-sm font-medium text-white shadow-sm disabled:opacity-50"
        >
          {busy ? '保存中…' : '保存'}
        </button>
        {message && (
          <p className={`text-xs ${failed ? 'text-red-600' : 'text-neutral-500'}`} role="status">
            {message}
          </p>
        )}
      </div>
    </form>
  )
}

function TextField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  hint
}: {
  label: string
  value: string
  onChange(next: string): void
  type?: 'text' | 'password'
  placeholder?: string
  hint?: string
}) {
  return (
    <div>
      <label className="block text-sm">
        <span className="font-medium">{label}</span>
        <input
          className="mt-1 w-full"
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {hint && <p className="mt-1 text-xs text-neutral-500">{hint}</p>}
    </div>
  )
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step
}: {
  label: string
  value: number
  onChange(next: number): void
  min?: number
  max?: number
  step?: number
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <input
        className="mt-1 w-full"
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  )
}

function CheckField({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange(next: boolean): void
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="font-medium">{label}</span>
    </label>
  )
}
