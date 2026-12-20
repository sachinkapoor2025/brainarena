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
const mediaPolicy = JSON.parse(
  readFileSync(
    path.join(repoRoot, "infrastructure", "iam", "brainarena-dev-media-deployer.json"),
    "utf8",
  ),
) as {
  Statement: Array<{
    Action: string | string[];
    Resource: string | string[];
    Condition?: {
      StringEquals?: Record<string, string>;
      "ForAllValues:StringEquals"?: Record<string, string[]>;
      Null?: Record<string, string>;
    };
  }>;
};
const mediaBucketPolicy = JSON.parse(
  readFileSync(
    path.join(repoRoot, "infrastructure", "iam", "brainarena-github-deploy-media-bucket.json"),
    "utf8",
  ),
) as {
  Statement: Array<{
    Action: string | string[];
    Resource: string | string[];
  }>;
};
const parameterOverrides = readFileSync(
  path.join(repoRoot, "scripts", "sam-parameter-overrides.mjs"),
  "utf8",
);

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
  assert.doesNotMatch(template, /Action: \*|AdministratorAccess|AWS::Cognito::IdentityPool/);
  assert.doesNotMatch(template, /cognito-idp:\*|cognito-idp:Admin(?!GetUser)/);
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

test("imported CloudFront media keeps its names, DEV tags, and retain policies", () => {
  const mediaFunction = section(template, "  MediaPathFunction:", "  MediaDistribution:");
  const distribution = section(template, "  MediaDistribution:", "  MediaBucketPolicy:");
  const bucket = section(template, "  MediaBucket:", "  MediaPathFunction:");
  const creationTags =
    / {6}Tags:\n {8}- Key: Project\n {10}Value: BrainArena\n {8}- Key: Environment\n {10}Value: !Ref Stage\n/;
  assert.match(mediaFunction, creationTags);
  assert.match(distribution, creationTags);
  assert.match(mediaFunction, /Condition: ImportMediaEdge/);
  assert.match(distribution, /Condition: ImportMediaEdge/);
  assert.match(mediaFunction, /DeletionPolicy: Retain/);
  assert.match(mediaFunction, /UpdateReplacePolicy: Retain/);
  assert.match(distribution, /DeletionPolicy: Retain/);
  assert.match(distribution, /UpdateReplacePolicy: Retain/);
  assert.match(mediaFunction, /Name: !Sub "brainarena-\$\{Stage\}-media-path"/);
  assert.match(distribution, /OriginAccessControlId: !Ref MediaOriginAccessControlId/);
  assert.doesNotMatch(mediaFunction, /Environment:\s*"dev"|Environment:\s*dev/);
  assert.doesNotMatch(distribution, /Environment:\s*"dev"|Environment:\s*dev/);
  assert.doesNotMatch(bucket, /Condition:|Tags:/);
  assert.doesNotMatch(template, /AWS::CloudFront::OriginAccessControl/);
  const table = section(template, "  AppTable:", "  AppTablePolicy:");
  assert.match(table, /Key: Project\n {10}Value: brainarena/);
  assert.match(table, /Key: Stage\n {10}Value: !Ref Stage/);
});

test("game images stay private until CloudFront serves a published path", () => {
  assert.match(template, /BlockPublicAcls: true/);
  assert.match(template, /RestrictPublicBuckets: true/);
  assert.match(template, /SigningBehavior always, SigningProtocol sigv4/);
  assert.match(template, /\$\{MediaBucket.Arn\}\/uploads\/\*/);
  assert.match(template, /\$\{MediaBucket.Arn\}\/published\/\*/);
  assert.match(template, /uri.indexOf\("\/published\/"\) !== 0/);
  assert.doesNotMatch(template, /PublicRead|Principal: "\*"/);
  assert.match(template, /BRAINARENA_MEDIA_BUCKET/);
  assert.match(template, /BRAINARENA_MEDIA_CDN_URL/);
  assert.match(
    section(template, "  MediaBucketPolicy:", "  PushWorkerFunction:"),
    /Condition: AttachMediaBucketPolicy/,
  );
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

test("DEV media parameters activate the imported edge and keep the bucket retained", () => {
  assert.match(template, /MediaEdgePhase:\n {4}Type: String\n {4}Default: bucket/);
  assert.match(template, /ImportMediaEdge: !Not \[!Equals \[!Ref MediaEdgePhase, bucket\]\]/);
  assert.match(template, /AttachMediaBucketPolicy: !Equals \[!Ref MediaEdgePhase, active\]/);
  assert.match(devParameters, /"ParameterKey": "MediaEdgePhase"/);
  assert.match(devParameters, /"ParameterKey": "MediaEdgePhase",\s*"ParameterValue": "active"/);
  assert.match(devParameters, /"ParameterKey": "MediaOriginAccessControlId"/);
  assert.match(
    devParameters,
    /"ParameterKey": "MediaOriginAccessControlId",\s*"ParameterValue": "EXTWPQOEW96DY"/,
  );
  assert.match(
    devParameters,
    /"ParameterKey": "MediaDistributionDomainName",\s*"ParameterValue": "d2xlep08612gzl\.cloudfront\.net"/,
  );
  assert.match(parameterOverrides, /not a GitHub deployment/);
  const bucket = section(template, "  MediaBucket:", "  MediaPathFunction:");
  assert.match(bucket, /BucketName: !Sub "brainarena-\$\{Stage\}-media-\$\{AWS::AccountId\}"/);
  assert.match(bucket, /DeletionPolicy: Retain/);
  assert.match(bucket, /UpdateReplacePolicy: Retain/);
  assert.doesNotMatch(bucket, /Condition:|DeletionPolicy: !If/);
});

test("production parameters stay bucket-only without a required media ID", () => {
  assert.match(template, /MediaOriginAccessControlId:\n {4}Type: String\n {4}Default: ""/);
  assert.match(template, /MediaDistributionDomainName:\n {4}Type: String\n {4}Default: ""/);
  assert.match(prodParameters, /"ParameterKey": "MediaEdgePhase"/);
  assert.match(prodParameters, /"ParameterValue": "bucket"/);
  assert.match(prodParameters, /"ParameterKey": "MediaOriginAccessControlId"/);
  assert.doesNotMatch(prodParameters, /"ParameterValue": "E[A-Z0-9]+"/);
  assert.doesNotMatch(prodParameters, /cloudfront\.net/);
  assert.match(
    prodParameters,
    /"ParameterKey": "MediaOriginAccessControlId",\s*"ParameterValue": ""/,
  );
  assert.match(
    prodParameters,
    /"ParameterKey": "MediaDistributionDomainName",\s*"ParameterValue": ""/,
  );
});

test("the DEV media deployer policy cannot create or delete CloudFront resources", () => {
  const actions = mediaPolicy.Statement.flatMap((statement) =>
    typeof statement.Action === "string" ? [statement.Action] : statement.Action,
  );
  const resources = mediaPolicy.Statement.flatMap((statement) =>
    typeof statement.Resource === "string" ? [statement.Resource] : statement.Resource,
  );
  assert.deepEqual(
    actions.filter(
      (action) => action.startsWith("cloudfront:Create") || action.startsWith("cloudfront:Delete"),
    ),
    [],
  );
  assert.deepEqual(
    actions.filter((action) => action.includes("OriginAccessControl")),
    [],
  );
  assert.equal(
    resources.some((resource) => resource === "*" || resource.endsWith("/*")),
    false,
  );
  assert.equal(
    resources.some((resource) => resource.includes("origin-access-control")),
    false,
  );
  assert.equal(
    resources.some((resource) => resource.endsWith("distribution/*")),
    false,
  );
  assert.deepEqual(
    [...new Set(resources.filter((resource) => resource.includes(":function/")))],
    ["arn:aws:cloudfront::796174527529:function/brainarena-dev-media-path"],
  );
  assert.deepEqual(
    [...new Set(resources.filter((resource) => resource.includes(":distribution/")))],
    ["arn:aws:cloudfront::796174527529:distribution/E2X74Z4Y8ISVXP"],
  );
  assert.deepEqual(
    resources.filter((resource) => resource.startsWith("arn:aws:s3:")),
    [
      "arn:aws:s3:::brainarena-dev-media-796174527529",
      "arn:aws:s3:::brainarena-dev-media-796174527529",
    ],
  );
  assert.equal(
    actions.some((action) => action.startsWith("s3:GetObject")),
    false,
  );
  assert.equal(
    actions.some((action) => action.startsWith("s3:PutObject")),
    false,
  );
  assert.equal(
    actions.some((action) => action.startsWith("s3:DeleteObject")),
    false,
  );
  assert.equal(actions.includes("s3:DeleteBucket"), false);
  assert.equal(actions.includes("s3:PutBucketPublicAccessBlock"), false);
  assert.equal(actions.includes("s3:GetBucketPublicAccessBlock"), true);
  assert.equal(actions.includes("cloudfront:UntagResource"), false);
  assert.equal(actions.includes("s3:DeleteBucketPolicy"), true);
  const bucketActions = mediaBucketPolicy.Statement.flatMap((statement) =>
    typeof statement.Action === "string" ? [statement.Action] : statement.Action,
  );
  assert.equal(bucketActions.includes("s3:PutBucketPublicAccessBlock"), false);
  assert.equal(bucketActions.includes("s3:GetBucketPublicAccessBlock"), true);
  assert.equal(
    resources.some((resource) => resource.includes("brainarena-prod-media")),
    false,
  );
  for (const statement of mediaPolicy.Statement) {
    const action =
      typeof statement.Action === "string" ? statement.Action : statement.Action.join(" ");
    const keys = Object.keys(statement.Condition?.StringEquals ?? {});
    if (action === "cloudfront:TagResource") {
      assert.equal(keys.includes("aws:RequestTag/Project"), true);
      assert.equal(keys.includes("aws:RequestTag/Environment"), true);
      assert.equal(keys.includes("aws:ResourceTag/Project"), true);
      assert.equal(keys.includes("aws:ResourceTag/Environment"), true);
      assert.equal(statement.Condition?.StringEquals?.["aws:RequestTag/Project"], "BrainArena");
      assert.equal(statement.Condition?.StringEquals?.["aws:RequestTag/Environment"], "dev");
      assert.deepEqual(statement.Condition?.["ForAllValues:StringEquals"]?.["aws:TagKeys"], [
        "Project",
        "Environment",
      ]);
      assert.equal(statement.Condition?.Null?.["aws:TagKeys"], "false");
    }
    if (
      action.includes("UpdateFunction") ||
      action.includes("UpdateDistribution") ||
      action.includes("PublishFunction")
    ) {
      assert.equal(keys.includes("aws:ResourceTag/Project"), true);
      assert.equal(keys.includes("aws:ResourceTag/Environment"), true);
      assert.equal(keys.includes("aws:RequestTag/Project"), false);
    }
  }
});

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}
