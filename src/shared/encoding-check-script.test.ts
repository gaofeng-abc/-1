import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  isCheckedTextFile,
  findMojibakeViolations,
  findNonAsciiViolations
} = require(resolve(process.cwd(), 'scripts/check-encoding.cjs')) as {
  isCheckedTextFile: (fileName: string) => boolean;
  findMojibakeViolations: (filePath: string, text: string) => string[];
  findNonAsciiViolations: (filePath: string, text: string) => string[];
};

describe('encoding check script', () => {
  it('flags common UTF-8 text decoded as GBK mojibake', () => {
    const mojibakeText = String.fromCodePoint(0x6d93, 0x8364, 0x666b, 0x95c8);

    const violations = findMojibakeViolations('docs/example.md', mojibakeText);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('contains mojibake code point');
  });

  it('keeps source ASCII guard separate from valid non-ASCII docs', () => {
    const validChineseDoc = String.fromCodePoint(0x4e3b, 0x754c, 0x9762);

    expect(findMojibakeViolations('docs/example.md', validChineseDoc)).toEqual([]);
    expect(findNonAsciiViolations('src/example.ts', validChineseDoc)).toHaveLength(1);
  });

  it('checks CommonJS helper scripts that run terminal-facing commands', () => {
    expect(isCheckedTextFile('scripts/run-utf8.cjs')).toBe(true);
  });
});
