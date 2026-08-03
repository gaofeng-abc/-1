# P1 Workbench Command Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the P1 workbench command foundation so project files, toolbar state, bottom panels, diagnostics, and unsupported service entries behave honestly and are covered by tests.

**Architecture:** Keep renderer behavior centered on pure workbench model/state helpers and the existing IPC bridge. The reducer owns durable UI state, while React handlers perform side effects and dispatch explicit actions. P2/P3 service commands become clear unsupported-service entries instead of simulated successes.

**Tech Stack:** Electron, React, TypeScript, Monaco Editor, Vitest.

---

## File Structure

- Modify `src/renderer/src/workbench/workbench-state.ts`: add project file list state, command availability, panel clearing, diagnostic navigation, and unsupported service actions.
- Modify `src/renderer/src/workbench/workbench-state.test.ts`: cover new reducer behavior.
- Modify `src/renderer/src/workbench/workbench-model.ts`: replace garbled labels, define bottom panels, derive project tree nodes and toolbar command status.
- Modify `src/renderer/src/workbench/workbench-model.test.ts`: cover labels, project tree derivation, and command status.
- Modify `src/renderer/src/App.tsx`: render dynamic project tree, command disabled states, clear output button, Problems rows, and diagnostic navigation.
- Modify `src/renderer/src/global.d.ts`: add type coverage only if command bridge usage changes.

### Task 1: Workbench Model Labels and Derived Project Tree

**Files:**
- Modify: `src/renderer/src/workbench/workbench-model.ts`
- Test: `src/renderer/src/workbench/workbench-model.test.ts`

- [ ] **Step 1: Write failing tests for readable labels and project tree derivation**

Add tests that assert menu labels are readable Chinese, bottom panels include Problems/Output/Flash/Debug/Test/Command, and a project file list produces grouped tree nodes for `src/main.c`, `include/hk64s8x.h`, and `startup.asm`.

- [ ] **Step 2: Run model tests to verify failure**

Run: `npx vitest run src/renderer/src/workbench/workbench-model.test.ts`
Expected: FAIL because project tree and bottom panel helpers do not exist yet.

- [ ] **Step 3: Implement model helpers**

Add exports:
- `getBottomPanelTabs()`
- `getProjectTreeGroups(projectName, files)`
- `getToolbarCommandState(command, stateLike)`

Use readable labels: 文件, 编辑, 视图, 项目, 调试, 烧录, 工具, 窗口, 帮助.

- [ ] **Step 4: Run model tests to verify pass**

Run: `npx vitest run src/renderer/src/workbench/workbench-model.test.ts`
Expected: PASS.

### Task 2: Reducer State for Project Files, Panels, and Unsupported Commands

**Files:**
- Modify: `src/renderer/src/workbench/workbench-state.ts`
- Test: `src/renderer/src/workbench/workbench-state.test.ts`

- [ ] **Step 1: Write failing reducer tests**

Add tests for:
- `project-loaded` stores the project file list.
- `clear-active-panel` clears output, flash, debug, and test logs without deleting build diagnostics.
- `go-to-diagnostic` selects the matching tab when a diagnostic source basename matches an editor tab.
- `flash-download`, `start-debug`, `validate-data`, and `open-ai` append unsupported-service messages instead of simulated success.

- [ ] **Step 2: Run reducer tests to verify failure**

Run: `npx vitest run src/renderer/src/workbench/workbench-state.test.ts`
Expected: FAIL because the new actions and state fields do not exist.

- [ ] **Step 3: Implement reducer state and actions**

Add state fields:
- `projectFiles`
- `flashLogLines`
- `debugLogLines`
- `testLogLines`
- `pendingEditorReveal`

Add actions:
- `clear-active-panel`
- `go-to-diagnostic`
- extend `project-loaded` to accept `projectFiles`.

Update command cases to use explicit messages such as `[flash] Flash service is not connected yet.`

- [ ] **Step 4: Run reducer tests to verify pass**

Run: `npx vitest run src/renderer/src/workbench/workbench-state.test.ts`
Expected: PASS.

### Task 3: React Workbench Integration

**Files:**
- Modify: `src/renderer/src/App.tsx`
- Test: existing Vitest suite

- [ ] **Step 1: Wire model helpers into the app**

Replace local hard-coded menu labels, bottom tabs, and project tree rows with model helpers. Keep `ProjectTree` presentational and pass derived groups into it.

- [ ] **Step 2: Add clear output and Problems navigation**

Render a clear button that dispatches `clear-active-panel`. Render Problems rows for diagnostics; clicking a row dispatches `go-to-diagnostic` and calls `editor.revealLineInCenter` when possible.

- [ ] **Step 3: Add toolbar command disabled states**

Use `getToolbarCommandState` so build/flash/debug buttons reflect missing project/build/service prerequisites. Disabled buttons must still show a tooltip explaining the reason.

- [ ] **Step 4: Run full tests**

Run: `npm test`
Expected: all tests pass.

### Task 4: Build Verification

**Files:**
- No source changes expected unless type/build errors expose integration issues.

- [ ] **Step 1: Run typecheck**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 2: Run production build**

Run: `npm run build`
Expected: PASS and refreshed `out/` artifacts.

## Self-Review

- Spec coverage: This plan covers the approved first slice: labels, project tree, command state, bottom panels, clear output, diagnostic navigation, and honest unsupported service entries.
- Known gap: Full P1/P2/P3 completion, hardware services, Kun runtime, CLI, screenshots, and installer packaging are outside this first slice and remain active goal work after this plan.
- Placeholder scan: no task uses TBD or unspecified implementation.
