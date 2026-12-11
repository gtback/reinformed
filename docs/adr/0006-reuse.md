# 0006. Licensing with REUSE

- Status: Accepted
- Date: 2026-12-11

## Context

The code is MIT. Test fixtures are synthetic or redacted emails that are useful outside this
project (bug reports, other parsers). Licensing should be machine-checkable per file.

## Decision

- Follow the [REUSE specification](https://reuse.software/) 3.3: SPDX headers in every file
  that can hold a comment; `REUSE.toml` annotations for the rest; license texts in
  `LICENSES/`. A root `LICENSE` is kept as well so GitHub detects the license; REUSE ignores
  it.
- Code, docs and config: `MIT`, copyright Greg Back.
- Test fixtures and snapshots (`test/fixtures/`, `__snapshots__/`): `CC0-1.0`. The first PR
  that adds such a file also adds `LICENSES/CC0-1.0.txt` (`reuse download CC0-1.0`).
- `reuse lint` runs in pre-commit and CI.

## Consequences

Every new file needs a header or an annotation, or CI fails. Fixtures can be shared freely.
