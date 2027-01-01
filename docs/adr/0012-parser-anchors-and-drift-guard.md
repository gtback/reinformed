# 0012. Parser anchors and the drift guard

- Status: Accepted
- Date: 2026-12-28

## Context

The parser (`src/parsers/usps-informed-delivery.ts`) builds a `Digest` from an allowlist of
elements it names, never by deleting junk from the original. It must return "unrecognized"
rather than an empty or short digest when the template changes. This ADR records what it
reads and how it notices drift. It was worked out against the maintainer's 160 real digests
(May to December 2026); all 160 parse, and the counts agree with the ones USPS states.

## Decision

**Signature.** A message matches `usps-informed-delivery@v1` when its HTML has the class
`custom-email-doc`, which every sample carries. Sender and DKIM are checked earlier, by
`verify`.

**Required anchors.** The parser needs the ids `bg-total-mailpieces`, `bg-total-packages` and
`mailpiece-div-id`. If one is missing the result is `unrecognized` with `missing anchor: <id>`.

**Date.** The subject carries day and month ("... for Wed, 5/27"); the `Date` header supplies
the year, and a December digest that arrives in January belongs to the year before. With no
usable subject the header's date is used. The date elements in the HTML are not read: their
text is partial (weekday, month and day are separate elements).

**Mail pieces**, in the order the digest shows them, are of two kinds:

- a plain piece: the `<img id="mailpiece-image-src-id">` inside an `id="sg-mailpiece"`
  block, found by its `cid:` reference;
- a piece shown inside a ride-along block: `campaign-representative-image-src-id`. USPS shows
  the scan there instead of in a plain block and counts it as a mail piece. Its sender text
  is the nearest preceding `campaign-from-span-id` ("FROM: ..."), and it is the only sender
  text USPS provides for a piece. A plain piece's `alt` is the constant "Mailpiece Image" and
  is not read.

The ride-along advertisement beside the piece (`campaign-ridealong-image-src-id`) is
marketing and is dropped. A piece whose scan can't be resolved to an attached image is kept
with `noImage: true`; the markup USPS uses for a missing scan is not known (ADR 0011), so
this is the safe reading.

**Packages.** Each `pra-tracking-number-id` (the `-secondary` copy for the mobile layout is
not read) is a package. Its status comes from the section that opens nearest before it:
`today-package-div` is "Expected today", `soon-package-div` "Expected in 1-2 days",
`awaiting-sender-package-div` "Awaiting delivery" and `outbound-package-div` "Outbound". The
sections are not reliably nested, so position decides, not containment. When USPS states any
packages, all four sections must be present, or the result is `unrecognized` with the missing
one: without that, a renamed section's packages would take the status of the section before
it. A digest with no packages doesn't need them. The expected date is
`pra-expected-delivery-date` after the tracking number, when present. The tracking link is
built by the parser as a direct USPS tracking URL; the digest's own links, which go through
click tracking, are never used.

**Drift guard.** After reading, the parser compares what it found with the totals USPS
states in `bg-total-mailpieces` and `bg-total-packages`. If either disagrees it returns
`unrecognized` with the counts, so a changed template passes the original through and never
yields a short digest. Missing anchors and unreadable totals are `unrecognized` too.

**Drop counts** for diagnostics are counts by category, never content: `ride-along`,
`app-download`, `social-links`, `remote-images`, `unused-inline-images`, `legal-footer`.
Categories with nothing dropped are omitted.

## Consequences

- A template change that renames an anchor produces `unrecognized`, the user gets the original,
  and the debug footer says which anchor or count failed.
- Reading by position makes the package statuses depend on the order of sections; a
  re-ordered template that keeps the totals would mislabel statuses. The package tests cover
  the current order.
- The expected-date format is unknown beyond what the samples show (5 of 47 packages carry
  one), so it is passed through as USPS's text.
- The no-image rule and the 12-piece case are not confirmed by real digests (ADR 0011).
