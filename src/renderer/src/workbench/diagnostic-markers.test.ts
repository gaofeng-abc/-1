import { describe, expect, it } from 'vitest';
import { createEditorMarkers, createSourceMapDecorations } from './diagnostic-markers';

describe('diagnostic markers', () => {
  it('maps diagnostics for the active editor tab into line markers', () => {
    const markers = createEditorMarkers(
      [
        {
          severity: 'error',
          code: 'C_STRUCT_MEMBER_UNKNOWN',
          message: 'Struct LedConfig has no member mode.',
          sourceName: 'src/main.c',
          line: 8
        },
        {
          severity: 'warning',
          code: 'ASM_UNUSED_LABEL',
          message: 'Unused label.',
          sourceName: 'src/startup.asm',
          line: 2
        }
      ],
      'main.c'
    );

    expect(markers).toEqual([
      {
        severity: 'error',
        code: 'C_STRUCT_MEMBER_UNKNOWN',
        message: 'Struct LedConfig has no member mode.',
        startLineNumber: 8,
        startColumn: 1,
        endLineNumber: 8,
        endColumn: 120
      }
    ]);
  });

  it('uses diagnostic column for precise Monaco marker ranges', () => {
    const markers = createEditorMarkers(
      [
        {
          severity: 'error',
          code: 'C_BREAK_OUTSIDE_LOOP',
          message: 'break used outside of a loop.',
          sourceName: 'src/main.c',
          line: 12,
          column: 5
        }
      ],
      'main.c'
    );

    expect(markers).toEqual([
      {
        severity: 'error',
        code: 'C_BREAK_OUTSIDE_LOOP',
        message: 'break used outside of a loop.',
        startLineNumber: 12,
        startColumn: 5,
        endLineNumber: 12,
        endColumn: 120
      }
    ]);
  });

  it('marks missing semicolons at the insertion point instead of stretching across the line', () => {
    const markers = createEditorMarkers(
      [
        {
          severity: 'error',
          code: 'C_MISSING_SEMICOLON',
          message: 'Expected semicolon at end of statement.',
          sourceName: 'src/main.c',
          line: 14,
          column: 15
        }
      ],
      'main.c'
    );

    expect(markers).toEqual([
      {
        severity: 'error',
        code: 'C_MISSING_SEMICOLON',
        message: 'Expected semicolon at end of statement.',
        startLineNumber: 14,
        startColumn: 15,
        endLineNumber: 14,
        endColumn: 16
      }
    ]);
  });

  it('matches Windows-style paths and clamps invalid line numbers', () => {
    const markers = createEditorMarkers(
      [
        {
          severity: 'error',
          code: 'ASM_OPERAND_INVALID',
          message: 'Cannot resolve operand.',
          sourceName: 'src\\main.c',
          line: 0
        }
      ],
      'main.c'
    );

    expect(markers[0].startLineNumber).toBe(1);
    expect(markers[0].endLineNumber).toBe(1);
  });

  it('normalizes unknown severities to info markers', () => {
    const markers = createEditorMarkers(
      [
        {
          severity: 'notice',
          code: 'DATA_SCHEMA_FALLBACK',
          message: 'Using fallback schema.',
          sourceName: 'include/hk64s8x.h',
          line: 3
        }
      ],
      'hk64s8x.h'
    );

    expect(markers[0].severity).toBe('info');
  });

  it('creates generated-code line decorations without an active-line background', () => {
    const decorations = createSourceMapDecorations(
      [
        {
          address: 0x0012,
          sourceName: 'src/main.c',
          line: 10,
          text: 'MOV A, #0x01',
          machineBytes: [0x40, 0x01],
          asmSourceName: 'build/main.asm',
          asmLine: 15
        },
        {
          address: 0x0013,
          sourceName: 'src/main.c',
          line: 12,
          text: 'RET',
          machineBytes: [0xa0, 0x00],
          asmSourceName: 'build/main.asm',
          asmLine: 20
        },
        {
          address: 0x0020,
          sourceName: 'src/startup.asm',
          line: 2,
          text: 'NOP',
          machineBytes: [0x00, 0x00]
        }
      ],
      'main.c',
      1
    );

    expect(decorations).toEqual([
      {
        line: 10,
        lineMarkerClassName: 'source-map-generated-marker',
        hoverMessage: 'MTP 0x0012: MOV A, #0x01'
      },
      {
        line: 12,
        lineMarkerClassName: 'source-map-generated-marker',
        hoverMessage: 'MTP 0x0013: RET'
      }
    ]);
    expect(decorations.some((decoration) => decoration.lineClassName === 'source-map-active-line')).toBe(false);
  });

  it('adds breakpoint and PC glyph decorations from mapped addresses', () => {
    const decorations = createSourceMapDecorations(
      [
        {
          address: 0x0012,
          sourceName: 'src/main.c',
          line: 10,
          text: 'MOV A, #0x01',
          machineBytes: [0x40, 0x01]
        },
        {
          address: 0x0013,
          sourceName: 'src/main.c',
          line: 12,
          text: 'RET',
          machineBytes: [0xa0, 0x00]
        }
      ],
      'main.c',
      null,
      [0x0012],
      0x0013
    );

    expect(decorations).toEqual([
      {
        line: 10,
        lineClassName: 'debug-breakpoint-line',
        lineMarkerClassName: 'source-map-generated-marker',
        glyphClassName: 'debug-breakpoint-glyph',
        hoverMessage: 'MTP 0x0012: MOV A, #0x01\nBreakpoint #0'
      },
      {
        line: 12,
        lineClassName: 'debug-pc-line',
        lineMarkerClassName: 'source-map-generated-marker',
        lineDecorationClassName: 'debug-pc-line-decoration',
        hoverMessage: 'MTP 0x0013: RET\nProgram counter'
      }
    ]);
  });

  it('uses the Keil-style PC arrow when a breakpoint is also on the current line', () => {
    const decorations = createSourceMapDecorations(
      [
        {
          address: 0x0012,
          sourceName: 'src/main.c',
          line: 10,
          text: 'MOV A, #0x01',
          machineBytes: [0x40, 0x01]
        }
      ],
      'main.c',
      null,
      [0x0012],
      0x0012
    );

    expect(decorations).toEqual([
      {
        line: 10,
        lineClassName: 'debug-breakpoint-line debug-pc-line',
        lineMarkerClassName: 'source-map-generated-marker',
        glyphClassName: 'debug-breakpoint-glyph',
        lineDecorationClassName: 'debug-pc-line-decoration',
        hoverMessage: 'MTP 0x0012: MOV A, #0x01\nBreakpoint #0\nProgram counter'
      }
    ]);
  });

  it('decorates disabled breakpoints separately from enabled breakpoints', () => {
    const decorations = createSourceMapDecorations(
      [
        {
          address: 0x0012,
          sourceName: 'src/main.c',
          line: 10,
          text: 'MOV A, #0x01',
          machineBytes: [0x40, 0x01]
        }
      ],
      'main.c',
      null,
      [],
      null,
      [
        {
          sourceName: 'src/main.c',
          line: 10,
          mappedLine: 10,
          address: 0x0012,
          exact: true,
          enabled: false,
          hit: false
        }
      ]
    );

    expect(decorations).toEqual([
      {
        line: 10,
        lineClassName: 'debug-breakpoint-disabled-line',
        lineMarkerClassName: 'source-map-generated-marker',
        glyphClassName: 'debug-breakpoint-disabled-glyph',
        hoverMessage: 'MTP 0x0012: MOV A, #0x01\nBreakpoint disabled'
      }
    ]);
  });
});
