# Performance fixtures

The Lane A unit tests construct their timestamped samples deterministically so
the exact CPU, latency, working-set, exclusion, and slope boundaries are
visible beside each assertion. Persisted fixture documents added by the
orchestration lane must use only these two admitted envelopes:

- `walltouch-performance-report-v1` in `report.json`
- `walltouch-performance-run-manifest-v1` in `run-manifest.json`

No fixture contains pointer coordinates, user identity, provider data, or raw
trace payloads.
