export function deliversNotification(input: {
  readonly category: "security" | "promotional" | "engagement";
  readonly quiet: { readonly enabled: boolean; readonly start: string; readonly end: string };
  readonly minuteOfDay: number;
}): boolean {
  if (input.category === "security" || !input.quiet.enabled) {
    return true;
  }
  const start = minutes(input.quiet.start);
  const end = minutes(input.quiet.end);
  if (start === null || end === null || !Number.isInteger(input.minuteOfDay)) {
    return false;
  }
  if (start === end) {
    return true;
  }
  const quiet =
    start < end
      ? input.minuteOfDay >= start && input.minuteOfDay < end
      : input.minuteOfDay >= start || input.minuteOfDay < end;
  return !quiet;
}

function minutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (match === null) {
    return null;
  }
  const hour = match[1];
  const minute = match[2];
  if (hour === undefined || minute === undefined) {
    return null;
  }
  return Number(hour) * 60 + Number(minute);
}
