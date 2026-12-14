import { readEnvironment } from "./environment.ts";

export function adminProxyAuthorization(input: {
  readonly incoming: string | null;
  readonly environment: string | undefined;
  readonly developmentToken: string | undefined;
}): string | null {
  if (input.incoming !== null && input.incoming.length > 0) {
    return input.incoming;
  }
  if (readEnvironment(input.environment).name !== "DEV") {
    return null;
  }
  if (input.developmentToken === undefined || input.developmentToken.trim().length === 0) {
    return null;
  }
  return `Bearer ${input.developmentToken.trim()}`;
}
