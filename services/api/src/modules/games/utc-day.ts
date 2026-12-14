const utcInstant = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z$/;

export interface UtcDay {
  readonly utcDay: string;
  readonly nextResetAt: string;
}

export function utcDayFromServer(serverNow: string): UtcDay | null {
  const match = utcInstant.exec(serverNow);
  if (match === null) {
    return null;
  }
  const utcDay = `${match[1]}-${match[2]}-${match[3]}`;
  const start = Date.parse(`${utcDay}T00:00:00.000Z`);
  if (Number.isNaN(start) || new Date(start).toISOString() !== `${utcDay}T00:00:00.000Z`) {
    return null;
  }
  return {
    utcDay,
    nextResetAt: new Date(start + 86_400_000).toISOString(),
  };
}
