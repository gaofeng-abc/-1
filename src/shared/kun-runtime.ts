import type { HkProjectV2 } from './project-schema';
import { formatKunRepairPrompt } from './kun-generation-policy';

export interface KunServeOptions {
  dataDir: string;
  port: number;
  runtimeToken: string;
}

export interface KunLocalServiceLaunchOptions extends KunServeOptions {
  projectRoot: string;
  nodeExecutable?: string;
}

export interface KunLocalServiceLaunch {
  executable: string;
  cwd: string;
  entry: string;
  baseUrl: string;
  args: string[];
}

export interface KunContextFile {
  path: string;
  language: 'c' | 'asm' | 'text';
  content: string;
}

export interface KunDiagnostic {
  severity: string;
  code: string;
  message: string;
  sourceName: string;
  line: number;
}

export interface KunProjectContext {
  project: HkProjectV2;
  summary: string;
  files: KunContextFile[];
  diagnostics: KunDiagnostic[];
}

export interface KunProjectContextInput {
  project: HkProjectV2;
  files: KunContextFile[];
  diagnostics?: KunDiagnostic[];
}

export interface KunToolCall {
  name: string;
  reason: string;
}

export interface KunCandidate {
  language: 'c' | 'asm';
  content: string;
  notes?: string;
  toolCalls?: KunToolCall[];
}

export interface KunProviderRequest {
  prompt: string;
  context: KunProjectContext;
  repairRound: number;
  repairPrompt?: string;
}

export interface KunProvider {
  generate(request: KunProviderRequest): Promise<KunCandidate>;
}

export interface KunValidationResult {
  ok: boolean;
  diagnostics: KunDiagnostic[];
}

export interface KunAgentAttempt {
  repairRound: number;
  candidate: KunCandidate;
  diagnostics: KunDiagnostic[];
  repairPrompt?: string;
}

export type KunAgentLoopResult =
  | {
      status: 'validated';
      attempts: KunAgentAttempt[];
      finalCandidate: KunCandidate;
    }
  | {
      status: 'failed-validation';
      attempts: KunAgentAttempt[];
      finalCandidate?: KunCandidate;
    }
  | {
      status: 'permission-denied';
      attempts: KunAgentAttempt[];
      deniedToolCall: KunToolCall & { reason: string };
      finalCandidate?: KunCandidate;
    };

export interface KunAgentLoopOptions {
  prompt: string;
  context: KunProjectContext;
  provider: KunProvider;
  validate(candidate: KunCandidate): Promise<KunValidationResult>;
  maxRepairRounds?: number;
  approveToolCall?(toolCall: KunToolCall): Promise<{ allow: boolean; reason?: string }>;
}

export function createKunServeArgs(options: KunServeOptions): string[] {
  return [
    'serve',
    '--host',
    '127.0.0.1',
    '--port',
    String(options.port),
    '--data-dir',
    options.dataDir,
    '--runtime-token',
    options.runtimeToken
  ];
}

export function createKunLocalServiceLaunch(options: KunLocalServiceLaunchOptions): KunLocalServiceLaunch {
  const projectRoot = trimTrailingSlash(normalizeKunPath(options.projectRoot));
  const cwd = `${projectRoot}/Kun-0.2.23/kun`;
  const entry = `${cwd}/dist/cli/serve-entry.js`;
  const serveArgs = createKunServeArgs(options);

  return {
    executable: options.nodeExecutable ?? 'node',
    cwd,
    entry,
    baseUrl: `http://127.0.0.1:${options.port}`,
    args: [entry, ...serveArgs]
  };
}

export function collectKunProjectContext(input: KunProjectContextInput): KunProjectContext {
  const includePaths = input.project.includePaths.join(',');
  const summary = [
    `project=${input.project.name}`,
    `mcu=${input.project.target.mcu}`,
    `includePaths=${includePaths}`,
    `optimization=${input.project.build.optimization}`,
    `files=${input.files.map((file) => file.path).join(',')}`
  ].join('; ');

  return {
    project: input.project,
    summary,
    files: input.files.map((file) => ({ ...file })),
    diagnostics: [...(input.diagnostics ?? [])]
  };
}

function normalizeKunPath(value: string): string {
  return value.replace(/\\/g, '/');
}

function trimTrailingSlash(value: string): string {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

export async function runKunAgentLoop(options: KunAgentLoopOptions): Promise<KunAgentLoopResult> {
  const maxRepairRounds = options.maxRepairRounds ?? 3;
  const attempts: KunAgentAttempt[] = [];
  let repairPrompt: string | undefined;
  let finalCandidate: KunCandidate | undefined;

  for (let repairRound = 0; repairRound <= maxRepairRounds; repairRound += 1) {
    const candidate = await options.provider.generate({
      prompt: options.prompt,
      context: options.context,
      repairRound,
      repairPrompt
    });
    finalCandidate = candidate;

    for (const toolCall of candidate.toolCalls ?? []) {
      const approval = options.approveToolCall
        ? await options.approveToolCall(toolCall)
        : { allow: false, reason: 'approval required' };
      if (!approval.allow) {
        return {
          status: 'permission-denied',
          attempts,
          finalCandidate,
          deniedToolCall: {
            ...toolCall,
            reason: approval.reason ?? 'permission denied'
          }
        };
      }
    }

    const validation = await options.validate(candidate);
    attempts.push({
      repairRound,
      candidate,
      diagnostics: validation.diagnostics,
      repairPrompt
    });

    if (validation.ok) {
      return {
        status: 'validated',
        attempts,
        finalCandidate: candidate
      };
    }

    repairPrompt = formatRepairPrompt(validation.diagnostics);
  }

  return {
    status: 'failed-validation',
    attempts,
    finalCandidate
  };
}

export function createKunTextDiff(path: string, before: string, after: string): string {
  const beforeLines = before.split(/\r?\n/);
  const afterLines = after.split(/\r?\n/);
  const maxLength = Math.max(beforeLines.length, afterLines.length);
  const lines = [`--- ${path}`, `+++ ${path}`];

  for (let index = 0; index < maxLength; index += 1) {
    const oldLine = beforeLines[index];
    const newLine = afterLines[index];
    if (oldLine === newLine) {
      if (oldLine !== undefined && oldLine !== '') lines.push(` ${oldLine}`);
      continue;
    }
    if (oldLine !== undefined && oldLine !== '') lines.push(`-${oldLine}`);
    if (newLine !== undefined && newLine !== '') lines.push(`+${newLine}`);
  }

  return lines.join('\n');
}

function formatRepairPrompt(diagnostics: KunDiagnostic[]): string {
  return formatKunRepairPrompt(diagnostics);
}
