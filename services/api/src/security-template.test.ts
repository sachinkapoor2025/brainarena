import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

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
const packager = readFileSync(path.join(repoRoot, "scripts", "package-api.mjs"), "utf8");

test("roles trust only Lambda and stay inside this stack", () => {
  const principals = template.match(/Service: .+/g) ?? [];
  assert.deepEqual(
    principals.filter((principal) => principal.includes("lambda.amazonaws.com")),
    [
      "Service: lambda.amazonaws.com",
      "Service: lambda.amazonaws.com",
      "Service: lambda.amazonaws.com",
    ],
  );
  assert.deepEqual(
    principals.filter((principal) => principal.includes("cloudfront.amazonaws.com")),
    ["Service: cloudfront.amazonaws.com"],
  );
  assert.doesNotMatch(
    template,
    /Action: \*|AdministratorAccess|cognito-idp:|AWS::Cognito::IdentityPool/,
  );
  assert.doesNotMatch(
    template,
    /NatGateway|AWS::EC2::|AWS::WAFv2::|VpcConfig|ProvisionedConcurrency|AWS::SQS::QueuePolicy/,
  );
  for (const [role, end] of [
    ["ApiFunctionRole", "EmailDeadLetterQueue"],
    ["EmailWorkerRole", "EmailWorkerFunction"],
    ["PushWorkerRole", "PushWorkerFunction"],
  ] as const) {
    const block = section(template, `  ${role}:`, `  ${end}:`);
    assert.match(block, /Action: sts:AssumeRole/);
    assert.match(block, /Service: lambda.amazonaws.com/);
    assert.doesNotMatch(block, /Principal:\s*\n\s+\*/);
  }
});

test("CloudFront media resources receive DEV-aware tags at creation", () => {
  const mediaFunction = section(template, "  MediaPathFunction:", "  MediaDistribution:");
  const distribution = section(template, "  MediaDistribution:", "  MediaBucketPolicy:");
  const creationTags =
    / {6}Tags:\n {8}- Key: Project\n {10}Value: BrainArena\n {8}- Key: Environment\n {10}Value: !Ref Stage\n/;
  assert.match(mediaFunction, creationTags);
  assert.match(distribution, creationTags);
  assert.doesNotMatch(mediaFunction, /Environment:\s*"dev"|Environment:\s*dev/);
  assert.doesNotMatch(distribution, /Environment:\s*"dev"|Environment:\s*dev/);
  const table = section(template, "  AppTable:", "  AppTablePolicy:");
  assert.match(table, /Key: Project\n {10}Value: brainarena/);
  assert.match(table, /Key: Stage\n {10}Value: !Ref Stage/);
  assert.doesNotMatch(section(template, "  MediaBucket:", "  MediaOriginAccess:"), /Tags:/);
  assert.doesNotMatch(section(template, "  MediaOriginAccess:", "  MediaPathFunction:"), /Tags:/);
});

test("game images stay private until CloudFront serves a published path", () => {
  assert.match(template, /BlockPublicAcls: true/);
  assert.match(template, /RestrictPublicBuckets: true/);
  assert.match(template, /OriginAccessControlOriginType: s3/);
  assert.match(template, /\$\{MediaBucket.Arn\}\/uploads\/\*/);
  assert.match(template, /\$\{MediaBucket.Arn\}\/published\/\*/);
  assert.match(template, /uri.indexOf\("\/published\/"\) !== 0/);
  assert.doesNotMatch(template, /PublicRead|Principal: "\*"/);
  assert.match(template, /BRAINARENA_MEDIA_BUCKET/);
  assert.match(template, /BRAINARENA_MEDIA_CDN_URL/);
});

test("worker table access cannot read challenge answers", () => {
  const emailRole = section(template, "  EmailWorkerRole:", "  EmailWorkerFunction:");
  const pushRole = section(template, "  PushWorkerRole:", "  PushWorkerFunction:");
  assert.match(emailRole, /dynamodb:LeadingKeys:\n\s+- "JOB#\*"/);
  assert.doesNotMatch(emailRole, /PLAYER#|CHALLENGE#|PUSH#/);
  assert.match(pushRole, /"JOB#\*"/);
  assert.match(pushRole, /"PLAYER#\*"/);
  assert.match(pushRole, /"PUSH#\*"/);
  assert.doesNotMatch(pushRole, /CHALLENGE#/);
  assert.doesNotMatch(section(template, "  AppTablePolicy:", "  PlayerUserPool:"), /LeadingKeys/);
});

test("DEV and PROD names come from Stage and parameter files carry no secrets", () => {
  const parameters = section(template, "Parameters:", "Rules:");
  assert.doesNotMatch(parameters, /TableName:/);
  assert.match(template, /TableName: !Sub "brainarena-\$\{Stage\}-app"/);
  assert.match(devParameters, /"ParameterValue": "dev"/);
  assert.match(prodParameters, /"ParameterValue": "prod"/);
  assert.doesNotMatch(devParameters, /TableName|prod|Smtp|password|private|secret/i);
  assert.doesNotMatch(prodParameters, /TableName|dev|Smtp|password|private|secret/i);
  assert.match(devParameters, /"ParameterValue": "false"/);
  assert.match(prodParameters, /"ParameterValue": "false"/);
});

test("the public API and the player pool do not add a new trust path", () => {
  const httpApi = section(template, "  HttpApi:", "  ApiFunctionRole:");
  assert.match(httpApi, /Type: AWS::Serverless::HttpApi/);
  assert.doesNotMatch(httpApi, /Cors|AllowOrigins|Authorizer/);
  const api = section(template, "  ApiFunction:", "  EmailWorkerRole:");
  assert.doesNotMatch(api, /SMTP|PRIVATE_KEY|AccessToken|SECRET/);
  const pool = section(template, "  PlayerUserPool:", "  PlayerUserPoolClient:");
  assert.match(pool, /DeletionPolicy: !If \[Production, Retain, Delete\]/);
  assert.match(pool, /UpdateReplacePolicy: !If \[Production, Retain, Delete\]/);
  assert.doesNotMatch(template, /ALLOW_REFRESH_TOKEN_AUTH|ALLOW_ADMIN_USER_PASSWORD_AUTH/);
  assert.match(packager, /name === "\.env"/);
  assert.match(packager, /\.endsWith\("\.pem"\)/);
});

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}
