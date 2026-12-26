# 0010. Fixture policy: build from an allowlist, strip delivery headers

- Status: Accepted
- Date: 2026-12-17

## Context

Committed fixtures come from real digests, which show who writes to a household, in a public
repository. The spec says never to commit real samples and to review every fixture by hand.
Issue #4 asks how fixtures treat DKIM headers: strip them, or re-sign with a test key.

The survey of the real samples (#3) shows what a digest holds: an HTML part built from one
template, inline scan images referenced by `cid:`, a plain-text part, and tracking and
redirect URLs. Nearly everything personal is in text, URLs, images and headers, so a
fixture has to replace those and keep only the template's structure.

## Decision

`scripts/redact-sample.ts` builds a fixture from an allowlist, as the parser does. It never
tries to delete what is sensitive from the original.

- **Headers.** A fixture has only `From`, `To`, `Subject`, `Date`, `Message-ID` and the MIME
  headers. The first four and the id are rewritten to fake values on `example.com`; `Date` is
  kept when it has the usual form. `DKIM-Signature`, `ARC-*`, `Authentication-Results`,
  `Received`, `Return-Path`, `X-*` and everything else are **stripped**. Fixtures are not
  re-signed: a test key would make them look verified and prove nothing about real mail.
  Tests of verification (milestone 2) add synthetic `Authentication-Results` headers to a
  fixture in the test itself.
- **Text.** Text is kept only if it is template text, a count of up to three digits, or a
  date. Anything else becomes `Text N`, the same value for the same text. Email addresses
  become `person-N@example.com`. Tracking numbers become fake ones with the same shape and
  length (`94` followed by zeros and a counter) that can't be real.
- **Template text** is text found in at least half of the samples (and at least three). It
  is not trusted blindly: a greeting with the recipient's name is in every digest. The
  script writes the candidates to `samples/template-text.txt`, which the maintainer
  reviews and edits, and it writes fixtures only once that file exists.
- **Attributes.** `class` and `id` values are kept, except identifier-like values (long
  digit runs, long mixed letter-and-digit strings), which are renamed. Layout attributes
  (`width`, `align`, `bgcolor`, and similar) are kept. `href`, `src` and `background`
  become `https://example.com/link/N`, with `cid:` references renamed consistently with
  `Content-ID`. `alt` and `title` follow the text rule. Every other attribute keeps its
  name and takes the value `x`.
- **Everything else.** HTML comments and scripts are dropped; CSS is kept with its comments
  and URLs removed, and HTML entities are decoded before text is judged. Scan images are
  replaced with a generated 8x8 image of the same type.
- **Check before writing.** Every value the script replaced (words, hosts, paths, query
  values, fragments, addresses, tracking numbers) is searched for in everything the output
  holds except tag and attribute names: text, attribute values including `class`, `id` and
  `style`, and CSS. If one survives, the script refuses to write. It prints counts only.
  Words that class and id values and CSS share across at least three samples are the
  template's own vocabulary and don't count. `--check` runs the same test over every
  sample, with the reviewed template text.
- Fixtures are CC0 (ADR 0006). Each is still read by hand before it is committed, and the
  PR says so.

## Consequences

- Fixtures keep the template's structure, so the parser is tested against what real digests
  look like, but template wording that is not in the shared-text list becomes `Text N`. The
  parser must key on structure (ids and classes), not on wording; the review of
  `samples/template-text.txt` decides what wording is available.
- The sample's own date survives. It identifies a day, not a person.
- The check can't know what it doesn't replace. Review of each fixture remains the control.
- Verification tests (M2) don't depend on real DKIM data.
