# HK64S8x IDE Mainline Execution Checklist

This checklist is the working order for completing the compiler, flash, and debug mainlines. Each item must be backed by tests or a build/package verification before being marked complete.

## Phase 1 - Compiler C Subset

- [x] Add `do { ... } while (cond);` parsing, ASM emission, source mapping, and tests.
- [x] Add `switch/case/default` for constant integer cases, including `break` behavior and tests.
- [x] Add compound assignments for byte-sized targets: `+=`, `-=`, `&=`, `|=`, `^=`.
- [x] Add increment/decrement forms that map to supported byte operations: `x++`, `++x`, `x--`, `--x`.
- [x] Expand condition support beyond identifier/`==`/`!=`: `<`, `<=`, `>`, `>=` for 8-bit identifiers/registers compared with constants where the ISA can support it safely.
- [x] Improve diagnostics for unsupported expressions so the message includes the unsupported operator and source column.
- [x] Add regression examples covering if/else, while, for, do/while, switch, arrays, SFR writes, and returns.

## Phase 2 - Compiler Artifacts

- [x] Improve `Program Size` accounting so `RW-data` and `ZI-data` distinguish initialized and zero-initialized storage.
- [x] Add capacity diagnostics for MTP, SRAM, and SFR usage before artifact output is treated as successful.
- [x] Make `.map` list variables, registers, labels, code range, data range, and overflow notes.
- [x] Make `.lst` easier to inspect by including source line, ASM line, address, bytes, and generated text.
- [x] Add source-map tests for C line -> generated ASM line -> machine address.

## Phase 3 - Flash / Writer

- [x] Add chip/capacity guard before MTP write: block when BIN exceeds target MTP size.
- [x] Improve COM refresh behavior: preserve selected port, report added/removed ports, and warn when selected COM disappears.
- [x] Improve connection-test errors for timeout, CRC mismatch, NACK, busy, and occupied COM port.
- [x] Add Writer Output log actions: copy all, save log, clear log, and filter TX/RX/status.
- [x] Add flash throughput and elapsed-time summary.
- [x] Improve OPTION editor verification: show changed bits, default value, readback value, and mismatch highlight.

## Phase 4 - Debug

- [x] Keep Keil-style PC arrow synchronized after enter, step, run-to-cursor, and breakpoint stop.
- [x] Add breakpoint list states: enabled, disabled, clear one, clear all, and current hit indicator.
- [x] Add run-to-cursor tests for exact and nearest generated source mappings.
- [x] Improve SFR/SRAM/CODE views with address columns, changed-byte highlight, copy, and refresh.
- [x] Add debug failure messages for inactive session, stale build, missing source map, and occupied serial transport.

## Phase 5 - Verification and Release

- [x] Run focused tests for each changed area.
- [x] Run full `npm run build`.
- [x] Repackage into a fresh `release/0.0.13-*` directory.
- [x] Verify packaged `app.asar` includes docs, renderer assets, main process, and runtime resources.
