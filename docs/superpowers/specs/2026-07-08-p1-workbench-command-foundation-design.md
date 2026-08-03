# P1 Workbench Command Foundation Design

## Scope

This slice moves the P1 workbench from fixed/demo interactions toward real IDE command plumbing. It does not implement the full hardware, simulator, or Kun runtime yet; it creates the UI state, command contracts, and tested workbench behavior needed for those services to attach cleanly.

## Architecture

The renderer keeps one reducer-owned workbench state. Pure helpers derive menus, toolbar commands, project tree nodes, bottom panel content, command enablement, and diagnostic navigation targets. Electron IPC remains the boundary for file/project/build operations; future flash/debug/Kun IPC calls can plug into the same command execution layer without adding simulated reducer-only behavior.

## Features

- Replace garbled UI labels with correct Chinese text.
- Drive the project tree from the current project file list instead of hard-coded demo rows.
- Add a command status model so toolbar buttons can be disabled with useful tooltip text when prerequisites are missing.
- Expand bottom panels to Problems, Output, Flash, Debug, Test, and Command.
- Support clearing the active panel output.
- Support clicking build diagnostics to select the relevant editor tab and move Monaco to the diagnostic line.
- Keep save/open/create/build connected to the existing IPC services.
- Convert flash/debug/test/AI buttons from fake success actions to honest command entry points that report missing service support until real services are implemented.

## Data Flow

Project load creates editor file state from `.hkproj` files and stores the normalized project file list in the workbench state. Build results append transcript lines, artifacts, and diagnostics. Diagnostic rows are transformed into Monaco markers and clickable Problem entries. Toolbar command availability is derived from state, not duplicated in button handlers.

## Error Handling

Commands with missing prerequisites append a concise output line and do not mutate unrelated state. Unsupported P2/P3 commands switch to the relevant section and panel, then report that the service is not connected yet. File and build IPC errors preserve their current error code and message in Output.

## Testing

Unit tests cover command availability, project tree derivation, bottom panel clearing, diagnostic navigation, and reducer behavior. Existing project/build/compiler tests remain the regression gate. Full app runtime and screenshot checks will be required once visible UI behavior is changed enough to warrant visual verification.
