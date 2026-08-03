import { dirname } from 'node:path';
import { formatKunGenerationPolicy } from '../shared/kun-generation-policy';

export type KunWorkflowMode = 'new-project' | 'modify-project';

export interface KunWorkflowAutomation {
  openProject: boolean;
  build: boolean;
  flash: boolean;
}

export interface KunWorkflowRequest {
  baseUrl: string;
  runtimeToken: string;
  projectPath: string;
  projectName: string;
  mode: KunWorkflowMode;
  prompt: string;
  automation: KunWorkflowAutomation;
  model?: string;
  fetchImpl?: typeof fetch;
}

export interface KunWorkflowApprovalDecisionRequest {
  baseUrl: string;
  runtimeToken: string;
  projectPath: string;
  threadId: string;
  turnId: string;
  approvalId: string;
  decision: 'allow' | 'deny';
  reason?: string;
  fetchImpl?: typeof fetch;
}

export type KunWorkflowResult =
  | {
      ok: true;
      code: 'KUN_WORKFLOW_COMPLETED';
      message: string;
      projectPath: string;
      threadId: string;
      turnId: string;
      changedFiles: KunWorkflowChangedFile[];
      reviewDiff?: string;
      logLines: string[];
    }
  | {
      ok: false;
      code:
        | 'KUN_WORKFLOW_PROMPT_EMPTY'
        | 'KUN_WORKFLOW_HTTP_FAILED'
        | 'KUN_WORKFLOW_TURN_FAILED'
        | 'KUN_WORKFLOW_APPROVAL_REQUIRED'
        | 'KUN_WORKFLOW_APPROVAL_DENIED';
      message: string;
      projectPath: string;
      threadId?: string;
      turnId?: string;
      approval?: KunWorkflowApproval;
      logLines: string[];
    };

export interface KunWorkflowApproval {
  approvalId: string;
  toolName: string;
  summary?: string;
  changedFiles?: KunWorkflowChangedFile[];
  reviewDiff?: string;
}

export interface KunWorkflowChangedFile {
  path: string;
  toolName: string;
  diff?: string;
}

export interface KunWorkflowTurnSummary {
  changedFiles: KunWorkflowChangedFile[];
  reviewDiff?: string;
}

interface KunThreadResponse {
  id: string;
}

interface KunStartTurnResponse {
  turnId: string;
}

type KunTerminalTurnEvent =
  | { ok: true; message: string }
  | { ok: false; kind: 'failed'; message: string }
  | { ok: false; kind: 'approval-required'; message: string; approval: KunWorkflowApproval };

export async function runKunWorkflow(request: KunWorkflowRequest): Promise<KunWorkflowResult> {
  const prompt = request.prompt.trim();
  if (!prompt) {
    return {
      ok: false,
      code: 'KUN_WORKFLOW_PROMPT_EMPTY',
      message: 'Kun workflow prompt is empty.',
      projectPath: request.projectPath,
      logLines: ['[ai] Kun workflow prompt is empty.']
    };
  }

  const fetchRuntime = request.fetchImpl ?? fetch;
  const workspace = dirname(request.projectPath).replace(/\\/g, '/');

  try {
    const thread = await postKunJson<KunThreadResponse>(request, '/v1/threads', {
      title: `HK64S8x IDE workflow: ${request.projectName}`,
      workspace,
      model: request.model ?? 'gpt-5',
      mode: 'agent',
      approvalPolicy: 'on-request',
      sandboxMode: 'workspace-write'
    }, fetchRuntime);

    const turn = await postKunJson<KunStartTurnResponse>(
      request,
      `/v1/threads/${encodeURIComponent(thread.id)}/turns`,
      {
        prompt: formatKunWorkflowPrompt(request, prompt),
        approvalPolicy: 'on-request',
        sandboxMode: 'workspace-write',
        disableUserInput: true
      },
      fetchRuntime
    );

    const terminal = await waitForKunTurnTerminalEvent(request, thread.id, turn.turnId, fetchRuntime);
    if (!terminal.ok) {
      if (terminal.kind === 'approval-required') {
        return {
          ok: false,
          code: 'KUN_WORKFLOW_APPROVAL_REQUIRED',
          message: terminal.message,
          projectPath: request.projectPath,
          threadId: thread.id,
          turnId: turn.turnId,
          approval: terminal.approval,
          logLines: [
            `[ai] Kun workflow thread ${thread.id} created.`,
            `[ai] ${terminal.message}`
          ]
        };
      }

      return {
        ok: false,
        code: 'KUN_WORKFLOW_TURN_FAILED',
        message: terminal.message,
        projectPath: request.projectPath,
        threadId: thread.id,
        turnId: turn.turnId,
        logLines: [
          `[ai] Kun workflow thread ${thread.id} created.`,
          `[ai] Kun workflow turn ${turn.turnId} failed: ${terminal.message}`
        ]
      };
    }

    const summary = await getKunTurnSummary(request, thread.id, turn.turnId, fetchRuntime);

    return {
      ok: true,
      code: 'KUN_WORKFLOW_COMPLETED',
      message: terminal.message,
      projectPath: request.projectPath,
      threadId: thread.id,
      turnId: turn.turnId,
      changedFiles: summary.changedFiles,
      ...(summary.reviewDiff ? { reviewDiff: summary.reviewDiff } : {}),
      logLines: [
        `[ai] Kun workflow thread ${thread.id} created.`,
        `[ai] Kun workflow turn ${turn.turnId} completed.`,
        ...formatKunTurnSummaryLogLines(summary)
      ]
    };
  } catch (error) {
    return {
      ok: false,
      code: 'KUN_WORKFLOW_HTTP_FAILED',
      message: error instanceof Error ? error.message : 'Kun workflow HTTP request failed.',
      projectPath: request.projectPath,
      logLines: [
        `[ai] ${error instanceof Error ? error.message : 'Kun workflow HTTP request failed.'}`
      ]
    };
  }
}

export async function decideKunWorkflowApproval(
  request: KunWorkflowApprovalDecisionRequest
): Promise<KunWorkflowResult> {
  const fetchRuntime = request.fetchImpl ?? fetch;

  try {
    await postKunJson<{ approvalId: string; decision: string; status: string }>(
      request,
      `/v1/approvals/${encodeURIComponent(request.approvalId)}`,
      {
        decision: request.decision,
        ...(request.reason ? { reason: request.reason } : {})
      },
      fetchRuntime
    );

    if (request.decision === 'deny') {
      return {
        ok: false,
        code: 'KUN_WORKFLOW_APPROVAL_DENIED',
        message: 'Kun workflow approval denied.',
        projectPath: request.projectPath,
        threadId: request.threadId,
        turnId: request.turnId,
        logLines: ['[ai] Kun workflow approval denied.']
      };
    }

    const terminal = await waitForKunTurnTerminalEvent(request, request.threadId, request.turnId, fetchRuntime);
    if (!terminal.ok) {
      if (terminal.kind === 'approval-required') {
        return {
          ok: false,
          code: 'KUN_WORKFLOW_APPROVAL_REQUIRED',
          message: terminal.message,
          projectPath: request.projectPath,
          threadId: request.threadId,
          turnId: request.turnId,
          approval: terminal.approval,
          logLines: [`[ai] ${terminal.message}`]
        };
      }

      return {
        ok: false,
        code: 'KUN_WORKFLOW_TURN_FAILED',
        message: terminal.message,
        projectPath: request.projectPath,
        threadId: request.threadId,
        turnId: request.turnId,
        logLines: [`[ai] Kun workflow turn ${request.turnId} failed: ${terminal.message}`]
      };
    }

    const summary = await getKunTurnSummary(request, request.threadId, request.turnId, fetchRuntime);

    return {
      ok: true,
      code: 'KUN_WORKFLOW_COMPLETED',
      message: terminal.message,
      projectPath: request.projectPath,
      threadId: request.threadId,
      turnId: request.turnId,
      changedFiles: summary.changedFiles,
      ...(summary.reviewDiff ? { reviewDiff: summary.reviewDiff } : {}),
      logLines: [
        `[ai] Kun workflow turn ${request.turnId} completed.`,
        ...formatKunTurnSummaryLogLines(summary)
      ]
    };
  } catch (error) {
    return {
      ok: false,
      code: 'KUN_WORKFLOW_HTTP_FAILED',
      message: error instanceof Error ? error.message : 'Kun workflow approval request failed.',
      projectPath: request.projectPath,
      threadId: request.threadId,
      turnId: request.turnId,
      logLines: [
        `[ai] ${error instanceof Error ? error.message : 'Kun workflow approval request failed.'}`
      ]
    };
  }
}

async function getKunTurnSummary(
  request: Pick<KunWorkflowRequest, 'baseUrl' | 'runtimeToken'>,
  threadId: string,
  turnId: string,
  fetchRuntime: typeof fetch
): Promise<KunWorkflowTurnSummary> {
  try {
    const turn = await getKunJson<Record<string, unknown>>(
      request,
      `/v1/threads/${encodeURIComponent(threadId)}/turns/${encodeURIComponent(turnId)}`,
      fetchRuntime
    );
    return summarizeKunTurn(turn, turnId);
  } catch {
    return { changedFiles: [] };
  }
}

function summarizeKunTurn(turn: Record<string, unknown>, turnId: string): KunWorkflowTurnSummary {
  const changedFiles: KunWorkflowChangedFile[] = [];
  const seen = new Set<string>();
  const items = Array.isArray(turn.items) ? turn.items : [];

  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item.turnId !== turnId || item.kind !== 'tool_result' || item.toolKind !== 'file_change' || item.isError) {
      continue;
    }

    const output = isRecord(item.output) ? item.output : {};
    const path = readStringField(output, ['relative_path', 'relativePath', 'filePath', 'path', 'file']);
    if (!path) continue;

    const toolName = typeof item.toolName === 'string' && item.toolName.trim() ? item.toolName : 'file_change';
    const diff = readStringField(output, ['diff', 'unifiedDiff', 'unified_diff', 'patch']);
    const normalizedPath = normalizeKunPath(path);
    const key = `${toolName}:${normalizedPath}`;
    if (seen.has(key)) continue;
    seen.add(key);

    changedFiles.push({
      path: normalizedPath,
      toolName,
      ...(diff ? { diff } : {})
    });
  }

  const reviewDiff = changedFiles
    .map((file) => file.diff)
    .filter((diff): diff is string => Boolean(diff?.trim()))
    .join('\n');

  return {
    changedFiles,
    ...(reviewDiff ? { reviewDiff } : {})
  };
}

function formatKunTurnSummaryLogLines(summary: KunWorkflowTurnSummary): string[] {
  if (summary.changedFiles.length === 0) return [];
  return [
    `[ai] Kun changed ${summary.changedFiles.length} file(s): ${summary.changedFiles
      .map((file) => file.path)
      .join(', ')}`
  ];
}

function readStringField(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return undefined;
}

function normalizeKunPath(path: string): string {
  return path.replace(/\\/g, '/');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function waitForKunTurnTerminalEvent(
  request: Pick<KunWorkflowRequest, 'baseUrl' | 'runtimeToken'>,
  threadId: string,
  turnId: string,
  fetchRuntime: typeof fetch
): Promise<KunTerminalTurnEvent> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10 * 60 * 1000);

  try {
    const response = await fetchRuntime(
      `${trimTrailingSlash(request.baseUrl)}/v1/threads/${encodeURIComponent(threadId)}/events?since_seq=0`,
      {
        headers: {
          authorization: `Bearer ${request.runtimeToken}`,
          accept: 'text/event-stream'
        },
        signal: controller.signal
      }
    );

    if (!response.ok || !response.body) {
      throw new Error(`Kun runtime events request failed: ${response.status} ${response.statusText}`.trim());
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });

        let separator = findSseBlockSeparator(buffer);
        while (separator >= 0) {
          const block = buffer.slice(0, separator);
          buffer = buffer.slice(separator + (buffer[separator] === '\r' ? 4 : 2));
          const event = parseKunSseBlock(block);
          const terminal = event ? toTerminalTurnEvent(event, turnId) : null;
          if (terminal) {
            await reader.cancel().catch(() => undefined);
            return terminal;
          }
          separator = findSseBlockSeparator(buffer);
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }

    const trailingEvent = parseKunSseBlock(buffer);
    const terminal = trailingEvent ? toTerminalTurnEvent(trailingEvent, turnId) : null;
    if (terminal) return terminal;
    throw new Error(`Kun workflow turn ${turnId} ended without a terminal event.`);
  } finally {
    clearTimeout(timeout);
  }
}

function findSseBlockSeparator(value: string): number {
  const lf = value.indexOf('\n\n');
  const crlf = value.indexOf('\r\n\r\n');
  if (lf < 0) return crlf;
  if (crlf < 0) return lf;
  return Math.min(lf, crlf);
}

function parseKunSseBlock(block: string): Record<string, unknown> | null {
  const data = block
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).trimStart())
    .join('\n');
  if (!data.trim()) return null;

  try {
    return JSON.parse(data) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function toTerminalTurnEvent(event: Record<string, unknown>, turnId: string): KunTerminalTurnEvent | null {
  if (event.turnId !== turnId) return null;
  if (event.kind === 'turn_completed') {
    return {
      ok: true,
      message: `Kun workflow completed in thread ${String(event.threadId ?? '')}.`
    };
  }
  if (event.kind === 'turn_failed' || event.kind === 'turn_aborted' || event.kind === 'error') {
    return {
      ok: false,
      kind: 'failed',
      message: typeof event.message === 'string' && event.message.trim()
        ? event.message
        : `Kun workflow ${String(event.kind)}.`
    };
  }
  if (event.kind === 'approval_requested') {
    const toolName = typeof event.toolName === 'string' && event.toolName.trim()
      ? event.toolName
      : 'unknown tool';
    const summary = typeof event.summary === 'string' && event.summary.trim()
      ? event.summary
      : undefined;
    const approvalId = typeof event.approvalId === 'string' && event.approvalId.trim()
      ? event.approvalId
      : '';
    const approvalSummary = summarizeKunApproval(toolName, summary);
    return {
      ok: false,
      kind: 'approval-required',
      message: `Kun workflow requires approval for ${toolName}${summary ? `: ${summary}` : ''}`,
      approval: {
        approvalId,
        toolName,
        ...(summary ? { summary } : {}),
        ...(approvalSummary.changedFiles.length > 0 ? { changedFiles: approvalSummary.changedFiles } : {}),
        ...(approvalSummary.reviewDiff ? { reviewDiff: approvalSummary.reviewDiff } : {})
      }
    };
  }
  return null;
}

function summarizeKunApproval(toolName: string, summary?: string): KunWorkflowTurnSummary {
  if (!summary) return { changedFiles: [] };

  const path = readApprovalArgument(summary, ['relative_path', 'relativePath', 'filePath', 'path', 'file'])
    ?? findFirstSourcePath(summary);
  if (!path) return { changedFiles: [] };

  const diff = readApprovalArgument(summary, ['diff', 'unifiedDiff', 'unified_diff', 'patch']);
  const changedFiles: KunWorkflowChangedFile[] = [
    {
      path: normalizeKunPath(path),
      toolName,
      ...(diff ? { diff } : {})
    }
  ];

  return {
    changedFiles,
    ...(diff ? { reviewDiff: diff } : {})
  };
}

function readApprovalArgument(summary: string, keys: string[]): string | undefined {
  for (const key of keys) {
    const escapedKey = escapeRegExp(key);
    const quoted = new RegExp(`${escapedKey}\\s*=\\s*("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')`).exec(summary);
    if (quoted?.[1]) {
      const raw = quoted[1];
      if (raw.startsWith('"')) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (typeof parsed === 'string' && parsed.trim()) return parsed;
        } catch {
          return raw.slice(1, -1);
        }
      }
      return raw.slice(1, -1).replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t');
    }

    const bare = new RegExp(`${escapedKey}\\s*=\\s*([^,\\)\\s]+)`).exec(summary);
    if (bare?.[1]?.trim()) return bare[1].trim();
  }
  return undefined;
}

function findFirstSourcePath(summary: string): string | undefined {
  const match = /(?:^|[\s"'(])([A-Za-z0-9_./\\-]+\.(?:c|h|asm|s|inc|hkproj))(?:$|[\s"',)])/i.exec(summary);
  return match?.[1];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatKunWorkflowPrompt(request: KunWorkflowRequest, prompt: string): string {
  return [
    '\u4f60\u662f\u8fd0\u884c\u5728 HK64S8x_C_IDE \u5185\u7684 Kun AI\uff0c\u53ea\u652f\u6301 HK64S103 \u4ee3\u7801\u3002\u5728\u4ee3\u7801\u751f\u6210\u524d\u5fc5\u987b\u5148\u5b8c\u6210\u76ee\u6807\u82af\u7247\u9009\u62e9\u3002',
    `\u6a21\u5f0f\uff1a${request.mode}`,
    `\u5de5\u7a0b\uff1a${request.projectName}`,
    `\u5de5\u7a0b\u8def\u5f84\uff1a${request.projectPath}`,
    `\u5728 IDE \u4e2d\u6253\u5f00\u5de5\u7a0b\uff1a${request.automation.openProject}`,
    `\u81ea\u52a8\u7f16\u8bd1\uff1a${request.automation.build}`,
    `\u81ea\u52a8\u70e7\u5f55\uff1a${request.automation.flash}`,
    '',
    '\u7528\u6237\u8bf7\u6c42\uff1a',
    prompt,
    '',
    formatKunGenerationPolicy(prompt),
    '',
    '\u7f16\u8f91\u4ee3\u7801\u65f6\uff0c\u4fdd\u6301\u73b0\u6709 HK64S103 \u5de5\u7a0b\u7ed3\u6784\uff0c\u4fee\u6539\u8981\u5c0f\u4e14\u4fbf\u4e8e\u5ba1\u67e5\u3002'
  ].join('\n');
}

async function postKunJson<T>(
  request: Pick<KunWorkflowRequest, 'baseUrl' | 'runtimeToken'>,
  path: string,
  body: unknown,
  fetchRuntime: typeof fetch
): Promise<T> {
  const response = await fetchRuntime(`${trimTrailingSlash(request.baseUrl)}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${request.runtimeToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`Kun runtime request failed: ${response.status} ${response.statusText}`.trim());
  }

  return await response.json() as T;
}

async function getKunJson<T>(
  request: Pick<KunWorkflowRequest, 'baseUrl' | 'runtimeToken'>,
  path: string,
  fetchRuntime: typeof fetch
): Promise<T> {
  const response = await fetchRuntime(`${trimTrailingSlash(request.baseUrl)}${path}`, {
    headers: {
      authorization: `Bearer ${request.runtimeToken}`,
      accept: 'application/json'
    }
  });

  if (!response.ok) {
    throw new Error(`Kun runtime request failed: ${response.status} ${response.statusText}`.trim());
  }

  return await response.json() as T;
}

function trimTrailingSlash(value: string): string {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}
