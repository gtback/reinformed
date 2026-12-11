# AGENTS.md

Reinformed is a self-hosted Cloudflare Worker that receives the daily mail-scan digest email
and sends back a clean version: the mail scans, the packages, and nothing else. It handles
sensitive data (who sends a household mail) in a **public repository**. Read "Repo rules"
before changing anything.

## Where things are

Read these at the start of every session:

- `docs/spec.md`: what Reinformed must do. Changed only by a PR that also adds or updates an
  ADR.
- `docs/adr/`: decisions, one file each. Read the index in `docs/adr/README.md`.
- The open GitHub issues in the current milestone (the lowest-numbered open one). Each issue
  is one PR-sized unit of work with a "Done when" checklist.
- `CONTRIBUTING.md`: commit messages, copyright headers, the samples workflow.

A decision the spec and ADRs don't cover is written as a new ADR **in the same PR** that acts
on it, and the PR links it. Never leave a decision only in a PR body, an issue comment or a
chat. A question only the maintainer can answer goes in an issue labeled `needs-owner`; stop
if it blocks the milestone.

## Default change workflow

Once the maintainer has agreed to a milestone's issues, take each one to merged without asking
for a review of the finished work:

1. Implement on the designated feature branch. One issue per PR; the PR body says
   `Closes #N`.
2. If the PR changes what ships (`src/`, `wrangler.jsonc`, or runtime `dependencies`):
   - **Until the first functional release (end of milestone 2; ADR 0008):** don't bump the
     version. Add a line in plain words under `## [Unreleased]` in `CHANGELOG.md`. The PR
     that completes milestone 2 raises the version to 0.2.0 and renames that section.
   - **After that:** bump `version` in `package.json` and the two matching `"version"` lines
     at the top of `package-lock.json`, by hand: **minor** for a feature or behavior change,
     **patch** for a fix. Add a `CHANGELOG.md` entry. If `main` moved on, bump from its
     version.

   CI checks that one or the other happened (`scripts/check-version.ts`). Merging never
   publishes a release: releases run only when a `vX.Y.Z` tag is pushed. Tag a release only
   when the maintainer asks.
3. Verify locally: `npm run check` (pre-commit on every file, typecheck, tests). Add tests for
   every behavior change and every bug fix.
4. Open a PR whose title is the commit subject (see `CONTRIBUTING.md`) and request a Copilot
   review. Address its feedback and push fixes.
5. Wait for CI to pass, then squash-merge, editing the squash message into a proper commit
   message with the trailers from `CONTRIBUTING.md`.

Pause for the maintainer only when Copilot raises a real conceptual problem, or a question
comes up that only the maintainer can answer. If Copilot can't review (its quota is used up,
say), self-review the diff carefully and merge on green CI if it's clean.

**Stop at the end of each milestone.** Its last issue, "M*n* acceptance", is the maintainer's
review; leave it for them to close.

The PR body ends with what the maintainer needs to do: "Nothing", "Redeploy", or "Redeploy and
forward a digest". When they need to look at something, schedule a check-in (`send_later`) and
ask how it went.

## Running checks in a cloud session

The session-start hook (`.claude/hooks/session-start.sh`) runs `npm ci`, installs pre-commit
and its git hook, and sets `WRANGLER_SEND_METRICS=false`. Then:

```sh
npm run check          # everything CI runs
npm run lint           # ESLint only
npm test               # Vitest: "worker" project in workerd, "node" project for scripts
npm run typecheck      # regenerates worker-configuration.d.ts, then tsc for both configs
```

If the hook didn't run: `CLAUDE_CODE_REMOTE=true .claude/hooks/session-start.sh`.

Real sample emails the maintainer uploads go into `samples/` (gitignored) and **nowhere
else**: not the scratchpad, not `test/`, not an issue. Never print their content; scripts that
read them print structure and counts only.

## Cloud gotchas

- Only REST `gh api` works for GitHub (no GraphQL, no `gh pr` or `gh issue`). Create and edit
  issues, labels and milestones through `gh api repos/{owner}/{repo}/...`. Repository
  settings and topics can't be written from a session; put them in a `needs-owner` issue.
- `developers.cloudflare.com` is reachable; read the current docs for any Cloudflare API
  before using it (Email Service is in beta and changes). The installed `wrangler` and the
  generated `worker-configuration.d.ts` are the ground truth for types.
- Other Cloudflare hosts are blocked, so never run `wrangler deploy`, `wrangler login`,
  `wrangler tail` or `npm run send-fixture` from a session.
- The box may have Node 22 and npm 10. Never run a bare `npm install`: it rewrites the
  lockfile. To add or change a dependency, run npm 11 and commit the result:
  `npx -y npm@11 install <pkg> --ignore-scripts`.
- TypeScript stays below 6.1 until `typescript-eslint` supports newer (Dependabot ignores it).
- `worker-configuration.d.ts` is generated (`npm run types`) and gitignored. ESLint and tsc
  need it: run `npm run types` after `npm ci` and after changing `wrangler.jsonc`
  (`npm run check`, `typecheck` and `test` do it for you).
- `package.json`'s `allowScripts` denies the `esbuild` and `workerd` install scripts, which
  npm 11 otherwise warns about; both work from their prebuilt binary packages without them.

## Repo rules

- **Public repo.** No real mail, names, street or email addresses, tracking numbers, domains,
  account IDs or secrets anywhere: code, fixtures, ADRs, issues, PR text, commit messages.
  Examples use `example.com` and obviously fake data. `scripts/check-sensitive.ts` catches
  some of this; it is a backstop, not a review.
- **Never name another project** in this repo, its branches, issues, PRs or commit messages.
  If a comparison helps, describe it generically ("a container-based, database-backed web
  app").
- **Privacy by construction.** The Worker logs only through `src/log.ts`, which takes outcome
  codes and counts. Nothing derived from message content goes into logs or the debug footer.
  No storage, no third-party calls.
- **Fixtures** are synthetic or produced by `scripts/redact-sample.ts`, and every one is
  reviewed by hand before it is committed. The PR says so.
- **Pure core.** `src/parsers/`, `src/render/`, `src/recipients.ts` and `src/diagnostics.ts`
  never import Cloudflare APIs (ADR 0004). ESLint and a test both enforce it.
- **No network in tests.**
- **Pin every GitHub Action by commit SHA**, with its version in a comment.
- Every new file gets SPDX headers or a `REUSE.toml` annotation (`CONTRIBUTING.md`).
