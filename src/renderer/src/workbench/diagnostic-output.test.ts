import { describe, expect, it } from 'vitest';
import { formatDiagnosticOutputLines, matchesDiagnosticOutputLine } from './diagnostic-output';

describe('diagnostic output', () => {
  it('formats diagnostics in Keil-style location format', () => {
    expect(
      formatDiagnosticOutputLines({
        severity: 'error',
        message: "expected ';' after expression",
        sourceName: 'src\\main.c',
        line: 95,
        column: 5
      })
    ).toEqual(["src/main.c(95): error: expected ';' after expression"]);
  });

  it('adds the source line and caret when source content is available', () => {
    expect(
      formatDiagnosticOutputLines(
        {
          severity: 'error',
          message: 'expected expression',
          sourceName: 'src/main.c',
          line: 2,
          column: 4
        },
        'int main(void) {\n  PA = ;\n}\n'
      )
    ).toEqual([
      'src/main.c(2): error: expected expression',
      '      PA = ;',
      '       ^'
    ]);
  });

  it('matches both Keil-style and legacy diagnostic locations', () => {
    const diagnostic = {
      severity: 'error',
      message: 'expected expression',
      sourceName: 'src/main.c',
      line: 2
    };

    expect(matchesDiagnosticOutputLine('src/main.c(2): error: expected expression', diagnostic)).toBe(true);
    expect(matchesDiagnosticOutputLine('[error] src/main.c:2 C_PARSE_ERROR expected expression', diagnostic)).toBe(true);
    expect(matchesDiagnosticOutputLine('src/main.c(3): error: expected expression', diagnostic)).toBe(false);
  });
});
