import type { EnvironmentState } from "../../src/environment";

export function EnvironmentBadge({ environment }: { environment: EnvironmentState }) {
  const label =
    environment.status === "configured"
      ? `Environment ${environment.name}`
      : "Environment unconfigured";
  return (
    <p className="badge" data-environment={environment.name} aria-label={label}>
      <span className="badge-label">Environment</span>
      <span>{environment.name}</span>
    </p>
  );
}
