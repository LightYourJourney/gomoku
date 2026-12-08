#!/usr/bin/env node
/*
 * 类型压制 / 补名字闸门：`tsconfig.pure.json` 费尽力气把 DOM 类型挡在外面，
 * 但有一批写法能整份解除或绕开它——它们都实测能过 `tsc -p tsconfig.pure.json`、
 * `oxlint --deny-warnings` 与 `check:layers`，所以必须单独查：
 *
 *   - `// @ts-nocheck` 让整份文件不再报任何类型错；`/// <reference lib="dom" />` 把 DOM 库直接拉回来；
 *   - `.d.ts` 或 `declare global` / 顶层 `declare const top: any` 给类型检查器「补」一个全局名字，
 *     运行期却照样取到真的 `window.top`（oxlint 名单里没有的名字都能这样漏）；
 *   - `.mts` / `.cts` 不在 madge 与旧扫描的后缀里，整个文件对闸门不可见；
 *   - 藏在被 import 进来的**非纯文件**（如 `src/lib/coords.ts`）里的 `lib="dom"` 同样会污染整次类型检查。
 *
 * 判据（全部用 TypeScript 自己的 AST / 编译器 API 判，不用逐行正则去猜注释位置）：
 *   1. **纯类型检查的真实文件集**：按 `tsconfig.pure.json` 建 `ts.createProgram`，取 `getSourceFiles()` 里
 *      位于 `src/` 下的**全部**文件（含被 import 进来的 lib / 别的层）——并上四个纯逻辑层目录
 *      （core / ai / learn / analysis，排除测试与 ai/worker.ts、ai/browserEngine.ts 两个外壳）里的全部生产文件，
 *      缩小 tsconfig 的 include 也躲不掉。这批文件里：
 *        - 三斜线指令一律红：`referencedFiles` / `typeReferenceDirectives` / `libReferenceDirectives` /
 *          `hasNoDefaultLib`（都是 AST 属性，不管指令前面有没有块注释）；
 *        - `@ts-nocheck` / `@ts-ignore` / `@ts-expect-error` 一律红（不依赖行首；`@ts-expect-error`
 *          现在全仓零处，2026-11-27 grep 确认，没有需要豁免的合法用法）；
 *        - `.d.ts`、`declare global`、顶层环境声明（`declare const|let|var|function|class|namespace|module|enum`，
 *          含 `export declare …`）一律红：它们不产生运行期代码、只为类型检查器补名字。
 *          仅类型的 `declare interface / type` 补不了名字，不禁。全仓现状为 0 处合法用法（grep 确认）。
 *      程序里出现 `lib.dom` / `lib.webworker` / `lib.scripthost`，或出现 `src/` 之外、也不是 TS 自带库的文件
 *      （node_modules 下的类型包、`../../x.ts` 逃逸），也红——它们是同一类污染的另一条入口。
 *   2. 四个纯逻辑层目录下出现任何 `*.d.ts` / `*.d.mts` / `*.d.cts` 判红（即便没被 import：include 是整目录的，
 *      放进去就是全局声明）。
 *   3. `src` 下出现 `.mts` / `.cts` / `.d.mts` / `.d.cts`（以及 `.js/.jsx/.mjs/.cjs`）一律红：
 *      madge、本脚本、tsconfig 的 include 对它们都有盲区，现状为 0，没有理由放行。
 *   4. `src` 全范围（含测试）禁 `@ts-nocheck`：它会把整个文件从类型检查里摘出去，放哪儿都不该有。
 *      `@ts-ignore` / `@ts-expect-error` 的全局禁令不在本脚本范围。
 *   5. `src` 下非测试代码（**含两个 Worker 外壳**）禁 lint 禁用注释（`oxlint-disable` / `eslint-disable`，
 *      含 `-next-line`、`-line` 与块注释形式）：纯逻辑层与外壳「不碰浏览器全局」有一半只靠 lint 守，
 *      一行注释就整条放过（第八次审查实测四道闸门全绿）。现状 0 处。
 *
 * 用法：`yarn check:suppressions`（在 `yarn gates` 里）。
 */

import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..')
const SRC = resolve(REPO, 'src')
const require = createRequire(import.meta.url)
const ts = require('typescript')

const problems = []
const rel = (file) => relative(REPO, file).split(sep).join('/')
const norm = (file) => resolve(file)
const isUnderSrc = (file) => file.startsWith(SRC + sep)

/** TS 家族源文件（含 .d.ts 与 .mts / .cts）。 */
const TS_FAMILY = /\.(?:[cm]?ts|tsx)$/
/** 声明文件。 */
const DECL_FILE = /\.d\.[cm]?ts$/
/** src 下一律不许出现的后缀：madge / 旧扫描 / tsconfig include 都看不见（或看不全）它们。 */
const BANNED_EXT = /\.(?:d\.)?[cm]ts$|\.[cm]?jsx?$/
/** 纯类型检查里不许出现的 TS 自带库：DOM / Worker / WSH 全局都在这些里。 */
const FORBIDDEN_LIB = /[\\/]typescript[\\/]lib[\\/]lib\.(?:dom|webworker|scripthost)[\w.]*\.d\.ts$/

const SUPPRESSIONS = [
  { label: '@ts-nocheck', re: /@ts-nocheck\b/ },
  { label: '@ts-ignore', re: /@ts-ignore\b/ },
  { label: '@ts-expect-error', re: /@ts-expect-error\b/ },
]

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else if (entry.isFile()) yield path
  }
}

/** 按行扫描文本里的压制注释；行号 1 起算。正则不锚定行首：块注释后面、代码后面都认。 */
function scanText(file, text, patterns) {
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    for (const { label, re } of patterns) {
      if (re.test(lines[i])) problems.push(`${rel(file)}:${i + 1} 出现了 ${label}`)
    }
  }
}

// ---- tsconfig.pure.json 解析 ----
const configPath = resolve(REPO, 'tsconfig.pure.json')
const read = ts.readConfigFile(configPath, ts.sys.readFile)
if (read.error !== undefined) {
  console.error(`✗ 读不了 tsconfig.pure.json：${ts.flattenDiagnosticMessageText(read.error.messageText, '\n')}`)
  process.exit(2)
}
const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, REPO)
const configErrors = parsed.errors.filter((error) => error.category === ts.DiagnosticCategory.Error)
if (configErrors.length > 0) {
  console.error('✗ tsconfig.pure.json 解析报错，闸门不知道要查哪些文件：')
  for (const error of configErrors) console.error(`  - ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`)
  process.exit(2)
}

// ---- 判据 2 / 3 / 4：走一遍 src 全树 ----
const LAYERS = ['core', 'ai', 'learn', 'analysis']
const LAYER_DIRS = LAYERS.map((layer) => resolve(SRC, layer))
const WORKER_SHELLS = new Set([resolve(SRC, 'ai/worker.ts'), resolve(SRC, 'ai/browserEngine.ts')])
const isTest = (file) => /\.test\.tsx?$/.test(file)

let srcFiles = 0
const srcFilesAll = []
for (const file of walk(SRC)) {
  if (!/\.(?:[cm]?[jt]sx?)$/.test(file)) continue // css 等不是源码
  srcFiles += 1
  srcFilesAll.push(file)
  if (BANNED_EXT.test(file)) {
    problems.push(`${rel(file)}：src 下不许有 .mts / .cts / .d.mts / .d.cts / .js 系文件（madge 与本闸门的后缀盲区，失败关闭）`)
  }
  if (DECL_FILE.test(file) && LAYER_DIRS.some((dir) => file.startsWith(dir + sep))) {
    problems.push(`${rel(file)}：纯逻辑层目录下不许有声明文件（.d.ts 能给类型检查器「补」全局名字，绕过 DOM 隔离）`)
  }
}
if (srcFiles === 0) {
  console.error('✗ src 下一个源码文件都没扫到：闸门什么都没查，失败关闭')
  process.exit(2)
}

// ---- 判据 1：纯类型检查的真实文件集 ----
// 根文件 = tsconfig.pure.json 解析出来的 + 四个纯逻辑层目录下所有非测试、非 Worker 外壳的 TS 文件。
// 第二份不是重复：有人把某个目录从 include 里拿掉，纯类型检查会就此漏掉它，这里的固定目录仍会扫。
const pureRoots = new Set(parsed.fileNames.filter((file) => TS_FAMILY.test(file)).map(norm))
for (const dir of LAYER_DIRS) {
  for (const file of walk(dir)) {
    if (!TS_FAMILY.test(file) || isTest(file) || WORKER_SHELLS.has(file)) continue
    pureRoots.add(norm(file))
  }
}
if (pureRoots.size === 0) {
  console.error('✗ 纯逻辑层一个文件都没解析出来：闸门什么都没查，失败关闭')
  process.exit(2)
}
const program = ts.createProgram({ rootNames: [...pureRoots], options: parsed.options })

/** 顶层环境声明：只为类型检查器补名字、不产生运行期代码。仅类型的 interface / type 补不了名字，放过。 */
function ambientProblems(sf) {
  const out = []
  for (const stmt of sf.statements) {
    const mods = ts.canHaveModifiers(stmt) ? (ts.getModifiers(stmt) ?? []) : []
    const declared = mods.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)
    const isGlobalAug = ts.isModuleDeclaration(stmt) && (stmt.flags & ts.NodeFlags.GlobalAugmentation) !== 0
    if (!declared && !isGlobalAug) continue
    if (!isGlobalAug && (ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt))) continue
    const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1
    const kind = ts.isVariableStatement(stmt)
      ? 'declare const / let / var'
      : ts.isFunctionDeclaration(stmt)
        ? 'declare function'
        : ts.isClassDeclaration(stmt)
          ? 'declare class'
          : ts.isEnumDeclaration(stmt)
            ? 'declare enum'
            : ts.isModuleDeclaration(stmt)
              ? 'declare namespace / module'
              : 'declare …'
    out.push({ line, what: isGlobalAug ? 'declare global' : `顶层环境声明（${kind}）` })
  }
  return out
}

let programSrc = 0
const checked = new Set()
for (const sf of program.getSourceFiles()) {
  const file = norm(sf.fileName)
  if (program.isSourceFileDefaultLibrary(sf)) {
    if (FORBIDDEN_LIB.test(file)) {
      problems.push(`纯类型检查把 ${file.split(sep).slice(-1)[0]} 拉进来了：DOM / Worker 全局会重新出现（找谁 \`/// <reference lib\` 了？）`)
    }
    continue
  }
  if (!isUnderSrc(file)) {
    problems.push(
      `纯类型检查拉进了 src 之外的文件：${file.includes(`${sep}node_modules${sep}`) ? file.slice(file.indexOf(`${sep}node_modules${sep}`) + 1) : rel(file)}` +
        '（node_modules 类型包 / 相对路径逃逸都能带进全局声明，失败关闭）',
    )
    continue
  }
  programSrc += 1
  checked.add(file)
  if (isTest(file)) continue // 测试不进纯类型检查；即便被误 import，也由判据 4 管 @ts-nocheck
  const where = (line) => `${rel(file)}:${line}`

  const directive = (list, what) => {
    for (const d of list) {
      const line = sf.getLineAndCharacterOfPosition(d.pos).line + 1
      problems.push(`${where(line)} 出现了三斜线指令 ${what}（${d.fileName}）`)
    }
  }
  directive(sf.referencedFiles, '/// <reference path>')
  directive(sf.typeReferenceDirectives, '/// <reference types>')
  directive(sf.libReferenceDirectives, '/// <reference lib>')
  if (sf.hasNoDefaultLib) problems.push(`${rel(file)} 出现了 /// <reference no-default-lib="true" />`)

  scanText(file, sf.text, SUPPRESSIONS)

  if (sf.isDeclarationFile) {
    problems.push(`${rel(file)}：声明文件进了纯类型检查（.d.ts 能给类型检查器「补」全局名字）`)
  }
  for (const { line, what } of ambientProblems(sf)) {
    problems.push(`${where(line)} 出现了 ${what}：只为类型检查器补名字、运行期照样取真全局，绕过 DOM 隔离`)
  }
}
if (programSrc === 0) {
  console.error('✗ 纯类型检查程序里没有任何 src 文件：闸门什么都没查，失败关闭')
  process.exit(2)
}
for (const file of pureRoots) {
  if (!checked.has(file)) problems.push(`${rel(file)} 是纯逻辑层根文件，却没出现在编译程序里（读不到？失败关闭）`)
}

// ---- 判据 4：src 全范围（含测试）禁 @ts-nocheck ----
for (const file of srcFilesAll) {
  if (!TS_FAMILY.test(file)) continue
  scanText(file, readFileSync(file, 'utf8'), [SUPPRESSIONS[0]])
}

// ---- 判据 5：src 非测试代码禁 lint 禁用注释 ----
const LINT_DISABLE = { label: 'lint 禁用注释（oxlint-disable / eslint-disable）', re: /(?:oxlint|eslint)-disable/ }
for (const file of srcFilesAll) {
  if (!TS_FAMILY.test(file) || isTest(file) || file.startsWith(resolve(SRC, 'test') + sep)) continue
  scanText(file, readFileSync(file, 'utf8'), [LINT_DISABLE])
}

// 同一处可能被「程序内扫描」与「全 src 扫描」各报一次（@ts-nocheck）：去重。
const uniqueProblems = [...new Set(problems)]

if (uniqueProblems.length > 0) {
  console.error(`✗ 类型压制 / 补名字：${uniqueProblems.length} 处`)
  for (const line of uniqueProblems) console.error(`  - ${line}`)
  console.error(
    '  纯逻辑层的 DOM 隔离靠 `tsc -p tsconfig.pure.json`；压制注释、三斜线指令、.d.ts / declare 补名字、' +
      '.mts / .cts 隐身都会把它整份解除或绕开。规则见 AGENTS.md「硬性约束」。',
  )
  process.exit(1)
}
console.log(
  `✓ 类型压制：纯类型检查程序里 src 下 ${programSrc} 个文件（含被 import 进来的非纯文件）` +
    '无三斜线指令 / @ts-nocheck / @ts-ignore / @ts-expect-error / .d.ts / declare 补名字，' +
    `未拉进 lib.dom 或 src 外文件；src 全范围 ${srcFiles} 个文件无 .mts / .cts / .js 系、无 @ts-nocheck，非测试代码无 lint 禁用注释`,
)
