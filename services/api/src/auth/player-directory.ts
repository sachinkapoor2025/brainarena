import {
  AdminGetUserCommand,
  CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import { randomInt } from "node:crypto";
import { hashSecret } from "../modules/clock.js";
import type { CognitoAuthConfig } from "./cognito-config.js";

export interface VerificationRequired {
  readonly verificationRequired: true;
}

export interface AuthSession {
  readonly accessToken: string;
  readonly expiresIn: number;
}

export type DirectoryFailure =
  "verification_required" | "unauthenticated" | "validation_error" | "unavailable";

export type DirectoryResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly code: DirectoryFailure };

export interface PlayerDirectory {
  signUp(input: {
    readonly email: string;
    readonly password: string;
    readonly name?: string;
  }): Promise<DirectoryResult<VerificationRequired>>;
  confirmSignUp(input: {
    readonly email: string;
    readonly code: string;
  }): Promise<DirectoryResult<{ readonly confirmed: true }>>;
  signIn(input: {
    readonly email: string;
    readonly password: string;
  }): Promise<DirectoryResult<AuthSession>>;
  forgotPassword(input: {
    readonly email: string;
  }): Promise<DirectoryResult<{ readonly accepted: true }>>;
  confirmForgotPassword(input: {
    readonly email: string;
    readonly code: string;
    readonly password: string;
  }): Promise<DirectoryResult<{ readonly confirmed: true }>>;
  globalSignOut(input: {
    readonly accessToken: string;
  }): Promise<DirectoryResult<{ readonly signedOut: true }>>;
  readAccount(input: { readonly username: string }): Promise<DirectoryResult<AccountProfile>>;
}

export interface AccountProfile {
  readonly name: string | null;
  readonly createdAt: string | null;
}

export interface AccessTokenIssuer {
  issue(input: { readonly subject: string; readonly emailVerified: boolean }): AuthSession;
}

interface MemoryUser {
  readonly subject: string;
  readonly name: string | null;
  readonly createdAt: string;
  passwordHash: string;
  confirmed: boolean;
  confirmationHash: string;
  recoveryHash: string | null;
}

const accepted = { ok: true as const, data: { accepted: true as const } };
const verification = { ok: true as const, data: { verificationRequired: true as const } };

/**
 * Test double for a Cognito user pool. Passwords and codes are stored as hashes.
 * It does not open a network connection and it does not create a user pool.
 */
export function createMemoryPlayerDirectory(tokens: AccessTokenIssuer): PlayerDirectory & {
  readonly testing: {
    confirmationCode(email: string): string | null;
    recoveryCode(email: string): string | null;
  };
} {
  const users = new Map<string, MemoryUser>();
  const confirmationCodes = new Map<string, string>();
  const recoveryCodes = new Map<string, string>();
  return {
    testing: {
      confirmationCode(email: string) {
        return confirmationCodes.get(normalize(email)) ?? null;
      },
      recoveryCode(email: string) {
        return recoveryCodes.get(normalize(email)) ?? null;
      },
    },
    async signUp(input) {
      const email = normalize(input.email);
      if (users.has(email)) {
        return verification;
      }
      const code = String(randomInt(100000, 999999));
      const name = input.name?.trim() ?? "";
      users.set(email, {
        subject: `mem_${hashSecret(email).slice(0, 20)}`,
        name: name.length > 0 ? name : null,
        createdAt: new Date().toISOString(),
        passwordHash: hashSecret(input.password),
        confirmed: false,
        confirmationHash: hashSecret(code),
        recoveryHash: null,
      });
      confirmationCodes.set(email, code);
      return verification;
    },
    async confirmSignUp(input) {
      const user = users.get(normalize(input.email));
      if (user === undefined || user.confirmationHash !== hashSecret(input.code)) {
        return { ok: false, code: "validation_error" };
      }
      user.confirmed = true;
      confirmationCodes.delete(normalize(input.email));
      return { ok: true, data: { confirmed: true } };
    },
    async signIn(input) {
      const user = users.get(normalize(input.email));
      if (user === undefined || user.passwordHash !== hashSecret(input.password)) {
        return { ok: false, code: "unauthenticated" };
      }
      if (!user.confirmed) {
        return { ok: false, code: "verification_required" };
      }
      return { ok: true, data: tokens.issue({ subject: user.subject, emailVerified: true }) };
    },
    async forgotPassword(input) {
      const email = normalize(input.email);
      const user = users.get(email);
      if (user !== undefined) {
        const code = String(randomInt(100000, 999999));
        user.recoveryHash = hashSecret(code);
        recoveryCodes.set(email, code);
      }
      return accepted;
    },
    async confirmForgotPassword(input) {
      const user = users.get(normalize(input.email));
      if (
        user === undefined ||
        user.recoveryHash === null ||
        user.recoveryHash !== hashSecret(input.code)
      ) {
        return { ok: false, code: "validation_error" };
      }
      user.passwordHash = hashSecret(input.password);
      user.recoveryHash = null;
      user.confirmed = true;
      recoveryCodes.delete(normalize(input.email));
      return { ok: true, data: { confirmed: true } };
    },
    async globalSignOut() {
      return { ok: true, data: { signedOut: true } };
    },
    async readAccount(input) {
      const user = users.get(normalize(input.username));
      if (user === undefined) {
        return { ok: false, code: "unauthenticated" };
      }
      return { ok: true, data: { name: user.name, createdAt: user.createdAt } };
    },
  };
}

export interface CognitoTransport {
  post(target: string, body: Readonly<Record<string, unknown>>): Promise<unknown>;
}

export interface CognitoAdminLookup {
  adminGetUser(input: { readonly userPoolId: string; readonly username: string }): Promise<unknown>;
}

export function createCognitoUserPoolDirectory(
  config: CognitoAuthConfig,
  transport: CognitoTransport = cognitoHttps(config),
  adminLookup: CognitoAdminLookup = createCognitoAdminLookup(config.region),
): PlayerDirectory {
  return {
    async signUp(input) {
      const email = normalize(input.email);
      const attributes = [{ Name: "email", Value: email }];
      const name = input.name?.trim() ?? "";
      if (name.length > 0) {
        attributes.push({ Name: "name", Value: name });
      }
      const result = await call(transport, "SignUp", {
        ClientId: config.appClientId,
        Username: email,
        Password: input.password,
        UserAttributes: attributes,
      });
      if (!result.ok) {
        return result.failure === "exists" ? verification : { ok: false, code: result.failure };
      }
      return verification;
    },
    async confirmSignUp(input) {
      const result = await call(transport, "ConfirmSignUp", {
        ClientId: config.appClientId,
        Username: normalize(input.email),
        ConfirmationCode: input.code,
      });
      if (!result.ok) {
        return {
          ok: false,
          code: result.failure === "exists" ? "validation_error" : result.failure,
        };
      }
      return { ok: true, data: { confirmed: true } };
    },
    async signIn(input) {
      const result = await call(transport, "InitiateAuth", {
        AuthFlow: "USER_PASSWORD_AUTH",
        ClientId: config.appClientId,
        AuthParameters: { USERNAME: normalize(input.email), PASSWORD: input.password },
      });
      if (!result.ok) {
        return {
          ok: false,
          code: result.failure === "exists" ? "unauthenticated" : result.failure,
        };
      }
      const token = accessTokenFrom(result.value);
      if (token === null) {
        return { ok: false, code: "unavailable" };
      }
      return { ok: true, data: token };
    },
    async forgotPassword(input) {
      const result = await call(transport, "ForgotPassword", {
        ClientId: config.appClientId,
        Username: normalize(input.email),
      });
      if (!result.ok && result.failure !== "unauthenticated" && result.failure !== "exists") {
        return { ok: false, code: result.failure };
      }
      return accepted;
    },
    async confirmForgotPassword(input) {
      const result = await call(transport, "ConfirmForgotPassword", {
        ClientId: config.appClientId,
        Username: normalize(input.email),
        ConfirmationCode: input.code,
        Password: input.password,
      });
      if (!result.ok) {
        return {
          ok: false,
          code: result.failure === "exists" ? "validation_error" : result.failure,
        };
      }
      return { ok: true, data: { confirmed: true } };
    },
    async globalSignOut(input) {
      const result = await call(transport, "GlobalSignOut", { AccessToken: input.accessToken });
      if (!result.ok) {
        return { ok: false, code: result.failure === "exists" ? "unavailable" : result.failure };
      }
      return { ok: true, data: { signedOut: true } };
    },
    async readAccount(input) {
      try {
        const value = await adminLookup.adminGetUser({
          userPoolId: config.userPoolId,
          username: input.username,
        });
        return { ok: true, data: readAccountProfile(value) };
      } catch {
        return { ok: false, code: "unavailable" };
      }
    },
  };
}

function readAccountProfile(value: unknown): AccountProfile {
  if (!isRecord(value)) {
    return { name: null, createdAt: null };
  }
  return {
    name: readAttribute(value["UserAttributes"], "name"),
    createdAt: readCreatedAt(value["UserCreateDate"]),
  };
}

function readAttribute(value: unknown, name: string): string | null {
  if (!Array.isArray(value)) {
    return null;
  }
  for (const item of value) {
    if (!isRecord(item) || item["Name"] !== name || typeof item["Value"] !== "string") {
      continue;
    }
    const trimmed = item["Value"].trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function readCreatedAt(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const millis = value > 1_000_000_000_000 ? value : value * 1000;
    const date = new Date(millis);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

function createCognitoAdminLookup(region: string): CognitoAdminLookup {
  const client = new CognitoIdentityProviderClient({ region, maxAttempts: 1 });
  return {
    async adminGetUser(input) {
      return client.send(
        new AdminGetUserCommand({
          UserPoolId: input.userPoolId,
          Username: input.username,
        }),
        { abortSignal: AbortSignal.timeout(3_000) },
      );
    },
  };
}

function cognitoHttps(config: CognitoAuthConfig): CognitoTransport {
  return {
    async post(target, body) {
      const response = await fetch(`https://cognito-idp.${config.region}.amazonaws.com/`, {
        method: "POST",
        headers: {
          "content-type": "application/x-amz-json-1.1",
          "x-amz-target": `AWSCognitoIdentityProviderService.${target}`,
        },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      if (text.length === 0) {
        return {};
      }
      return JSON.parse(text) as unknown;
    },
  };
}

type CallResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly failure: DirectoryFailure | "exists" };

async function call(
  transport: CognitoTransport,
  target: string,
  body: Readonly<Record<string, unknown>>,
): Promise<CallResult> {
  try {
    const value = await transport.post(target, body);
    if (isRecord(value) && typeof value["__type"] === "string") {
      return { ok: false, failure: failureFor(value["__type"]) };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, failure: "unavailable" };
  }
}

function failureFor(type: string): DirectoryFailure | "exists" {
  if (type.includes("UsernameExists")) {
    return "exists";
  }
  if (type.includes("UserNotConfirmed")) {
    return "verification_required";
  }
  if (type.includes("NotAuthorized") || type.includes("UserNotFound")) {
    return "unauthenticated";
  }
  if (
    type.includes("CodeMismatch") ||
    type.includes("ExpiredCode") ||
    type.includes("InvalidPassword") ||
    type.includes("InvalidParameter")
  ) {
    return "validation_error";
  }
  return "unavailable";
}

function accessTokenFrom(value: unknown): AuthSession | null {
  if (!isRecord(value)) {
    return null;
  }
  const result = value["AuthenticationResult"];
  if (!isRecord(result) || typeof result["AccessToken"] !== "string") {
    return null;
  }
  const expiresIn = result["ExpiresIn"];
  if (!Number.isInteger(expiresIn) || Number(expiresIn) <= 0) {
    return null;
  }
  return { accessToken: result["AccessToken"], expiresIn: Number(expiresIn) };
}

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
