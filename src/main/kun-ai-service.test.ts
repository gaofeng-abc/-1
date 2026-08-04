import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { KunProvider } from '../shared/kun-runtime';
import { createProjectOnDisk } from './project-service';
import { runKunApplyPreview, runKunGeneratePreview } from './kun-ai-service';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-kun-'));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('Kun AI service', () => {
  it('returns an explicit unavailable result when no provider is configured', async () => {
    const created = await createProjectOnDisk(tempRoot, 'NoProvider');

    const result = await runKunGeneratePreview({
      projectPath: created.projectPath,
      prompt: 'Generate blink firmware.'
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_PROVIDER_UNAVAILABLE',
      message: 'Kun AI provider is not configured.'
    });
    expect(result.logLines).toContain('[ai] Kun AI provider is not configured.');
  });

  it('rejects generated ASM content for a C target file', async () => {
    const created = await createProjectOnDisk(tempRoot, 'LanguageMismatch');
    await writeFile(join(tempRoot, 'src', 'main.c'), 'int main(void) { return 0; }\n', 'utf8');
    const provider: KunProvider = {
      async generate() {
        return {
          language: 'asm',
          content: 'NOP\n',
          notes: 'Wrong language for the target.'
        };
      }
    };

    const result = await runKunGeneratePreview(
      {
        projectPath: created.projectPath,
        prompt: 'Rewrite the C file.',
        targetFile: 'src/main.c'
      },
      { provider }
    );

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_VALIDATION_FAILED'
    });
    expect(result.attempts[0].diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'KUN_LANGUAGE_MISMATCH',
        message: expect.stringContaining('Expected C output')
      })
    );
  });

  it('collects project context, validates a provider candidate, and returns a review diff', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Preview');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      'struct LedConfig { unsigned char port; };\nstruct LedConfig led;\nint main(void) { led.port = 1; }\n',
      'utf8'
    );
    const provider: KunProvider = {
      async generate(request) {
        expect(request.context.files.map((file) => file.path)).toContain('src/main.c');
        expect(request.context.summary).toContain('Preview');
        expect(request.prompt).toContain('\u76ee\u6807\u6587\u4ef6\uff1asrc/main.c');
        expect(request.prompt).toContain('Set the LED port to 2.');
        expect(request.prompt).toContain('\u4efb\u52a1\u53c2\u6570\u8be2\u95ee\u89c4\u5219\uff1a');
        expect(request.prompt).toContain('\u672c\u6b21\u8bf7\u6c42\u8bc6\u522b\u4e3a\uff1aLED/GPIO');
        expect(request.prompt).toContain('\u4e0d\u8981\u8be2\u95ee\u65e0\u5173\u6a21\u5757');
        expect(request.prompt).toContain('4 \u4e2a\u53ef\u70b9\u51fb\u9009\u9879');
        expect(request.prompt).toContain('request_user_input');
        expect(request.prompt).toContain('A. HK64S103\uff08\u63a8\u8350\uff09');
        expect(request.prompt).not.toContain('STM32F103_TARGET_REQUIRED');
        return {
          language: 'c',
          content:
            'struct LedConfig { unsigned char port; };\nstruct LedConfig led;\nint main(void) { led.port = 2; }\n',
          notes: 'Changed LED port.'
        };
      }
    };

    const result = await runKunGeneratePreview(
      {
        projectPath: created.projectPath,
        prompt: 'Set the LED port to 2.',
        targetFile: 'src/main.c'
      },
      { provider }
    );

    expect(result).toMatchObject({
      ok: true,
      code: 'KUN_PREVIEW_READY',
      targetFile: 'src/main.c',
      attempts: [{ repairRound: 0, diagnostics: [] }]
    });
    expect(result.diff).toContain('--- src/main.c');
    expect(result.diff).toContain('-int main(void) { led.port = 1; }');
    expect(result.diff).toContain('+int main(void) { led.port = 2; }');
    await expect(readFile(join(tempRoot, 'src', 'main.c'), 'utf8')).resolves.toContain('led.port = 1');
  });

  it('validates an SDK include and linked helper call through a disposable project build', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ProjectValidation');
    await writeFile(
      join(tempRoot, 'src', 'helper.c'),
      'void set_led(unsigned char value) { PA_PIO = value; }\n',
      'utf8'
    );
    created.project.files.push({ path: 'src/helper.c', type: 'c', role: 'source' });
    await writeFile(created.projectPath, `${JSON.stringify(created.project, null, 2)}\n`, 'utf8');
    const provider: KunProvider = {
      async generate() {
        return {
          language: 'c',
          content:
            '#include "hk64s8x.h"\nvoid set_led(unsigned char value);\nvoid main(void) { PA_POE = 0x1F; set_led(0x01); while (1) { } }\n'
        };
      }
    };

    const result = await runKunGeneratePreview(
      {
        projectPath: created.projectPath,
        prompt: 'Generate an HK64S103 LED program.',
        targetFile: 'src/main.c'
      },
      { provider }
    );

    expect(result).toMatchObject({
      ok: true,
      code: 'KUN_PREVIEW_READY',
      targetFile: 'src/main.c'
    });
  });

  it('rejects fenced code during apply validation', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ApplyFence');
    await writeFile(join(tempRoot, 'src', 'main.c'), 'int main(void) { return 0; }\n', 'utf8');

    const result = await runKunApplyPreview(
      {
        projectPath: created.projectPath,
        targetFile: 'src/main.c',
        language: 'c',
        content: '```c\nint main(void) { return 0; }\n```\n',
        diff: 'preview diff'
      },
      {
        approveToolCall: async () => ({ allow: true })
      }
    );

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_VALIDATION_FAILED'
    });
    if (result.ok) {
      throw new Error('Expected validation failure');
    }
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'KUN_OUTPUT_FORMAT_INVALID',
        message: 'Kun output must be raw source text without markdown fences.'
      })
    );
  });

  it('denies generated tool calls unless approval is explicitly provided', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Denied');
    const provider: KunProvider = {
      async generate() {
        return {
          language: 'asm',
          content: 'NOP\n',
          toolCalls: [{ name: 'writeProjectFile', reason: 'Apply generated code.' }]
        };
      }
    };

    const result = await runKunGeneratePreview(
      {
        projectPath: created.projectPath,
        prompt: 'Patch startup.'
      },
      { provider }
    );

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_PERMISSION_DENIED',
      deniedToolCall: {
        name: 'writeProjectFile',
        reason: 'approval required'
      }
    });
  });

  it('does not write a preview until the apply operation is approved', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ApplyDenied');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      'struct LedConfig { unsigned char port; };\nstruct LedConfig led;\nint main(void) { led.port = 1; }\n',
      'utf8'
    );

    const result = await runKunApplyPreview({
      projectPath: created.projectPath,
      targetFile: 'src/main.c',
      language: 'c',
      content:
        'struct LedConfig { unsigned char port; };\nstruct LedConfig led;\nint main(void) { led.port = 2; }\n',
      diff: 'preview diff'
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_PERMISSION_DENIED',
      message: 'Kun AI apply denied for src/main.c.'
    });
    await expect(readFile(join(tempRoot, 'src', 'main.c'), 'utf8')).resolves.toContain('led.port = 1');
  });

  it('writes an approved preview to the target project file', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ApplyApproved');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      'struct LedConfig { unsigned char port; };\nstruct LedConfig led;\nint main(void) { led.port = 1; }\n',
      'utf8'
    );

    const result = await runKunApplyPreview(
      {
        projectPath: created.projectPath,
        targetFile: 'src/main.c',
        language: 'c',
        content:
          'struct LedConfig { unsigned char port; };\nstruct LedConfig led;\nint main(void) { led.port = 2; }\n',
        diff: 'preview diff'
      },
      {
        approveToolCall: async (toolCall) => {
          expect(toolCall).toEqual({
            name: 'writeProjectFile',
            reason: 'Apply Kun AI preview to src/main.c.'
          });
          return { allow: true };
        }
      }
    );

    expect(result).toMatchObject({
      ok: true,
      code: 'KUN_APPLY_COMPLETED',
      targetFile: 'src/main.c'
    });
    await expect(readFile(join(tempRoot, 'src', 'main.c'), 'utf8')).resolves.toContain('led.port = 2');
  });
});
