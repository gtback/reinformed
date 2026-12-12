# 0009. Display name: "RE:Informed"

- Status: Accepted
- Date: 2026-12-11

## Context

ADR 0002 named the project Reinformed and noted that in an inbox it reads like a reply, "Re:
Informed." The README title and similar branding spots show only the plain one-word name, so
that intent is invisible.

## Decision

The display name is **RE:Informed**, styled like a reply subject line but with no space, so
it reads as one word. Use it in the README title and prose, and as the title of
`docs/spec.md`.

The identifier stays **`reinformed`** everywhere a machine or a plain-text context reads it:
the repository, the Worker and package names, the `app` field in logs, the default sender
address, commit subjects, and `CHANGELOG.md`. Running prose in other docs may keep writing
Reinformed, and nothing else needs rewriting.

This refines ADR 0002; its name and the no-USPS-branding rules stand unchanged.

## Consequences

Two spellings of one name, split by context: the stylized one for titles and the README, the
plain one for identifiers and everyday text. A rename of the repository or Worker is not
needed.
