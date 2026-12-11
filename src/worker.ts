// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { log } from "./log";

/**
 * Email handler. Until the pipeline exists (milestone 2), it rejects every message at SMTP
 * time. The forwarding mail server keeps its copy and tells the sender, so nothing is lost
 * and nothing is sent from here.
 */
export default {
  email(message) {
    log({ outcome: "not_configured" });
    message.setReject("Reinformed is not set up yet.");
    return Promise.resolve();
  },
} satisfies ExportedHandler<Env>;
