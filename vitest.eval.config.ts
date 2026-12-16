import { defineConfig } from 'vitest/config'

/**
 * Phase 13A 统一评测入口（`yarn eval`）。
 *
 * 与 `yarn test` 分开：战术/搜索质量/性能/配对赛会跑真实搜索与完整对局，
 * 耗时从几十秒到数十分钟。评测器自身的单元测试在 bench/eval 下的 *.test.ts，
 * 由 `yarn test` 每次执行（见 `vite.config.ts` 的 `include`）。
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['bench/eval/run.ts'],
    disableConsoleIntercept: true,
    testTimeout: 30 * 60_000,
    hookTimeout: 60_000,
  },
})
