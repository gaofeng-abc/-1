import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

type BridgeResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string; diagnostics?: unknown } };

export interface KunIdeBridgeHandlers {
  getCurrentProject(): Promise<{ projectPath: string }>;
  openProject(projectPath: string): Promise<BridgeResult<unknown>>;
  showProjectLocation(projectPath: string): Promise<BridgeResult<unknown>>;
  buildProject(projectPath: string): Promise<BridgeResult<unknown>>;
  programMtp(projectPath: string): Promise<BridgeResult<unknown>>;
  programOffline(projectPath: string): Promise<BridgeResult<unknown>>;
  resetTarget(projectPath: string): Promise<BridgeResult<unknown>>;
}

export interface KunIdeBridgeStatus {
  baseUrl: string;
  token: string;
}

export class KunIdeBridgeServer {
  private readonly handlers: KunIdeBridgeHandlers;
  private server: Server | null = null;
  private status: KunIdeBridgeStatus | null = null;

  constructor(handlers: KunIdeBridgeHandlers) {
    this.handlers = handlers;
  }

  async start(): Promise<KunIdeBridgeStatus> {
    if (this.status) return this.status;

    const token = randomBytes(24).toString('hex');
    const server = createServer((request, response) => {
      void this.handleRequest(request, response, token);
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });

    const address = server.address() as AddressInfo;
    this.server = server;
    this.status = {
      baseUrl: `http://127.0.0.1:${address.port}`,
      token
    };
    return this.status;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.status = null;
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse, token: string): Promise<void> {
    setCorsHeaders(response);
    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }

    if (request.headers.authorization !== `Bearer ${token}`) {
      writeJson(response, 401, { ok: false, error: { code: 'KUN_IDE_UNAUTHORIZED', message: 'Invalid IDE bridge token.' } });
      return;
    }

    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    try {
      if (request.method === 'GET' && url.pathname === '/health') {
        writeJson(response, 200, { ok: true, value: { service: 'hk64s8x-ide-bridge' } });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/ide/current-project') {
        writeJson(response, 200, { ok: true, value: await this.handlers.getCurrentProject() });
        return;
      }

      const body = await readJsonBody(request);
      const projectPath = typeof body.projectPath === 'string' ? body.projectPath : '';
      if (!projectPath) {
        writeJson(response, 400, {
          ok: false,
          error: { code: 'KUN_IDE_PROJECT_PATH_REQUIRED', message: 'projectPath is required.' }
        });
        return;
      }

      if (request.method === 'POST' && url.pathname === '/ide/open-project') {
        writeJson(response, 200, await this.handlers.openProject(projectPath));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/ide/show-project-location') {
        writeJson(response, 200, await this.handlers.showProjectLocation(projectPath));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/ide/build-project') {
        writeJson(response, 200, await this.handlers.buildProject(projectPath));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/ide/program-mtp') {
        writeJson(response, 200, await this.handlers.programMtp(projectPath));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/ide/program-offline') {
        writeJson(response, 200, await this.handlers.programOffline(projectPath));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/ide/reset-target') {
        writeJson(response, 200, await this.handlers.resetTarget(projectPath));
        return;
      }

      writeJson(response, 404, { ok: false, error: { code: 'KUN_IDE_ROUTE_NOT_FOUND', message: url.pathname } });
    } catch (error) {
      writeJson(response, 500, {
        ok: false,
        error: {
          code: 'KUN_IDE_BRIDGE_FAILED',
          message: error instanceof Error ? error.message : 'Unknown IDE bridge error.'
        }
      });
    }
  }
}

function setCorsHeaders(response: ServerResponse): void {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
}

function writeJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
}
