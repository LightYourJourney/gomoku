import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'

/*
 * 包体积门禁（gzip）。两条上限，**只许收紧**：
 *
 * - 入口：`dist/index.html` 引用的入口脚本，加上它 `modulepreload` 的分块——首屏真正要下的 JS。
 *   拆包（阶段 C）之后 `index-*.js` 不再保证只有一个，所以按 `index.html` 认入口，不按文件名。
 * - 总量：`dist/assets` 下全部 JS（含按页加载的分块与 Worker）。防止「把代码挪进分块」
 *   变成无限增长的出口。
 *
 * 2026-11-18 阶段 C 拆包后实测：入口约 98.5 kB、总量约 147.7 kB（构建号写进产物，随提交差几个字节）；上限取实测 + 约 10% 取整到千字节
 * （评估报告 §14 裁定 5 批准的那一次收紧；此前入口上限 135,000 B、没有总量上限）。
 *
 * 2026-12-09 UI 第三轮（0.9.0）：总量上限 162,000 → 166,000 B，所有者裁定。CI 实测 162,186 B，超出 186 B；
 * 加进来的是缩略盘、亏损分布、落子前确认、棋盘材质，合计约 3.2 kB，包里没有可以挪走的大块。
 * 新上限取 CI 实测 + 约 2.4%。入口上限不动。
 *
 * 2026-12-11 UI 第六轮（对战页评审整改）：入口 108,000 → 115,000 B、总量 166,000 → 170,000 B，所有者裁定。
 * 本机实测入口 112,289 B、总量 167,018 B（0.11.0 是 106,466 / 162,229）。大头是 AI 引擎面板的「这一手做成 / 占了什么棋型」：
 * 它在主线程上做一次静态棋型分析，把 `ai/patterns` 带进了主包（约 3.3 kB，Worker 里本来就有一份）；
 * 其余约 2.5 kB 是提示面板的分层与棋型定义、终局「复盘这一局」、新手引导、焦点环与快捷键。
 * 所有者在「只抬预算」与「把棋型计算挪进 Worker」之间选了前者：不动引擎与 Worker 协议。新上限取本机实测 + CI 差值 + 约 1.5%。
 *
 * 2026-12-12 UI 第七轮（对战页复评审整改）：入口 115,000 → 118,000 B、总量 170,000 → 174,000 B，所有者裁定「再抬一次预算」。
 * 两波改动后本机实测入口 114,002 B、总量 168,728 B，按 CI 比本机大约 1 kB 算，CI 上已贴线或超线。
 * 加进来的约 1.7 kB 是「规则与快捷键」浮层、空盘「本局」、终局复盘入口、跳到棋盘、横屏 AI 一句、设置可见检测，以及棋谱纸与棋罐。
 * 新上限取本机实测 + CI 差值 + 约 2.5%，给第七轮的评审修补留一点余地。
 *
 * 2027-01-02 UI 第九轮第一版（手感）：总量 174,000 → 178,000 B，入口不动。所有者裁定这一轮（两版合计）总量可以到
 * 190,000 B、入口仍是 118,000 B；第一版只抬到用得着的数，第二版不够时再抬。
 * 把 `ai/patterns` 从主包里拿出来之后，本机实测入口 114,214 B（上一版 115,365 B）、总量 173,379 B（上一版 172,046 B），
 * 按 CI 比本机大约 1 kB 算已经超线。加进来的是按住瞄准、连续冲四走完与演示、敲木盘的声音。新上限取本机实测 + CI 差值 + 约 2%。
 *
 * **本机读数比 CI 小约 1 kB**（同一份代码：这台 arm64 Mac 161,127 B，CI 的 x64 Linux 162,186 B；0.8.0 时是 157,958 对 158,950）——
 * 两边的 zlib 压出来不一样大。所以本机绿不等于 CI 绿：离上限不到 1.5 kB 时以 CI 为准。
 */
const ENTRY_LIMIT = 118_000
const TOTAL_LIMIT = 178_000
const dir = 'dist'

let html
try {
  html = readFileSync(`${dir}/index.html`, 'utf8')
} catch {
  console.error(`✗ 找不到 ${dir}/index.html；先运行 yarn build`)
  process.exit(1)
}

// 逐个标签取属性，不依赖属性顺序：顺序一变就漏算 modulepreload，门禁会悄悄放宽。
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
const scripts = [...html.matchAll(/<script\b[^>]*>/g)]
  .map(([tag]) => tag)
  .filter((tag) => attr(tag, 'type') === 'module')
  .map((tag) => attr(tag, 'src'))
const preloads = [...html.matchAll(/<link\b[^>]*>/g)]
  .map(([tag]) => tag)
  .filter((tag) => attr(tag, 'rel') === 'modulepreload')
  .map((tag) => attr(tag, 'href'))
if ([...scripts, ...preloads].some((url) => url === undefined)) {
  console.error('✗ index.html 里有缺地址的入口脚本或 modulepreload')
  process.exit(1)
}
if (scripts.length !== 1) {
  console.error(`✗ 期望 index.html 里恰好一个入口脚本，实际 ${scripts.length} 个`)
  process.exit(1)
}

/** `index.html` 里的地址 → `dist` 下的文件。地址带部署前缀（`VITE_BASE`）时只取 `assets/` 之后的部分。 */
const fileOf = (url) => {
  const at = url.indexOf('assets/')
  if (at === -1) {
    console.error(`✗ 认不出的脚本地址：${url}`)
    process.exit(1)
  }
  return `${dir}/${url.slice(at)}`
}
const gzipOf = (file) => gzipSync(readFileSync(file)).length

const entryFiles = [...scripts, ...preloads].map(fileOf)
const entry = entryFiles.reduce((sum, file) => sum + gzipOf(file), 0)
const all = readdirSync(`${dir}/assets`).filter((name) => name.endsWith('.js'))
const total = all.reduce((sum, name) => sum + gzipOf(`${dir}/assets/${name}`), 0)

let failed = false
if (entry > ENTRY_LIMIT) {
  console.error(`✗ 入口 JS gzip ${entry} B 超过预算 ${ENTRY_LIMIT} B（${entryFiles.join('、')}）`)
  failed = true
}
if (total > TOTAL_LIMIT) {
  console.error(`✗ 全部 JS gzip ${total} B 超过预算 ${TOTAL_LIMIT} B（${all.length} 个文件）`)
  failed = true
}
// 让生产包携带第三方声明，且必须是当前安装版本的完整许可证；不能只看文件名或 MIT 字样。
const require = createRequire(import.meta.url)
try {
  const notices = readFileSync(`${dir}/THIRD_PARTY_NOTICES.txt`, 'utf8').replaceAll('\r\n', '\n')
  for (const name of ['react', 'react-dom', 'scheduler', 'zustand', 'tailwindcss', 'vite']) {
    const from = name === 'scheduler' ? createRequire(require.resolve('react-dom')) : require
    const manifest = from.resolve(`${name}/package.json`)
    const { version } = JSON.parse(readFileSync(manifest, 'utf8'))
    const file = name === 'vite' ? 'LICENSE.md' : 'LICENSE'
    const full = readFileSync(join(dirname(manifest), file), 'utf8').trim().replaceAll('\r\n', '\n')
    // 浏览器收到的是 Vite 的运行时辅助代码，不是命令行工具内打包的所有依赖。
    const license = name === 'vite' ? full.split('\n# Licenses of bundled dependencies')[0].trim() : full
    if (!license || !notices.includes(`## ${name} - ${version} (MIT)\n\n${license}`)) {
      console.error(`✗ THIRD_PARTY_NOTICES.txt 缺少 ${name}@${version} 的完整许可声明`)
      failed = true
    }
  }
} catch (error) {
  console.error(`✗ 读不到第三方许可声明：${error.message}`)
  failed = true
}
if (failed) process.exit(1)
console.log(`✓ 入口 JS gzip ${entry} B ≤ ${ENTRY_LIMIT} B（${entryFiles.length} 个文件）；全部 JS ${total} B ≤ ${TOTAL_LIMIT} B（${all.length} 个文件）`)
