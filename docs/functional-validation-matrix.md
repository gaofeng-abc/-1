# HK64S8x C IDE Functional Validation Matrix

This matrix records what the current release can prove. A visible command is
not treated as a completed feature until its complete execution path has been
verified at the appropriate level.

| Area | Current status | Evidence | Remaining acceptance work |
|---|---|---|---|
| Project create, open, save, file tree | Automated | `project-service.test.ts`, `project-file-service.test.ts`, renderer workflow tests | Exercise with a user project during release smoke testing. |
| C build and artifact generation | Automated | `build-service.test.ts`, `c-frontend.test.ts`, `asm-assembler.test.ts` | Compile the board acceptance examples on each supported target. |
| Shared `hk64s8x.h` header | Automated | SDK-header and multi-source build tests; invalid configured path returns `SDK_HEADER_INVALID` | Verify a selected external SDK file on a clean installed application. |
| C diagnostics and source navigation | Automated | compiler, diagnostics, source-map, and editor tests | Review new diagnostics against representative user code. |
| Software simulation | Automated | `software-simulator.test.ts`, debug and device-window tests | Treat results as simulation only; do not use as hardware proof. |
| Hardware programming protocol | Protocol tested | flash service and serial transport tests use a deterministic in-memory transport | Connect an HK writer and HK64S103 board; record handshake, erase, write, read-back, and reset results. |
| Hardware ICE debugging | Protocol tested | hardware debug service tests use a deterministic in-memory transport | Verify breakpoints, step, step-over, run-to-cursor, SRAM, and SFR on an attached target. |
| Kun code workflow | Automated workflow | Kun IPC, local-service, policy, and workflow tests | Run against a configured provider; generated project must compile before a board test. |
| Update check | Automated plus live API read | update-service tests, HTTPS URL guard, GitHub Release API verification | Verify the installed UI displays the correct versions and opens the installer/release link. |
| User manual | In-application book view | `UserManualDocument` parses the bundled `docs/user-manual.md` into a cover, numbered chapters, table of contents, notes, tables, and code blocks | Capture the Help -> User Manual view at desktop and narrow widths; correct only verified layout defects. |
| Release artifacts | Baseline only for `v0.0.49` | GitHub Release API currently exposes the legacy installer, portable EXE, and blockmap; source archives are not retroactively added | Publish the next immutable feature tag with exactly five assets: installer, blockmap, portable EXE, source ZIP, and source TAR.GZ. |

## Hardware Acceptance Gate

The following conditions are mandatory before claiming a hardware feature is
board-verified:

1. Record the target MCU, board revision, writer/ICE firmware, COM port
   settings, and IDE version.
2. Build the exact example project without diagnostics.
3. Record the device handshake and chip identifier.
4. Program the BIN with read-back verification enabled.
5. Observe the expected board behavior and capture the result in the hardware
   acceptance sheet.
6. For ICE, verify a breakpoint, single-step, step-over, and live SFR/SRAM
   reads in the same session.

Until this gate is completed, the UI and documentation must call these paths
"hardware protocol ready" rather than "hardware verified".
