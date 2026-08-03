import { describe, expect, it } from 'vitest';
import {
  collectKunProjectContext,
  createKunLocalServiceLaunch,
  createKunServeArgs,
  createKunTextDiff,
  runKunAgentLoop,
  type KunProvider
} from './kun-runtime';
import { createDefaultProject } from './project-schema';

describe('Kun runtime integration', () => {
  it('builds local-only serve args with runtime token and data dir', () => {
    const args = createKunServeArgs({
      dataDir: 'C:/Users/test/AppData/Roaming/HK64S8x/kun',
      port: 8899,
      runtimeToken: 'secret-token'
    });

    expect(args).toEqual([
      'serve',
      '--host',
      '127.0.0.1',
      '--port',
      '8899',
      '--data-dir',
      'C:/Users/test/AppData/Roaming/HK64S8x/kun',
      '--runtime-token',
      'secret-token'
    ]);
  });

  it('builds a local service launch config for Kun-0.2.23', () => {
    const launch = createKunLocalServiceLaunch({
      projectRoot: 'D:/Project/HK_C_Compiler2',
      dataDir: 'C:/Users/test/AppData/Roaming/HK64S8x/kun',
      port: 18899,
      runtimeToken: 'dev-token',
      nodeExecutable: 'node'
    });

    expect(launch).toEqual({
      executable: 'node',
      cwd: 'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun',
      entry: 'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun/dist/cli/serve-entry.js',
      baseUrl: 'http://127.0.0.1:18899',
      args: [
        'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun/dist/cli/serve-entry.js',
        'serve',
        '--host',
        '127.0.0.1',
        '--port',
        '18899',
        '--data-dir',
        'C:/Users/test/AppData/Roaming/HK64S8x/kun',
        '--runtime-token',
        'dev-token'
      ]
    });
  });

  it('collects HK project context for AI generation prompts', () => {
    const project = createDefaultProject('Blink');
    project.target.mcu = 'HK64S103';
    project.includePaths = ['include', 'drivers'];
    project.build.optimization = 'size';

    const context = collectKunProjectContext({
      project,
      files: [
        { path: 'src/main.c', language: 'c', content: 'int main(void) { return 0; }' },
        { path: 'startup.asm', language: 'asm', content: 'ORG 0x0000\nNOP' }
      ],
      diagnostics: [
        { severity: 'error', code: 'C_PARSE_ERROR', message: 'Expected semicolon.', sourceName: 'src/main.c', line: 1 }
      ]
    });

    expect(context.summary).toContain('Blink');
    expect(context.summary).toContain('HK64S103');
    expect(context.summary).toContain('optimization=size');
    expect(context.files.map((file) => file.path)).toEqual(['src/main.c', 'startup.asm']);
    expect(context.diagnostics[0].code).toBe('C_PARSE_ERROR');
  });

  it('runs provider generation, compile validation, and up to 3 repair rounds', async () => {
    const generated: string[] = [
      'int main(void) { return missing; }',
      'int main(void) { return still_missing; }',
      'int main(void) { return 0; }'
    ];
    const repairPrompts: Array<string | undefined> = [];
    const provider: KunProvider = {
      async generate(request) {
        repairPrompts.push(request.repairPrompt);
        return {
          language: 'c',
          content: generated[request.repairRound],
          notes: `round ${request.repairRound}`
        };
      }
    };

    const result = await runKunAgentLoop({
      prompt: 'Generate blink firmware.',
      context: collectKunProjectContext({ project: createDefaultProject('Blink'), files: [] }),
      provider,
      maxRepairRounds: 3,
      validate: async (candidate) =>
        candidate.content.includes('return 0')
          ? { ok: true, diagnostics: [] }
          : {
              ok: false,
              diagnostics: [
                { severity: 'error', code: 'C_SYMBOL_UNKNOWN', message: 'Unknown symbol.', sourceName: 'src/main.c', line: 1 }
              ]
            }
    });

    expect(result.status).toBe('validated');
    expect(result.attempts).toHaveLength(3);
    expect(result.finalCandidate?.content).toBe('int main(void) { return 0; }');
    expect(result.attempts[1].repairPrompt).toContain('C_SYMBOL_UNKNOWN');
    expect(repairPrompts[1]).toContain('\u5f3a\u5236 HK64S103 \u4ee3\u7801\u751f\u6210\u89c4\u5219\uff1a');
    expect(repairPrompts[1]).toContain('\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002');
    expect(repairPrompts[1]).toContain('\u53ef\u89c1\u8f93\u51fa\u8bed\u8a00\u89c4\u5219\uff1a');
    expect(repairPrompts[1]).toContain('4 \u4e2a\u53ef\u70b9\u51fb\u9009\u9879');
    expect(repairPrompts[1]).toContain('request_user_input');
    expect(repairPrompts[1]).not.toContain('STM32F103_TARGET_REQUIRED');
  });

  it('stops before mutating tools when permission approval is denied', async () => {
    const provider: KunProvider = {
      async generate() {
        return {
          language: 'asm',
          content: 'NOP',
          toolCalls: [{ name: 'writeProjectFile', reason: 'Apply generated ASM.' }]
        };
      }
    };

    const result = await runKunAgentLoop({
      prompt: 'Patch startup.',
      context: collectKunProjectContext({ project: createDefaultProject('Blink'), files: [] }),
      provider,
      validate: async () => ({ ok: true, diagnostics: [] }),
      approveToolCall: async () => ({ allow: false, reason: 'review required' })
    });

    expect(result.status).toBe('permission-denied');
    if (result.status !== 'permission-denied') {
      throw new Error(`Expected permission-denied, got ${result.status}`);
    }
    expect(result.deniedToolCall?.name).toBe('writeProjectFile');
    expect(result.deniedToolCall?.reason).toBe('review required');
  });

  it('creates a compact line diff for review before applying AI output', () => {
    const diff = createKunTextDiff('src/main.c', 'int main(void) {\n  return 1;\n}\n', 'int main(void) {\n  return 0;\n}\n');

    expect(diff).toContain('--- src/main.c');
    expect(diff).toContain('-  return 1;');
    expect(diff).toContain('+  return 0;');
  });
});
