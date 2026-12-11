# 0008. Versions and releases: no bumps before the first release; releases run on tags

- Status: Accepted
- Date: 2026-12-11

## Context

The default workflow (`AGENTS.md`) raises the version in every PR that changes what ships,
and ADR 0003 had every new version on `main` publish a GitHub release automatically. Until
Reinformed can actually clean a digest end to end, those releases would be a string of
versions nobody can use. v0.1.0, the scaffold, is already published. The maintainer also
wants publishing to be a deliberate step, not a side effect of merging.

## Decision

- Until the first functional release, the version stays at **0.1.0**. PRs that change what
  ships add a line under `## [Unreleased]` in `CHANGELOG.md` instead of bumping.
- The first functional release is the end of milestone 2: a real digest, forwarded from a
  mailbox, comes back clean. That release's PR raises the version to **0.2.0** and renames
  the Unreleased section to `## [0.2.0] - <date>`; tagging it publishes the release.
- From then on, every PR that changes what ships bumps the version again (minor for features
  or behavior changes, patch for fixes), as `AGENTS.md` describes, and the Unreleased section
  stays empty.

**Releases run only on tags.** Merging to `main` never publishes anything. After a PR that
raises the version merges, the maintainer (or an agent the maintainer asks) tags the merge
commit and pushes the tag:

```sh
git tag v0.2.0 <merge-commit> && git push origin v0.2.0
```

The release workflow checks that the tag matches `package.json`'s version and that
`CHANGELOG.md` has an entry for it, reruns CI on the tagged commit, and publishes the GitHub
release with that entry as its notes. This supersedes ADR 0003's release-on-push-to-`main`.

`scripts/check-version.ts` accepts either form for a shipped change: a raised version with its
changelog entry, or an addition to the Unreleased section. Which one to use is this policy.

## Consequences

`main` between releases reports version 0.1.0 while running newer code; the Unreleased
section says what has changed since. When this ADR's first stage ends, update `AGENTS.md`'s
workflow step back to "bump every PR" and mark this ADR's first bullet as done.
