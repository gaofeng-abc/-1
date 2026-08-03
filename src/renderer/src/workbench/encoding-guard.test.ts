import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TextDecoder } from 'node:util';
import { describe, expect, it } from 'vitest';

const sourceRoot = join(process.cwd(), 'src');

const mojibakeCodePoints = [
  0x93c2,
  0x7f02,
  0x7459,
  0x6924,
  0x748b,
  0x9411,
  0x5bb8,
  0x7a90,
  0x752f,
  0x6dc7,
  0x6d93,
  0x6748,
  0x95c2,
  0x935b,
  0x5a34,
  0x7481,
  0x93bc,
  0x8930,
  0x9359,
  0x95ab,
  0x93cb,
  0x74a7,
  0x93cd,
  0x6d7c,
  0x6769,
  0x923b,
  0x922b,
  0x951b,
  0x20ac,
  0xfffd
];

const mojibakeCharacters = mojibakeCodePoints.map((codePoint) => String.fromCodePoint(codePoint));
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

describe('source encoding', () => {
  it('keeps TypeScript source files valid UTF-8', () => {
    const violations = getSourceFiles(sourceRoot).flatMap((filePath) => {
      try {
        utf8Decoder.decode(readFileSync(filePath));
        return [];
      } catch (error) {
        return [`${filePath} is not valid UTF-8: ${(error as Error).message}`];
      }
    });

    expect(violations).toEqual([]);
  });

  it('does not contain common UTF-8-as-GBK mojibake characters', () => {
    const violations = getSourceFiles(sourceRoot).flatMap((filePath) => {
      const text = readFileSync(filePath, 'utf8');
      return text.split(/\r?\n/).flatMap((line, index) => {
        const matched = mojibakeCharacters.filter((character) => line.includes(character));
        if (matched.length === 0) return [];
        return [`${filePath}:${index + 1} contains mojibake code point(s) ${matched.map(toCodePoint).join(', ')}`];
      });
    });

    expect(violations).toEqual([]);
  });

  it('keeps TypeScript source files ASCII-only for stable GBK and UTF-8 handling', () => {
    const allowedNonAsciiFiles = new Set<string>();
    const violations = getSourceFiles(sourceRoot).flatMap((filePath) => {
      if (allowedNonAsciiFiles.has(filePath)) return [];

      const text = readFileSync(filePath, 'utf8');
      return text.split(/\r?\n/).flatMap((line, index) => {
        const nonAscii = [...line].filter((character) => (character.codePointAt(0) ?? 0) > 0x7f);
        if (nonAscii.length === 0) return [];
        return [`${filePath}:${index + 1} contains non-ASCII code point(s) ${nonAscii.map(toCodePoint).join(', ')}`];
      });
    });

    expect(violations).toEqual([]);
  });
});

function getSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filePath = join(directory, entry.name);
    if (entry.isDirectory()) return getSourceFiles(filePath);
    if (/\.(ts|tsx)$/.test(entry.name)) return [filePath];
    return [];
  });
}

function toCodePoint(character: string): string {
  return `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}
