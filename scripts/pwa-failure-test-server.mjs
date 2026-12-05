import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'

const root = resolve('dist')
let release
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}
createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname
  if (pathname === '/__e2e/blocked') {
    response.writeHead(release ? 200 : 503).end()
    return
  }
  if (pathname === '/__e2e/fail') {
    release?.()
    response.end('ok')
    return
  }
  if (pathname.startsWith('/tools/assets/json-formatter-')) {
    await new Promise((resolvePromise) => {
      release = resolvePromise
    })
    response.writeHead(503).end('Test failure')
    return
  }
  const relative = pathname.replace(/^\/tools\/?/, '') || 'index.html'
  const file = resolve(root, relative)
  if (!file.startsWith(root + sep)) {
    response.writeHead(403).end()
    return
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error('not a file')
    response.setHeader(
      'Content-Type',
      types[extname(file)] || 'application/octet-stream',
    )
    createReadStream(file).pipe(response)
  } catch {
    response.writeHead(404).end()
  }
}).listen(3003, '127.0.0.1', () =>
  console.log('PWA failure test server listening on 3003'),
)
