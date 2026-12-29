import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { preview } from 'vite'

/** 直接等自己这份 dist 绑定成功，只用这个监听器返回的端口，不采信别的进程的 HTTP 200。 */
export async function startPreview() {
  const root = resolve(import.meta.dirname, '..')
  await access(resolve(root, 'dist/index.html'))
  const server = await preview({ root, preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  return { url: server.resolvedUrls.local[0], close: () => server.close() }
}
