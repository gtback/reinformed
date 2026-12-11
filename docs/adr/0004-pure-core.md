# 0004. Pure core with no Cloudflare dependencies

- Status: Accepted
- Date: 2026-12-11

## Context

Parsing and rendering are where nearly all the logic and tests are. Keeping them free of the
Workers runtime makes them fast to test, and lets the same code run elsewhere later (a hosted
version, a command-line tool, another runtime).

## Decision

`src/parsers/`, `src/render/`, `src/recipients.ts` and `src/diagnostics.ts` never import
`cloudflare:*` modules, Worker globals, or the Cloudflare-facing modules (`worker`, `verify`,
`send`, `relay`). They take plain data in and return plain data. ESLint
(`eslint.config.mjs`) and a Node test (`test/node/pure-modules.test.ts`) both enforce it.

## Consequences

The Cloudflare-facing modules adapt between runtime objects and plain data. Adding a module
to the pure set means adding it to both lists.
