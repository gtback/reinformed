#!/usr/bin/env bash

# SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
# SPDX-License-Identifier: MIT

# Set up a Claude Code cloud session: npm dependencies, pre-commit and its git hook.
# Does nothing on a local machine.
#
# Sandbox notes (also in AGENTS.md, "Cloud gotchas"):
# - The box may run an older Node and npm than the project's (engines: Node 26, npm 11).
#   `npm ci` installs from the lockfile and never rewrites it, so it is safe; a bare
#   `npm install` would rewrite the lockfile with the older npm and drop fields npm 11 adds.
#   The EBADENGINE warning is expected.
# - Wrangler's telemetry host is blocked by the proxy; WRANGLER_SEND_METRICS=false skips it.
# - pre-commit comes from PyPI through uv (installed with pip if missing).

set -euo pipefail
IFS=$'\n\t'

if [[ "${CLAUDE_CODE_REMOTE:-}" != "true" ]]; then
    exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}"

export WRANGLER_SEND_METRICS=false
if [[ -n "${CLAUDE_ENV_FILE:-}" ]]; then
    echo "export WRANGLER_SEND_METRICS=false" >>"${CLAUDE_ENV_FILE}"
fi

# uv trusts the proxy's CA through UV_SYSTEM_CERTS; newer uv warns about the older name.
if [[ -n "${UV_NATIVE_TLS:-}" ]]; then
    export UV_SYSTEM_CERTS="${UV_NATIVE_TLS}"
    unset UV_NATIVE_TLS
    if [[ -n "${CLAUDE_ENV_FILE:-}" ]]; then
        {
            echo "export UV_SYSTEM_CERTS=${UV_SYSTEM_CERTS}"
            echo "unset UV_NATIVE_TLS"
        } >>"${CLAUDE_ENV_FILE}"
    fi
fi

npm ci --no-audit --no-fund 1>&2
# Workers runtime types are generated, not committed; ESLint and tsc need them.
npm run types 1>&2

if ! command -v uv >/dev/null 2>&1; then
    python3 -m pip install --quiet uv 1>&2
fi
if ! command -v pre-commit >/dev/null 2>&1; then
    uv tool install --quiet pre-commit 1>&2
fi
pre-commit install 1>&2
pre-commit install-hooks 1>&2

echo "Reinformed dev environment ready: run npm run check."
