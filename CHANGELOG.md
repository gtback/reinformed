# Changelog

All notable changes to Reinformed. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

- Parse the Informed Delivery digest into its mail pieces, packages and date, and recognise
  when the template has changed (nothing is wired into the Worker yet).
- Render a digest as a clean email: subject, HTML for light and dark mode, plain text and the
  original scans (nothing is wired into the Worker yet).

## [0.1.0] - 2026-12-11

### Added

- Project scaffold: tooling, tests, CI and docs. The Worker rejects every message until the
  pipeline is built.
