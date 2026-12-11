# 0008. No version bumps before the first functional release

- Status: Accepted
- Date: 2026-12-11

## Context

The default workflow (`AGENTS.md`) raises the version in every PR that changes what ships,
and every new version on `main` publishes a GitHub release. Until Reinformed can actually
clean a digest end to end, those releases would be a string of versions nobody can use.
v0.1.0, the scaffold, is already published.

## Decision

- Until the first functional release, the version stays at **0.1.0**. PRs that change what
  ships add a line under `## [Unreleased]` in `CHANGELOG.md` instead of bumping.
- The first functional release is the end of milestone 2: a real digest, forwarded from a
  mailbox, comes back clean. That release's PR raises the version to **0.2.0** and renames
  the Unreleased section to `## [0.2.0] - <date>`, which publishes it.
- From then on, every PR that changes what ships bumps the version again (minor for features
  or behavior changes, patch for fixes), as `AGENTS.md` describes, and the Unreleased section
  stays empty.

`scripts/check-version.ts` accepts either form for a shipped change: a raised version with its
changelog entry, or an addition to the Unreleased section. Which one to use is this policy.

## Consequences

`main` between releases reports version 0.1.0 while running newer code; the Unreleased
section says what has changed since. When this ADR's first stage ends, update `AGENTS.md`'s
workflow step back to "bump every PR" and mark this ADR's first bullet as done.
