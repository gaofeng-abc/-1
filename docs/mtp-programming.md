# MTP / CODE Programming Notes

Source of truth for the chunk constant: `FLASH_PROTOCOL.MTP_CHUNK_BYTES` in `src/shared/flash-protocol.ts` (currently **256** bytes = 128 MTP words).

## Download sequence

1. Optional `TARGET_POWER_RESET` when `flash.resetBeforeMtp` / `resetBeforeProgram` is enabled  
   Log: `reset: before-program (TARGET_POWER_RESET)`
2. `ENTER_PROG_MODE` (MTP)
3. Chunked `MTP_WRITE` — each chunk up to `MTP_CHUNK_BYTES`
4. Full-image `MTP_READ` verify (unless `verifyAfterProgram === false`)
5. Optional OPTION write + readback when `programOptionAfterMtp` / `optionBytes` is set
6. `TARGET_POWER_RESET` (default on)  
   Log: `reset: after-program (TARGET_POWER_RESET)`

## Progress

Each successful chunk appends:

```text
progress written/total (percent%)
```

The Flash panel progress bar derives percent from these lines.

## Failure / committed range

If a chunk write fails (after transport retries), the service logs:

```text
MTP write failed at word=0xWWWW chunkBytes=N writtenRange=0x0000..0xEEEE (B byte(s) committed before failure)
```

`writtenRange` is the byte range already ACKed before the failing chunk (empty when the first chunk fails).

## Retries

Per-command transport retries (`flash.retryCount` / `maxTransportRetries`) and busy backoff apply inside each `MTP_WRITE` / `MTP_READ`. There is no separate outer chunk loop beyond that — exhausting retries aborts the download at the failing word address.

## Offline path

Offline erase → chunked `OFFLINE_WRITE` (same chunk size) → `OFFLINE_VERIFY`.

## Preconditions

| Condition | Default behavior |
| --- | --- |
| No BIN | `FLASH_BIN_MISSING` — Download disabled in UI when no bin artifact |
| No build manifest | `FLASH_BUILD_UNVERIFIED` |
| Sources changed after build | `FLASH_BUILD_STALE` when `flash.staleBuildPolicy=block` (default); with `warn`, Download continues and prepends a warning log line |
