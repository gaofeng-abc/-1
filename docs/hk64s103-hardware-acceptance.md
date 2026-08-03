# HK64S103 Hardware Acceptance Sheet

Status: no item in this sheet is hardware-verified until the result and log are recorded on the actual board.

## Record

| Field | Value |
| --- | --- |
| Date | |
| Operator | |
| Board revision | |
| Chip marking | HK64S103 |
| Writer firmware | |
| COM port | |
| IDE version | |
| SDK header path | |
| Supply voltage | |

## Build And Flash

| Check | Expected result | Actual result | Pass |
| --- | --- | --- | --- |
| COM auto-detection | The HK Writer port is found after plug-in and re-plug. | | |
| Connection test | GET_DEVICE_INFO returns a successful device response. | | |
| MTP program | Progress reaches 100 percent and the writer reports success. | | |
| MTP readback | Every programmed byte matches the BIN. | | |
| Cancel | Cancel stops later frames and closes the COM port. | | |
| OPTION read/write | Readback matches every expected option byte. | | |

## Firmware Samples

| Project | Expected board behavior | Actual result | Pass |
| --- | --- | --- | --- |
| HK64S103_T0_Polling_C | PA0 through PA5 advances once per 12 T0 overflows. | | |
| HK64S103_T0_Interrupt_C | The shared interrupt entry advances PA0 through PA5 once per 12 T0 overflows. | | |
| HK64S103_Seven_Segment_Scan_C | All four digits refresh with the documented mixed-polarity reference wiring. | | |

## Hardware Debug

| Check | Expected result | Actual result | Pass |
| --- | --- | --- | --- |
| Enter and stop | Hardware session enters and stops without transport errors. | | |
| Single step | PC advances according to the ICE response. | | |
| Register state | PC, PA_PIO, IW1F, and T0 registers change according to the target response. | | |
| Breakpoint | The target reports the configured hardware breakpoint and PC. | | |
| Unplug recovery | After re-plug, auto-detection and connection test work again. | | |

## Notes

- The source projects compile automatically, but their timing and electrical behavior require this board-level acceptance.
- Do not publish a release as hardware-verified until every required row has an attached writer/debug log.
