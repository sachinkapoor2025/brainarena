import { pushNotificationJobSchema } from "@brainarena/shared-validation";
import type { PushNotificationJob } from "@brainarena/shared-types";
import { logInfo } from "../../logging/log.js";
import type { Clock } from "../clock.js";
import type { PlayerRepository } from "../repositories.js";
import type { PushDeliveryLedger } from "./push-delivery-ledger.js";
import { decidePushDelivery, utcMinuteOfDay } from "./push-policy.js";
import type { PushDeviceRepository } from "./push-device-repository.js";
import {
  providerTransport,
  PushProviderError,
  selectPushProvider,
  type PushProviders,
} from "./push-providers.js";
import { renderPushTemplate } from "./push-templates.js";

export type PushDispatchResult =
  | { readonly ok: true; readonly duplicate: boolean }
  | {
      readonly ok: false;
      readonly retryable: boolean;
      readonly code:
        | "invalid_job"
        | "invalid_template"
        | "suppressed"
        | "policy_unconfigured"
        | "no_device"
        | "not_configured"
        | "transient"
        | "permanent"
        | "in_progress"
        | "not_found";
    };

/**
 * Provider acceptance and the durable `sent` write are separate. A crash
 * between them, or a send that outlives the claim lease, can deliver another
 * copy. This is not exactly-once delivery.
 */
export function createPushDispatcher(input: {
  readonly players: PlayerRepository;
  readonly devices: PushDeviceRepository;
  readonly ledger: PushDeliveryLedger;
  readonly providers: PushProviders;
  readonly clock: Clock;
}) {
  return {
    dispatch(body: unknown): Promise<PushDispatchResult> {
      return dispatch(input, body);
    },
  };
}

async function dispatch(
  input: {
    readonly players: PlayerRepository;
    readonly devices: PushDeviceRepository;
    readonly ledger: PushDeliveryLedger;
    readonly providers: PushProviders;
    readonly clock: Clock;
  },
  body: unknown,
): Promise<PushDispatchResult> {
  const parsed = pushNotificationJobSchema.safeParse(body);
  if (!parsed.success) {
    logInfo("push_job_rejected", { code: "invalid_job" });
    return { ok: false, retryable: false, code: "invalid_job" };
  }
  const job = parsed.data;
  const rendered = renderPushTemplate(job.category, job.templateId, job.templateData);
  if (rendered === "invalid_template" || rendered === "invalid_job") {
    logInfo("push_job_rejected", { code: rendered, templateId: job.templateId });
    return { ok: false, retryable: false, code: rendered };
  }
  const player = await input.players.findById(job.playerId);
  if (player === null) {
    logInfo("push_not_sent", { templateId: job.templateId, code: "not_found", retryable: false });
    return { ok: false, retryable: false, code: "not_found" };
  }
  const decision = decidePushDelivery({
    category: job.category,
    preferences: player.notifications,
    utcMinuteOfDay: utcMinuteOfDay(input.clock.nowIso()),
  });
  if (decision !== "deliver") {
    logInfo("push_not_sent", { templateId: job.templateId, code: decision, retryable: false });
    return { ok: false, retryable: false, code: decision };
  }
  const devices = await input.devices.listActive(job.playerId);
  if (devices.length === 0) {
    logInfo("push_not_sent", { templateId: job.templateId, code: "no_device", retryable: false });
    return { ok: false, retryable: false, code: "no_device" };
  }
  const routes = devices.map((device) => ({
    device,
    provider: selectPushProvider(device.platform, device.deliveryChannel),
  }));
  if (routes.some((route) => route.provider === null)) {
    logInfo("push_not_sent", {
      templateId: job.templateId,
      code: "not_configured",
      retryable: true,
    });
    return { ok: false, retryable: true, code: "not_configured" };
  }
  const ready = routes.map((route) => ({
    device: route.device,
    provider: route.provider,
    transport: route.provider === null ? null : providerTransport(input.providers, route.provider),
  }));
  if (ready.some((route) => route.transport === null)) {
    logInfo("push_not_sent", {
      templateId: job.templateId,
      code: "not_configured",
      retryable: true,
    });
    return { ok: false, retryable: true, code: "not_configured" };
  }
  let claim: Awaited<ReturnType<PushDeliveryLedger["claim"]>>;
  try {
    claim = await input.ledger.claim({ idempotencyKey: job.idempotencyKey, jobId: job.jobId });
  } catch {
    logInfo("push_not_recorded", {
      templateId: job.templateId,
      code: "transient",
      retryable: true,
    });
    return { ok: false, retryable: true, code: "transient" };
  }
  if (claim.outcome === "duplicate_sent") {
    logInfo("push_duplicate", { templateId: job.templateId });
    return { ok: true, duplicate: true };
  }
  if (claim.outcome === "duplicate_failed") {
    logInfo("push_duplicate", { templateId: job.templateId, code: "permanent" });
    return { ok: false, retryable: false, code: "permanent" };
  }
  if (claim.outcome === "in_progress") {
    logInfo("push_not_sent", { templateId: job.templateId, code: "in_progress", retryable: true });
    return { ok: false, retryable: true, code: "in_progress" };
  }
  let accepted = 0;
  for (const route of ready) {
    if (route.transport === null || route.provider === null) {
      continue;
    }
    try {
      await route.transport.send({
        deliveryChannel: route.device.deliveryChannel,
        title: rendered.title,
        body: rendered.body,
      });
      accepted += 1;
      logInfo("push_sent", {
        templateId: job.templateId,
        platform: route.device.platform,
        provider: route.provider,
      });
    } catch (error) {
      const kind = error instanceof PushProviderError ? error.kind : "transient";
      if (kind === "invalid_token") {
        await input.devices.deactivate(
          route.device.playerId,
          route.device.tokenHash,
          input.clock.nowIso(),
        );
        logInfo("push_not_sent", {
          templateId: job.templateId,
          platform: route.device.platform,
          provider: route.provider,
          code: "permanent",
          retryable: false,
        });
        continue;
      }
      if (kind === "transient") {
        await release(input.ledger, job, claim.claimId);
        logInfo("push_not_sent", {
          templateId: job.templateId,
          platform: route.device.platform,
          provider: route.provider,
          code: "transient",
          retryable: true,
        });
        return { ok: false, retryable: true, code: "transient" };
      }
      const recorded = await fail(input.ledger, job, claim.claimId);
      logInfo("push_not_sent", {
        templateId: job.templateId,
        platform: route.device.platform,
        provider: route.provider,
        code: recorded ? "permanent" : "transient",
        retryable: !recorded,
      });
      return {
        ok: false,
        retryable: !recorded,
        code: recorded ? "permanent" : "transient",
      };
    }
  }
  if (accepted === 0) {
    const recorded = await fail(input.ledger, job, claim.claimId);
    return { ok: false, retryable: !recorded, code: recorded ? "permanent" : "transient" };
  }
  const saved = await finish(input.ledger, job, claim.claimId);
  if (!saved) {
    logInfo("push_not_recorded", {
      templateId: job.templateId,
      code: "transient",
      retryable: true,
    });
    return { ok: false, retryable: true, code: "transient" };
  }
  return { ok: true, duplicate: false };
}

async function release(
  ledger: PushDeliveryLedger,
  job: PushNotificationJob,
  claimId: string,
): Promise<void> {
  try {
    await ledger.release(job.idempotencyKey, claimId);
  } catch {
    logInfo("push_not_recorded", {
      templateId: job.templateId,
      code: "transient",
      retryable: true,
    });
  }
}

async function fail(
  ledger: PushDeliveryLedger,
  job: PushNotificationJob,
  claimId: string,
): Promise<boolean> {
  try {
    return await ledger.fail(job.idempotencyKey, claimId);
  } catch {
    return false;
  }
}

async function finish(
  ledger: PushDeliveryLedger,
  job: PushNotificationJob,
  claimId: string,
): Promise<boolean> {
  try {
    return await ledger.complete(job.idempotencyKey, claimId);
  } catch {
    return false;
  }
}
