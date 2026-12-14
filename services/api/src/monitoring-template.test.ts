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
const logSource = readFileSync(
  path.join(repoRoot, "services", "api", "src", "logging", "log.ts"),
  "utf8",
);
const gatewaySource = readFileSync(
  path.join(repoRoot, "services", "api", "src", "handlers", "api-gateway.ts"),
  "utf8",
);

test("each stage gets its own log groups and a different retention period", () => {
  for (const name of ["api", "email-worker", "push-worker"]) {
    const block = section(template, `  ${logGroupId(name)}:`, nextHeading(name));
    assert.match(block, /Type: AWS::Logs::LogGroup/);
    assert.match(
      block,
      new RegExp(`LogGroupName: !Sub "/aws/lambda/brainarena-\\$\\{Stage\\}-${name}"`),
    );
    assert.match(block, /RetentionInDays: !If \[Production, 90, 14\]/);
    assert.doesNotMatch(block, /KmsKeyId/);
  }
  assert.match(devParameters, /"ParameterValue": "dev"/);
  assert.match(prodParameters, /"ParameterValue": "prod"/);
  assert.doesNotMatch(template, /brainarena-dev-|brainarena-prod-/);
  assert.doesNotMatch(template, /AWS::XRay|Tracing: Active|AWS::SNS/);
});

test("alarms use this stack's function, queue, and table dimensions", () => {
  const alarms = section(template, "  ApiErrorsAlarm:", "  OperationsDashboard:");
  assert.match(alarms, /Namespace: AWS\/Lambda/);
  assert.match(alarms, /MetricName: Errors/);
  assert.match(alarms, /MetricName: Throttles/);
  assert.match(alarms, /MetricName: Duration/);
  assert.match(alarms, /MetricName: ConcurrentExecutions/);
  assert.match(alarms, /Value: !Sub "brainarena-\$\{Stage\}-api"/);
  assert.match(alarms, /Value: !Sub "brainarena-\$\{Stage\}-email-worker"/);
  assert.match(alarms, /Value: !Sub "brainarena-\$\{Stage\}-push-worker"/);
  assert.match(alarms, /Namespace: AWS\/SQS/);
  assert.match(alarms, /MetricName: ApproximateNumberOfMessagesVisible/);
  assert.match(alarms, /MetricName: ApproximateAgeOfOldestMessage/);
  assert.match(alarms, /Value: !GetAtt EmailQueue.QueueName/);
  assert.match(alarms, /Value: !GetAtt EmailDeadLetterQueue.QueueName/);
  assert.match(alarms, /Value: !GetAtt PushQueue.QueueName/);
  assert.match(alarms, /Value: !GetAtt PushDeadLetterQueue.QueueName/);
  assert.match(alarms, /Namespace: AWS\/DynamoDB/);
  assert.match(alarms, /MetricName: ThrottledRequests/);
  assert.match(alarms, /MetricName: SystemErrors/);
  assert.match(alarms, /Value: !Ref AppTable/);
  assert.doesNotMatch(alarms, /AlarmActions|ProvisionedThroughput|ConsumedReadCapacityUnits/);
  assert.equal(alarms.includes("TreatMissingData: breaching"), false);
});

test("the dashboard names only this stage's resources", () => {
  const dashboard = section(template, "  OperationsDashboard:", "Outputs:");
  assert.match(dashboard, /DashboardName: !Sub "brainarena-\$\{Stage\}"/);
  assert.match(dashboard, /brainarena-\$\{Stage\}-api/);
  assert.match(dashboard, /brainarena-\$\{Stage\}-email-worker/);
  assert.match(dashboard, /brainarena-\$\{Stage\}-push-worker/);
  assert.match(dashboard, /brainarena-\$\{Stage\}-email\.fifo/);
  assert.match(dashboard, /brainarena-\$\{Stage\}-push\.fifo/);
  assert.match(dashboard, /brainarena-\$\{Stage\}-email-dlq\.fifo/);
  assert.match(dashboard, /brainarena-\$\{Stage\}-push-dlq\.fifo/);
  assert.match(dashboard, /\$\{AppTable\}/);
  assert.match(dashboard, /\$\{AWS::Region\}/);
  assert.doesNotMatch(dashboard, /us-east-1|us-west-2/);
});

test("operational logs stay structured and omit sensitive fields", () => {
  assert.match(logSource, /password/);
  assert.match(logSource, /token/);
  assert.match(logSource, /recipient/);
  assert.match(logSource, /privatekey/);
  assert.match(logSource, /string \| number \| boolean/);
  assert.match(
    gatewaySource,
    /catch \{\s*logInfo\("request_failed", \{ code: "internal_error" \}\)/,
  );
});

function logGroupId(name: string): string {
  if (name === "api") {
    return "ApiLogGroup";
  }
  if (name === "email-worker") {
    return "EmailWorkerLogGroup";
  }
  return "PushWorkerLogGroup";
}

function nextHeading(name: string): string {
  if (name === "api") {
    return "  ApiFunction:";
  }
  if (name === "email-worker") {
    return "  EmailWorkerFunction:";
  }
  return "  PushWorkerFunction:";
}

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}
