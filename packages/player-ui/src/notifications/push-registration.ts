export type PushPermission = "granted" | "denied" | "unsupported";

export interface PushRegistrationSource {
  permission(): Promise<PushPermission>;
  token(): Promise<string | null>;
  readonly platform: "android" | "ios" | "web";
}

export type PushRegistrationOutcome =
  | { readonly status: "registered" }
  | { readonly status: "denied" }
  | { readonly status: "unsupported" }
  | { readonly status: "unauthenticated" }
  | { readonly status: "failed"; readonly message: string };

/**
 * Registers a device only after the player is authenticated and permission
 * is granted. A missing token or a rejected registration is a failure, not
 * a success.
 */
export async function settlePushRegistration(input: {
  readonly authenticated: boolean;
  readonly source: PushRegistrationSource;
  register(body: {
    readonly platform: PushRegistrationSource["platform"];
    readonly pushToken: string;
  }): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
}): Promise<PushRegistrationOutcome> {
  if (!input.authenticated) {
    return { status: "unauthenticated" };
  }
  const permission = await input.source.permission();
  if (permission === "denied") {
    return { status: "denied" };
  }
  if (permission === "unsupported") {
    return { status: "unsupported" };
  }
  const pushToken = await input.source.token();
  if (pushToken === null || pushToken.trim().length === 0) {
    return { status: "failed", message: "The device token was not issued." };
  }
  const registered = await input.register({ platform: input.source.platform, pushToken });
  if (!registered.ok) {
    return { status: "failed", message: registered.message };
  }
  return { status: "registered" };
}
