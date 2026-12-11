// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

// Modules that must stay portable to another runtime (ADR 0004). test/node/pure-modules.test.ts
// checks the same thing, so CI enforces it twice.
export const PURE_MODULES = [
  "src/parsers/**",
  "src/render/**",
  "src/recipients.ts",
  "src/diagnostics.ts",
];

export default defineConfig([
  globalIgnores([
    "node_modules/",
    "coverage/",
    "preview-output/",
    ".wrangler/",
    "worker-configuration.d.ts",
  ]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.json", "./tsconfig.node.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["**/*.{js,mjs}"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["scripts/**", "test/node/**", "*.config.*"],
    languageOptions: { globals: globals.node },
  },
  // The Worker logs only through src/log.ts, which accepts codes and counts (docs/spec.md, "Privacy").
  {
    files: ["src/**"],
    rules: { "no-console": "error" },
  },
  {
    files: PURE_MODULES,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^cloudflare:",
              message: "Pure modules must not depend on Cloudflare (ADR 0004).",
            },
            {
              regex: "(^|/)(worker|send|relay|verify)(\\.[cm]?[jt]s)?$",
              message: "Pure modules must not import the Cloudflare-facing modules (ADR 0004).",
            },
          ],
        },
      ],
      // Dynamic import() would get around the rule above.
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportExpression",
          message: "Pure modules use static imports only (ADR 0004).",
        },
      ],
    },
  },
]);
