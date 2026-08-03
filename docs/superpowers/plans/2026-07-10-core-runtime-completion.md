# HK64S8x Core Runtime Completion Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the compiler, source mapping, flash, debug, simulation, regression, and installer paths before returning to Kun startup performance.

**Architecture:** Preserve the existing Electron main/preload/renderer boundaries. Extend compiler and protocol behavior in shared modules with tests first, then connect renderer commands through typed IPC. Treat unsupported C syntax, stale build artifacts, invalid protocol state, and incomplete debug state as hard failures with explicit diagnostics.

**Tech Stack:** Electron, React, TypeScript, Monaco Editor, Vitest, serialport, electron-builder.

---

## Scope Decision

- Kun UI and local-service integration remain unchanged in this plan.
- The approximately three-second Kun cold start is deferred.
- Existing UI design work remains the baseline; visible changes are limited to functionality required by the core workflows.
- All PowerShell verification commands must set console and pipeline output to UTF-8.
- Source edits must use narrow patches; do not bulk re-encode files.

### Task 1: HK C Frontend Correctness

**Files:**
- Modify: `src/shared/compiler/c-frontend.ts`
- Modify: `src/shared/compiler/c-frontend.test.ts`
- Modify as required: `src/shared/compiler/asm-assembler.ts`
- Modify as required: `src/shared/compiler/asm-assembler.test.ts`

- [ ] Add failing tests for scalar declarations, scalar assignment, literal formats, variable-to-variable assignment, arithmetic expressions, function declarations/calls, and supported control flow.
- [ ] Add failing tests proving unsupported arrays, pointers, operators, and control-flow forms produce line-specific errors.
- [ ] Implement the smallest parser/emitter changes required by each failing test.
- [ ] Verify generated ASM assembles without diagnostics.
- [ ] Verify build failure occurs whenever the frontend emits an error.

**Supported scope for this pass:**

- Scalar declarations and assignments for built-in 8-bit/16-bit integer types
  and the bundled fixed-width typedef names.
- Decimal and hexadecimal literals, scalar/register reads, and accumulator-based
  `+`, `-`, `&`, `|`, and `^` expressions that the current assembler can encode.
- No-argument function definitions and calls lowered to labels, `CALL`, and `RET`.
- Control flow is implemented only where the existing instruction set can encode
  correct semantics. Every unsupported form must produce an exact line diagnostic.
- Arrays, pointers, unsupported initializers/operators, and silently discarded
  statements are forbidden.

### Task 2: Source Map Precision and Artifact Navigation

**Files:**
- Modify: `src/main/build-service.ts`
- Modify: `src/main/build-service.test.ts`
- Modify: `src/renderer/src/App.tsx`
- Modify: `src/renderer/src/workbench/workbench-state.ts`
- Modify tests under: `src/renderer/src/workbench`

- [ ] Add failing tests for exact-line diagnostic references.
- [ ] Add failing tests for ASM label/EQU symbol references.
- [ ] Add failing reducer/navigation tests for opening generated ASM artifacts.
- [ ] Implement exact references and generated-artifact loading.
- [ ] Verify C, ASM, and MTP navigation for duplicate basenames.

### Task 3: MTP OPTION Payload and Protocol Reliability

**Files:**
- Modify: `src/shared/flash-service.ts`
- Modify: `src/shared/flash-service.test.ts`
- Modify: `src/main/flash-program-service.ts`
- Modify: `src/main/flash-program-service.test.ts`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/global.d.ts`
- Modify: `src/renderer/src/App.tsx`

- [ ] Add a failing renderer-to-main contract test for the current OPTION start address and bytes.
- [ ] Pass the OPTION payload through renderer, preload, IPC, and `programProjectMtp`.
- [ ] Add failing tests for timeout, CRC, and device-busy retries.
- [ ] Implement command-specific timeout metadata and deterministic retry limits/logs.
- [ ] Verify a failed or stale build never opens the serial port.

### Task 4: Editor-Centric Debugging

**Files:**
- Modify: `src/shared/debug-state.ts`
- Modify: `src/shared/debug-state.test.ts`
- Modify: `src/main/hardware-debug-service.ts`
- Modify: `src/main/hardware-debug-service.test.ts`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/global.d.ts`
- Modify: `src/renderer/src/App.tsx`
- Modify tests under: `src/renderer/src/workbench`

- [ ] Reject non-success 0x89 status payloads.
- [ ] Resolve editor source lines to MTP addresses from the current source map.
- [ ] Make F9 and gutter actions toggle the resolved breakpoint.
- [ ] Implement Run to Cursor with temporary breakpoint cleanup.
- [ ] Route Clear All Breakpoints to the actual clear-all command.
- [ ] Add run-state breakpoint monitoring and source reveal.

### Task 5: Instruction-Driven Simulation and Test Windows

**Files:**
- Modify or create modules under: `src/main`
- Modify: `src/main/device-test-service.ts`
- Modify: `src/main/device-test-service.test.ts`
- Modify: `src/main/hardware-debug-service.ts`
- Modify: `src/main/hardware-debug-service.test.ts`
- Modify: `src/renderer/src/App.tsx`

- [ ] Add failing tests for PC advance, register/memory effects, stop, step, run, and breakpoint hit.
- [ ] Load successful build output into a deterministic software simulator.
- [ ] Expose complete MTP CODE, SRAM, SFR, Writer1, and Writer2 data and controls.
- [ ] Pass Writer iteration and word-count settings through IPC.
- [ ] Verify simulator and hardware modes report honest, distinct state.

### Task 6: Regression and Installer

**Files:**
- Modify tests and smoke scripts under: `.codex-run`
- Modify packaging configuration only if verification exposes a defect.

- [ ] Run `npm test`.
- [ ] Run `npm run typecheck`.
- [ ] Run `npm run check:encoding`.
- [ ] Run `npm run build`.
- [ ] Run CLI JSON regression.
- [ ] Launch the real Electron app and visually inspect compiler, Code Window, Flash, Debug, Memory, and test workflows.
- [ ] Run screenshot/runtime smoke checks.
- [ ] Run `npm run dist`.
- [ ] Launch the packaged app.
- [ ] Install and verify under `D:\Program Files\HK64S8x_C_IDE`.
- [ ] Preserve the verified installer and final release artifacts.
