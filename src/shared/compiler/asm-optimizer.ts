export type GeneratedAsmOptimizationLevel = 'none' | 'size' | 'speed';

export interface GeneratedAsmOptimizationResult {
  asm: string;
  /** Maps each optimized ASM line to the corresponding original generated line. */
  sourceLineMap: Map<number, number>;
  applied: string[];
}

interface OptimizerLine {
  text: string;
  sourceLine: number;
}

/**
 * Conservative peephole passes for C-generated assembly only. User-authored ASM
 * remains untouched so a project option cannot silently rewrite hand-written code.
 */
export function optimizeGeneratedAsm(
  asm: string,
  level: GeneratedAsmOptimizationLevel
): GeneratedAsmOptimizationResult {
  const lines = asm.split(/\r?\n/).map((text, index): OptimizerLine => ({
    text,
    sourceLine: index + 1
  }));
  const applied: string[] = [];

  if (level === 'size' || level === 'speed') {
    foldZeroStores(lines, applied);
  }
  if (level === 'size') {
    removeJumpsToFollowingLabels(lines, applied);
  }
  if (level === 'speed') {
    threadUnconditionalJumps(lines, applied);
  }

  const sourceLineMap = new Map<number, number>();
  for (const [index, line] of lines.entries()) {
    sourceLineMap.set(index + 1, line.sourceLine);
  }
  return {
    asm: `${lines.map((line) => line.text).join('\n')}\n`,
    sourceLineMap,
    applied
  };
}

function foldZeroStores(lines: OptimizerLine[], applied: string[]): void {
  for (let index = 0; index < lines.length - 1; index += 1) {
    const load = /^\s*MOV\s+A\s*,\s*#(?:0x0+|0)\s*(?:;.*)?$/i.exec(lines[index].text);
    const store = /^\s*MOV\s+([A-Za-z_]\w*)\s*,\s*A\s*(?:;.*)?$/i.exec(lines[index + 1].text);
    if (!load || !store || store[1].toUpperCase() === 'A') continue;

    lines[index] = {
      text: `    CLR ${store[1]}`,
      // The store carries the C statement mapping when two emitted lines differ.
      sourceLine: lines[index + 1].sourceLine
    };
    lines.splice(index + 1, 1);
    applied.push('folded zero store to CLR');
  }
}

function removeJumpsToFollowingLabels(lines: OptimizerLine[], applied: string[]): void {
  for (let index = 0; index < lines.length; index += 1) {
    const target = jumpTarget(lines[index].text);
    if (!target) continue;
    const next = nextSignificantLine(lines, index + 1);
    if (next < 0 || labelName(lines[next].text) !== target) continue;

    lines.splice(index, 1);
    applied.push('removed jump to immediately following label');
    index -= 1;
  }
}

function threadUnconditionalJumps(lines: OptimizerLine[], applied: string[]): void {
  const aliases = new Map<string, string>();
  for (let index = 0; index < lines.length; index += 1) {
    const label = labelName(lines[index].text);
    if (!label) continue;
    const next = nextSignificantLine(lines, index + 1);
    if (next < 0) continue;
    const target = jumpTarget(lines[next].text);
    if (target && target !== label) aliases.set(label, target);
  }

  for (const line of lines) {
    const target = jumpTarget(line.text);
    if (!target) continue;
    const resolved = resolveJumpAlias(target, aliases);
    if (resolved === target) continue;
    line.text = line.text.replace(/^(\s*JMP\s+)([A-Za-z_]\w*)\b/i, `$1${resolved}`);
    applied.push('threaded unconditional jump target');
  }
}

function resolveJumpAlias(target: string, aliases: ReadonlyMap<string, string>): string {
  const seen = new Set<string>();
  let resolved = target;
  while (aliases.has(resolved) && !seen.has(resolved)) {
    seen.add(resolved);
    resolved = aliases.get(resolved)!;
  }
  return resolved;
}

function nextSignificantLine(lines: OptimizerLine[], start: number): number {
  for (let index = start; index < lines.length; index += 1) {
    const text = lines[index].text.trim();
    if (text && !text.startsWith(';')) return index;
  }
  return -1;
}

function jumpTarget(text: string): string | null {
  return /^\s*JMP\s+([A-Za-z_]\w*)\s*(?:;.*)?$/i.exec(text)?.[1] ?? null;
}

function labelName(text: string): string | null {
  return /^\s*([A-Za-z_]\w*):\s*(?:;.*)?$/.exec(text)?.[1] ?? null;
}
