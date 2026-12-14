import type { EmailQueue } from "./email-queue.js";
import { mapProductEvent } from "./product-notifications.js";
import { logInfo } from "../../logging/log.js";

export function welcomeEmailEligible(input: {
  readonly profileCreated: boolean;
  readonly recover?: boolean;
}): boolean {
  return input.profileCreated || input.recover === true;
}

export async function queueWelcomeEmail(input: {
  readonly queue: EmailQueue | null;
  readonly profileCreated: boolean;
  readonly recipient: string | null;
  readonly displayName: string;
  readonly idempotencyKey: string;
  readonly jobId: string;
  readonly createdAt: string;
  readonly recover?: boolean;
}): Promise<void> {
  if (!welcomeEmailEligible({ profileCreated: input.profileCreated, recover: input.recover })) {
    return;
  }
  if (input.queue === null) {
    logInfo("welcome_email_not_queued", {
      code: "not_configured",
      retryable: true,
      templateId: "welcome",
    });
    return;
  }
  const mapped = mapProductEvent({
    kind: "profile_created",
    created: input.profileCreated,
    recover: input.recover === true,
    recipient: input.recipient,
    displayName: input.displayName,
    idempotencyKey: input.idempotencyKey,
    jobId: input.jobId,
    createdAt: input.createdAt,
  });
  if (mapped.channel !== "email") {
    logInfo("welcome_email_not_queued", {
      code: mapped.channel === "none" ? mapped.code : "unsupported",
      templateId: "welcome",
    });
    return;
  }
  const queued = await input.queue.enqueue(mapped.job);
  if (!queued.ok) {
    logInfo("welcome_email_not_queued", {
      code: queued.code,
      retryable: queued.retryable,
      templateId: "welcome",
    });
    return;
  }
  logInfo(queued.duplicate ? "welcome_email_duplicate" : "welcome_email_queued", {
    templateId: "welcome",
  });
}
