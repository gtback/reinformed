# 0007. New conversation; keeping the original findable

- Status: Accepted
- Date: 2026-12-11

## Context

The clean digest could reply in the original's thread (`In-Reply-To` and `References` set to
the original's Message-ID) or start a new conversation. Threading would keep the two
connected, but it puts the clean digest under the original, which is mostly the content
Reinformed exists to hide, and if a filter archives the original, the thread may skip the
inbox too.

## Decision

- The clean digest starts a **new conversation**: no `In-Reply-To` or `References`.
- The README's filter step applies a label to the forwarded original (for example
  "Informed Delivery/Original"), with an option to skip the inbox, so the original is easy to
  find.
- `ATTACH_ORIGINAL` (default `true`) attaches the original to the clean digest as
  `message/rfc822`. Pass-through emails always attach it, whatever the setting.
- A Gmail-specific "find the original" search line was considered and left out.

## Consequences

Turning `ATTACH_ORIGINAL` on roughly doubles each message's size, and opening the attachment
can show the original's remote images and trackers, depending on the mail client. Turning it
off leaves the label as the only link back. Implemented in milestone 2, with the sending code.
