import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('基线引用的归档自身必须能原样通过同一门禁', () => {
  const baseline = JSON.parse(readFileSync('bench/baseline.json', 'utf8')) as {
    artifact: string
    provenance: { sha256: string }
  }
  const artifact = join('bench', baseline.artifact)
  expect(createHash('sha256').update(readFileSync(artifact)).digest('hex')).toBe(baseline.provenance.sha256)
  expect(() => execFileSync(process.execPath, ['bench/gate.mjs', '--current', artifact], { stdio: 'pipe' })).not.toThrow()
})
