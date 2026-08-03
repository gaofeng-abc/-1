# Keil MDK Full Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn HK_C_Compiler2 into a Keil MDK/uVision-style HK64S8x C compiler IDE, using Monaco only as the editor engine.

**Architecture:** Keep the product shell Keil-like: title/menu/toolbars, Project Workspace, central tabbed editor, bottom output/debug panes, and status bar. Keep services behind Electron main/preload IPC boundaries; renderer state remains reducer-driven. Keep encoding-safe editing as a P0 gate before all UI or service work.

**Tech Stack:** Electron, React, TypeScript, Monaco Editor, Vitest, serialport, electron-builder.

---

## Current Baseline

- The workbench already has a Keil-like shell, Project Workspace, editor tabs, bottom panels, status bar, Monaco HK language registration, source map table, serial/flash/debug service files, Kun preview service, and packaging script.
- The next node is not "add Monaco"; Monaco is already present. The next node is to make the IDE workflows behave like Keil MDK/uVision and replace remaining demo or partial interactions with real commands.
- Source TypeScript and TSX should remain ASCII-only. Do not bulk rewrite files or re-encode Chinese text.

## File Structure

- Modify `src/renderer/src/App.tsx`: Keil workbench layout, command handlers, panes, editor behavior, Kun review actions.
- Modify `src/renderer/src/styles.css`: dense uVision visual alignment, splitters, tab sizing, tree/panel polish.
- Modify `src/renderer/src/workbench/workbench-model.ts`: menu, toolbar, status, project tree, command state, function/template/book views.
- Modify `src/renderer/src/workbench/workbench-state.ts`: reducer-owned UI state, source-map reveal, debug/flash/Kun state, project actions.
- Modify `src/renderer/src/workbench/hk-language-service.ts`: HK C/ASM tokens, completions, hover, snippets, symbol docs.
- Modify `src/preload/index.ts` and `src/renderer/src/global.d.ts`: expose missing IPC APIs.
- Modify `src/main/*.ts` service files: build, flash, debug, device-test, Kun AI, project/file services.
- Modify `src/shared/*.ts` protocol/runtime/compiler files: protocol frames, debug parsing, source mapping, project schema, Kun runtime.
- Modify `src/main/cli.ts`: JSON regression commands for build, flash dry-run, device validation, and sourcemap output.
- Modify `package.json`: maintain `test`, `typecheck`, `build`, `dist`; add smoke scripts only if they are deterministic.
- Create or modify `.codex-run/*.cjs`: Electron runtime screenshot/smoke checks for Keil shell, Flash, Debug, Source Map, Kun AI.

## Phase 0: Encoding and Safety Gate

- [ ] Keep `src/renderer/src/workbench/encoding-guard.test.ts` as a required gate.
- [ ] Add an ASCII guard for all edited TS/TSX source files that are not explicitly allowlisted.
- [ ] Add a lightweight Node check script for mojibake patterns in renderer labels and docs generated from UI strings.
- [ ] Document the editing rule in `docs/keil-mdk-aligned-development-tasks.md`: use narrow patches; do not run whole-file GBK/UTF-8 conversion.
- [ ] Run focused guard tests before and after every UI slice.

## Phase 1: Keil MDK Workbench Shell Completion

- [ ] Refine title bar to match uVision: project path first, product name second, compact 24px title row.
- [ ] Refine menu bar order and behavior: File, Edit, View, Project, Flash, Debug, Peripherals, Tools, SVCS, Window, Help.
- [ ] Replace passive toolbar buttons with command state for New, Open, Save, Save All, Cut, Copy, Paste, Undo, Redo, Back, Forward, Find, Build, Rebuild, Download, Start Debug, Run, Stop, SFR, Memory, OPTION.
- [ ] Make target dropdown functional: show active HK64S8101/HK64S8102 target and update project state through save-project IPC.
- [ ] Make symbol dropdown functional: extract functions and labels from active C/ASM editor file and reveal selected symbol.
- [ ] Add resizable Project Workspace and bottom output panes with persisted widths/heights.
- [ ] Add Project Workspace tabs matching Keil: Project, Books, Functions, Templates.
- [ ] Add Project tree context actions: New File, Add Existing, Remove, Rename, Set as Main, Properties.
- [ ] Add editor dirty marker, Save All behavior, close-tab behavior, history back/forward, and selected line/status tracking.
- [ ] Add uVision-style Build Output transcript formatting with build started, compiler path, target, error/warning count, elapsed time.
- [ ] Add screenshot smoke tests for the shell at desktop and compact widths.

## Phase 2: Monaco HK C/ASM Language Capability

- [ ] Keep Monaco as editor engine only; do not let VS Code-like UI replace Keil layout.
- [ ] Expand HK C tokenization for SFR names, bit registers, interrupt keywords, memory classes, compiler directives, numeric formats, comments, and string literals.
- [ ] Expand HK ASM tokenization for opcodes, labels, directives, registers, immediates, addresses, comments, and include files.
- [ ] Add completion providers for SFRs, SFR bits, registers, instructions, directives, snippets, include paths, and project symbols.
- [ ] Add hover docs from `docs/register_set.json`, `docs/instruction_set.json`, `include/*.h`, and `include/*.INC`.
- [ ] Add snippets for startup, GPIO, delay, interrupt handler, OPTION, MTP read/write, and common assembly routines.
- [ ] Add function/label outline extraction shared by the Project Workspace Functions tab and symbol dropdown.
- [ ] Add unit tests for tokenizer rules, completions, hover docs, snippets, and Monaco worker setup.

## Phase 3: Source-to-ASM-to-MTP Mapping

- [ ] Promote build sourcemap to a first-class artifact: C path/line, ASM path/line, instruction text, MTP address, machine bytes, diagnostics, symbol references.
- [ ] Add source-map row click behavior that reveals the C source line and keeps ASM/MTP details visible in the bottom pane.
- [ ] Add editor decorations for generated-code lines and active mapping rows.
- [ ] Add optional ASM listing tab generation for compiled C files.
- [ ] Add CLI JSON output for the same mapping artifact.
- [ ] Add tests for C-to-ASM, ASM-to-MTP, merged mapping, UI reducer navigation, and CLI JSON.

## Phase 4: Flash, Serial, MTP, OPTION

- [ ] Finish real serial COM enumeration through main process and preload API.
- [ ] Implement protocol frame encode/decode, CRC, status code mapping, retries, timeout handling, and deterministic TX/RX logs.
- [ ] Implement MTP download, offline image programming, reset target, read OPTION, write OPTION, and failure staging.
- [ ] Make Flash panel Keil-like: COM selector, baud display, reset/download/OPTION buttons, OPTION bit table, and TX/RX transcript.
- [ ] Disable flash commands until project, build artifacts, and serial prerequisites are valid.
- [ ] Add fake serial stream tests for protocol success, timeout, CRC failure, status failure, and retry behavior.
- [ ] Add CLI flash dry-run JSON output that never requires real hardware.
- [ ] Add optional hardware smoke instructions that are skipped by normal CI.

## Phase 5: Debug, Simulation, and Test Mode

- [ ] Implement hardware debug commands: enter, exit, run, stop, set breakpoint, clear breakpoint, poll breakpoint stop.
- [ ] Implement 0x88 state sync for SFR and SRAM snapshots.
- [ ] Implement 0x89 breakpoint stop handling with PC/source reveal.
- [ ] Add software simulation service for build output when no hardware is attached.
- [ ] Add Keil-like Memory, SFR, MTP CODE, SRAM, Writer1, Writer2 windows.
- [ ] Add breakpoint gutter markers and debug toolbar state model.
- [ ] Add tests for debug reducer behavior, protocol commands, memory snapshots, breakpoint source reveal, and simulation fallback.

## Phase 6: Kun AI Integration

- [ ] Keep Kun AI as a toolbar and bottom-panel assistant, not the main shell.
- [ ] Expose apply-preview IPC through preload and renderer types.
- [ ] Add explicit approve/reject/apply controls in the Kun bottom panel.
- [ ] Make apply require an explicit user approval signal and write through project file service.
- [ ] Add provider configuration, runtime health check, and unavailable-provider UI state.
- [ ] Build session context from project files, active editor file, target MCU metadata, and build diagnostics.
- [ ] Implement three-round repair loop: generate preview, validate/build, feed diagnostics back, stop at limit.
- [ ] Add diff review, step log, permission denial, and repair-loop test coverage.

## Phase 7: CLI, Regression, Packaging

- [ ] Keep `npm test`, `npm run typecheck`, and `npm run build` as mandatory gates.
- [ ] Add CLI JSON regression for build artifacts, diagnostics, source map, flash dry-run, debug dry-run or simulation, and device data validation.
- [ ] Add Electron runtime smoke checks for Keil shell, Flash panel, Debug panel, Source Map panel, and Kun AI panel.
- [ ] Keep `npm run dist` as the Windows installer entry.
- [ ] Verify packaged launch from `release/win-unpacked/HK64S8x C Compiler IDE.exe`.
- [ ] Preserve final release artifacts under `release`.
- [ ] Clean only regenerable caches after packaging when they are no longer in use.

## Recommended Execution Order

1. Phase 0 encoding gate.
2. Phase 1 Keil workbench shell and command plumbing.
3. Phase 2 Monaco language capability.
4. Phase 3 source/ASM/MTP mapping.
5. Phase 4 flash/serial/OPTION.
6. Phase 5 debug/simulation/test mode.
7. Phase 6 Kun AI review/apply loop.
8. Phase 7 regression, screenshots, packaging, packaged app launch.

## Verification Gates

- Run `npm test` after each phase.
- Run `npm run typecheck` after renderer, preload, or main IPC changes.
- Run `npm run build` after each integrated slice.
- Run Electron runtime smoke and screenshot checks after visible UI changes.
- Run `npm run dist` only after all tests/builds pass.

## Current Next Node

Start with Phase 0 and Phase 1. The first implementation slice should make every visible Keil-style control either execute a real command or show an honest disabled/unavailable state. After that, continue into Monaco HK language depth and source mapping.
