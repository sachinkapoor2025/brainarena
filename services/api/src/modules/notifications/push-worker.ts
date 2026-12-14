import type { PushDispatchResult } from "./push-dispatcher.js";

export interface PushQueueEvent {
  readonly Records?: readonly { readonly messageId?: string; readonly body?: string }[];
}

/**
 * A retryable result stays on the queue. A permanent result is omitted from
 * `batchItemFailures`, which lets SQS delete that message. Omission is not a
 * successful delivery. `sent` is written only by the dispatcher after a provider
 * accepts a device, and that write is a separate step from acceptance.
 */
export async function handlePushQueueEvent(
  event: PushQueueEvent,
  dispatch: (body: unknown) => Promise<PushDispatchResult>,
): Promise<{ readonly batchItemFailures: readonly { readonly itemIdentifier: string }[] }> {
  const failures: { itemIdentifier: string }[] = [];
  for (const record of event.Records ?? []) {
    let body: unknown = record.body;
    if (typeof record.body === "string") {
      try {
        body = JSON.parse(record.body) as unknown;
      } catch {
        body = null;
      }
    }
    const messageId = typeof record.messageId === "string" ? record.messageId : null;
    const result = await dispatch(body);
    if (!result.ok && result.retryable && messageId !== null) {
      failures.push({ itemIdentifier: messageId });
    }
  }
  return { batchItemFailures: failures };
}
