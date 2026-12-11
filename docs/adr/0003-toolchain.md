# 0003. Toolchain

- Status: Accepted; the release trigger is superseded by 0008
- Date: 2026-12-11

## Context

The Worker runs on Cloudflare's `workerd`; scripts and repo checks run on Node. Contributors
and agents need one command that runs what CI runs.

## Decision

- **npm** with a committed lockfile written by npm 11; **Node 26** (`.nvmrc`, `engines`).
- **TypeScript** strict, with `noUncheckedIndexedAccess`. Two configs: `tsconfig.json` for the
  Worker and its tests (Workers runtime types from `wrangler types`, generated and
  gitignored), `tsconfig.node.json` for scripts and Node tests. TypeScript stays below 6.1
  until `typescript-eslint` supports newer.
- **ESLint** flat config with `typescript-eslint`'s strict type-checked rules; `no-console`
  in `src/` outside the logger.
- **Prettier** (print width 100) for code, JSON and YAML; **markdownlint** for Markdown.
- **Vitest 5** with `@cloudflare/vitest-plugin`, in two projects: `worker` runs inside
  `workerd`, `node` runs scripts and repo checks.
- **pre-commit** runs whitespace fixers, markdownlint, `reuse lint`, ESLint, Prettier and the
  personal-data check. `npm run check` runs every hook on every file plus typecheck and tests.
- **CI** (GitHub Actions) runs `npm run check`'s steps and a version-bump check on every PR.
  On push to `main`, it reruns and publishes `vX.Y.Z` if the version is new. Every Action is
  pinned by commit SHA. Dependabot updates npm packages and Actions weekly, grouping minor
  and patch updates. Pre-commit hook revisions are updated by hand (`pre-commit autoupdate`).

## Consequences

Contributors need pre-commit installed for `npm run check`; CI installs it with uv. Because
the TypeScript pin and Dependabot's ignore rule must move together, lifting it is one PR.
