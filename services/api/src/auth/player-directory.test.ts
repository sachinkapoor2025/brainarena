import assert from "node:assert/strict";
import test from "node:test";
import type { CognitoAuthConfig } from "./cognito-config.js";
import { createCognitoUserPoolDirectory, type CognitoTransport } from "./player-directory.js";

const config: CognitoAuthConfig = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};

const password = "horse-battery-staple";
const secretDetail = "User pool secret and NotAuthorizedException detail";

test("cognito sign-up, confirmation, and sign-in use the public client and hide provider text", async () => {
  const calls: { target: string; body: Record<string, unknown> }[] = [];
  const transport = scripted(calls, [
    {},
    {},
    { AuthenticationResult: { AccessToken: "access-token-value", ExpiresIn: 3600 } },
  ]);
  const directory = createCognitoUserPoolDirectory(config, transport);
  const created = await directory.signUp({ email: "Ada@Example.com", password });
  assert.deepEqual(created, { ok: true, data: { verificationRequired: true } });
  const confirmed = await directory.confirmSignUp({ email: "ada@example.com", code: "123456" });
  assert.deepEqual(confirmed, { ok: true, data: { confirmed: true } });
  const signed = await directory.signIn({ email: "ada@example.com", password });
  assert.deepEqual(signed, {
    ok: true,
    data: { accessToken: "access-token-value", expiresIn: 3600 },
  });
  assert.equal(calls[0]?.target, "SignUp");
  assert.equal(calls[1]?.target, "ConfirmSignUp");
  assert.equal(calls[2]?.target, "InitiateAuth");
  const signUp = calls[0]?.body;
  assert.equal(signUp?.["ClientId"], config.appClientId);
  assert.equal(signUp?.["Username"], "ada@example.com");
  assert.equal("SECRET" in (signUp ?? {}), false);
  assert.deepEqual(signUp?.["UserAttributes"], [{ Name: "email", Value: "ada@example.com" }]);
  assert.equal(JSON.stringify(signUp).includes("Group"), false);
  assert.equal(JSON.stringify(signed).includes(password), false);
  assert.equal(JSON.stringify(signed).includes("access-token-value"), true);
});

test("sign-up can store a name and still never assigns a group", async () => {
  const calls: { target: string; body: Record<string, unknown> }[] = [];
  const directory = createCognitoUserPoolDirectory(config, scripted(calls, [{}]));
  const created = await directory.signUp({
    email: "Nitin@Example.com",
    password,
    name: "Nitin Bhatt",
  });
  assert.deepEqual(created, { ok: true, data: { verificationRequired: true } });
  assert.equal(calls[0]?.target, "SignUp");
  assert.deepEqual(calls[0]?.body["UserAttributes"], [
    { Name: "email", Value: "nitin@example.com" },
    { Name: "name", Value: "Nitin Bhatt" },
  ]);
  assert.equal("GroupName" in (calls[0]?.body ?? {}), false);
  assert.equal(JSON.stringify(calls[0]?.body).includes("super_admin"), false);
});

test("a duplicate sign-up and an unknown password reset do not reveal the account", async () => {
  const calls: { target: string; body: Record<string, unknown> }[] = [];
  const directory = createCognitoUserPoolDirectory(
    config,
    scripted(calls, [
      { __type: "UsernameExistsException", message: secretDetail },
      { __type: "UserNotFoundException", message: secretDetail },
    ]),
  );
  const duplicate = await directory.signUp({ email: "ada@example.com", password });
  const reset = await directory.forgotPassword({ email: "missing@example.com" });
  assert.deepEqual(duplicate, { ok: true, data: { verificationRequired: true } });
  assert.deepEqual(reset, { ok: true, data: { accepted: true } });
  assert.equal(JSON.stringify(duplicate).includes(secretDetail), false);
  assert.equal(JSON.stringify(reset).includes(secretDetail), false);
  assert.equal(JSON.stringify(duplicate).includes(password), false);
});

test("provider failures stay generic and a bad recovery code does not echo the secret", async () => {
  const directory = createCognitoUserPoolDirectory(
    config,
    scripted(
      [],
      [
        { __type: "NotAuthorizedException", message: `${secretDetail} ${password}` },
        { __type: "UserNotConfirmedException", message: secretDetail },
        { __type: "CodeMismatchException", message: `code 654321 ${password}` },
        { __type: "InvalidPasswordException", message: password },
        { __type: "InternalErrorException", message: secretDetail },
      ],
    ),
  );
  const badPassword = await directory.signIn({ email: "ada@example.com", password });
  const unconfirmed = await directory.signIn({ email: "ada@example.com", password });
  const badCode = await directory.confirmForgotPassword({
    email: "ada@example.com",
    code: "654321",
    password,
  });
  const weak = await directory.confirmForgotPassword({
    email: "ada@example.com",
    code: "654321",
    password,
  });
  const outage = await directory.signIn({ email: "ada@example.com", password });
  assert.equal(badPassword.ok, false);
  assert.equal(unconfirmed.ok, false);
  assert.equal(badCode.ok, false);
  assert.equal(weak.ok, false);
  assert.equal(outage.ok, false);
  if (!badPassword.ok && !unconfirmed.ok && !badCode.ok && !weak.ok && !outage.ok) {
    assert.equal(badPassword.code, "unauthenticated");
    assert.equal(unconfirmed.code, "verification_required");
    assert.equal(badCode.code, "validation_error");
    assert.equal(weak.code, "validation_error");
    assert.equal(outage.code, "unavailable");
  }
  const encoded = JSON.stringify({ badPassword, unconfirmed, badCode, weak, outage });
  assert.equal(encoded.includes(secretDetail), false);
  assert.equal(encoded.includes(password), false);
  assert.equal(encoded.includes("654321"), false);
  assert.equal(encoded.includes("NotAuthorized"), false);
});

test("AdminGetUser returns the registered name and real creation date for the supplied identity", async () => {
  const calls: { userPoolId: string; username: string }[] = [];
  const directory = createCognitoUserPoolDirectory(config, scripted([], []), {
    async adminGetUser(input) {
      calls.push(input);
      return {
        Username: input.username,
        UserAttributes: [
          { Name: "email", Value: "nitin@example.com" },
          { Name: "name", Value: "Nitin Bhatt" },
          { Name: "sub", Value: "subject-1" },
        ],
        UserCreateDate: 1_766_217_600,
        UserStatus: "CONFIRMED",
      };
    },
  });
  const account = await directory.readAccount({ username: "nitin@example.com" });
  assert.deepEqual(calls, [{ userPoolId: config.userPoolId, username: "nitin@example.com" }]);
  assert.deepEqual(account, {
    ok: true,
    data: { name: "Nitin Bhatt", createdAt: "2025-12-20T08:00:00.000Z" },
  });
  assert.equal(JSON.stringify(account).includes("nitin@example.com"), false);
  assert.equal(JSON.stringify(account).includes("CONFIRMED"), false);
});

test("AdminGetUser leaves missing name and creation date empty and hides provider failures", async () => {
  const directory = createCognitoUserPoolDirectory(config, scripted([], []), {
    async adminGetUser() {
      return { UserAttributes: [{ Name: "email", Value: "nitin@example.com" }] };
    },
  });
  const missing = await directory.readAccount({ username: "nitin@example.com" });
  assert.deepEqual(missing, { ok: true, data: { name: null, createdAt: null } });
  const failing = createCognitoUserPoolDirectory(config, scripted([], []), {
    adminGetUser() {
      return Promise.reject(new Error("User pool secret and NotAuthorizedException detail"));
    },
  });
  const failed = await failing.readAccount({ username: "nitin@example.com" });
  assert.deepEqual(failed, { ok: false, code: "unavailable" });
  assert.equal(JSON.stringify(failed).includes("secret"), false);
  assert.equal(JSON.stringify(failed).includes("NotAuthorized"), false);
});

test("a transport failure does not surface the thrown provider message", async () => {
  const transport: CognitoTransport = {
    post() {
      return Promise.reject(new Error(`${secretDetail} ${password}`));
    },
  };
  const directory = createCognitoUserPoolDirectory(config, transport);
  const result = await directory.forgotPassword({ email: "ada@example.com" });
  assert.deepEqual(result, { ok: false, code: "unavailable" });
  assert.equal(JSON.stringify(result).includes(password), false);
  assert.equal(JSON.stringify(result).includes(secretDetail), false);
});

function scripted(
  calls: { target: string; body: Record<string, unknown> }[],
  responses: unknown[],
): CognitoTransport {
  return {
    post(target, body) {
      calls.push({ target, body: { ...body } });
      const next = responses.shift();
      return Promise.resolve(next ?? {});
    },
  };
}
