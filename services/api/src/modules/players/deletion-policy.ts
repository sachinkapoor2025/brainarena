export interface DeletionPolicy {
  readonly gracePeriodMs: number | null;
}

const unset: DeletionPolicy = { gracePeriodMs: null };

/**
 * Reads an approved grace duration. An absent or unusable value stays unset.
 * This function does not choose a fallback duration.
 */
export function readDeletionPolicy(
  env: Readonly<Record<string, string | undefined>>,
): DeletionPolicy {
  const raw = env["BRAINARENA_DELETION_GRACE_MS"];
  if (raw === undefined || raw.trim().length === 0) {
    return unset;
  }
  if (!/^[1-9]\d*$/.test(raw)) {
    return unset;
  }
  const gracePeriodMs = Number(raw);
  if (!Number.isSafeInteger(gracePeriodMs)) {
    return unset;
  }
  return { gracePeriodMs };
}
