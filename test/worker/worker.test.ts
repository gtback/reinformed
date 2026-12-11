// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { describe, expect, it, vi } from "vitest";
import worker from "../../src/worker";

function fakeMessage() {
  const setReject = vi.fn<(reason: string) => void>();
  const forward = vi.fn<ForwardableEmailMessage["forward"]>();
  const reply = vi.fn<ForwardableEmailMessage["reply"]>();
  const message = {
    from: "sender@example.com",
    to: "inbound@example.com",
    headers: new Headers(),
    raw: new ReadableStream<Uint8Array>(),
    rawSize: 0,
    setReject,
    forward,
    reply,
  } as unknown as ForwardableEmailMessage;
  return { message, setReject, forward, reply };
}

describe("email handler (not configured yet)", () => {
  it("rejects the message and sends nothing", async () => {
    const { message, setReject, forward, reply } = fakeMessage();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await worker.email(message);

    expect(setReject).toHaveBeenCalledOnce();
    expect(forward).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('{"app":"reinformed","outcome":"not_configured"}');
    log.mockRestore();
  });
});
