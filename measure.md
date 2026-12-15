# Measure

Lines, dependencies and hours per package (criterion 6). One row per handover.

| Package | Date | Lines (code / tests) | Runtime deps | Dev deps | Hours | Notes |
|---|---|---|---|---|---|---|
| Contracts v0.1-draft | 2026-11-19 | 8 docs + 7 schemas | — | — | ~1 (agent-built) | |
| Fixtures pack v0.1 | 2026-11-19 | 1044 / 157 | 0 (Node 22 built-ins) | ajv, ajv-formats (pinned) | ~1.5 (agent-built) | 13 tests, ~0.7 s |
| Broker starting modules (lifted) | 2026-11-19 | 596 ready + 893 reference / 395 tests | 0 for ready modules | — | ~0.5 (agent) | 18 tests; reference code untested here |
| Contracts v0.2-draft + fixtures | 2026-11-23 | 1220 / 253 (fixtures) | 0 (Node 22 built-ins) | ajv, ajv-formats (pinned) | ~1 (agent-built) | From the first live read errand; 18 fixture tests |
| Contracts v0.5-draft (always_allowed, details, clear, log exception) | 2026-12-15 | 5 docs + 3 schemas changed (+277 / -17) | — | — | ~1 (agent-built) | Fixtures 37/37 against the new schemas |
