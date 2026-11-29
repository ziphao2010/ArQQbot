export type Token =
  | { type: 'text'; value: string; start: number; end: number }
  | { type: 'token'; value: string; start: number; end: number }

/** 从 '(' 开始按括号配对，返回配对 ')' 之后的下标；不配对返回 -1 */
export function scanBalanced(text: string, open: number): number {
  let i = open + 1
  let depth = 1
  while (i < text.length) {
    const ch = text[i]
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (!depth) return i + 1
    }
    i += 1
  }
  return -1
}

/** timemessage 内容允许嵌套 *##img(...)##*，按括号配对定位外层 ##* */
export function findTimemessageEnd(text: string, start: number): number {
  let i = start + 3
  if (!/^timemessage\s*\(/i.test(text.slice(i, i + 40))) return -1
  i = text.indexOf('(', i)
  if (i < 0) return -1
  i = scanBalanced(text, i)
  if (i < 0) return -1
  while (i < text.length && /\s/.test(text[i]!)) i += 1
  if (text[i] !== '(') return -1
  i = scanBalanced(text, i)
  if (i < 0) return -1
  while (i < text.length && /\s/.test(text[i]!)) i += 1
  return text.slice(i, i + 3) === '##*' ? i : -1
}

/** memory(日期+内容) 内容可能含括号，同样按配对定位 */
export function findMemoryEnd(text: string, start: number): number {
  const head = text.slice(start + 3, start + 40)
  if (!/^memory\s*\(/i.test(head)) return -1
  let i = text.indexOf('(', start + 3)
  if (i < 0) return -1
  i = scanBalanced(text, i)
  if (i < 0) return -1
  while (i < text.length && /\s/.test(text[i]!)) i += 1
  return text.slice(i, i + 3) === '##*' ? i : -1
}

/** 切分 text/token；未闭合的 *## 之后整体丢弃（绝不显示控制符） */
export function tokenizeReply(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < text.length) {
    const start = text.indexOf('*##', i)
    if (start < 0) {
      tokens.push({ type: 'text', value: text.slice(i), start: i, end: text.length })
      break
    }
    if (start > i) tokens.push({ type: 'text', value: text.slice(i, start), start: i, end: start })

    let end = -1
    if (/^timemessage\s*\(/i.test(text.slice(start + 3, start + 43))) {
      end = findTimemessageEnd(text, start)
      if (end < 0) break
    } else if (/^memory\s*\(/i.test(text.slice(start + 3, start + 43))) {
      end = findMemoryEnd(text, start)
      if (end < 0) break
    } else {
      end = text.indexOf('##*', start + 3)
      if (end < 0) break
    }
    tokens.push({ type: 'token', value: text.slice(start + 3, end), start, end: end + 3 })
    i = end + 3
  }
  return tokens
}
