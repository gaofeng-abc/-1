const { readdirSync, readFileSync } = require('node:fs');
const { join, relative } = require('node:path');
const { TextDecoder } = require('node:util');

const root = process.cwd();
const sourceRoot = join(root, 'src');
const checkedTextPattern = /\.(ts|tsx|cjs|md|txt|json|nsh|c|h|asm|hkproj)$/i;
const asciiOnlySourcePattern = /\.(ts|tsx)$/i;
const ignoredDirectories = new Set(['node_modules', 'out', 'release', 'Kun-0.2.23']);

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
const allowedNonAsciiSourceFiles = new Set();
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function checkEncoding() {
  const violations = [];

  for (const filePath of listFiles(root, checkedTextPattern)) {
    const text = readUtf8File(filePath, violations);
    if (text === null) continue;

    violations.push(...findMojibakeViolations(filePath, text));

    if (asciiOnlySourcePattern.test(filePath) && !allowedNonAsciiSourceFiles.has(filePath)) {
      violations.push(...findNonAsciiViolations(filePath, text));
    }
  }

  return violations;
}

function readUtf8File(filePath, violations) {
  const bytes = readFileSync(filePath);

  try {
    return utf8Decoder.decode(bytes);
  } catch (error) {
    violations.push(`${formatPath(filePath)} is not valid UTF-8: ${error.message}`);
    return null;
  }
}

function listFiles(directory, pattern) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    return [];
  }

  return entries.flatMap((entry) => {
    const filePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (ignoredDirectories.has(entry.name)) return [];
      return listFiles(filePath, pattern);
    }
    if (isCheckedTextFile(entry.name, pattern)) return [filePath];
    return [];
  });
}

function isCheckedTextFile(fileName, pattern = checkedTextPattern) {
  return pattern.test(fileName);
}

function findMojibakeViolations(filePath, text) {
  return text.split(/\r?\n/).flatMap((line, index) => {
    const matched = mojibakeCharacters.filter((character) => line.includes(character));
    if (matched.length === 0) return [];
    return [`${formatPath(filePath)}:${index + 1} contains mojibake code point(s) ${matched.map(toCodePoint).join(', ')}`];
  });
}

function findNonAsciiViolations(filePath, text) {
  return text.split(/\r?\n/).flatMap((line, index) => {
    const nonAscii = [...line].filter((character) => (character.codePointAt(0) ?? 0) > 0x7f);
    if (nonAscii.length === 0) return [];
    return [`${formatPath(filePath)}:${index + 1} contains non-ASCII code point(s) ${nonAscii.map(toCodePoint).join(', ')}`];
  });
}

function formatPath(filePath) {
  return relative(root, filePath).replace(/\\/g, '/');
}

function toCodePoint(character) {
  return `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}

if (require.main === module) {
  const violations = checkEncoding();
  if (violations.length > 0) {
    console.error(violations.join('\n'));
    process.exitCode = 1;
  }
}

module.exports = {
  checkEncoding,
  findMojibakeViolations,
  findNonAsciiViolations,
  isCheckedTextFile
};
