import { describe, expect, it } from 'vitest'
import cssSource from '../index.css?raw'
import lessonsSource from '../learn/lessons.ts?raw'
import puzzlesSource from '../learn/puzzles.ts?raw'
import statusSource from '../features/battle/status.ts?raw'
// `?raw`：清单与源码都当文本读，不成为模块依赖（`src/assets/` 里只有字体文件，没有代码）
import manifestSource from '../assets/fonts/title-serif.json?raw'

const manifest = JSON.parse(manifestSource) as { family: string; chars: string; bytes: number; sha256: string }

/*
 * 标题字体是一份**子集**（`title-serif.woff2`，思源宋体 SemiBold 里标题用到的那些字）。
 * 子集的代价是「新标题里出现了没裁进去的字」——那个字会落到后备字体上，一行标题两种字。
 * 这份守卫把它变成红灯：把所有会用标题字体显示的文字找出来，逐字核对在不在清单里。
 *
 * 取字规则与 `subset.py` 的 `title_text()` 一致（那边是裁的人，这边是裁判）：
 *   课名 / 题名 / 步骤名（`title: '…'`）、终局结论的全部措辞（`status.ts`）、
 *   写死在组件里的一级标题、`PageHeader` 的 `title`、带 `data-title-font` 的元素。
 *
 * 红了怎么办：按 `src/assets/fonts/subset.py` 开头的说明重裁，把 woff2 与 json 一起提交。
 * 「清单说的就是仓库里、页面取到的那份字体文件」由 `e2e/refresh3.spec.ts` 守（要读二进制，这里读不了）。
 */
const components = import.meta.glob('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

const HAN = /[一-鿿]/g

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function titleText(): string {
  const parts: string[] = []
  for (const source of [lessonsSource, puzzlesSource]) {
    for (const match of source.matchAll(/title:\s*'([^']+)'/g)) parts.push(match[1]!)
  }
  parts.push(stripComments(statusSource))
  for (const [path, text] of Object.entries(components)) {
    if (path.includes('.test.')) continue
    for (const match of text.matchAll(/<h1[^>]*>([^<{]+)<\/h1>/g)) parts.push(match[1]!)
    for (const match of text.matchAll(/<PageHeader[^>]*?\btitle="([^"]+)"/g)) parts.push(match[1]!)
    for (const match of text.matchAll(/data-title-font[^>]*>\s*([^<{]+?)\s*</g)) parts.push(match[1]!)
  }
  return parts.join('')
}

describe('标题字体的子集', () => {
  it('取字规则确实取到了东西（规则写坏了的话，下面那条会空转）', () => {
    const text = titleText()
    for (const sample of ['互动教学', '残局挑战', '复盘', '棋谱回放', '局面研究', '基本规则', '你赢了', 'Gomoku Lab']) {
      expect(text, sample).toContain(sample)
    }
  })

  it('标题里的每一个汉字都在子集里', () => {
    const covered = new Set(manifest.chars)
    const missing = [...new Set(titleText().match(HAN) ?? [])].filter((char) => !covered.has(char))
    expect(missing, `子集里没有：${missing.join('')}——按 src/assets/fonts/subset.py 的说明重裁`).toEqual([])
  })

  it('字母、数字与常用标点也在', () => {
    const covered = new Set(manifest.chars)
    for (const char of 'GomokuLab0123456789 ：，。「」（）·') expect(covered.has(char), char).toBe(true)
  })

  it('样式表里声明了这份字体，并排在标题字体栈的第一位', () => {
    expect(cssSource).toMatch(/@font-face\s*{[^}]*font-family:\s*'Gomoku Lab Title'[^}]*title-serif\.woff2/)
    expect(cssSource).toMatch(/--font-title:\s*'Gomoku Lab Title',/)
    expect(manifest.family).toBe('Gomoku Lab Title')
  })
})
