import {
  authConfirmForgotPasswordSchema,
  authConfirmSchema,
  authForgotPasswordSchema,
  authSignInSchema,
  authSignUpSchema,
} from "@brainarena/shared-validation";
import type { AccountProfile, PlayerDirectory } from "../../auth/player-directory.js";
import type { DeviceSessionService } from "../players/device-session-service.js";
import { serviceError, type ServiceResult } from "../result.js";
import type { VerifiedPlayerIdentity } from "./player-identity-service.js";

const unconfigured = () => serviceError("policy_unconfigured", "Authentication is not configured.");
const invalidCredentials = () =>
  serviceError("unauthenticated", "The email or password is not valid.");
const invalidCode = () => serviceError("validation_error", "The code is not valid.");

export function createPlayerAuthService(deps: {
  readonly directory: PlayerDirectory | null;
  readonly deviceSessions: DeviceSessionService;
}) {
  return {
    signUp(body: unknown): Promise<ServiceResult<{ readonly verificationRequired: true }>> {
      return run(deps.directory, authSignUpSchema, body, (directory, input) =>
        map(directory.signUp(input), {
          verification_required: invalidCredentials,
          unauthenticated: invalidCredentials,
          validation_error: () =>
            serviceError("validation_error", "The account could not be created."),
          unavailable: unavailable,
        }),
      );
    },
    confirm(body: unknown): Promise<ServiceResult<{ readonly confirmed: true }>> {
      return run(deps.directory, authConfirmSchema, body, (directory, input) =>
        map(directory.confirmSignUp(input), codeOnlyFailures()),
      );
    },
    signIn(body: unknown): Promise<
      ServiceResult<{
        readonly accessToken: string;
        readonly expiresIn: number;
        readonly tokenType: "Bearer";
      }>
    > {
      return run(deps.directory, authSignInSchema, body, async (directory, input) => {
        const signed = await directory.signIn(input);
        if (!signed.ok) {
          return codeFailures()[signed.code]();
        }
        return {
          ok: true,
          data: {
            accessToken: signed.data.accessToken,
            expiresIn: signed.data.expiresIn,
            tokenType: "Bearer" as const,
          },
        };
      });
    },
    forgotPassword(body: unknown): Promise<ServiceResult<{ readonly accepted: true }>> {
      return run(deps.directory, authForgotPasswordSchema, body, (directory, input) =>
        map(directory.forgotPassword(input), codeFailures()),
      );
    },
    confirmForgotPassword(body: unknown): Promise<ServiceResult<{ readonly confirmed: true }>> {
      return run(deps.directory, authConfirmForgotPasswordSchema, body, (directory, input) =>
        map(directory.confirmForgotPassword(input), codeOnlyFailures()),
      );
    },
    async signOut(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly accessToken: string;
    }): Promise<
      ServiceResult<{ readonly signedOut: true; readonly refreshRevocation: "not_connected" }>
    > {
      if (input.identity.originJti !== null && input.identity.originJti !== undefined) {
        const revoked = await deps.deviceSessions.revoke({
          identity: input.identity,
          sessionId: input.identity.originJti,
          untrusted: {},
        });
        if (!revoked.ok && revoked.code !== "not_found") {
          return revoked;
        }
      }
      if (deps.directory !== null) {
        await deps.directory.globalSignOut({ accessToken: input.accessToken });
      }
      return { ok: true, data: { signedOut: true, refreshRevocation: "not_connected" } };
    },
    async readAccount(username: string): Promise<ServiceResult<AccountProfile>> {
      const empty = { name: null, createdAt: null };
      if (deps.directory === null || username.trim().length === 0) {
        return { ok: true, data: empty };
      }
      try {
        const result = await deps.directory.readAccount({ username });
        if (!result.ok) {
          return { ok: true, data: empty };
        }
        return { ok: true, data: result.data };
      } catch {
        return { ok: true, data: empty };
      }
    },
  };
}

export type PlayerAuthService = ReturnType<typeof createPlayerAuthService>;

function unavailable(): ReturnType<typeof serviceError> {
  return serviceError("policy_unconfigured", "Authentication is unavailable.");
}

function codeOnlyFailures(): ReturnType<typeof codeFailures> {
  return { ...codeFailures(), unauthenticated: invalidCode };
}

function codeFailures(): Record<
  "verification_required" | "unauthenticated" | "validation_error" | "unavailable",
  () => ReturnType<typeof serviceError>
> {
  return {
    verification_required: () =>
      serviceError("verification_required", "Verify the email address before signing in."),
    unauthenticated: invalidCredentials,
    validation_error: invalidCode,
    unavailable,
  };
}

async function run<T, Input>(
  directory: PlayerDirectory | null,
  schema: { safeParse(value: unknown): { success: true; data: Input } | { success: false } },
  body: unknown,
  action: (directory: PlayerDirectory, input: Input) => Promise<ServiceResult<T>>,
): Promise<ServiceResult<T>> {
  if (directory === null) {
    return unconfigured();
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  return action(directory, parsed.data);
}

async function map<T>(
  pending: Promise<
    | { ok: true; data: T }
    | {
        ok: false;
        code: "verification_required" | "unauthenticated" | "validation_error" | "unavailable";
      }
  >,
  failures: Record<
    "verification_required" | "unauthenticated" | "validation_error" | "unavailable",
    () => ReturnType<typeof serviceError>
  >,
): Promise<ServiceResult<T>> {
  const result = await pending;
  if (!result.ok) {
    return failures[result.code]();
  }
  return { ok: true, data: result.data };
}
