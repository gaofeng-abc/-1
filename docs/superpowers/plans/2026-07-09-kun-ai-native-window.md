# Kun AI Native Window Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the simplified in-IDE Kun panel with an independent Kun-native AI programming window that can call back into HK64S8x_C_IDE to open, build, and flash projects.

**Architecture:** HK64S8x_C_IDE owns the Electron lifecycle and opens a singleton Kun AI `BrowserWindow`. The window loads Kun-0.2.23's original renderer and exposes the original `window.kunGui` API plus an additional `window.hkIdeBridge` API for IDE project/build/flash actions.

**Tech Stack:** Electron, electron-vite, React, TypeScript, Kun-0.2.23 renderer/preload/runtime, existing HK project/build/flash IPC.

---

### Task 1: Native Kun Window Boundary

**Files:**
- Create: `src/main/kun-ai-window.ts`
- Modify: `src/main/index.ts`
- Create: `src/preload/kun-ai-window.ts`

- [ ] Add a singleton `KunAiWindowManager` that opens or focuses one Kun AI window.
- [ ] Resolve Kun renderer from `KUN_AI_RENDERER_URL`, `Kun-0.2.23/out/renderer/index.html`, or the packaged resource path.
- [ ] Add preload bridge methods for `hkIdeBridge.openProject`, `buildProject`, `programMtp`, `programOffline`, `resetTarget`, `getCurrentProject`, and `getKunServiceLaunch`.
- [ ] Preserve Kun's original `kunGui` preload shape by reusing the IPC channel names expected by Kun renderer.

### Task 2: IDE IPC Bridge

**Files:**
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/global.d.ts`

- [ ] Track the current opened project path in the main process.
- [ ] Register `kun:openAiWindow` and `ide:*` handlers that delegate to existing project/build/flash services.
- [ ] Expose `openKunAiWindow` to the main IDE renderer.

### Task 3: Menu Command Integration

**Files:**
- Modify: `src/renderer/src/App.tsx`
- Modify: `src/renderer/src/workbench/workbench-state.ts`

- [ ] Change the `open-ai` command from opening `KunWorkspace` state to invoking `window.hkIde.openKunAiWindow()`.
- [ ] Keep the old `KunWorkspace` code inactive for compatibility during the transition.

### Task 4: Application Name

**Files:**
- Modify: `package.json`
- Modify: `src/main/index.ts`
- Modify: `src/main/window-presentation.ts`
- Modify: `src/renderer/src/workbench/workbench-model.ts`

- [ ] Rename the product/app display name to `HK64S8x_C_IDE`.
- [ ] Keep default title `HK64S8x_C_IDE V0.0.1` when no project is open.
- [ ] Update installer product name and app info.

### Task 5: Tests And Verification

**Files:**
- Create or modify focused `*.test.ts` files.

- [ ] Add tests for Kun renderer path resolution and bridge API payload mapping.
- [ ] Run `npm run check:encoding`.
- [ ] Run `npm run typecheck`.
- [ ] Run `npm test`.
- [ ] Run `npm run build`.
- [ ] Launch the app and visually inspect main IDE plus independent Kun AI window.
