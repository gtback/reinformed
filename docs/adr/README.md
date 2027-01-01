# Architecture decision records

One file per decision, numbered in the order written and never renumbered. A decision that
changes is superseded by a new ADR, which links the old one; the old one's status changes to
"Superseded by NNNN" and nothing else in it is edited.

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-decisions-in-adrs-work-in-issues.md) | Decisions in ADRs, work in issues | Accepted |
| [0002](0002-name.md) | Name: Reinformed | Accepted |
| [0003](0003-toolchain.md) | Toolchain | Accepted; releases superseded by 0008 |
| [0004](0004-pure-core.md) | Pure core with no Cloudflare dependencies | Accepted |
| [0005](0005-commit-messages.md) | Commit messages: scoped subjects and trailers | Accepted |
| [0006](0006-reuse.md) | Licensing with REUSE | Accepted |
| [0007](0007-new-conversation-and-original.md) | New conversation; keeping the original findable | Accepted |
| [0008](0008-no-version-bumps-before-first-release.md) | Versions and releases: no bumps before the first release; releases run on tags | Accepted |
| [0009](0009-display-name-re-informed.md) | Display name: "RE:Informed" | Accepted |
| [0010](0010-fixture-policy.md) | Fixture policy: build from an allowlist, strip delivery headers | Accepted |
| [0011](0011-synthetic-fixtures.md) | Fixture set: which cases are real and which are synthetic | Accepted |
| [0012](0012-parser-anchors-and-drift-guard.md) | Parser anchors and the drift guard | Accepted |
| [0013](0013-subject-and-layout.md) | Subject and layout of the clean digest | Accepted |

## Template

Copy this into `NNNN-short-title.md` and add a row above.

```markdown
# NNNN. Title

- Status: Proposed | Accepted | Superseded by NNNN
- Date: YYYY-MM-DD

## Context

What forces the decision: facts, constraints, what was tried.

## Decision

What we will do, stated plainly.

## Consequences

What becomes easier or harder, and what follow-up it needs.
```
