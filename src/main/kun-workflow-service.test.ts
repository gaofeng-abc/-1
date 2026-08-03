import { describe, expect, it, vi } from 'vitest';
import { decideKunWorkflowApproval, runKunWorkflow } from './kun-workflow-service';

describe('Kun workflow service', () => {
  it('creates a Kun thread and starts a turn with IDE project workflow context', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith('/v1/threads')) {
        return jsonResponse({
          id: 'thread-1',
          title: 'HK64S8x IDE workflow',
          workspace: 'D:/Project/Demo',
          model: 'gpt-5',
          mode: 'agent',
          status: 'idle',
          approvalPolicy: 'on-request',
          sandboxMode: 'workspace-write',
          relation: 'primary',
          createdAt: '2026-07-09T00:00:00.000Z',
          updatedAt: '2026-07-09T00:00:00.000Z',
          turns: []
        }, 201);
      }
      if (url.endsWith('/v1/threads/thread-1/turns')) {
        return jsonResponse({
          threadId: 'thread-1',
          turnId: 'turn-1',
          userMessageItemId: 'item-1'
        }, 202);
      }
      if (url.endsWith('/v1/threads/thread-1/events?since_seq=0')) {
        return sseResponse([
          {
            kind: 'turn_completed',
            seq: 2,
            timestamp: '2026-07-09T00:00:01.000Z',
            threadId: 'thread-1',
            turnId: 'turn-1',
            status: 'completed'
          }
        ]);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await runKunWorkflow({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo',
      mode: 'modify-project',
      prompt: 'Change the timer period.',
      automation: {
        openProject: true,
        build: true,
        flash: false
      },
      fetchImpl
    });

    expect(result).toMatchObject({
      ok: true,
      code: 'KUN_WORKFLOW_COMPLETED',
      threadId: 'thread-1',
      turnId: 'turn-1',
      projectPath: 'D:/Project/Demo/Demo.hkproj'
    });
    expect(calls).toHaveLength(4);
    expect(calls[0].url).toBe('http://127.0.0.1:18899/v1/threads');
    expect(calls[0].init.headers).toMatchObject({
      authorization: 'Bearer dev-token',
      'content-type': 'application/json'
    });
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({
      title: 'HK64S8x IDE workflow: Demo',
      workspace: 'D:/Project/Demo',
      mode: 'agent',
      approvalPolicy: 'on-request',
      sandboxMode: 'workspace-write'
    });
    expect(calls[1].url).toBe('http://127.0.0.1:18899/v1/threads/thread-1/turns');
    expect(JSON.parse(String(calls[1].init.body))).toMatchObject({
      prompt: expect.stringContaining('\u6a21\u5f0f\uff1amodify-project'),
      approvalPolicy: 'on-request',
      sandboxMode: 'workspace-write',
      disableUserInput: true
    });
    expect(String(calls[1].init.body)).toContain('Change the timer period.');
    expect(String(calls[1].init.body)).toContain('\u81ea\u52a8\u7f16\u8bd1\uff1atrue');
    expect(String(calls[1].init.body)).toContain('\u81ea\u52a8\u70e7\u5f55\uff1afalse');
    expect(String(calls[1].init.body)).toContain('\u5f3a\u5236 HK64S103 \u4ee3\u7801\u751f\u6210\u89c4\u5219\uff1a');
    expect(String(calls[1].init.body)).toContain('\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002');
    expect(String(calls[1].init.body)).toContain('\u53ef\u89c1\u8f93\u51fa\u8bed\u8a00\u89c4\u5219\uff1a');
    expect(String(calls[1].init.body)).toContain('4 \u4e2a\u53ef\u70b9\u51fb\u9009\u9879');
    expect(String(calls[1].init.body)).toContain('request_user_input');
    expect(String(calls[1].init.body)).not.toContain('STM32F103_TARGET_REQUIRED');
    expect(calls[2].url).toBe('http://127.0.0.1:18899/v1/threads/thread-1/events?since_seq=0');
    expect(calls[2].init.headers).toMatchObject({
      authorization: 'Bearer dev-token',
      accept: 'text/event-stream'
    });
    expect(calls[3].url).toBe('http://127.0.0.1:18899/v1/threads/thread-1/turns/turn-1');
  });

  it('summarizes changed files from completed Kun turn items', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith('/v1/threads')) return jsonResponse({ id: 'thread-1' }, 201);
      if (url.endsWith('/v1/threads/thread-1/turns')) {
        return jsonResponse({
          threadId: 'thread-1',
          turnId: 'turn-1',
          userMessageItemId: 'item-1'
        }, 202);
      }
      if (url.endsWith('/v1/threads/thread-1/events?since_seq=0')) {
        return sseResponse([
          {
            kind: 'turn_completed',
            seq: 2,
            timestamp: '2026-07-09T00:00:01.000Z',
            threadId: 'thread-1',
            turnId: 'turn-1',
            status: 'completed'
          }
        ]);
      }
      if (url.endsWith('/v1/threads/thread-1/turns/turn-1')) {
        return jsonResponse({
          id: 'turn-1',
          threadId: 'thread-1',
          status: 'completed',
          prompt: 'Change timer code.',
          createdAt: '2026-07-09T00:00:00.000Z',
          steering: [],
          items: [
            {
              id: 'item-write',
              turnId: 'turn-1',
              threadId: 'thread-1',
              role: 'tool',
              status: 'completed',
              createdAt: '2026-07-09T00:00:01.000Z',
              kind: 'tool_result',
              toolName: 'edit',
              callId: 'call-edit',
              toolKind: 'file_change',
              output: {
                relative_path: 'src/main.c',
                diff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n'
              },
              isError: false
            },
            {
              id: 'item-doc',
              turnId: 'turn-1',
              threadId: 'thread-1',
              role: 'tool',
              status: 'completed',
              createdAt: '2026-07-09T00:00:02.000Z',
              kind: 'tool_result',
              toolName: 'write',
              callId: 'call-doc',
              toolKind: 'file_change',
              output: {
                path: 'docs/notes.md'
              },
              isError: false
            }
          ],
          attachmentIds: [],
          activeSkillIds: [],
          injectedMemoryIds: [],
          injectedMemorySummaries: [],
          injectedInstructionSources: []
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await runKunWorkflow({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo',
      mode: 'modify-project',
      prompt: 'Change timer code.',
      automation: {
        openProject: true,
        build: true,
        flash: false
      },
      fetchImpl
    });

    expect(result).toMatchObject({
      ok: true,
      changedFiles: [
        {
          path: 'src/main.c',
          toolName: 'edit',
          diff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n'
        },
        {
          path: 'docs/notes.md',
          toolName: 'write'
        }
      ],
      reviewDiff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n'
    });
    expect(calls.at(-1)?.url).toBe('http://127.0.0.1:18899/v1/threads/thread-1/turns/turn-1');
  });

  it('returns a failed result when Kun emits a turn failure event', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      if (url.endsWith('/v1/threads')) return jsonResponse({ id: 'thread-1' }, 201);
      if (url.endsWith('/v1/threads/thread-1/turns')) {
        return jsonResponse({
          threadId: 'thread-1',
          turnId: 'turn-1',
          userMessageItemId: 'item-1'
        }, 202);
      }
      if (url.endsWith('/v1/threads/thread-1/events?since_seq=0')) {
        return sseResponse([
          {
            kind: 'turn_failed',
            seq: 2,
            timestamp: '2026-07-09T00:00:01.000Z',
            threadId: 'thread-1',
            turnId: 'turn-1',
            status: 'failed',
            message: 'Model provider unavailable.'
          }
        ]);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await runKunWorkflow({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo',
      mode: 'modify-project',
      prompt: 'Change the timer period.',
      automation: {
        openProject: true,
        build: true,
        flash: false
      },
      fetchImpl
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_WORKFLOW_TURN_FAILED',
      message: 'Model provider unavailable.',
      projectPath: 'D:/Project/Demo/Demo.hkproj'
    });
  });

  it('returns an approval-required result when Kun requests write approval', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      if (url.endsWith('/v1/threads')) return jsonResponse({ id: 'thread-1' }, 201);
      if (url.endsWith('/v1/threads/thread-1/turns')) {
        return jsonResponse({
          threadId: 'thread-1',
          turnId: 'turn-1',
          userMessageItemId: 'item-1'
        }, 202);
      }
      if (url.endsWith('/v1/threads/thread-1/events?since_seq=0')) {
        return sseResponse([
          {
            kind: 'approval_requested',
            seq: 2,
            timestamp: '2026-07-09T00:00:01.000Z',
            threadId: 'thread-1',
            turnId: 'turn-1',
            approvalId: 'approval-1',
            toolName: 'write_file',
            status: 'pending',
            summary: 'Write src/main.c'
          }
        ]);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await runKunWorkflow({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo',
      mode: 'modify-project',
      prompt: 'Change the timer period.',
      automation: {
        openProject: true,
        build: true,
        flash: false
      },
      fetchImpl
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_WORKFLOW_APPROVAL_REQUIRED',
      message: 'Kun workflow requires approval for write_file: Write src/main.c',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      approval: {
        approvalId: 'approval-1',
        toolName: 'write_file',
        summary: 'Write src/main.c'
      }
    });
  });

  it('summarizes approval write arguments for pre-approval review', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      if (url.endsWith('/v1/threads')) return jsonResponse({ id: 'thread-1' }, 201);
      if (url.endsWith('/v1/threads/thread-1/turns')) {
        return jsonResponse({
          threadId: 'thread-1',
          turnId: 'turn-1',
          userMessageItemId: 'item-1'
        }, 202);
      }
      if (url.endsWith('/v1/threads/thread-1/events?since_seq=0')) {
        return sseResponse([
          {
            kind: 'approval_requested',
            seq: 2,
            timestamp: '2026-07-09T00:00:01.000Z',
            threadId: 'thread-1',
            turnId: 'turn-1',
            approvalId: 'approval-1',
            toolName: 'edit',
            status: 'pending',
            summary:
              'Run edit(path="src/main.c", diff="--- a/src/main.c\\n+++ b/src/main.c\\n@@\\n-old\\n+new\\n")'
          }
        ]);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await runKunWorkflow({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo',
      mode: 'modify-project',
      prompt: 'Change the timer period.',
      automation: {
        openProject: true,
        build: true,
        flash: false
      },
      fetchImpl
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_WORKFLOW_APPROVAL_REQUIRED',
      approval: {
        approvalId: 'approval-1',
        toolName: 'edit',
        changedFiles: [
          {
            path: 'src/main.c',
            toolName: 'edit',
            diff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n'
          }
        ],
        reviewDiff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n'
      }
    });
  });

  it('returns a validation failure without contacting Kun when prompt is empty', async () => {
    const fetchImpl = vi.fn();

    const result = await runKunWorkflow({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo',
      mode: 'new-project',
      prompt: '   ',
      automation: {
        openProject: true,
        build: true,
        flash: true
      },
      fetchImpl
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_WORKFLOW_PROMPT_EMPTY'
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('allows a pending Kun approval and waits for the turn to complete', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith('/v1/approvals/approval-1')) {
        return jsonResponse({
          approvalId: 'approval-1',
          decision: 'allow',
          status: 'allowed'
        });
      }
      if (url.endsWith('/v1/threads/thread-1/events?since_seq=0')) {
        return sseResponse([
          {
            kind: 'turn_completed',
            seq: 3,
            timestamp: '2026-07-09T00:00:02.000Z',
            threadId: 'thread-1',
            turnId: 'turn-1',
            status: 'completed'
          }
        ]);
      }
      if (url.endsWith('/v1/threads/thread-1/turns/turn-1')) {
        return jsonResponse({
          id: 'turn-1',
          threadId: 'thread-1',
          status: 'completed',
          prompt: 'Change timer code.',
          createdAt: '2026-07-09T00:00:00.000Z',
          steering: [],
          items: [
            {
              id: 'item-write',
              turnId: 'turn-1',
              threadId: 'thread-1',
              role: 'tool',
              status: 'completed',
              createdAt: '2026-07-09T00:00:01.000Z',
              kind: 'tool_result',
              toolName: 'write',
              callId: 'call-write',
              toolKind: 'file_change',
              output: { relative_path: 'src/main.c' },
              isError: false
            }
          ],
          attachmentIds: [],
          activeSkillIds: [],
          injectedMemoryIds: [],
          injectedMemorySummaries: [],
          injectedInstructionSources: []
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await decideKunWorkflowApproval({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1',
      approvalId: 'approval-1',
      decision: 'allow',
      fetchImpl
    });

    expect(result).toMatchObject({
      ok: true,
      code: 'KUN_WORKFLOW_COMPLETED',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1'
    });
    expect(result.ok && result.changedFiles).toEqual([
      {
        path: 'src/main.c',
        toolName: 'write'
      }
    ]);
    expect(calls[0].url).toBe('http://127.0.0.1:18899/v1/approvals/approval-1');
    expect(calls[0].init.headers).toMatchObject({
      authorization: 'Bearer dev-token',
      'content-type': 'application/json'
    });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ decision: 'allow' });
  });

  it('denies a pending Kun approval without waiting for more events', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      if (url.endsWith('/v1/approvals/approval-1')) {
        return jsonResponse({
          approvalId: 'approval-1',
          decision: 'deny',
          status: 'denied'
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await decideKunWorkflowApproval({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1',
      approvalId: 'approval-1',
      decision: 'deny',
      reason: 'User rejected write.',
      fetchImpl
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_WORKFLOW_APPROVAL_DENIED',
      message: 'Kun workflow approval denied.',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1'
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function sseResponse(events: unknown[]): Response {
  const body = events
    .map((event) => `event: ${(event as { kind?: string }).kind ?? 'message'}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' }
  });
}
