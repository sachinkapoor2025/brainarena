export type EnvironmentState =
  | { readonly status: "configured"; readonly name: "DEV" | "PROD" }
  | { readonly status: "unconfigured"; readonly name: "UNCONFIGURED" };

const configured = ["DEV", "PROD"] as const;

export function readEnvironment(value: string | undefined): EnvironmentState {
  if (value === configured[0] || value === configured[1]) {
    return { status: "configured", name: value };
  }
  return { status: "unconfigured", name: "UNCONFIGURED" };
}
