import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createMemoryDynamoPort } from "./adapters/dynamodb/memory-port.js";
import { composeProductionEmailWorker } from "./handlers/email-worker.js";
import { composeProductionPushWorker } from "./handlers/push-worker.js";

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

test("each stage gets its own email and push queues and dead-letter queues", () => {
  for (const name of ["EmailDeadLetterQueue", "EmailQueue", "PushDeadLetterQueue", "PushQueue"]) {
    const block = section(template, `  ${name}:`, nextResource(template, name));
    assert.match(block, /Type: AWS::SQS::Queue/);
    assert.match(block, /FifoQueue: true/);
    assert.match(block, /SqsManagedSseEnabled: true/);
    assert.match(block, /brainarena-\$\{Stage\}-/);
  }
  const email = section(template, "  EmailQueue:", "  PushDeadLetterQueue:");
  const push = section(template, "  PushQueue:", "  ApiFunction:");
  assert.match(email, /VisibilityTimeout: 180/);
  assert.match(email, /deadLetterTargetArn: !GetAtt EmailDeadLetterQueue.Arn/);
  assert.match(email, /maxReceiveCount: 5/);
  assert.match(email, /brainarena-\$\{Stage\}-email\.fifo/);
  assert.match(push, /VisibilityTimeout: 180/);
  assert.match(push, /deadLetterTargetArn: !GetAtt PushDeadLetterQueue.Arn/);
  assert.match(push, /maxReceiveCount: 5/);
  assert.match(push, /brainarena-\$\{Stage\}-push\.fifo/);
  assert.doesNotMatch(
    section(template, "  EmailDeadLetterQueue:", "  EmailQueue:"),
    /RedrivePolicy/,
  );
  assert.doesNotMatch(section(template, "  PushDeadLetterQueue:", "  PushQueue:"), /RedrivePolicy/);
  assert.match(devParameters, /"ParameterValue": "dev"/);
  assert.match(prodParameters, /"ParameterValue": "prod"/);
  assert.doesNotMatch(template, /sqs:\*|secretsmanager:|AdministratorAccess/);
  assert.doesNotMatch(devParameters, /Smtp|Expo|Fcm|Apns|WebPush|password|private/i);
  assert.doesNotMatch(prodParameters, /Smtp|Expo|Fcm|Apns|WebPush|password|private/i);
});

test("workers read only their own queue and the API can only send", () => {
  const apiRole = section(template, "  ApiFunctionRole:", "  EmailDeadLetterQueue:");
  const emailRole = section(template, "  EmailWorkerRole:", "  EmailWorkerFunction:");
  const pushRole = section(template, "  PushWorkerRole:", "  PushWorkerFunction:");
  assert.match(apiRole, /sqs:SendMessage/);
  assert.match(apiRole, /!GetAtt EmailQueue.Arn/);
  assert.match(apiRole, /!GetAtt PushQueue.Arn/);
  assert.doesNotMatch(apiRole, /sqs:ReceiveMessage/);

  assert.match(emailRole, /sqs:ReceiveMessage/);
  assert.match(emailRole, /sqs:DeleteMessage/);
  assert.match(emailRole, /sqs:ChangeMessageVisibility/);
  assert.match(emailRole, /Resource: !GetAtt EmailQueue.Arn/);
  assert.match(emailRole, /dynamodb:GetItem/);
  assert.match(emailRole, /dynamodb:PutItem/);
  assert.match(emailRole, /Resource: !GetAtt AppTable.Arn/);
  assert.doesNotMatch(emailRole, /PushQueue|sqs:SendMessage|dynamodb:Query|dynamodb:\*/);

  assert.match(pushRole, /Resource: !GetAtt PushQueue.Arn/);
  assert.match(pushRole, /dynamodb:GetItem/);
  assert.match(pushRole, /dynamodb:Query/);
  assert.match(pushRole, /dynamodb:TransactWriteItems/);
  assert.doesNotMatch(pushRole, /EmailQueue|sqs:SendMessage|dynamodb:\*/);

  const emailFunction = section(template, "  EmailWorkerFunction:", "  PushWorkerRole:");
  const pushFunction = section(template, "  PushWorkerFunction:", "Outputs:");
  assert.match(emailFunction, /Handler: dist\/handlers\/email-worker.handler/);
  assert.match(emailFunction, /Timeout: 30/);
  assert.match(emailFunction, /BRAINARENA_EMAIL_QUEUE_URL: !Ref EmailQueue/);
  assert.match(emailFunction, /Queue: !GetAtt EmailQueue.Arn/);
  assert.match(emailFunction, /BatchSize: 1/);
  assert.match(emailFunction, /ReportBatchItemFailures/);
  assert.match(emailFunction, /MaximumConcurrency: 2/);
  assert.match(pushFunction, /Handler: dist\/handlers\/push-worker.handler/);
  assert.match(pushFunction, /BRAINARENA_PUSH_QUEUE_URL: !Ref PushQueue/);
  assert.match(pushFunction, /Queue: !GetAtt PushQueue.Arn/);
  assert.match(pushFunction, /ReportBatchItemFailures/);
  assert.match(pushFunction, /MaximumConcurrency: 2/);
  assert.match(
    section(template, "      Environment:", "      Events:"),
    /BRAINARENA_EMAIL_QUEUE_URL: !Ref EmailQueue/,
  );
});

test("email and push event sources stay disabled unless that worker is activated with a complete provider", () => {
  const emailParameter = section(template, "  EmailWorkerEnabled:", "  PushWorkerEnabled:");
  const pushParameter = section(template, "  PushWorkerEnabled:", "  SmtpHost:");
  const smtpPassword = section(template, "  SmtpPassword:", "  SmtpFrom:");
  assert.match(emailParameter, /Default: "false"/);
  assert.match(pushParameter, /Default: "false"/);
  assert.match(smtpPassword, /Default: ""/);
  assert.match(smtpPassword, /NoEcho: true/);
  assert.match(template, /EmailWorkerActive: !And/);
  assert.match(template, /!Condition EmailProviderConfigured/);
  assert.match(template, /PushWorkerActive: !And/);
  assert.match(template, /!Condition PushProviderConfigured/);
  assert.match(template, /RuleCondition: !Equals \[!Ref EmailWorkerEnabled, "true"\]/);
  assert.match(template, /RuleCondition: !Equals \[!Ref PushWorkerEnabled, "true"\]/);
  const emailFunction = section(template, "  EmailWorkerFunction:", "  PushWorkerRole:");
  const pushFunction = section(template, "  PushWorkerFunction:", "Outputs:");
  assert.match(emailFunction, /Enabled: !If \[EmailWorkerActive, true, false\]/);
  assert.match(emailFunction, /BRAINARENA_EMAIL_WORKER_ENABLED: !Ref EmailWorkerEnabled/);
  assert.match(pushFunction, /Enabled: !If \[PushWorkerActive, true, false\]/);
  assert.match(pushFunction, /BRAINARENA_PUSH_WORKER_ENABLED: !Ref PushWorkerEnabled/);
  assert.match(devParameters, /"ParameterKey": "EmailWorkerEnabled"/);
  assert.match(prodParameters, /"ParameterKey": "PushWorkerEnabled"/);

  const builtPath = path.join(repoRoot, ".aws-sam", "build", "template.yaml");
  const built = readFileSync(builtPath, "utf8");
  for (const worker of ["EmailWorkerActive", "PushWorkerActive"]) {
    assert.match(
      built,
      new RegExp(
        `Enabled:\\s*\\n\\s+Fn::If:\\s*\\n\\s+- ${worker}\\s*\\n\\s+- true\\s*\\n\\s+- false`,
      ),
    );
  }
});

test("email worker activation requires the control and a complete SMTP configuration", async () => {
  const overrides = {
    createPort: () => createMemoryDynamoPort(),
    createTransport: () => ({ async send() {} }),
  };
  const disabled = await composeProductionEmailWorker(
    { ...workerBase, ...smtp, BRAINARENA_EMAIL_WORKER_ENABLED: "false" },
    overrides,
  );
  const incomplete = await composeProductionEmailWorker(
    {
      ...workerBase,
      ...smtp,
      BRAINARENA_SMTP_FROM: "",
      BRAINARENA_EMAIL_WORKER_ENABLED: "true",
    },
    overrides,
  );
  const active = await composeProductionEmailWorker(
    { ...workerBase, ...smtp, BRAINARENA_EMAIL_WORKER_ENABLED: "true" },
    overrides,
  );
  assert.equal(disabled.ok, false);
  assert.equal(incomplete.ok, false);
  assert.equal(active.ok, true);
});

test("push worker activation requires the control and one complete provider", async () => {
  const overrides = {
    createPort: () => createMemoryDynamoPort(),
    createProviders: () => ({
      expo: { async send() {} },
      fcm: null,
      apns: null,
      webPush: null,
    }),
  };
  const disabled = await composeProductionPushWorker(
    {
      ...workerBase,
      BRAINARENA_PUSH_EXPO_ACCESS_TOKEN: "local-only-not-a-credential",
      BRAINARENA_PUSH_WORKER_ENABLED: "false",
    },
    overrides,
  );
  const partial = await composeProductionPushWorker(
    {
      ...workerBase,
      BRAINARENA_PUSH_FCM_PROJECT_ID: "brainarena-dev",
      BRAINARENA_PUSH_WORKER_ENABLED: "true",
    },
    overrides,
  );
  const active = await composeProductionPushWorker(
    {
      ...workerBase,
      BRAINARENA_PUSH_EXPO_ACCESS_TOKEN: "local-only-not-a-credential",
      BRAINARENA_PUSH_WORKER_ENABLED: "true",
    },
    overrides,
  );
  assert.equal(disabled.ok, false);
  assert.equal(partial.ok, false);
  assert.equal(active.ok, true);
});

test("email and push workers fail closed without production settings", async () => {
  const email = await composeProductionEmailWorker({ BRAINARENA_PERSISTENCE: "memory" });
  const push = await composeProductionPushWorker({});
  assert.equal(email.ok, false);
  assert.equal(push.ok, false);
});

const workerBase = {
  BRAINARENA_PERSISTENCE: "dynamodb",
  BRAINARENA_AWS_REGION: "us-east-1",
  BRAINARENA_DYNAMODB_TABLE_NAME: "brainarena-test-app",
};

const smtp = {
  BRAINARENA_SMTP_HOST: "smtp.example.com",
  BRAINARENA_SMTP_PORT: "587",
  BRAINARENA_SMTP_SECURE: "false",
  BRAINARENA_SMTP_USERNAME: "mailer",
  BRAINARENA_SMTP_PASSWORD: "local-only",
  BRAINARENA_SMTP_FROM: "noreply@example.com",
};

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}

function nextResource(source: string, name: string): string {
  const names = [
    "EmailDeadLetterQueue",
    "EmailQueue",
    "PushDeadLetterQueue",
    "PushQueue",
    "ApiFunction",
  ];
  const index = names.indexOf(name);
  const following = names[index + 1];
  assert.ok(following !== undefined);
  return `  ${following}:`;
}
