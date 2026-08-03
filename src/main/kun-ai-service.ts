import { readProjectTextFile, writeProjectTextFile } from './project-file-service';
import { loadProjectFromFile } from './project-service';
import { assembleAsm } from '../shared/compiler/asm-assembler';
import { compileCToAsm } from '../shared/compiler/c-frontend';
import {
  formatKunGenerationPolicy,
  hasMarkdownCodeFence,
  inferKunTargetLanguage
} from '../shared/kun-generation-policy';
import {
  collectKunProjectContext,
  createKunTextDiff,
  runKunAgentLoop,
  type KunAgentAttempt,
  type KunCandidate,
  type KunDiagnostic,
  type KunProvider,
  type KunToolCall
} from '../shared/kun-runtime';

export interface KunGeneratePreviewRequest {
  projectPath: string;
  prompt: string;
  targetFile?: string;
}

export interface KunApplyPreviewRequest {
  projectPath: string;
  targetFile: string;
  language: 'c' | 'asm';
  content: string;
  diff: string;
}

export interface KunAiServiceOptions {
  provider?: KunProvider;
  approveToolCall?(toolCall: KunToolCall): Promise<{ allow: boolean; reason?: string }>;
}

export type KunGeneratePreviewResult =
  | {
      ok: true;
      code: 'KUN_PREVIEW_READY';
      message: string;
      targetFile: string;
      language: 'c' | 'asm';
      content: string;
      diff: string;
      attempts: KunPreviewAttempt[];
      logLines: string[];
    }
  | {
      ok: false;
      code: 'KUN_PROVIDER_UNAVAILABLE' | 'KUN_VALIDATION_FAILED' | 'KUN_PERMISSION_DENIED';
      message: string;
      targetFile?: string;
      diff?: string;
      attempts: KunPreviewAttempt[];
      deniedToolCall?: KunToolCall & { reason: string };
      logLines: string[];
    };

export interface KunPreviewAttempt {
  repairRound: number;
  diagnostics: KunDiagnostic[];
  repairPrompt?: string;
}

export type KunApplyPreviewResult =
  | {
      ok: true;
      code: 'KUN_APPLY_COMPLETED';
      message: string;
      targetFile: string;
      diff: string;
      logLines: string[];
    }
  | {
      ok: false;
      code: 'KUN_PERMISSION_DENIED' | 'KUN_VALIDATION_FAILED';
      message: string;
      targetFile: string;
      diff: string;
      diagnostics?: KunDiagnostic[];
      deniedToolCall?: KunToolCall & { reason: string };
      logLines: string[];
    };

export async function runKunGeneratePreview(
  request: KunGeneratePreviewRequest,
  options: KunAiServiceOptions = {}
): Promise<KunGeneratePreviewResult> {
  if (!options.provider) {
    return {
      ok: false,
      code: 'KUN_PROVIDER_UNAVAILABLE',
      message: 'Kun AI provider is not configured.',
      attempts: [],
      logLines: ['[ai] Kun AI provider is not configured.']
    };
  }

  const loaded = await loadProjectFromFile(request.projectPath);
  const editableFiles = loaded.project.files.filter((file) => file.type === 'c' || file.type === 'asm' || file.type === 'header');
  const targetFile = request.targetFile ?? editableFiles.find((file) => file.type === 'c' || file.type === 'asm')?.path;

  if (!targetFile) {
    return {
      ok: false,
      code: 'KUN_VALIDATION_FAILED',
      message: 'No C or ASM source file is available for Kun AI preview.',
      attempts: [],
      logLines: ['[ai] No editable source file found.']
    };
  }

  const contextFiles = await Promise.all(
    editableFiles.map(async (file) => {
      const result = await readProjectTextFile(request.projectPath, file.path);
      return {
        path: result.filePath,
        language: file.type === 'asm' ? 'asm' as const : file.type === 'c' ? 'c' as const : 'text' as const,
        content: result.content
      };
    })
  );
  const before = contextFiles.find((file) => file.path === targetFile)?.content ?? '';
  const context = collectKunProjectContext({
    project: loaded.project,
    files: contextFiles
  });

  const loop = await runKunAgentLoop({
    prompt: formatKunPreviewPrompt(request.prompt, targetFile),
    context,
    provider: options.provider,
    maxRepairRounds: 3,
    approveToolCall: options.approveToolCall,
    validate: async (candidate) => validateKunCandidate(candidate, targetFile)
  });

  const attempts = loop.attempts.map(toPreviewAttempt);
  if (loop.status === 'permission-denied') {
    return {
      ok: false,
      code: 'KUN_PERMISSION_DENIED',
      message: `Kun AI tool call denied: ${loop.deniedToolCall.name}.`,
      targetFile,
      attempts,
      deniedToolCall: loop.deniedToolCall,
      logLines: [`[ai] Permission denied for ${loop.deniedToolCall.name}: ${loop.deniedToolCall.reason}`]
    };
  }

  const finalCandidate = loop.finalCandidate;
  const diff = finalCandidate ? createKunTextDiff(targetFile, before, finalCandidate.content) : undefined;
  if (loop.status !== 'validated' || !finalCandidate) {
    return {
      ok: false,
      code: 'KUN_VALIDATION_FAILED',
      message: 'Kun AI output did not pass validation.',
      targetFile,
      diff,
      attempts,
      logLines: ['[ai] Kun AI validation failed.']
    };
  }

  return {
    ok: true,
    code: 'KUN_PREVIEW_READY',
    message: 'Kun AI preview is ready for review.',
    targetFile,
    language: finalCandidate.language,
    content: finalCandidate.content,
    diff: diff ?? '',
    attempts,
    logLines: [
      `[ai] Kun AI preview generated for ${targetFile}.`,
      `[ai] Attempts: ${attempts.length}`
    ]
  };
}

function formatKunPreviewPrompt(userPrompt: string, targetFile: string): string {
  const prompt = userPrompt.trim();

  return [
    '\u4f60\u662f\u8fd0\u884c\u5728 HK64S8x_C_IDE \u5185\u7684 Kun AI\uff0c\u53ea\u652f\u6301 HK64S103 \u4ee3\u7801\u3002\u5728\u4ee3\u7801\u751f\u6210\u524d\u5fc5\u987b\u5148\u5b8c\u6210\u76ee\u6807\u82af\u7247\u9009\u62e9\u3002',
    `\u76ee\u6807\u6587\u4ef6\uff1a${targetFile}`,
    '',
    '\u7528\u6237\u8bf7\u6c42\uff1a',
    prompt,
    '',
    formatKunGenerationPolicy(prompt),
    '',
    '\u53ea\u8fd4\u56de\u76ee\u6807\u6587\u4ef6\u7684\u4e00\u4efd\u5b8c\u6574\u66ff\u6362\u6e90\u7801\u3002'
  ].join('\n');
}

export async function runKunApplyPreview(
  request: KunApplyPreviewRequest,
  options: KunAiServiceOptions = {}
): Promise<KunApplyPreviewResult> {
  const toolCall: KunToolCall = {
    name: 'writeProjectFile',
    reason: `Apply Kun AI preview to ${request.targetFile}.`
  };
  const approval = options.approveToolCall
    ? await options.approveToolCall(toolCall)
    : { allow: false, reason: 'approval required' };

  if (!approval.allow) {
    return {
      ok: false,
      code: 'KUN_PERMISSION_DENIED',
      message: `Kun AI apply denied for ${request.targetFile}.`,
      targetFile: request.targetFile,
      diff: request.diff,
      deniedToolCall: {
        ...toolCall,
        reason: approval.reason ?? 'permission denied'
      },
      logLines: [`[ai] Apply denied for ${request.targetFile}: ${approval.reason ?? 'permission denied'}`]
    };
  }

  const validation = validateKunCandidate(
    {
      language: request.language,
      content: request.content
    },
    request.targetFile
  );
  if (!validation.ok) {
    return {
      ok: false,
      code: 'KUN_VALIDATION_FAILED',
      message: `Kun AI apply validation failed for ${request.targetFile}.`,
      targetFile: request.targetFile,
      diff: request.diff,
      diagnostics: validation.diagnostics,
      logLines: [`[ai] Apply validation failed for ${request.targetFile}.`]
    };
  }

  await writeProjectTextFile(request.projectPath, request.targetFile, request.content);

  return {
    ok: true,
    code: 'KUN_APPLY_COMPLETED',
    message: `Kun AI preview applied to ${request.targetFile}.`,
    targetFile: request.targetFile,
    diff: request.diff,
    logLines: [`[ai] Applied Kun AI preview to ${request.targetFile}.`]
  };
}

function validateKunCandidate(candidate: KunCandidate, targetFile: string): { ok: boolean; diagnostics: KunDiagnostic[] } {
  const diagnostics: KunDiagnostic[] = [];
  const expectedLanguage = inferKunTargetLanguage(targetFile);

  if (candidate.language !== expectedLanguage) {
    diagnostics.push({
      severity: 'error',
      code: 'KUN_LANGUAGE_MISMATCH',
      message: `Expected ${expectedLanguage.toUpperCase()} output for ${targetFile}, got ${candidate.language.toUpperCase()}.`,
      sourceName: targetFile,
      line: 1
    });
  }

  if (hasMarkdownCodeFence(candidate.content)) {
    diagnostics.push({
      severity: 'error',
      code: 'KUN_OUTPUT_FORMAT_INVALID',
      message: 'Kun output must be raw source text without markdown fences.',
      sourceName: targetFile,
      line: 1
    });
  }

  if (candidate.content.trim().length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'KUN_OUTPUT_EMPTY',
      message: 'Kun output is empty.',
      sourceName: targetFile,
      line: 1
    });
  }

  if (diagnostics.length > 0) {
    return { ok: false, diagnostics };
  }

  if (expectedLanguage === 'asm') {
    const assembled = assembleAsm(candidate.content, { sourceName: targetFile });
    return {
      ok: assembled.diagnostics.every((diagnostic) => diagnostic.severity !== 'error'),
      diagnostics: assembled.diagnostics.map((diagnostic) => ({ ...diagnostic }))
    };
  }

  const compiled = compileCToAsm(candidate.content, { sourceName: targetFile });
  return {
    ok: compiled.diagnostics.every((diagnostic) => diagnostic.severity !== 'error'),
    diagnostics: compiled.diagnostics.map((diagnostic) => ({ ...diagnostic }))
  };
}

function toPreviewAttempt(attempt: KunAgentAttempt): KunPreviewAttempt {
  return {
    repairRound: attempt.repairRound,
    diagnostics: attempt.diagnostics,
    repairPrompt: attempt.repairPrompt
  };
}
