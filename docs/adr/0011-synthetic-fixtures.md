# 0011. Fixture set: which cases are real and which are synthetic

- Status: Accepted
- Date: 2026-12-26

## Context

The spec lists the fixture cases the parser and renderer need (ordinary day, no mail,
packages only, a piece with no image, 10 or more pieces, ride-along content, template drift).
The survey of the maintainer's 160 real digests (#3) first suggested that several were
uncovered; reading the count elements and ids in the samples showed that most are covered.
The largest real digest has 6 mail pieces, and no real sample shows how a missing scan is
marked. The `mailpiece-with-no-image-id` element looks like the "no mail" box, since it is
present on days with zero pieces.

## Decision

- **Real, redacted with `scripts/redact-sample.ts` (ADR 0010):** `ordinary-day` (3 pieces),
  `no-mail` (0 pieces, 0 packages), `packages-only` (0 pieces, 1 package) and `ride-along`
  (6 pieces plus the ride-along block).
- **Synthetic, built by `scripts/make-synthetic-fixtures.ts` from `ordinary-day`:**
  `ten-or-more-pieces` (12 pieces, made by repeating a piece), `no-image-piece` (one piece
  without a scan) and `template-drift` (the mail piece anchors removed). A test checks the
  committed files match the script's output.
- Synthetic fixtures carry an `X-Reinformed-Fixture: synthetic; ...` header saying so.
- **The missing-image markup is invented.** No real sample shows it. It is a placeholder
  that lets the parser's "a piece with no image" path be built and tested. When a real
  digest with a missing scan turns up, redact it and replace `no-image-piece`.
- Real digests are not synthesized past what they show: `ten-or-more-pieces` assumes that a
  digest with more than 6 pieces keeps the same per-piece markup. The template has a
  `more-mail` class that may mean long days are shortened; that is unverified.
- Plain-text parts keep template lines verbatim, including the generic dashboard URL
  that every digest carries. It has nothing personal in it, so ADR 0010's rule that links
  become `example.com` applies to HTML links, not to that line.

## Consequences

- Parser tests on the synthetic fixtures show the parser handles those shapes, not that
  USPS sends them.
- The format document (#5) should list the real digests' quirks that the fixtures keep, for
  example that the plain-text part's body begins with a repeated set of MIME headers.
- A real 10+ day or missing-scan day replaces the synthetic one.
