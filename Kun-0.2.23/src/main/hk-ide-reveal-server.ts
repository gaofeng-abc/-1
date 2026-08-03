import { createServer, type Server, type ServerResponse } from 'node:http'
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const HK_IDE_REVEAL_READY_FILE_ENV = 'HK_IDE_REVEAL_READY_FILE'
export const HK_IDE_REVEAL_TOKEN_ENV = 'HK_IDE_REVEAL_TOKEN'

export interface HkIdeRevealEndpoint {
  baseUrl: string
  token: string
}

export interface HkIdeRevealServer {
  stop: () => void
}

export function startHkIdeRevealServer(
  reveal: () => void,
  env: NodeJS.ProcessEnv = process.env
): HkIdeRevealServer | null {
  const readyFile = env[HK_IDE_REVEAL_READY_FILE_ENV]
  const token = env[HK_IDE_REVEAL_TOKEN_ENV]
  if (!readyFile || !token) return null

  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    if (request.headers.authorization !== `Bearer ${token}`) {
      sendText(response, 401, 'unauthorized')
      return
    }

    if (request.method === 'GET' && pathname === '/health') {
      sendText(response, 200, 'ok')
      return
    }

    if (request.method === 'POST' && pathname === '/reveal') {
      reveal()
      sendText(response, 200, 'revealed')
      return
    }

    sendText(response, 404, 'not found')
  })

  server.listen(0, '127.0.0.1', () => {
    const address = server.address()
    if (!address || typeof address === 'string') return
    try {
      mkdirSync(dirname(readyFile), { recursive: true })
      writeFileSync(
        readyFile,
        JSON.stringify({
          baseUrl: `http://127.0.0.1:${address.port}`,
          token
        } satisfies HkIdeRevealEndpoint),
        'utf8'
      )
    } catch (error) {
      console.warn('[kun-gui] failed to publish HK IDE reveal endpoint:', error)
    }
  })

  server.on('error', (error) => {
    console.warn('[kun-gui] HK IDE reveal server failed:', error)
  })

  return {
    stop: () => {
      closeServer(server)
      safeUnlink(readyFile)
    }
  }
}

function sendText(response: ServerResponse, statusCode: number, body: string): void {
  response.writeHead(statusCode, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store'
  })
  response.end(body)
}

function closeServer(server: Server): void {
  try {
    server.close()
  } catch {
    // The process is already exiting or the server never finished listening.
  }
}

function safeUnlink(path: string): void {
  try {
    unlinkSync(path)
  } catch {
    // Stale ready files are harmless because each launch uses a new token.
  }
}
