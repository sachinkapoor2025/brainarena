import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import type { SqsSendPort } from "./email-queue.js";

/**
 * Sends one message to an existing queue. This module does not create a queue.
 * FIFO queues receive the job key as the deduplication id. Email uses message
 * group `email` when the caller does not set one. Push sets `push`. A standard
 * queue receives neither field. This does not make delivery exactly-once.
 */
export function sqsFifoAttributes(input: {
  readonly fifo: boolean;
  readonly deduplicationId: string;
  readonly groupId?: string;
}):
  | { readonly MessageDeduplicationId: string; readonly MessageGroupId: string }
  | Record<string, never> {
  if (!input.fifo) {
    return {};
  }
  return {
    MessageDeduplicationId: input.deduplicationId,
    MessageGroupId: input.groupId ?? "email",
  };
}

export function createAwsSqsSendPort(region: string): SqsSendPort {
  const client = new SQSClient({ region });
  return {
    async send(input) {
      await client.send(
        new SendMessageCommand({
          QueueUrl: input.queueUrl,
          MessageBody: input.body,
          ...sqsFifoAttributes(input),
        }),
      );
    },
  };
}
