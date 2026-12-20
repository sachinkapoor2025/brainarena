import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readCognitoConfig } from "./auth/cognito-config.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const template = readFileSync(path.join(repoRoot, "infrastructure", "template.yaml"), "utf8");
const devParameters = readFileSync(
  path.join(repoRoot, "infrastructure", "parameters", "dev.json"),
  "utf8",
);
const prodParameters = readFileSync(
  path.join(repoRoot, "infrastructure", "parameters", "prod.json"),
  "utf8",
);

test("the template defines a stage-specific public player user pool and app client", () => {
  const pool = section(template, "  PlayerUserPool:", "  PlayerUserPoolClient:");
  const client = section(template, "  PlayerUserPoolClient:", "  HttpApi:");
  assert.match(pool, /Type: AWS::Cognito::UserPool/);
  assert.match(pool, /UserPoolName: !Sub "brainarena-\$\{Stage\}-players"/);
  assert.match(pool, /UsernameAttributes:\n\s+- email/);
  assert.match(pool, /AutoVerifiedAttributes:\n\s+- email/);
  assert.match(pool, /CaseSensitive: false/);
  assert.match(pool, /AllowAdminCreateUserOnly: false/);
  assert.match(pool, /MfaConfiguration: "OFF"/);
  assert.match(pool, /Name: verified_email/);
  assert.match(pool, /MinimumLength: 8/);
  assert.match(pool, /RequireLowercase: false/);
  assert.match(pool, /RequireNumbers: false/);
  assert.match(pool, /RequireSymbols: false/);
  assert.match(pool, /RequireUppercase: false/);
  assert.match(pool, /DeletionProtection: !If \[Production, ACTIVE, INACTIVE\]/);
  assert.doesNotMatch(pool, /birthdate|dateOfBirth|ageCategory|custom:/);

  assert.match(client, /Type: AWS::Cognito::UserPoolClient/);
  assert.match(client, /ClientName: !Sub "brainarena-\$\{Stage\}-player-client"/);
  assert.match(client, /UserPoolId: !Ref PlayerUserPool/);
  assert.match(client, /GenerateSecret: false/);
  assert.match(client, /- ALLOW_USER_PASSWORD_AUTH/);
  assert.match(client, /PreventUserExistenceErrors: ENABLED/);
  assert.match(client, /EnableTokenRevocation: false/);
  assert.match(client, /AllowedOAuthFlowsUserPoolClient: false/);
  assert.match(client, /- COGNITO/);
  assert.match(client, /AccessToken: hours/);
  assert.match(client, /RefreshToken: days/);
  assert.doesNotMatch(client, /ALLOW_ADMIN_USER_PASSWORD_AUTH|ALLOW_CUSTOM_AUTH|CallbackURLs/);
  assert.doesNotMatch(
    template,
    /AWS::Cognito::IdentityPool|GenerateSecret: true|AdministratorAccess/,
  );
  assert.doesNotMatch(template, /Google|Facebook|LoginWithAmazon|SignInWithApple/);
});

test("DEV and PROD stay separate and the Lambda reads that stack's pool", () => {
  assert.match(devParameters, /"ParameterValue": "dev"/);
  assert.match(prodParameters, /"ParameterValue": "prod"/);
  assert.doesNotMatch(devParameters, /TableName|brainarena-prod/);
  assert.doesNotMatch(prodParameters, /TableName|brainarena-dev/);
  assert.doesNotMatch(devParameters, /UserPool|AppClient|secret/i);
  assert.doesNotMatch(prodParameters, /UserPool|AppClient|secret/i);
  const environment = section(template, "      Environment:", "      Events:");
  assert.match(environment, /BRAINARENA_COGNITO_REGION: !Ref AWS::Region/);
  assert.match(environment, /BRAINARENA_COGNITO_USER_POOL_ID: !Ref PlayerUserPool/);
  assert.match(environment, /BRAINARENA_COGNITO_APP_CLIENT_ID: !Ref PlayerUserPoolClient/);
  assert.doesNotMatch(environment, /BRAINARENA_COGNITO_REGION: us-east-1/);
  assert.match(template, /PlayerUserPoolId:\n\s+Description:.*\n\s+Value: !Ref PlayerUserPool/);
  assert.match(
    template,
    /PlayerUserPoolClientId:\n\s+Description:.*\n\s+Value: !Ref PlayerUserPoolClient/,
  );
  assert.doesNotMatch(template, /ClientSecret/);
});

test("DEV API can read only its own user pool and production gets no Cognito admin permission", () => {
  const role = section(template, "  ApiFunctionRole:", "  EmailDeadLetterQueue:");
  assert.match(template, /Development: !Equals \[!Ref Stage, dev\]/);
  assert.match(role, /- !If\n\s+- Development/);
  assert.match(role, /PolicyName: api-cognito-account/);
  assert.match(role, /- cognito-idp:AdminGetUser/);
  assert.match(role, /Resource: !GetAtt PlayerUserPool.Arn/);
  assert.doesNotMatch(
    role,
    /cognito-idp:\*|cognito-idp:AdminCreateUser|cognito-idp:AdminDeleteUser/,
  );
  assert.doesNotMatch(role, /cognito-idp:AdminDisableUser|cognito-idp:AdminUpdateUserAttributes/);
  assert.doesNotMatch(role, /cognito-idp:AdminSetUserPassword|cognito-idp:AdminAddUserToGroup/);
  assert.doesNotMatch(template, /Resource: "?\*"|brainarena-prod-players|us-east-1_prod/);
  assert.equal((role.match(/cognito-idp:/g) ?? []).length, 1);
});

test("required Cognito configuration fails closed", () => {
  assert.equal(readCognitoConfig({}), null);
  assert.equal(
    readCognitoConfig({
      BRAINARENA_COGNITO_REGION: "us-east-1",
      BRAINARENA_COGNITO_USER_POOL_ID: "us-east-1_examplepool",
    }),
    null,
  );
  assert.equal(
    readCognitoConfig({
      BRAINARENA_COGNITO_REGION: "us-east-1",
      BRAINARENA_COGNITO_USER_POOL_ID: "eu-west-1_examplepool",
      BRAINARENA_COGNITO_APP_CLIENT_ID: "exampleappclientid",
    }),
    null,
  );
  assert.deepEqual(
    readCognitoConfig({
      BRAINARENA_COGNITO_REGION: "us-east-1",
      BRAINARENA_COGNITO_USER_POOL_ID: "us-east-1_examplepool",
      BRAINARENA_COGNITO_APP_CLIENT_ID: "exampleappclientid",
    }),
    {
      region: "us-east-1",
      userPoolId: "us-east-1_examplepool",
      appClientId: "exampleappclientid",
    },
  );
});

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}
