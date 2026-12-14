import { logInfo } from "./logging/log.js";
import { readEmailQueueSettings, type EmailQueue } from "./modules/notifications/email-queue.js";
import { readPushQueueSettings, type PushQueue } from "./modules/notifications/push-queue.js";

export async function queuesFromEnv(env: NodeJS.ProcessEnv): Promise<{
  readonly emailQueue: EmailQueue | null;
  readonly pushQueue: PushQueue | null;
}> {
  return {
    emailQueue: await emailQueueFromEnv(env),
    pushQueue: await pushQueueFromEnv(env),
  };
}

async function pushQueueFromEnv(env: NodeJS.ProcessEnv): Promise<PushQueue | null> {
  const requested = (env.BRAINARENA_PUSH_QUEUE_URL ?? "").length > 0;
  const settings = readPushQueueSettings(env);
  if (settings === null) {
    if (requested) {
      logInfo("push_queue_not_configured", { code: "not_configured" });
    }
    return null;
  }
  const { createAwsSqsSendPort } = await import("./modules/notifications/sqs-send.js");
  const { createSqsPushQueue } = await import("./modules/notifications/push-queue.js");
  return createSqsPushQueue({
    queueUrl: settings.queueUrl,
    port: createAwsSqsSendPort(settings.region),
  });
}

async function emailQueueFromEnv(env: NodeJS.ProcessEnv): Promise<EmailQueue | null> {
  const requested = (env.BRAINARENA_EMAIL_QUEUE_URL ?? "").length > 0;
  const settings = readEmailQueueSettings(env);
  if (settings === null) {
    if (requested) {
      logInfo("email_queue_not_configured", { code: "not_configured" });
    }
    return null;
  }
  const { createAwsSqsSendPort } = await import("./modules/notifications/sqs-send.js");
  const { createSqsEmailQueue } = await import("./modules/notifications/email-queue.js");
  return createSqsEmailQueue({
    queueUrl: settings.queueUrl,
    port: createAwsSqsSendPort(settings.region),
  });
}
