import { describe, expect, it } from 'vitest'
import { DEFAULT_SYSTEM_PROMPT } from '../src/protocol/defaults'

describe('DEFAULT_SYSTEM_PROMPT', () => {
  it('包含关键规则章节', () => {
    for (const key of ['输出形态', '说话方式', '分条发送', '发图片', '离开时的预约', '引用用户', '系统保活策略', '每日存储记忆', '硬规则']) {
      expect(DEFAULT_SYSTEM_PROMPT).toContain(key)
    }
  })

  it('不包含 QQ 不支持的换头像控制符', () => {
    expect(DEFAULT_SYSTEM_PROMPT).not.toContain('improveheadportrait')
    expect(DEFAULT_SYSTEM_PROMPT).not.toContain('headportraitreturn')
    expect(DEFAULT_SYSTEM_PROMPT).not.toContain('换自己的头像')
  })

  it('不包含微信导入章节', () => {
    expect(DEFAULT_SYSTEM_PROMPT).not.toContain('CHATLOG_IMPORT')
  })
})
