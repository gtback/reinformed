# 0005. Commit messages: scoped subjects and trailers

- Status: Accepted
- Date: 2026-12-11

## Context

`main` is squash-merged, so each PR becomes one commit and its title becomes the subject.
Much of the work is done by AI agents, and the maintainer wants that recorded.

## Decision

- Subjects are `scope: Imperative description` (scopedcommits.com), about 65–70 characters.
  PR titles use the same form.
- Bodies are wrapped at about 72 characters and explain what and why.
- AI-assisted commits end with any `Co-Authored-By` lines, then
  `Assisted-by: <Agent>:<model-id>`, naming the model that wrote the code, per the Linux
  kernel's coding-assistants guidelines. Agents never add `Signed-off-by`.

Details are in `CONTRIBUTING.md`.

## Consequences

The initial commit predates this convention. Dependency-bot commits keep their own format.
