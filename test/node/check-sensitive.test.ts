// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import { scanText } from "../../scripts/check-sensitive.ts";

// Built by concatenation so this file doesn't trip the check it tests.
const at = "@";
const realAddress = `jane.doe${at}gmail.com`;
const upsNumber = "1Z" + "999AA10123456784";
const uspsNumber = "94" + "00111899223197428490";

describe("check-sensitive", () => {
  it("flags addresses outside the reserved domains, masked", () => {
    const findings = scanText("README.md", `Write to ${realAddress} for help.`);
    expect(findings).toEqual([
      {
        file: "README.md",
        line: 1,
        rule: "email",
        masked: "ja" + "*".repeat(realAddress.length - 2),
      },
    ]);
  });

  it("allows example domains, reserved TLDs and commit trailers", () => {
    const text = [
      `me${at}example.com`,
      `reinformed${at}mail.example.org`,
      `someone${at}host.test`,
      `noreply${at}anthropic.com`,
      `12345+bot${at}users.noreply.github.com`,
    ].join("\n");
    expect(scanText("docs/x.md", text)).toEqual([]);
  });

  it("flags tracking-number shapes outside fixtures only", () => {
    const text = `UPS ${upsNumber}\nUSPS ${uspsNumber}`;
    expect(scanText("src/x.ts", text).map((f) => f.rule)).toEqual([
      "tracking-number",
      "tracking-number",
    ]);
    expect(scanText("test/fixtures/day.eml", text)).toEqual([]);
  });

  it("flags a Cloudflare account ID key", () => {
    const key = ["account", "id"].join("_");
    const line = `  "${key}": "abc",`;
    expect(scanText("wrangler.jsonc", line)[0]?.rule).toBe("account-id");
  });

  it("skips lines marked allowed", () => {
    expect(scanText("x.md", `${realAddress} // check-sensitive: allow`)).toEqual([]);
  });
});
