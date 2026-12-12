# RE:Informed specification

What Reinformed must do. Decisions that refine or change this are recorded in
[`adr/`](adr/README.md); a change to this file comes with an ADR.

## Overview

The USPS Informed Delivery daily digest buries a few useful items (scans of today's letters,
package status) under advertising, promotional banners, "ride-along" marketing, navigation,
legal footers, tracking pixels and heavy table layout. On a phone, the useful part is often
below the fold.

Reinformed is a self-hosted Cloudflare Worker. The user sets an auto-forward rule in their mail
client; the Worker receives the digest through Cloudflare Email Routing, verifies it, parses
it deterministically (no LLM), renders a minimal digest and sends it to the user's own
address.

### Goals

1. **Cleanup first.** Keep only mail pieces and packages. The result reads in under 10 seconds
   on a phone.
2. **Easy to self-host.** Anyone with a domain on Cloudflare can deploy their own copy in about
   15 minutes, with a Deploy to Cloudflare button and a clear README.
3. **Private by design.** Each user runs their own instance; no mail content is stored or
   logged.
4. **Never lose mail.** Anything the parser doesn't recognize is passed through untouched.
5. **Leave room for a hosted, multi-user version** without building accounts now.

## Scope

Version 1 is single-user: one deployment serves one destination address.

In scope:

- Receive Informed Delivery daily digests via Cloudflare Email Routing.
- Verify the email is genuine and came from an allowed forwarder.
- Parse mail pieces (scan image, plus sender text when USPS provides it) and packages
  (tracking number, status, expected date).
- Render and send a clean digest (HTML and plain text) to the configured destination.
- Pass unrecognized emails through untouched, with a short note.
- Relay the Gmail forwarding-confirmation email so setup can finish.
- Deploy to Cloudflare button, README and setup guide.

Not in v1:

- User accounts, sign-up, a web UI or any hosted service.
- LLMs or any third-party processing of mail content.
- Storing email content, images or history.
- Senders other than USPS (the design makes adding one easy).
- Package-only USPS notifications beyond the daily digest, unless they share the template.

Designed for later, not built now: a multi-user mode in which each user gets a unique inbound
address token (for example `k7f3q9@inbound.example.com`), looked up in KV or D1 by a
`TokenResolver`. Nothing else in the pipeline changes.

## Architecture

One Cloudflare Worker with an `email()` handler, in TypeScript. The core is a pure parser and
renderer with no Cloudflare dependencies, so it can be tested in isolation and run elsewhere.

Message flow. Every inbound email ends in one of three places: a clean digest, the original
passed through, or dropped without a reply.

1. Receive the message from Email Routing. Over the size cap: drop.
2. Gmail forwarding confirmation (verified): relay it to the destination unchanged; stop.
3. Verify: DKIM for a USPS domain and an allowed envelope sender. Fails: drop silently.
4. Pick a parser by sender and signature; parse. Unrecognized: pass through; stop.
5. Render subject, HTML, text and inline images.
6. Send to the address from the recipient resolver. Any uncaught error anywhere: pass through.

Inbound uses Cloudflare Email Routing. Outbound uses the Cloudflare Email Service sending
binding (public beta; check the current docs before building on it). Sending to a verified
destination in the user's own account is free on the Workers Free plan.

| Module | Responsibility | Cloudflare? |
| --- | --- | --- |
| `worker` | Email handler: wires the steps, catches all errors, falls back to pass-through | Yes |
| `verify` | Confirms a genuine USPS digest from an allowed forwarder | Headers only |
| `parsers/usps-informed-delivery` | Raw MIME in; typed `Digest` or "unrecognized" out | No |
| `parsers/registry` | Picks a parser by sender and signature | No |
| `render` | `Digest` in; subject, HTML, text and inline attachments out | No |
| `recipients` | `RecipientResolver`; v1's `ConfigResolver` returns the configured address | No |
| `diagnostics` | Builds the debug footer and the log line from one `Diagnostics` object | No |
| `send` | Thin wrapper around the sending binding; the only file that knows the provider | Yes |
| `relay` | Forwards the Gmail confirmation, and unrecognized mail, unchanged | Yes |

Key interfaces (refined as the build goes; `src/parsers/types.ts` is current):

```ts
type Digest = { date: string; mailpieces: MailPiece[]; packages: Package[] };
type MailPiece = { image?: InlineImage; senderText?: string };
type Package = { tracking: string; status?: string; expected?: string; trackingUrl?: string };
type ParseResult = { kind: "digest"; digest: Digest } | { kind: "unrecognized"; reason: string };

interface RecipientResolver {
  resolve(inbound: { to: string; from: string }): Promise<string | null>;
}
```

## Cleanup

Use an allowlist: extract the known-good parts and build fresh output. Never try to delete
junk from the original HTML. The parser is derived from real samples, not assumptions; the
structure found, including how scans are delivered, is documented in
[`informed-delivery-format.md`](informed-delivery-format.md).

Keep:

- The digest date.
- Each mail-piece scan, in order, with any sender or description text USPS attaches.
- A note when USPS says a piece has no image available.
- Each package: tracking number, status, expected delivery date, and a link to its USPS
  tracking page.
- Counts of mail pieces and packages.
- One link to the official Informed Delivery dashboard, in the footer.

Drop:

- Ride-along marketing and "learn more" campaign blocks.
- USPS promotional banners, app-download prompts, surveys and social links.
- Navigation, headers, and legal or unsubscribe boilerplate (keep a one-line pointer to manage
  the subscription at USPS).
- Tracking pixels, click-tracking redirects and every remote resource.
- Layout tables, inline styles and "view in browser" text.

### Output

- **Subject:** carries the date and both counts, for example
  `Mail for Dec 11: 3 letters, 1 package`. A day with no mail says "No mail today".
- **Conversation:** a new conversation, not a reply in the original's thread (ADR 0007).
- **HTML:** single column, mobile first, system fonts, readable in dark mode, under about 2 KB
  of markup plus images. Each scan is full width with its sender text underneath. Packages
  follow as a short list.
- **Plain text:** always included: counts, sender text and package lines. Images are
  referenced as attachments.
- **Images:** inline (CID) attachments with the original bytes, never re-encoded. If USPS
  delivers remote image URLs, the Worker fetches and embeds them; it never hot-links.
- **Original:** when `ATTACH_ORIGINAL` is on (the default), the original email is attached as
  `message/rfc822`.
- **No tracking:** no remote content, no pixels, and no rewritten links except direct USPS
  tracking URLs, with tracking query parameters stripped where possible.

### Debug footer

Off by default (`DEBUG_FOOTER=true` turns it on). A small, visually separated diagnostics
block at the bottom of each email the Worker sends, in both HTML and text. Everything in it
must be safe to paste into a public GitHub issue.

Includes: Reinformed version and commit; the parser and template signature matched (for
example `usps-informed-delivery@v1`) or why nothing matched; verification results (DKIM pass
or fail with signing domain, forwarder allowed, ARC present); counts of mail pieces and
packages, and images embedded vs. failed; what was dropped, by category with counts;
warnings (unrecognized blocks, missing anchors, failed images); processing time and original
vs. cleaned size; received time and a short hash of the Message-ID; a link to the bug-report
issue template.

Never includes: email addresses, names, subjects, raw headers, tracking numbers, sender text,
URLs or image data.

- Pass-through emails carry the footer inside the one-line note at the top, with the reason
  parsing failed.
- Debug mode never sends extra emails. Verification failures still send nothing; they appear
  only in the counter logs.
- The footer and the log line are both built from one `Diagnostics` object the pipeline fills
  as it runs, so they never drift apart.

### Fallbacks

- Unrecognized email: forward the original unchanged with a one-line note at the top:
  "Reinformed couldn't parse this one; original attached."
- Partial parse (an image fails to fetch, say): send what parsed and list what is missing.
  Never silently drop a mail piece.
- Any uncaught error: pass through. The user always gets their mail one way or another.

## Security and privacy

Verification:

- Process an email only when the original passes DKIM for a USPS domain. Confirm what survives
  forwarding against real messages and the `Authentication-Results` and ARC headers Cloudflare
  provides; record it in an ADR.
- Accept only emails whose envelope sender is in `ALLOWED_FORWARDERS`.
- Send only to the address the `RecipientResolver` returns, never to one taken from the
  email's headers or body.
- Drop anything that fails verification silently, with a counter-only log line: no bounce, no
  reply (no backscatter).
- Cap the inbound size (for example 10 MB) and the number of images processed.

Privacy:

- No storage of email content, images, sender names or addresses. Process in memory only.
- Logs carry only outcome codes and counts (for example `parsed ok: 4 pieces, 1 package`).
  Never bodies, headers, subjects or addresses. A test fails if the logger receives fixture
  content.
- No analytics, telemetry or calls to any third party.
- The README states plainly what the Worker sees, that it keeps nothing, and that Cloudflare
  processes the mail in transit.

Public repository:

- Real samples never get committed. They live in the gitignored `samples/` folder. Committed
  fixtures are synthetic, or redacted with `scripts/redact-sample.ts`, and reviewed by hand.
- Examples use `example.com` and obviously fake data.
- `wrangler.jsonc` has no account ID; per-user values come from Wrangler vars and secrets.
- Secret scanning and push protection on; a pre-commit check for anything resembling an email
  address or tracking number outside `example.com` and fixtures.
- `LICENSE`, `SECURITY.md` with a private reporting route, and the README disclaimer: *Not
  affiliated with or endorsed by the United States Postal Service.* The project's name, logo
  and description never use "USPS", "Informed Delivery", or USPS logos or colors.

## Configuration

| Setting | Example | Purpose |
| --- | --- | --- |
| `DESTINATION_ADDRESS` | `me@example.com` | Where the clean digest goes; a verified Email Routing destination |
| `ALLOWED_FORWARDERS` | `me@example.com` | Comma-separated envelope senders allowed to forward in |
| `FROM_ADDRESS` | `reinformed@mail.example.com` | Sender of the clean digest, on the user's Cloudflare domain |
| `PASSTHROUGH_UNKNOWN` | `true` | Forward unrecognized mail unchanged (default `true`) |
| `ATTACH_ORIGINAL` | `true` | Attach the original to the clean digest (default `true`) |
| `DEBUG_FOOTER` | `false` | Append diagnostics to each outgoing email (default `false`) |

Self-hosters need a Cloudflare account, a domain or subdomain whose DNS is on Cloudflare, and
a mail account that can auto-forward (Gmail, Outlook, iCloud, Fastmail).

The README setup guide, in order, with a screenshot placeholder per step:

1. Deploy to Cloudflare (or `git clone` and `wrangler deploy`).
2. Turn on Email Routing for the domain and add `DESTINATION_ADDRESS` as a verified
   destination.
3. Create a route, such as `usps@yourdomain`, that sends to the Worker.
4. Set up sending for `FROM_ADDRESS` (SPF and DKIM records per Cloudflare's instructions).
5. Set the configuration values.
6. In the mail client, add `usps@yourdomain` as a forwarding address. Gmail sends a
   confirmation code; Reinformed relays it to `DESTINATION_ADDRESS`.
7. Add a filter: from the Informed Delivery sender, forward to `usps@yourdomain`, apply a
   label to the original, and optionally skip the inbox.
8. Wait for the next digest, or test with `npm run send-fixture`.

Troubleshooting covers: the confirmation code never arrived; the digest arrives unparsed; the
DKIM check fails; nothing arrives at all.

## Testing

- **Fixture-driven parser tests:** one per fixture, asserting the exact `Digest`. Fixtures
  cover an ordinary day, no mail, packages only, a piece with no image, 10 or more pieces,
  and ride-along content.
- **Snapshot tests** for rendered HTML and plain text.
- **Handler tests** for each path: verified and parsed; failed verification; unrecognized;
  Gmail confirmation; renderer error. Each runs with the debug footer on and off, and asserts
  the footer never contains fixture names, addresses, tracking numbers or URLs.
- **Privacy test:** the logger never receives fixture content.
- **Template-drift guard:** the parser returns `unrecognized` when expected anchors are
  missing, rather than an empty digest.

## Milestones

1. **Format study and parser.** Scaffold, redaction script, format doc, parser and renderer
   passing tests against all fixture types. Done when every fixture produces the expected
   `Digest`, and the rendered HTML looks right in light and dark previews.
2. **Working Worker, single user.** Verification, recipient resolver, sending, pass-through,
   Gmail confirmation relay, privacy-safe logging, debug footer. Done when a real forwarded
   digest arrives back clean within a minute, a spoofed or unverified email produces no
   outbound mail, and an unrecognized email arrives untouched.
3. **Self-host ready.** Deploy button, README setup guide with troubleshooting, `SECURITY.md`,
   CI. Done when someone following only the README, on a fresh Cloudflare account, gets a
   clean digest without help.
4. **Hardening.** Size and image caps, drift guard, error-path tests, and a scan of the git
   history for sensitive data before announcing the repo. Done when every handler path is
   tested and the history scan is clean.

**Definition of done:** the clean digest shows every mail piece and package from the
original, contains no marketing, remote content or tracking, and nothing about any user's
mail is stored or logged.
