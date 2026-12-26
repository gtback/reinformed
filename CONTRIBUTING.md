# Contributing

Conventions for humans and agents changing Reinformed. Agents also read `AGENTS.md`.

## Commit messages

`scope: Imperative description`, per <https://scopedcommits.com/>.

- Delimiter is a colon and a space. Capitalize the description; no trailing period.
- Scope is the module or area touched: `parser`, `render`, `verify`, `worker`, `log`,
  `scripts`, `docs`, `ci`, `deps`. For several, use a broader scope or list them
  comma-separated (`parser, render: ...`). Use `global` only for tree-wide changes.
- Subject: aim for 65–70 characters including the scope.
- Body wrapped at about 72 characters, explaining what and why. Omit it only for
  self-evident mechanical changes (version bumps, renames, typo fixes).
- Pull requests are squash-merged, so **the PR title is the commit subject** and uses the
  same form. Edit the squash message into a proper body, not a list of commits.
- Trailers go at the end of the body: any `Co-Authored-By` lines, then for AI-assisted work
  `Assisted-by: <Agent>:<model-id>`, per the Linux kernel's
  [coding-assistants guidelines](https://github.com/torvalds/linux/blob/master/Documentation/process/coding-assistants.rst),
  naming the model that wrote the code. No `Signed-off-by` from agents.
- Dependency-bot commits keep the bot's own format.

## Versions and changelog

SemVer in `package.json`. A PR that changes what ships (`src/`, `wrangler.jsonc`, runtime
`dependencies`) records it in `CHANGELOG.md` in plain words. PRs that touch only docs, tests
or CI don't.

- Until the first functional release (ADR 0008), the version stays at 0.1.0 and changes go
  under `## [Unreleased]`.
- After it, each such PR raises the version (minor for features or behavior changes, patch
  for fixes) and adds an entry for that version.

Releases run only on tags (ADR 0008). After a version bump merges, tag the merge commit
`vX.Y.Z` and push the tag; the release workflow checks it against `package.json` and the
changelog, reruns CI and publishes the GitHub release.

## Copyright and licensing

The project follows the [REUSE specification](https://reuse.software/). Code is MIT.

Every file that can hold a comment starts with:

```ts
// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT
```

Use `#` in shell, YAML and TOML. For shell scripts, the header goes after the shebang. The year
is the year the file first appeared; make it a range (`2026-2027`) when a file changes
substantially in a later year. A substantial contribution from someone else adds their own
`SPDX-FileCopyrightText` line.

Files that can't hold a comment (JSON, Markdown, fixtures, snapshots) are covered by
`[[annotations]]` in `REUSE.toml`. Synthetic and redacted test fixtures are CC0-1.0 (ADR 0006).
`reuse lint` runs in pre-commit and CI.

## Tooling

- npm with a committed lockfile; Node 26 (`.nvmrc`). Install with `npm ci`, then generate the
  Workers runtime types with `npm run types` (they're gitignored).
- TypeScript in strict mode; ESLint (`typescript-eslint` strict, type-checked); Prettier for
  code, JSON and YAML; markdownlint for Markdown.
- Vitest with Cloudflare's Vitest plugin. Worker code is tested inside `workerd`
  (`test/worker/`); scripts and repo checks run in Node (`test/node/`).
- [pre-commit](https://pre-commit.com/): install it (`uv tool install pre-commit` or
  `pipx install pre-commit`), then `pre-commit install`. `npm run check` runs every hook on
  every file, plus typecheck and tests, the same as CI.

## Sample emails and fixtures

Real digests contain who writes to a household. They **never** get committed.

1. Put real emails (`.eml` files or an mbox export) in `samples/`, which is gitignored. A
   Thunderbird export with ImportExportTools NG's "Messages (Attachments Embedded)" works.
2. Scripts that read `samples/` print structure and counts only, never content.
   `scripts/survey-samples.ts` groups samples by template variant; samples are named by
   position (`n12`).
3. `scripts/redact-sample.ts` turns a sample into a fixture in `test/fixtures/`, replacing
   names, addresses, tracking numbers, sender text, URLs, Message-IDs and scan images with
   placeholders and dropping delivery headers such as DKIM (ADR 0010). Run it with
   `--list-template` first, review `samples/template-text.txt` and delete any line that is
   not template text, then `tsx scripts/redact-sample.ts n12 ordinary-day`.
4. Review every fixture by hand before committing it, and say so in the PR.

`scripts/check-sensitive.ts` runs on every commit and in CI. It flags email addresses outside
`example.com`, `example.org`, `example.net` and the reserved test TLDs, tracking-number shapes
outside `test/fixtures/`, and Cloudflare account IDs. If it flags something legitimate, prefer
rewriting the line; as a last resort, add `check-sensitive: allow` to the line with a reason.

## Decisions

Decisions go in `docs/adr/` (see its README). Work items are GitHub issues, grouped into
milestones.
