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
const portSource = readFileSync(
  path.join(repoRoot, "services", "api", "src", "adapters", "dynamodb", "aws-port.ts"),
  "utf8",
);

test("DEV and PROD use separate on-demand tables with the same key schema", () => {
  const table = section(template, "  AppTable:", "  AppTablePolicy:");
  assert.match(table, /BillingMode: PAY_PER_REQUEST/);
  assert.match(table, /AttributeName: pk/);
  assert.match(table, /AttributeName: sk/);
  assert.match(table, /KeyType: HASH/);
  assert.match(table, /KeyType: RANGE/);
  assert.doesNotMatch(table, /GlobalSecondaryIndexes|LocalSecondaryIndexes|IndexName/);
  assert.match(table, /TableName: !Sub "brainarena-\$\{Stage\}-app"/);
  assert.doesNotMatch(table, /!Ref TableName|UseDefaultTableName/);
  assert.doesNotMatch(devParameters, /TableName|brainarena-prod-app/);
  assert.doesNotMatch(prodParameters, /TableName|brainarena-dev-app/);
  assert.doesNotMatch(template, /brainarena-dev-app|brainarena-prod-app/);
});

test("the table keeps encryption, PITR, TTL, and production retention", () => {
  const table = section(template, "  AppTable:", "  AppTablePolicy:");
  assert.match(table, /SSEEnabled: true/);
  assert.doesNotMatch(table, /KMSMasterKeyId|AWS::Backup|BackupVault/);
  assert.match(table, /PointInTimeRecoveryEnabled: true/);
  assert.match(table, /AttributeName: ttl/);
  assert.match(table, /Enabled: true/);
  assert.match(table, /DeletionProtectionEnabled: !If \[Production, true, false\]/);
  assert.match(table, /DeletionPolicy: !If \[Production, Retain, Delete\]/);
  assert.match(table, /UpdateReplacePolicy: !If \[Production, Retain, Delete\]/);
});

test("each Lambda reads its own stack table and only its repository operations", () => {
  for (const [start, end] of [
    ["  ApiFunction:", "  EmailWorkerRole:"],
    ["  EmailWorkerFunction:", "  PushWorkerRole:"],
    ["  PushWorkerFunction:", "Outputs:"],
  ] as const) {
    const block = section(template, start, end);
    assert.match(block, /BRAINARENA_DYNAMODB_TABLE_NAME: !Ref AppTable/);
    assert.match(block, /BRAINARENA_AWS_REGION: !Ref AWS::Region/);
  }
  const apiPolicy = section(template, "  AppTablePolicy:", "  PlayerUserPool:");
  assert.match(apiPolicy, /dynamodb:GetItem/);
  assert.match(apiPolicy, /dynamodb:PutItem/);
  assert.match(apiPolicy, /dynamodb:Query/);
  assert.match(apiPolicy, /dynamodb:TransactWriteItems/);
  assert.match(apiPolicy, /Resource: !GetAtt AppTable.Arn/);
  assert.doesNotMatch(
    apiPolicy,
    /dynamodb:Scan|dynamodb:DeleteItem|dynamodb:UpdateItem|dynamodb:TransactGetItems|dynamodb:ConditionCheckItem|dynamodb:\*|index\//,
  );
  const emailRole = section(template, "  EmailWorkerRole:", "  EmailWorkerFunction:");
  assert.match(emailRole, /dynamodb:GetItem/);
  assert.match(emailRole, /dynamodb:PutItem/);
  assert.match(emailRole, /Resource: !GetAtt AppTable.Arn/);
  assert.doesNotMatch(
    emailRole,
    /dynamodb:Query|dynamodb:TransactWriteItems|dynamodb:Scan|dynamodb:DeleteItem|index\//,
  );
  const pushRole = section(template, "  PushWorkerRole:", "  PushWorkerFunction:");
  assert.match(pushRole, /dynamodb:GetItem/);
  assert.match(pushRole, /dynamodb:PutItem/);
  assert.match(pushRole, /dynamodb:Query/);
  assert.match(pushRole, /dynamodb:TransactWriteItems/);
  assert.match(pushRole, /Resource: !GetAtt AppTable.Arn/);
  assert.doesNotMatch(pushRole, /dynamodb:Scan|dynamodb:DeleteItem|dynamodb:UpdateItem|index\//);
  assert.match(portSource, /new GetCommand/);
  assert.match(portSource, /new PutCommand/);
  assert.match(portSource, /new QueryCommand/);
  assert.match(portSource, /new TransactWriteCommand/);
  assert.doesNotMatch(
    portSource,
    /ScanCommand|DeleteCommand|UpdateCommand|TransactGetCommand|IndexName/,
  );
});

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}
