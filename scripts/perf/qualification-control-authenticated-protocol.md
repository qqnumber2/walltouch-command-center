# Authenticated qualification control protocol

This protocol exists only in the qualification-input profile. The runner generates a new pipe suffix, control secret, request nonce, and trace-session UUID for every run. No fixed pipe path or reusable control secret is accepted.

## Authority

- Pipe name: `walltouch-qualification-control-` followed by 32 to 64 lowercase hexadecimal characters.
- Control secret: exactly 32 random bytes represented to the PowerShell client as 64 lowercase hexadecimal characters.
- Input-injection secret: a different 32-byte value. The client and server reject equality using a fixed-length comparison.
- Trace session: one lowercase UUID shared with the QPC and ETW run.
- Root PID: the exact launched qualification Electron process.
- Request nonce: a fresh 32-byte random value for every request. The server consumes an authenticated nonce before invoking a callback and rejects every replay.

Node does not expose a supported custom Windows named-pipe DACL through `net.Server`. `readableAll` and `writableAll` remain false, but that is not an explicit same-user DACL proof. The compensating controls are an unpredictable per-run pipe identity, a distinct random control secret, request and response HMAC authentication, exact session and PID binding, one active connection, strict size and deadline bounds, and replay rejection. This residual must remain visible to master security review.

## Request envelope

Every request contains exactly `schemaVersion: 2`, `type`, `traceSessionId`, `rootProcessId`, `requestNonce`, and `hmacSha256`. `set-scene` additionally contains exactly `themeId` and `motionLevel`.

Supported commands are `ready`, `set-scene`, `sample-performance`, and `invalidate-input`. There is no command that exports or imports a complete performance report.

The request HMAC is SHA-256 over UTF-8 bytes for the following LF-terminated record:

```text
walltouch-qualification-control-request-v2
traceSessionId=<uuid>
rootProcessId=<pid>
requestNonce=<64 lowercase hex>
type=<command>
```

`set-scene` appends `themeId=<id>` and `motionLevel=<still-or-cinematic>` before the final LF.

## Response envelope

Every response contains exactly `schemaVersion: 2`, `type`, `traceSessionId`, `rootProcessId`, `requestNonce`, its command-specific evidence, and `hmacSha256`. The response MAC uses the same fixed field order with the prefix `walltouch-qualification-control-response-v2`. The command-specific fields, including every readiness hardware field and performance sample counter, are included in the MAC.

`ready` returns the qualification profile, interface version 2, qualification-input route, and caller-supplied hardware evidence. The bridge validates Intel N100, positive portrait native resolution, positive logical processor count, and a Windows scale of 100, 125, or 150 percent. It never derives hardware itself.

`performance-sample` returns one authoritative main-process QPC tick plus renderer theme ID, decoded-theme bytes, live audio-node count, cache bytes, and the four safety counters. It contains no process-tree totals, input latency, coordinates, build identity, baseline, final report, derived metric, or verdict.

## Cancellation and framing

Each callback receives a request-scoped `AbortSignal`. Timeout, peer disconnect, malformed extra input, socket failure, or bridge closure aborts it. Integrators must check the signal before committing renderer work. The bridge checks it again after every callback and never authenticates or writes a late response.

Both implementations use fatal UTF-8, LF-only framing, incremental bounded reads, one record per connection, explicit byte caps, and a single end-to-end deadline. The server zeros its owned control-secret buffer and clears the replay cache on close. The PowerShell client clears every decoded secret, nonce, request, and HMAC byte array in `finally` blocks.
