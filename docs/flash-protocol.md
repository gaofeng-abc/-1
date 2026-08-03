# HK64S8x Flash / Writer Serial Protocol

Source of truth for numeric constants: `src/shared/flash-protocol.ts`.  
Update this document whenever `FLASH_PROTOCOL`, `FLASH_COMMANDS`, or `FLASH_STATUS` change.

## Framing

| Field | Size | Notes |
| --- | --- | --- |
| SOF | 1 byte | Always `0xAA` (`FLASH_PROTOCOL.SOF`) |
| Command | 1 byte | Request command; response = request \| `0x80` |
| Length | 2 bytes LE | Payload length in bytes |
| Payload | 0..300 bytes | `FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH` |
| CRC16 | 2 bytes LE | CRC-16/CCITT (`poly 0x1021`, init `0xFFFF`) over SOF..payload |

Max frame length = 306 (`FLASH_PROTOCOL.MAX_FRAME_LENGTH`).

Default serial link: **115200 8N1** (`FLASH_PROTOCOL.DEFAULT_BAUD_RATE`).

MTP program/verify chunk size: **256 bytes** (`FLASH_PROTOCOL.MTP_CHUNK_BYTES`). See `docs/mtp-programming.md`.

## Request commands (`FLASH_COMMANDS`)

| Name | Code | Purpose |
| --- | --- | --- |
| `CMD_DEVICE_RESET` | `0x01` | Reset programmer |
| `CMD_GET_DEVICE_INFO` | `0x02` | Connection / identity probe |
| `CMD_ENTER_PROG_MODE` | `0x03` | Enter MTP or OPTION programming mode |
| `CMD_TARGET_POWER_RESET` | `0x05` | Target power / reset pulse |
| `CMD_MTP_WRITE` | `0x20` | Write MTP code chunk |
| `CMD_MTP_READ` | `0x21` | Read MTP code chunk |
| `CMD_MTP_ERASE` | `0x22` | Erase MTP |
| `CMD_OPTION_WRITE` | `0x40` | Write OPTION bytes |
| `CMD_OPTION_READ` | `0x41` | Read OPTION bytes |
| `CMD_SRAM_WRITE` | `0x60` | Write SRAM |
| `CMD_SRAM_READ` | `0x61` | Read SRAM |
| `CMD_SFR_WRITE` | `0x62` | Write SFR |
| `CMD_SFR_READ` | `0x63` | Read SFR |
| `CMD_DEBUG_ENTER` | `0x80` | Enter hardware ICE debug |
| `CMD_DEBUG_EXIT` | `0x81` | Exit hardware ICE debug |
| `CMD_ICE_RUN` | `0x82` | Run |
| `CMD_ICE_STEP` | `0x83` | Step |
| `CMD_BREAKPOINT_SET` | `0x84` | Set hardware breakpoint |
| `CMD_BREAKPOINT_CLEAR` | `0x85` | Clear one breakpoint |
| `CMD_BREAKPOINT_CLEAR_ALL` | `0x86` | Clear all breakpoints |
| `CMD_DEBUG_STOP` | `0x87` | Stop |
| `CMD_DEBUG_READ_STATE` | `0x88` | Read SFR/SRAM debug snapshot |
| `CMD_DEBUG_BREAKPOINT_STOP` | `0x89` | Unsolicited breakpoint stop report |
| `CMD_OFFLINE_ERASE` | `0xA0` | Offline image erase |
| `CMD_OFFLINE_WRITE` | `0xA1` | Offline image write |
| `CMD_OFFLINE_VERIFY` | `0xA2` | Offline image verify |

Responses use the same command with bit7 set (e.g. request `0x41` → response `0xC1`). Log names use `RSP_*`.

## ACK status (`FLASH_STATUS`)

Payload byte0 is status:

| Status | Name |
| --- | --- |
| `0x00` | `ACK_SUCCESS` |
| `0x01` | `ERR_FRAME_HEADER` |
| `0x02` | `ERR_CRC_ERROR` |
| `0x03` | `ERR_CMD_UNSUPPORTED` |
| `0x04` | `ERR_DATA_LENGTH` |
| `0x05` | `ERR_ADDRESS_OUT_OF_RANGE` |
| `0x06` | `ERR_DEVICE_BUSY` |
| `0x07` | `ERR_WRITE_FAILED` |
| `0xFF` | `ERR_UNKNOWN` |

Remaining payload bytes (if any) are command-specific data.

## Common payload shapes

Helpers in `flash-protocol.ts`:

- MTP/OPTION/SRAM/SFR write: `uint16_le address` + data bytes
- MTP/OPTION/SRAM/SFR read: `uint16_le address` + `uint16_le byteLength`
- Breakpoint set: `uint8 index` + `uint16_le address`
- Breakpoint clear: `uint8 index`
- Offline verify: optional image CRC (`0xFF` + CRC16 LE) or probe byte

### `CMD_GET_DEVICE_INFO` response data

ACK payload after status byte (`parseDeviceInfoPayload`):

| Offset | Size | Field |
| --- | --- | --- |
| 0 | 2 | Chip ID (big-endian), e.g. `0x6481` → `HK64S810x` |
| 2 | 1 | Firmware major |
| 3 | 1 | Firmware minor (optional; treated as `0` if absent) |

Example ACK data `64 81 01` → `Chip: HK64S810x  Ver: 1.0`.

Known labels live in `FLASH_CHIP_ID_LABELS` (`0x6481`, `0x6480`, `0x6410`).

## Decode errors

`decodeFlashFrame` may return:

- `NEED_MORE_DATA`
- `FRAME_HEADER_NOT_FOUND`
- `PAYLOAD_TOO_LARGE`
- `CRC_MISMATCH`

Host transport maps these (and read timeouts) into Writer/Flash log lines and connection-test classification (`FLASH_CONNECTION_TIMEOUT` / `FLASH_CONNECTION_CRC` / …).

## Sync checklist

When changing protocol code:

1. Edit `src/shared/flash-protocol.ts`
2. Update tables in this file
3. Extend `src/shared/flash-protocol.test.ts`
4. Smoke against `docs/hardware-smoke.md` if command semantics changed
