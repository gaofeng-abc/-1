# HK64S8x Hardware Smoke Checklist

Manual smoke tests for Flash (Writer) and hardware debug on a real HK64S8x board + serial programmer.

## Prerequisites

- USB-UART / HK Writer connected and enumerated as a COM port
- Target powered (board supply or programmer power)
- IDE project built successfully (`build/main.bin` present)
- Flash settings: baud **115200**, 8N1, correct COM (or Auto)

## 1. COM enumerate and hotplug

1. Open **Flash** panel (or bottom Flash tab).
2. Click **Refresh** — selected COM stays selected if still present.
3. Unplug USB — within ~3 s: port disappears, Writer log shows `Port(s) removed`, status bar COM turns red if that port was selected, **Download** disabled.
4. Replug — within ~3 s: port reappears, log shows `Port(s) attached`.

## 2. Connection test (classified failures)

Use **Flash → Configure Flash Tool...** → **Connection Test** (or Writer config dialog).

| Symptom | Expected code / hint |
| --- | --- |
| No adapter plugged | `FLASH_PORT_UNAVAILABLE` — connect adapter and refresh |
| Wrong COM / cable unplugged after open | `FLASH_CONNECTION_TIMEOUT` — check COM, baud, power, cabling |
| Baud mismatch / noisy link | `FLASH_CONNECTION_CRC` — baud / USB-UART / EMI |
| Device NACK / busy protocol status | `FLASH_CONNECTION_NACK` — status name in message |
| Happy path | `FLASH_CONNECTION_OK` + `Chip: HK64S810x  Ver: x.y` (and hex dump) |

After a successful Connection Test, Flash panel / status bar show `Chip: … Ver: …`.  
Optional project setting **Require Connection Test before MTP** blocks Download until handshake succeeds.

## 3. MTP download (F8)

1. Build project until SUCCESS.
2. Select COM, F8 **Download**.
3. Flash log shows timestamped `TX`/`RX`, progress lines, `MTP verify OK`, `Result=OK elapsed=...ms`.
4. Progress bar reaches 100% / completed.

Negative checks:

- Change source without rebuild → `FLASH_BUILD_STALE`.
- Force verify mismatch (lab fixture) → address / expected / actual in log and UI message.

## 4. OPTION read / write

1. Open Option Bytes UI, **Read** — values populate; status shows **Clean**; Raw hex line lists addresses.
2. Change a bit — status shows **Dirty (not written)**; panel stays on Option.
3. **Write** — log includes field-aware verify (`OPT_…` / `bits=…` on mismatch) or `OPTION verify OK`; Dirty clears.
4. If `programOptionAfterMtp` is enabled, MTP download also writes OPTION and verifies readback before post-reset.

## 5. Target reset

| Action | Command | Notes |
| --- | --- | --- |
| Flash → **Power Reset** (Ctrl+F8) / panel Reset Target | `TARGET_POWER_RESET` | Writer power cycle |
| Debug → **Soft Reset** (Ctrl+Shift+F5) | `DEVICE_RESET` | Software reset |
| MTP Download | optional pre + always post power reset | Enable **Power reset before MTP** in Flash Tool config |

Log lines include `reset: before-program` / `reset: after-program` and `Result=OK elapsed=...ms`.

## 6. Hardware debug (optional)

1. Target Options → Debug → **Hardware**.
2. Enter debug, set one breakpoint (hardware is single-BP), Run, confirm stop + PC highlight.
3. Setting a second BP replaces the first (log mentions replace).

## Pass criteria

- Connection Test classifies timeout / CRC / no-port distinctly.
- MTP download + verify succeeds on a known-good Blink/struct sample.
- Hotplug updates COM list in under 3 seconds while Flash panel is visible.
