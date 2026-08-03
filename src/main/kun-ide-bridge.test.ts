import { afterEach, describe, expect, it, vi } from 'vitest';
import { KunIdeBridgeServer } from './kun-ide-bridge';

const servers: KunIdeBridgeServer[] = [];

afterEach(async () => {
  await Promise.all(servers.map((server) => server.stop()));
  servers.length = 0;
});

describe('Kun IDE bridge server', () => {
  it('requires the bridge token', async () => {
    const server = new KunIdeBridgeServer(createHandlers());
    servers.push(server);
    const status = await server.start();

    const response = await fetch(`${status.baseUrl}/ide/current-project`);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'KUN_IDE_UNAUTHORIZED'
      }
    });
  });

  it('returns the current IDE project to Kun', async () => {
    const server = new KunIdeBridgeServer(createHandlers({ currentProjectPath: 'D:/Demo/Demo.hkproj' }));
    servers.push(server);
    const status = await server.start();

    const response = await fetch(`${status.baseUrl}/ide/current-project`, {
      headers: { Authorization: `Bearer ${status.token}` }
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      value: {
        projectPath: 'D:/Demo/Demo.hkproj'
      }
    });
  });

  it('delegates project actions to IDE handlers', async () => {
    const handlers = createHandlers();
    const server = new KunIdeBridgeServer(handlers);
    servers.push(server);
    const status = await server.start();

    const response = await fetch(`${status.baseUrl}/ide/show-project-location`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${status.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ projectPath: 'D:/Demo/Demo.hkproj' })
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      value: {
        code: 'LOCATION_OK'
      }
    });
    expect(handlers.showProjectLocation).toHaveBeenCalledWith('D:/Demo/Demo.hkproj');
  });

  it('rejects action requests without a project path', async () => {
    const server = new KunIdeBridgeServer(createHandlers());
    servers.push(server);
    const status = await server.start();

    const response = await fetch(`${status.baseUrl}/ide/program-mtp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${status.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({})
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'KUN_IDE_PROJECT_PATH_REQUIRED'
      }
    });
  });
});

function createHandlers(options: { currentProjectPath?: string } = {}) {
  return {
    getCurrentProject: vi.fn(async () => ({ projectPath: options.currentProjectPath ?? '' })),
    openProject: vi.fn(async (projectPath: string) => ({ ok: true as const, value: { projectPath } })),
    showProjectLocation: vi.fn(async (projectPath: string) => ({ ok: true as const, value: { projectPath, code: 'LOCATION_OK' } })),
    buildProject: vi.fn(async (projectPath: string) => ({ ok: true as const, value: { projectPath, code: 'BUILD_OK' } })),
    programMtp: vi.fn(async (projectPath: string) => ({ ok: true as const, value: { projectPath, code: 'FLASH_OK' } })),
    programOffline: vi.fn(async (projectPath: string) => ({ ok: true as const, value: { projectPath, code: 'OFFLINE_OK' } })),
    resetTarget: vi.fn(async (projectPath: string) => ({ ok: true as const, value: { projectPath, code: 'RESET_OK' } }))
  };
}
