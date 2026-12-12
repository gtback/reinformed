# RE:Informed

A self-hosted Cloudflare Worker that turns the daily mail-scan digest email into a clean,
junk-free version: the mail scans, the packages, and nothing else.

*Not affiliated with or endorsed by the United States Postal Service.*

**Status: in development, not ready to deploy.** The Worker currently rejects every message it
receives. Progress is tracked in the [milestones](https://github.com/gtback/reinformed/milestones).

## What it will do

You set your mail account to auto-forward the daily USPS Informed Delivery digest to an
address on your own Cloudflare domain. RE:Informed receives it, checks that it is genuine,
keeps the scanned images of today's mail and the package list, drops the advertising,
tracking pixels and layout clutter, and sends the clean version back to you.

## Privacy

Each person runs their own copy on their own Cloudflare account. The Worker reads each
forwarded digest in memory to build the clean version, then forgets it: it stores no mail,
images, names or addresses, and its logs hold only outcome codes and counts. It makes no
calls to any third party. Cloudflare processes the mail in transit, as it does for any email
routed through it.

## Docs

- [Specification](docs/spec.md) and [decision records](docs/adr/README.md)
- [Contributing](CONTRIBUTING.md); notes for coding agents are in [AGENTS.md](AGENTS.md)

## License

MIT. The project follows the [REUSE](https://reuse.software/) specification; see
[`REUSE.toml`](REUSE.toml) and [`LICENSES/`](LICENSES/).
