# Keil MDK Aligned Development Tasks

## Product Target

Monaco is the editor engine only. The IDE product target is a Keil MDK/uVision-style embedded C compiler workbench:

- Project Workspace on the left.
- Menu bar and two compact icon toolbars at the top.
- Target selector, symbol selector, build/debug/flash/peripheral tool groups.
- Multi-file editor tabs in the center.
- Build Output, Problems, Source Map, Flash, Debug, Test, Command, Kun AI, and Find panels at the bottom.
- Status bar with debugger, target, COM, cursor, and edit mode slots.

## P0 Encoding and Regression Gate

- Keep TypeScript and TSX source files ASCII-only unless a file is explicitly allowlisted.
- Keep mojibake detection in unit tests.
- Avoid whole-file rewrites and re-encoding passes.
- Use UTF-8 reads for inspection and narrow patches for edits.
- On Windows PowerShell 5.1, never inspect Chinese UTF-8 files with default `Get-Content`; use `-Encoding UTF8` or Node `readFileSync(..., 'utf8')`.
- `npm run check:encoding` must fatal-check UTF-8 for source, docs, MCU JSON, examples, installer scripts, C headers, ASM, and `.hkproj` files.
- Every UI change must run unit tests, typecheck, build, and app visual/runtime inspection.

## P1 Keil Workbench Shell

- Split title bar, menu bar, and two toolbar rows to match Keil MDK density.
- Keep Project Workspace at a fixed desktop width with Project, Books, Functions, and Templates tabs.
- Add project-tree context actions: New File, Add Existing, Remove, Rename, Set as Main, and Properties.
- Add target dropdown behavior for active HK64S8x target selection.
- Add symbol/function dropdown behavior based on the active editor file.
- Add editor tab close, dirty marker, save-all, and navigation history.
- Add Build Output formatting that mirrors Keil build transcripts.
- Add status-bar cursor tracking from Monaco selection changes.

## P1 Monaco HK C and ASM Language Capability

- Keep HK C and HK ASM language registration in Monaco startup.
- Expand HK C tokens for SFR names, bit registers, memory classes, interrupt keywords, and compiler directives.
- Expand HK ASM tokens for instructions, operands, labels, directives, immediate values, and comments.
- Add completion groups for registers, SFR bits, instructions, snippets, include files, and project symbols.
- Add hover docs from `docs/register_set.json`, `docs/instruction_set.json`, and project symbol tables.
- Add signature/snippet support for common startup, GPIO, delay, interrupt, and MTP patterns.
- Add tests for token providers, completions, hover docs, and worker setup.

## P1 Source to ASM and MTP Mapping

- Generate a single mapping artifact from build:
  - C source path and line.
  - ASM source path and line.
  - instruction text.
  - MTP address.
  - machine bytes.
  - diagnostic and symbol references when available.
- Show the mapping in a Keil-like bottom panel table.
- On mapping row click, reveal the C source line and keep ASM/MTP details visible.
- Add editor decorations for lines that generated code.
- Add CLI JSON output for the same mapping artifact.
- Add tests for C-to-ASM, ASM-to-MTP, and UI row navigation.

## P2 Flash, Serial, MTP, and OPTION

- Keep real serial port enumeration through the main process.
- Implement protocol frame encode/decode, CRC, status code mapping, retries, timeout handling, and TX/RX logging.
- Implement MTP download, offline image programming, reset target, read OPTION, and write OPTION.
- Keep the Flash panel Keil-like: COM selector, baud display, reset/download/OPTION commands, OPTION bit table, TX/RX log.
- Disable flash commands until build artifacts and serial prerequisites are valid.
- Add protocol unit tests and transport tests with deterministic fake serial streams.
- Add hardware smoke test instructions that do not block normal CI.

## P2 Debug, Simulation, and Test Mode

- Implement hardware debug commands for enter, exit, run, stop, set breakpoint, clear breakpoint, and poll breakpoint stop.
- Implement 0x88 state sync for SFR and SRAM snapshots.
- Implement 0x89 breakpoint stop handling and PC/source reveal.
- Add software simulation service for compiler output when no hardware is attached.
- Add Keil-like Memory, SFR, MTP CODE, SRAM, Writer1, and Writer2 test windows.
- Add breakpoint gutter markers and a debug toolbar state model.
- Add tests for debug reducer behavior, protocol commands, memory snapshots, and source reveal.

## P2 Kun AI Integration

- Keep Kun AI in the Keil toolbar as an assistant command, not the main product shell.
- Implement provider configuration and runtime health checks.
- Build a session model with project context, active file context, build diagnostics, and target MCU metadata.
- Implement a three-round repair loop:
  - generate preview.
  - build or validate.
  - feed diagnostics back into the next repair prompt.
- Add a diff review panel with approve, reject, and apply controls.
- Require permission approval before writing project files.
- Log agent steps in the Kun AI bottom panel.
- Add tests for unavailable provider, permission denied, diff preview, apply approval, and repair-loop limits.

## P3 CLI, Packaging, and Regression

- Keep `npm run test`, `npm run typecheck`, and `npm run build` as required gates.
- Add CLI JSON regression for build artifacts, diagnostics, source map, flash dry-run, and device data validation.
- Add screenshot or runtime smoke checks for the Keil shell, Flash panel, Debug panel, Source Map panel, and Kun AI panel.
- Keep `npm run dist` as the installer build entry.
- Package a Windows installer and verify `release/win-unpacked/HK64S8x C Compiler IDE.exe` launches.
- Preserve final release artifacts under `release`.
- Clean only regenerable caches after packaging when they are no longer in use.

## Current Remaining Node

The Keil shell, menu/dialog foundation, Monaco registration, build artifact mapping,
serial transport, basic MTP/OPTION operations, debug commands, test windows, and
Kun local-window integration now exist. Remaining work is ordered by core IDE risk:

1. Expand the HK C frontend with scalar variables, expressions, functions, and
   supported control flow. Unsupported syntax must fail closed with source-line
   diagnostics and must never be silently omitted.
2. Finish source-map precision: attach diagnostics to exact source/ASM lines,
   populate ASM symbol references, and allow generated ASM artifacts to open from
   the Code Window.
3. Pass the currently edited OPTION payload through renderer, preload, IPC, and
   the MTP service when `programOptionAfterMtp` is enabled.
4. Implement protocol-defined command timeouts and retries, including deterministic
   retry logs and tests for timeout, CRC, busy, and status failures.
5. Replace address-input breakpoint workflows with editor-line/gutter behavior,
   implement Run to Cursor and Clear All Breakpoints correctly, validate 0x89
   status codes, and add run-state breakpoint monitoring.
6. Replace fixed software-debug snapshots with instruction-driven simulation and
   complete the Memory, SFR, MTP CODE, SRAM, Writer1, and Writer2 window behavior.
7. Run full unit, typecheck, encoding, build, CLI, Electron runtime, screenshot,
   and packaged-application regression.
8. Rebuild version 0.1.1 and verify installation under
   `D:\Program Files\HK64S8x_C_IDE`.

Kun session cold-start optimization is explicitly deferred. Do not change Kun
startup behavior until the core compiler, mapping, flash, debug, simulation, and
packaging tasks above are complete.
