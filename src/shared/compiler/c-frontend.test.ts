import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assembleAsm } from './asm-assembler';
import { compileCToAsm } from './c-frontend';

describe('HK C frontend', () => {
  it('compiles helper-only library sources without synthesizing a second main entry', () => {
    const result = compileCToAsm(
      `void helper(void) {
          PA = 1;
      }`,
      { sourceName: 'helper.c', emitEntryPoint: false }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.asm).not.toContain('main:');
    expect(result.asm).toContain('helper:');
    expect(assembleAsm(result.asm, { sourceName: 'helper.asm' }).diagnostics).toEqual([]);
  });

  it('applies project predefined macros before compiling source', () => {
    const result = compileCToAsm(
      `void main(void) {
         PA = LED_PATTERN;
       }`,
      { sourceName: 'macro.c', defines: { LED_PATTERN: '0x2A' } }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.asm).toContain('MOV A, #0x2A');
  });

  it('lowers simple named enums to scalar constants and variables', () => {
    const result = compileCToAsm(
      `enum LedMode {
          LED_OFF = 0,
          LED_ON,
          LED_ALERT = 0x2A
       };

       enum LedMode mode;

       void main(void) {
          mode = LED_ALERT;
          PA_PIO = mode;
       }`,
      { sourceName: 'enum.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.symbols).toContainEqual(expect.objectContaining({
      name: 'mode',
      typeName: 'unsigned char',
      size: 1
    }));
    expect(result.asm).toContain('MOV A, #0x2A');
    expect(result.asm).toContain('MOV PA_PIO, A');
    expect(assembleAsm(result.asm, { sourceName: 'enum.asm' }).diagnostics).toEqual([]);
  });

  it('emits HK ASM for struct type, struct variable, and member writes', () => {
    const result = compileCToAsm(
      `struct LedConfig {
          unsigned char port;
          unsigned char pin;
          unsigned int period;
       };

       struct LedConfig led;

       int main(void) {
          led.port = 1;
          led.pin = 3;
          led.period = 500;
          PA = led.pin;
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.symbols).toContainEqual(expect.objectContaining({
      name: 'led',
      kind: 'struct-variable',
      typeName: 'LedConfig',
      address: 0x80,
      size: 4
    }));
    expect(result.asm).toContain('; struct LedConfig size=4');
    expect(result.asm).toContain('led_port EQU 0x0080');
    expect(result.asm).toContain('led_pin EQU 0x0081');
    expect(result.asm).toContain('led_period EQU 0x0082');
    expect(result.asm).toContain('MOV A, #0x01');
    expect(result.asm).toContain('MOV led_port, A');
    expect(result.asm).toContain('MOV A, led_pin');
    expect(result.asm).toContain('MOV PA, A');
  });

  it('maps emitted ASM instructions back to original C source lines', () => {
    const result = compileCToAsm(
      `struct LedConfig {
          unsigned char port;
          unsigned char pin;
          unsigned int period;
       };

       struct LedConfig led;

       int main(void) {
          led.port = 1;
          led.pin = 3;
          led.period = 500;
          PA = led.pin;
          return 0;
       }`,
      { sourceName: 'src/main.c' }
    );

    expect(result.sourceMap).toContainEqual(expect.objectContaining({
      sourceName: 'src/main.c',
      sourceLine: 10,
      asmText: 'MOV A, #0x01'
    }));
    expect(result.sourceMap).toContainEqual(expect.objectContaining({
      sourceName: 'src/main.c',
      sourceLine: 12,
      asmText: 'MOV led_period_H, A'
    }));
    expect(result.sourceMap).toContainEqual(expect.objectContaining({
      sourceName: 'src/main.c',
      sourceLine: 13,
      asmText: 'MOV PA, A'
    }));
  });

  it('reports unsupported struct pointer declarations as first-stage diagnostics', () => {
    const result = compileCToAsm(
      `struct LedConfig {
          unsigned char pin;
       };

       struct LedConfig *led;`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'C_STRUCT_POINTER_UNSUPPORTED',
      message: 'Struct pointers are outside the first-stage C subset.',
      sourceName: 'main.c',
      line: 5,
      column: 8
    });
  });

  it('reports unknown struct members with source line information', () => {
    const result = compileCToAsm(
      `struct LedConfig {
          unsigned char pin;
       };

       struct LedConfig led;

       int main(void) {
          led.mode = 1;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'C_STRUCT_MEMBER_UNKNOWN',
      message: 'Struct LedConfig has no member mode.',
      sourceName: 'main.c',
      line: 8,
      column: 11
    });
  });

  it('reports malformed C assignments as syntax errors', () => {
    const result = compileCToAsm(
      `struct LedConfig {
          unsigned char pin;
       };

       struct LedConfig led;

       int main(void) {
          led. = ;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Malformed assignment statement.',
      sourceName: 'main.c',
      line: 8,
      column: 11
    });
  });

  it('reports missing semicolons for assignment and return statements', () => {
    const result = compileCToAsm(
      `struct LedConfig {
          unsigned char pin;
       };

       struct LedConfig led;

       int main(void) {
          led.pin = 1
          return 0
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_MISSING_SEMICOLON',
        message: 'Expected semicolon at end of statement.',
        sourceName: 'main.c',
        line: 8,
        column: 22
      })
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_MISSING_SEMICOLON',
        message: 'Expected semicolon at end of statement.',
        sourceName: 'main.c',
        line: 9,
        column: 19
      })
    );
  });

  it('accepts trailing block comments after semicolon-terminated statements', () => {
    const result = compileCToAsm(
      `int main(void) {
          PA_POE = 0x3F;    /* PA0-PA5 output enable */
          PA_PIO = 0x01;    /* PA0 high */
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.code === 'C_MISSING_SEMICOLON')).toEqual([]);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    MOV PA_PIO, A');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('reports unknown C identifiers instead of silently ignoring them', () => {
    const result = compileCToAsm(
      `int main(void) {
          PA = missing;
          PX = 1;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_IDENTIFIER_UNKNOWN',
        message: 'Unknown identifier missing.',
        sourceName: 'main.c',
        line: 2
      })
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_IDENTIFIER_UNKNOWN',
        message: 'Unknown identifier PX.',
        sourceName: 'main.c',
        line: 3,
        column: 11
      })
    );
  });

  it('reports unsupported C statements instead of silently ignoring them', () => {
    const result = compileCToAsm(
      `int main(void) {
          GPIO_Init();
          while (1) {
              PA = 1;
          }
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_STATEMENT_UNSUPPORTED',
        message: 'Unsupported C statement GPIO_Init().',
        sourceName: 'main.c',
        line: 2,
        column: 11
      })
    );
  });

  it('reports unbalanced C braces as syntax errors', () => {
    const result = compileCToAsm(
      `int main(void) {
          PA = 1;
      `,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_SYNTAX_ERROR',
        message: 'Unbalanced braces in C source.',
        sourceName: 'main.c',
        line: 3,
        column: 6
      })
    );
  });

  it('emits scalar declarations, scalar copies, literals, and accumulator expressions', () => {
    const result = compileCToAsm(
      `typedef unsigned char uint8_t;
       typedef unsigned int uint16_t;

       unsigned char globalByte;
       uint16_t globalWord;
       unsigned int copiedWord;

       int main(void) {
          uint8_t local;
          globalByte = 0x12;
          local = globalByte;
          PA = local + 1;
          globalByte = PA ^ 0x0F;
          globalWord = 0x1234;
          copiedWord = globalWord;
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.symbols).toContainEqual(expect.objectContaining({
      name: 'globalByte',
      kind: 'global-variable',
      typeName: 'unsigned char',
      address: 0x80,
      size: 1
    }));
    expect(result.symbols).toContainEqual(expect.objectContaining({
      name: 'globalWord',
      kind: 'global-variable',
      typeName: 'unsigned int',
      address: 0x81,
      size: 2
    }));
    expect(result.asm).toContain('globalByte EQU 0x0080');
    expect(result.asm).toContain('globalWord EQU 0x0081');
    expect(result.asm).toContain('globalWord_H EQU 0x0082');
    expect(result.asm).toContain('copiedWord EQU 0x0083');
    expect(result.asm).toContain('copiedWord_H EQU 0x0084');
    expect(result.asm).toContain('main_local EQU 0x0085');
    expect(result.asm).toContain('MOV A, #0x12');
    expect(result.asm).toContain('MOV globalByte, A');
    expect(result.asm).toContain('MOV A, globalByte');
    expect(result.asm).toContain('MOV main_local, A');
    expect(result.asm).toContain('ADD A, #0x01');
    expect(result.asm).toContain('XOR A, #0x0F');
    expect(result.asm).toContain('MOV A, #0x34');
    expect(result.asm).toContain('MOV globalWord, A');
    expect(result.asm).toContain('MOV A, #0x12');
    expect(result.asm).toContain('MOV globalWord_H, A');
    expect(result.asm).toContain('MOV A, globalWord_H');
    expect(result.asm).toContain('MOV copiedWord_H, A');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles comma-separated declarations and byte shift expressions', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char i,j;
          unsigned char led = 1, k = 2;
          i = 0;
          j = 1;
          PA_PIO = 0x01 << k;
          led <<= 1;
          led >>= 1;
          PA = led >> k;
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('main_i EQU 0x0080');
    expect(result.asm).toContain('main_j EQU 0x0081');
    expect(result.asm).toContain('__c_shift_value EQU 0x0084');
    expect(result.asm).toContain('__c_shift_count EQU 0x0085');
    expect(result.asm).toContain('    RLR __c_shift_value');
    expect(result.asm).toContain('    RRR __c_shift_value');
    expect(result.asm).toContain('    DECSZR __c_shift_count');
    expect(result.asm).not.toContain('    ADDR A, __c_shift_value');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('emits logical left shifts for constant shift expressions', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char led;
          led = 1;
          led = led << 1;
          PA_PIO = led >> 1;
       }`,
      { sourceName: 'constant-shift.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    RLR __c_shift_value');
    expect(result.asm).toContain('    RRR __c_shift_value');
    expect(result.asm).not.toContain('    ADDR A, __c_shift_value');
    expect(result.asm).not.toContain('__c_expr_shift_loop');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('keeps a compact T0 interrupt marquee on the shared vector and uses logical left shifts', () => {
    const result = compileCToAsm(
      `#include "hk64s8x.h"

       volatile uint8_t Index = 1;
       volatile uint8_t Tick = 0;

       void HK_ISR(void) {
         if ((IW1F & 0x01) != 0) {
           IW1F = IW1F & 0xFE;
           Tick++;
         }
       }

       void main(void) {
         PA_POE = 0x3F;
         PA_PIO = 0x01;
         T0_OVR = 0xFF;
         IW1F = IW1F & 0xFE;
         T2_PS = T2_PS | 0x08;
         IW1E = IW1E | 0x01;
         T0_PS = 0x18;

         while (1) {
           if (Tick == 12) {
             Tick = 0;
             PA_PIO = 0x01 << Index;
             Index++;
             if (Index == 6) {
               Index = 0;
             }
           }
         }
       }`,
      { sourceName: 't0-marquee.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('ORG 0x0008');
    expect(result.asm).toContain('    JMP HK_ISR');
    expect(result.asm).toContain('    RLR __c_shift_value');
    expect(result.asm).not.toContain('    ADDR A, __c_shift_value');
    expect(result.asm).toContain('    RETI');
    expect(result.asm).not.toContain('__c_expr_div_loop');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('rejects register names that are not defined for the first-stage C frontend', () => {
    const result = compileCToAsm(
      `int main(void) {
          PX = 1;
          ACC = 1;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_IDENTIFIER_UNKNOWN',
        message: 'Unknown identifier PX.',
        sourceName: 'main.c',
        line: 2,
        column: 11
      })
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_IDENTIFIER_UNKNOWN',
        message: 'Unknown identifier ACC.',
        sourceName: 'main.c',
        line: 3,
        column: 11
      })
    );
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('rejects scalar variables that exceed the on-chip RAM data-address range', () => {
    const declarations = Array.from({ length: 65 }, (_, index) => `unsigned char v${index};`).join('\n');
    const result = compileCToAsm(
      `${declarations}
       int main(void) {
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_DATA_ADDRESS_RANGE',
        message: 'Variable v64 exceeds the 8-bit data address range.',
        sourceName: 'main.c',
        line: 65,
        column: 1
      })
    );
    expect(result.asm).not.toContain('v64 EQU');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('rejects scalar copies between different operand widths', () => {
    const result = compileCToAsm(
      `unsigned int word;
       unsigned char byte;

       int main(void) {
          word = byte;
          byte = word;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'C_ASSIGNMENT_WIDTH_MISMATCH',
      message: 'Cannot assign an 8-bit value to a 16-bit target in the first-stage C subset.',
      sourceName: 'main.c',
      line: 5
    });
    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'C_ASSIGNMENT_WIDTH_MISMATCH',
      message: 'Cannot assign a 16-bit value to an 8-bit target in the first-stage C subset.',
      sourceName: 'main.c',
      line: 6
    });
    expect(result.asm).not.toContain('MOV A, byte\n    MOV word, A');
    expect(result.asm).not.toContain('MOV A, word\n    MOV byte, A');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('emits return as a terminating instruction instead of a no-op', () => {
    const result = compileCToAsm(
      `int main(void) {
          PA = 1;
          return 0;
          PA = 2;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.asm).toContain('MOV A, #0x01');
    expect(result.asm).not.toContain('MOV A, #0x02');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('reports unsupported return values with source line information', () => {
    const result = compileCToAsm(
      `unsigned char code;

       int main(void) {
          return code;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_RETURN_UNSUPPORTED',
        message: 'Only return; and return 0; are supported in the first-stage C subset.',
        sourceName: 'main.c',
        line: 4
      })
    );
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('emits main before helper function bodies and lowers no-argument calls', () => {
    const result = compileCToAsm(
      `void init(void) {
          PA = 1;
       }

       int main(void) {
          init();
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.asm.indexOf('main:')).toBeLessThan(result.asm.indexOf('init:'));
    expect(result.asm).toContain('    CALL init');
    expect(result.asm).toContain('init:');
    expect(result.asm).toContain('    RET');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('does not emit helper functions that main and the ISR cannot reach', () => {
    const result = compileCToAsm(
      `static void unused(void) {
          PA_PIO = 0x80;
       }

       static void init(void) {
          PA_PIO = 0x01;
       }

       int main(void) {
          init();
       }`,
      { sourceName: 'dead-helper.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('init:');
    expect(result.asm).not.toContain('unused:');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('marshals up to four unsigned char parameters before CALL', () => {
    const result = compileCToAsm(
      `void set_leds(unsigned char a, unsigned char b) {
          PA = a;
          PA = b;
       }

       int main(void) {
          unsigned char value;
          value = 0x11;
          set_leds(value, 0x22);
          return 0;
       }`,
      { sourceName: 'params.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('set_leds_a EQU');
    expect(result.asm).toContain('set_leds_b EQU');
    expect(result.asm).toContain('MOV set_leds_a, A');
    expect(result.asm).toContain('MOV A, #0x22');
    expect(result.asm).toContain('CALL set_leds');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('expands simple integer #define macros before compile', () => {
    const result = compileCToAsm(
      `#include "hk64s8x.h"
       #define MASK 0x40

       int main(void) {
          PA_POE |= MASK;
          return 0;
       }`,
      { sourceName: 'define.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('0x40');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('emits a shared interrupt vector at ORG 0x0008 for ISR-named C functions', () => {
    const result = compileCToAsm(
      `void T0_ISR(void) {
          PA = 1;
          return;
       }

       int main(void) {
          PA = 0;
          while (1) {
          }
       }`,
      { sourceName: 'interrupt.c' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.asm).toContain('ORG 0x0000');
    expect(result.asm).toContain('    JMP main');
    expect(result.asm).toContain('ORG 0x0008');
    expect(result.asm).toContain('    JMP T0_ISR');
    expect(result.asm).toContain('T0_ISR:');
    expect(result.asm).toContain('    RETI');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('reports multiple C interrupt entry functions', () => {
    const result = compileCToAsm(
      `void ISR(void) {
       }

       void T0_ISR(void) {
       }

       int main(void) {
       }`,
      { sourceName: 'interrupt.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_INTERRUPT_MULTIPLE',
        message: 'Only one shared interrupt entry function is supported.',
        sourceName: 'interrupt.c',
        line: 4
      })
    );
  });

  it('compiles scalar initializers and one-dimensional arrays with constant indexes', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char seeded = 1;
          unsigned char values[3] = { 1, 2, 3 };
          unsigned char item;
          values[1] = seeded;
          item = values[2];
          PA = item;
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.asm).toContain('main_seeded EQU');
    expect(result.asm).toContain('main_values_0 EQU');
    expect(result.asm).toContain('main_values_1 EQU');
    expect(result.asm).toContain('main_values_2 EQU');
    expect(result.asm).toContain('MOV A, #0x01');
    expect(result.asm).toContain('MOV main_seeded, A');
    expect(result.asm).toContain('MOV main_values_1, A');
    expect(result.asm).toContain('MOV A, main_values_2');
    expect(result.asm).toContain('MOV main_item, A');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles global one-dimensional arrays and int arrays with constant indexes', () => {
    const result = compileCToAsm(
      `unsigned char table[4] = { 1, 2, 3, 4 };
       int counters[2] = { 10, 20 };
       int main(void) {
          unsigned char x;
          x = table[3];
          counters[1] = 30;
          PA = x;
          return 0;
       }`,
      { sourceName: 'global_arrays.c' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.asm).toContain('table_0 EQU');
    expect(result.asm).toContain('table_3 EQU');
    expect(result.asm).toContain('counters_0 EQU');
    expect(result.asm).toContain('counters_1 EQU');
    expect(result.asm).toContain('MOV A, table_3');
    expect(result.asm).toContain('MOV A, #0x1E');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('zero-initializes uninitialized global variables and arrays at main entry', () => {
    const result = compileCToAsm(
      `unsigned char tick;
       int count;
       unsigned char table[2];
       int main(void) {
          return 0;
       }`,
      { sourceName: 'global_zero_init.c' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.asm).toMatch(/main:\n    MOV A, #0x00\n    MOV tick, A/);
    expect(result.asm).toMatch(/MOV count, A\n    MOV A, #0x00\n    MOV count_H, A/);
    expect(result.asm).toContain('MOV table_0, A');
    expect(result.asm).toContain('MOV table_1, A');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('reports unsupported declarations while compiling supported arithmetic operators', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char values[2][2];
          unsigned char *ptr;
          unsigned char seeded = unknown_flag;
          PA += 1;
          PA = PA * 2;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_ARRAY_UNSUPPORTED',
        message: 'Only one-dimensional arrays with a constant length are supported.',
        sourceName: 'main.c',
        line: 2,
        column: 11
      })
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_POINTER_UNSUPPORTED',
        message: 'Pointer declarations are outside the first-stage C subset.',
        sourceName: 'main.c',
        line: 3,
        column: 11
      })
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'C_IDENTIFIER_UNKNOWN',
        message: 'Unknown identifier unknown_flag.',
        sourceName: 'main.c'
      })
    );
    expect(result.diagnostics).not.toContainEqual(
      expect.objectContaining({
        code: 'C_OPERATOR_UNSUPPORTED',
        message: 'Operator += is outside the first-stage C subset.'
      })
    );
    expect(result.diagnostics).not.toContainEqual(expect.objectContaining({
      code: 'C_OPERATOR_UNSUPPORTED',
      line: 6
    }));
    expect(result.asm).toContain('__c_expr_mul_loop');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('reports pointers and struct-member arrays without mistaking arithmetic initializers for pointers', () => {
    const result = compileCToAsm(
      `struct DisplayState {
          unsigned char digits[4];
          unsigned char *active;
       };
       unsigned char *globalPointer;
       void (*callback)(void);
       int main(void) {
          unsigned char calculated = 2 * 3;
          unsigned int word = 1;
          word = word << 1;
          PA = calculated;
       }`,
      { sourceName: 'unsupported-layouts.c' }
    );

    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_ARRAY_UNSUPPORTED',
      message: 'Arrays inside struct definitions are outside the first-stage C subset.',
      line: 2
    }));
    expect(result.diagnostics.filter((diagnostic) =>
      diagnostic.code === 'C_POINTER_UNSUPPORTED' || diagnostic.code === 'C_STRUCT_POINTER_UNSUPPORTED'
    )).toHaveLength(3);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_INITIALIZER_UNSUPPORTED',
      message: 'Scalar initializers must be integer literals or identifiers in the first-stage C subset.',
      line: 8
    }));
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_OPERATOR_UNSUPPORTED',
      message: 'Operator << is outside the first-stage C subset for 16-bit targets.',
      line: 10
    }));
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles if/else while and for control flow into assembleable ASM', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char flag;
          unsigned char i;
          flag = 1;
          if (flag) {
              PA = 1;
          } else {
              PA = 0;
          }
          while (flag) {
              flag = 0;
          }
          for (i = 0; i != 3; i = i) {
              PA = i;
              break;
          }
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    SZ main_flag');
    expect(result.asm).toContain('    SE main_i');
    expect(result.asm).toContain('    JMP ');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('emits instructions from supported if/else and while blocks', () => {
    const result = compileCToAsm(
      `int main(void) {
          if (PA) {
              PA = 0x55;
          } else {
              PA = 0xAA;
          }
          while (PA) {
              PA = 0x33;
          }
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('0x55');
    expect(result.asm).toContain('0xAA');
    expect(result.asm).toContain('0x33');
    expect(result.asm).toContain('__c_main_exit:');
    expect(result.asm).toContain('    JMP __c_main_exit');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles unary-minus, binary, and parenthesized identifier assignments', () => {
    const result = compileCToAsm(
      `unsigned char local;

       int main(void) {
          local = 3;
          PA = -1;
          PA = 0b1010;
          PA = (local);
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('MOV A, #0xFF');
    expect(result.asm).toContain('MOV A, #0x0A');
    expect(result.asm).toContain('MOV A, local');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('accepts __interrupt attribute and strips const/volatile/static qualifiers', () => {
    const result = compileCToAsm(
      `void timer_tick(void) __interrupt(0) {
          PA = 1;
       }

       int main(void) {
          volatile unsigned char ticks = 0;
          const unsigned char mask = 0x01;
          static unsigned char copy = 0x01;
          ticks++;
          PA = copy;
          while (1) {
          }
       }`,
      { sourceName: 'interrupt_attr.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('ORG 0x0008');
    expect(result.asm).toContain('JMP timer_tick');
    expect(result.asm).toContain('timer_tick:');
    expect(result.asm).toContain('RETI');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('accepts C51 interrupt 1 syntax and maps it to the shared interrupt vector', () => {
    const result = compileCToAsm(
      `void HK_ISR(void) interrupt 1 {
          PA_PIO = 0x01;
       }

       void main(void) {
          while (1) {
          }
       }`,
      { sourceName: 'interrupt_c51.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.diagnostics).not.toContainEqual(expect.objectContaining({ code: 'C_INTERRUPT_VECTOR_IGNORED' }));
    expect(result.asm).toContain('ORG 0x0008');
    expect(result.asm).toContain('    JMP HK_ISR');
    expect(result.asm).toContain('HK_ISR:');
    expect(result.asm).toContain('MOV __c_isr_saved_a, A');
    expect(result.asm).toContain('MOV A, __c_isr_saved_a');
    expect(result.asm).toMatch(/HK_ISR:\n    MOV __c_isr_saved_a, A[\s\S]*MOV A, __c_isr_saved_a\n    RETI/);
    expect(result.asm).toContain('    RETI');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('preserves STATUS and shared compiler temporaries across interrupts', () => {
    const result = compileCToAsm(
      `void HK_ISR(void) interrupt 1 {
          PA_PIO = PA_PIO << 1;
       }

       void main(void) {
          PA_PIO = PA_PIO << 1;
          while (1) {
          }
       }`,
      { sourceName: 'interrupt-context.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('__c_isr_saved_status EQU');
    expect(result.asm).toContain('__c_isr_saved_shift_value EQU');
    expect(result.asm).toMatch(/HK_ISR:[\s\S]*MOV A, STATUS[\s\S]*MOV __c_isr_saved_status, A/);
    expect(result.asm).toMatch(/MOV A, __c_isr_saved_shift_value[\s\S]*MOV __c_shift_value, A[\s\S]*MOV STATUS, A[\s\S]*MOV A, __c_isr_saved_a\n    RETI/);
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('warns when __interrupt vector number is not zero', () => {
    const result = compileCToAsm(
      `void handler(void) __interrupt(3) {
       }

       int main(void) {
       }`,
      { sourceName: 'interrupt_warn.c' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        code: 'C_INTERRUPT_VECTOR_IGNORED',
        sourceName: 'interrupt_warn.c'
      })
    );
    expect(result.asm).toContain('ORG 0x0008');
    expect(result.asm).toContain('JMP handler');
  });

  it('compiles identifier-to-identifier initializers and relational conditions', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char left;
          unsigned char right;
          unsigned char seeded = left;
          left = 1;
          right = 2;
          if (left < right) {
              PA = 1;
          }
          if (left <= right) {
              PA = 2;
          }
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('MOV A, main_left');
    expect(result.asm).toContain('SUBR A, __c_rel_cnt');
    expect(result.asm).toContain('BTSZ STATUS, 0');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('initializes local static variables once at startup instead of every function call', () => {
    const result = compileCToAsm(
      `void tick(void) {
          static unsigned char count = 7;
          count++;
          PA = count;
       }

       void main(void) {
          tick();
          tick();
       }`,
      { sourceName: 'static-local.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const helperAsm = result.asm.slice(result.asm.indexOf('tick:'));
    expect(result.asm).toMatch(/main:[\s\S]*MOV tick_count, A[\s\S]*CALL tick/);
    expect(helperAsm).not.toContain('MOV A, #0x07');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('rejects writes to const variables and unsupported local static initializers', () => {
    const result = compileCToAsm(
      `void helper(void) {
          unsigned char seed = 1;
          static unsigned char cached = seed;
       }

       void main(void) {
          const unsigned char value = 1;
          value = 2;
          value++;
          value += 1;
       }`,
      { sourceName: 'const-static.c' }
    );

    expect(result.diagnostics.filter((item) => item.code === 'C_CONST_ASSIGNMENT')).toHaveLength(3);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_INITIALIZER_UNSUPPORTED',
      message: 'Local static variables require an integer-literal initializer in the first-stage C subset.'
    }));
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('rejects recursive and interrupt-reentrant calls that would overwrite static local RAM', () => {
    const recursive = compileCToAsm(
      `void first(void) {
          second();
       }
       void second(void) {
          first();
       }
       void main(void) {
          first();
       }`,
      { sourceName: 'recursive.c' }
    );
    expect(recursive.diagnostics.filter((item) => item.code === 'C_RECURSION_UNSUPPORTED')).toHaveLength(2);
    expect(assembleAsm(recursive.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);

    const interruptReentrant = compileCToAsm(
      `void update(void) {
          unsigned char local = 1;
          PA = local;
       }
       void HK_ISR(void) interrupt 1 {
          update();
       }
       void main(void) {
          update();
          HK_ISR();
       }`,
      { sourceName: 'interrupt-reentrant.c' }
    );
    expect(interruptReentrant.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_ISR_REENTRANCY_UNSUPPORTED'
    }));
    expect(interruptReentrant.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_INTERRUPT_CALL_UNSUPPORTED'
    }));
    expect(interruptReentrant.asm).not.toContain('    CALL HK_ISR');
    expect(assembleAsm(interruptReentrant.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('preserves register operands for byte arithmetic and comparisons', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char left;
          unsigned char right;
          unsigned char sum;
          unsigned char remainder;
          left = 5;
          right = 2;
          sum = left + right;
          remainder = left % right;
          if (left < right) {
              PA = sum;
          }
          return 0;
       }`,
      { sourceName: 'register_binary_ops.c' }
    );

    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    ADDR A, __c_binop_left');
    expect(result.asm).toContain('    MOV A, __c_binop_left');
    expect(result.asm).toContain('    SUBR A, __c_rel_cnt');
    expect(result.asm).not.toContain('    ADDR A, main_right');
    expect(result.asm).not.toContain('    SUB A, main_right');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles byte compound assignments into supported arithmetic and bitwise operations', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char value;
          value = 0x10;
          value += 1;
          value -= 2;
          value &= 0x0F;
          value |= 0x80;
          value ^= 0x55;
          PA = value;
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    ADD A, #0x01');
    expect(result.asm).toContain('    SUB A, #0x02');
    expect(result.asm).toContain('    AND A, #0x0F');
    expect(result.asm).toContain('    OR A, #0x80');
    expect(result.asm).toContain('    XOR A, #0x55');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles byte increment and decrement statements', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char value;
          value = 0x10;
          ++value;
          value++;
          --value;
          value--;
          PA = value;
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    ADD A, #0x01');
    expect(result.asm).toContain('    SUB A, #0x01');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('uses unique labels for multiple 16-bit updates on the same source line', () => {
    const result = compileCToAsm(
      `int main(void) { unsigned int first; unsigned int second; first++; second++; first--; second--; }`,
      { sourceName: 'same-line-word-update.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm.match(/__c_inc16_done_1_\d+:/g)).toHaveLength(2);
    expect(result.asm.match(/__c_dec16_done_1_\d+:/g)).toHaveLength(2);
    expect(result.asm).toContain('SZ main_first');
    expect(result.asm).toContain('SZ main_second');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles byte relational conditions against constants', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char i;
          i = 0;
          while (i < 3) {
              PA = i;
              i++;
          }
          if (3 <= i) {
              PA = 0x77;
          }
          if (i > 1) {
              PA = 0x88;
          }
          if (i >= 2) {
              PA = 0x99;
          }
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    SE #0x00');
    expect(result.asm).toContain('    SE #0x01');
    expect(result.asm).toContain('    SE #0x02');
    expect(result.asm).toContain('0x77');
    expect(result.asm).toContain('0x88');
    expect(result.asm).toContain('0x99');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('rejects 16-bit conditions instead of silently testing only the low byte', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned int x = 0x0100;
          unsigned int y = 0x0101;
          if (x) {
              PA = 1;
          }
          if (x == 0x0100) {
              PA = 2;
          }
          if (0x0100 != x) {
              PA = 3;
          }
          if (x == y) {
              PA = 4;
          }
       }`,
      { sourceName: 'word-conditions.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.code === 'C_CONDITION_UNSUPPORTED')).toHaveLength(4);
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('rejects out-of-range byte conditions and unknown condition identifiers', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char value = 0;
          if (value == 0x100) {
              PA = 1;
          }
          if (-1 != value) {
              PA = 2;
          }
          if ((value & 0x100) == 0) {
              PA = 3;
          }
          if (missing_flag) {
              PA = 4;
          }
       }`,
      { sourceName: 'invalid-byte-condition.c' }
    );

    expect(result.diagnostics.filter((item) => item.code === 'C_CONDITION_UNSUPPORTED')).toHaveLength(3);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_IDENTIFIER_UNKNOWN',
      message: 'Unknown identifier missing_flag.'
    }));
    expect(result.asm).not.toContain('missing_flag');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('rejects out-of-range switch cases and local declarations that cannot preserve C initialization order', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char value = 0;
          PA = 0;
          unsigned char late = 1;
          if (value) {
              unsigned char nested = 2;
          }
          for (unsigned char index = 0; index < 2; index++) {
              PA = index;
          }
          switch (value) {
          case 0:
              PA = 1;
              break;
          case 0x100:
              PA = 2;
              break;
          case 0:
              PA = 3;
              break;
          }
       }`,
      { sourceName: 'declaration-switch.c' }
    );

    expect(result.diagnostics.filter((item) => item.code === 'C_DECLARATION_SCOPE_UNSUPPORTED')).toHaveLength(3);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_SWITCH_UNSUPPORTED',
      message: 'case value 256 is outside the supported 8-bit range 0x00..0xFF.'
    }));
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'C_SWITCH_UNSUPPORTED',
      message: 'Duplicate case value 0.'
    }));
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles T0-style masked register conditions', () => {
    const result = compileCToAsm(
      `int main(void) {
          while ((IW1F & 0x01) == 0) {
              ;
          }
          if ((PA_PIO & 0x20) != 0) {
              PA_PIO = 0x00;
          }
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    MOV A, IW1F');
    expect(result.asm).toContain('    AND A, #0x01');
    expect(result.asm).toContain('    AND A, #0x20');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles logical conditions with &&, ||, and !', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char left;
          unsigned char right;
          if (left && right) {
              PA = 1;
          }
          if (!left || right) {
              PA = 2;
          }
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('_or_right');
    expect(result.asm).toContain('_not_body');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles else-if chains as nested structured if statements', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char state;
          state = 1;
          if (state == 0) {
              PA_PIO = 0x01;
          } else if (state == 1) {
              PA_PIO = 0x02;
          } else {
              PA_PIO = 0x04;
          }
       }`,
      { sourceName: 'else-if.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('0x01');
    expect(result.asm).toContain('0x02');
    expect(result.asm).toContain('0x04');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles uint8_t multiplication, division, modulo, and nested shift expressions', () => {
    const result = compileCToAsm(
      `#include "hk64s8x.h"

       void main(void) {
          uint8_t Index = 0;
          Index++;
          Index = Index % 8;
          PA_PIO = 0x01 << (Index % 8);
          Index *= 3;
          Index /= 2;
          Index %= 2;
       }`,
      { sourceName: 'operators.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('__c_expr_div_loop');
    expect(result.asm).toContain('__c_expr_mul_loop');
    expect(result.asm).toContain('__c_shift_value');
    expect(result.asm).toContain('    RLR __c_shift_value');
    expect(result.asm).not.toContain('    ADDR A, __c_shift_value');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('compiles do/while and switch/case/default control flow', () => {
    const result = compileCToAsm(
      `int main(void) {
          unsigned char mode;
          mode = 1;
          do {
              PA = 0x44;
              mode = 0;
          } while (mode);
          switch (mode) {
          case 1:
              PA = 0x11;
              break;
          case 2:
              PA = 0x22;
          default:
              PA = 0x33;
          }
          return 0;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics).not.toContainEqual(expect.objectContaining({ code: 'C_DO_UNSUPPORTED' }));
    expect(result.diagnostics).not.toContainEqual(expect.objectContaining({ code: 'C_SWITCH_UNSUPPORTED' }));
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('0x44');
    expect(result.asm).toContain('0x11');
    expect(result.asm).toContain('0x22');
    expect(result.asm).toContain('0x33');
    expect(result.asm).toContain('    SE #0x01');
    expect(result.asm).toContain('    SE #0x02');
    expect(result.asm).toContain('__c_main_exit:');
    expect(result.asm).toContain('    JMP __c_main_exit');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('keeps the mainline regression C example compileable and assembleable', () => {
    const source = readFileSync('examples/mainline-regression-c/src/main.c', 'utf8');
    const result = compileCToAsm(source, { sourceName: 'examples/mainline-regression-c/src/main.c' });

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('    SE PA');
    expect(result.asm).toContain('    SE #0x00');
    expect(result.asm).toContain('    SE #0x01');
    expect(result.asm).toContain('    SE #0x02');
    expect(result.asm).toContain('    MOV PA_POE, A');
    expect(result.asm).toContain('    MOV A, main_table_0');
    expect(result.asm).toContain('__c_main_exit:');
    expect(result.asm).toContain('    JMP __c_main_exit');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });

  it('uses real HK64S8x SFR register addresses and compatibility aliases', () => {
    const result = compileCToAsm(
      `int main(void) {
         PA_POE = 0x3F;
         PA = 0x01;
         PA_POD = 0x02;
         PA_OE = 0x3F;
         PA_PIO = PA_OD;
         PB_OE = 0x01;
         P1_POD = PB_PIO;
       }`,
      { sourceName: 'main.c' }
    );

    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(result.asm).toContain('PA EQU 0x0032');
    expect(result.asm).toContain('PA_POD EQU 0x0032');
    expect(result.asm).toContain('PA_POE EQU 0x0035');
    expect(result.asm).toContain('PA_OE EQU 0x0035');
    expect(result.asm).toContain('PA_PIO EQU 0x0038');
    expect(result.asm).toContain('PB_OE EQU 0x0075');
    expect(result.asm).toContain('P1_POD EQU 0x0072');
    expect(result.asm).toContain('MOV PA_PIO, A');
    expect(assembleAsm(result.asm, { sourceName: 'generated.asm' }).diagnostics).toEqual([]);
  });
});
