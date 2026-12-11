# 0001. Decisions in ADRs, work in issues

- Status: Accepted
- Date: 2026-12-11

## Context

Everything in this repository is public, including every branch. Agents and humans both
work on it across many sessions, and each session needs to find what has been decided and
what is left to do without relying on a chat history.

## Decision

- Requirements live in `docs/spec.md`. It changes only together with an ADR.
- Decisions live here, one file each, written in the same PR that acts on them.
- Work items are GitHub issues, one per PR, grouped into milestones that match the spec's
  milestones. Each milestone ends with an acceptance issue that only the maintainer closes.
- Questions only the maintainer can answer are issues labeled `needs-owner`.
- There is no separate long-lived planning branch.

## Consequences

The repository and its issues are the whole record. Nothing decided in a chat counts until
it is written down here, and every record must meet the public-repo rules in `AGENTS.md`.
