# Qualification control pipe protocol

The qualification-only main process must own `\\.\pipe\walltouch-qualification-control` and accept exactly one bounded JSON request per connection. This client never sends input authority, raw nonce, lease identity, coordinates, paths, provider data, or user data.

The runner launches only the explicit qualification Electron process with four
transient environment values: `WALLTOUCH_INPUT_AUTH_TOKEN`, the exact
`run-input-workload.ps1` SHA-256 in `WALLTOUCH_INPUT_DRIVER_SHA256`,
`WALLTOUCH_QPC_FREQUENCY_HZ`, and `WALLTOUCH_TRACE_SESSION_ID`. The last two
are one run-wide values shared by preflight and benchmark. They must be used
only to initialize the main-process mark bridge, must not appear in pipe
responses, reports, or logs, and must be cleared when input authority is
invalidated. Main must fail closed unless the supplied frequency exactly divides
one billion and its Node `hrtime` conversion round-trips to raw QPC ticks.

Requests have `schemaVersion: 1` and one of these strict envelopes:

```json
{"schemaVersion":1,"type":"ready"}
{"schemaVersion":1,"type":"set-scene","themeId":"open-house","motionLevel":"still"}
{"schemaVersion":1,"type":"export-performance-report","rootProcessId":4242}
{"schemaVersion":1,"type":"invalidate-input"}
```

`ready` must return exactly `schemaVersion`, `type`, `profile`, `interfaceVersion`, `route`, and `rootProcessId`; its accepted values are `1`, `ready`, `qualification`, `2`, `qualification-input`, and the launched root PID. `set-scene` must return exactly `schemaVersion`, `type`, `themeId`, and `motionLevel`, with `type: scene-applied`. `export-performance-report` must return exactly `schemaVersion`, `type`, and `report`, with `type: performance-report`; `report` is the strict performance-report schema.
`invalidate-input` must return exactly `schemaVersion` and `type`, with `type: input-invalidated` only after the active lease and nonce are cleared.

The server must reject every unknown field, unauthenticated caller, invalid profile or route, request over 4 KiB, response over 4 MiB, concurrent controller, and cancellation. It must close on renderer loss, lock, suspend, navigation, process exit, or pipe disconnect. Main integration remains required before an N100 run can pass this readiness gate.
