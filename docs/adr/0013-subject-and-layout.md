# 0013. Subject and layout of the clean digest

- Status: Accepted
- Date: 2026-12-31

## Context

The spec sets the outline of the clean digest: a subject with the date and both counts, one
column, scans at full width, a short package list, dark mode, and about 2 KB of markup. It
leaves open what the subject says when a kind of item is absent, how dark mode is done, how
scans are named, and what a piece without a scan looks like.

## Decision

`src/render/digest.ts` builds the email from the `Digest` alone.

- **Subject.** `Mail for Dec 11: 3 letters, 1 package`. A kind with none is left out
  (`Mail for Dec 11: 1 package`), and a day with neither is `No mail today, Dec 11`. Every
  mail piece is counted as a "letter".
- **Order.** The date and counts, then the scans in the digest's order, then packages, then a
  footer with one link to the Informed Delivery dashboard, which also serves as the pointer
  for managing the subscription.
- **Dark mode.** The HTML declares `color-scheme: light dark` and names no colors, so each
  mail client uses its own text, background and link colors. There are no media queries, which
  some clients strip.
- **Styles** are inline, because some clients drop `<style>`; the only `<style>` rule repeats
  the color scheme.
- **Scans** get names and Content-IDs of our own (`scan-1.jpg`, `scan-1@reinformed`),
  numbered by the piece's place in the digest. The original's identifiers are not copied. The
  bytes are the original's.
- **A piece without a scan** keeps its place and says "No image available", with its sender
  text if there is any.
- **Sender text, statuses and expected dates** are shown as the parser gives them, escaped,
  not reworded.
- **Previews.** `npm run preview` writes made-up days in light and dark to `preview-output/`.
  They use drawn envelopes rather than the fixtures, whose scans are 8x8 placeholders.

## Consequences

- Text and HTML number the pieces the same way, so "see scan-3.jpg" in the plain text matches
  the attachment, and a gap in the numbers means a piece had no image.
- Real mail clients can differ from a browser preview, above all in dark mode. That is checked
  with a real digest in milestone 2.
- The counts and the "letter" wording also apply to flats and postcards, which the digest does
  not tell apart.
