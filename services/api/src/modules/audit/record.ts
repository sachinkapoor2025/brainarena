import type { AuditRecord } from "@brainarena/shared-types";

export function recordAudit(input: {
  readonly action: string;
  readonly actorId: string;
  readonly clock: { readonly source: string; readonly at: string };
}):
  | { readonly ok: true; readonly record: AuditRecord }
  | { readonly ok: false; readonly code: "client_clock_rejected" | "validation_error" } {
  if (input.clock.source !== "server") {
    return { ok: false, code: "client_clock_rejected" };
  }
  const at = Date.parse(input.clock.at);
  if (Number.isNaN(at) || input.action.trim().length === 0 || input.actorId.trim().length === 0) {
    return { ok: false, code: "validation_error" };
  }
  return {
    ok: true,
    record: {
      action: input.action,
      actorId: input.actorId,
      at: new Date(at).toISOString(),
      clockSource: "server",
    },
  };
}
