import fs from "node:fs";

const allowedTypes = new Set([
  "AWS::ApiGatewayV2::Api",
  "AWS::ApiGatewayV2::Stage",
  "AWS::CloudFront::Distribution",
  "AWS::CloudFront::Function",
  "AWS::CloudWatch::Alarm",
  "AWS::CloudWatch::Dashboard",
  "AWS::Cognito::UserPool",
  "AWS::Cognito::UserPoolClient",
  "AWS::DynamoDB::Table",
  "AWS::IAM::ManagedPolicy",
  "AWS::IAM::Role",
  "AWS::Lambda::EventSourceMapping",
  "AWS::Lambda::Function",
  "AWS::Lambda::Permission",
  "AWS::Logs::LogGroup",
  "AWS::S3::Bucket",
  "AWS::S3::BucketPolicy",
  "AWS::SQS::Queue",
]);

const noEchoParameters = new Set([
  "SmtpUsername",
  "SmtpPassword",
  "ExpoAccessToken",
  "FcmPrivateKey",
  "ApnsPrivateKey",
  "WebPushPrivateKey",
]);

const emptyParameters = new Set([
  "SmtpHost",
  "SmtpPort",
  "SmtpSecure",
  "SmtpFrom",
  "FcmProjectId",
  "FcmClientEmail",
  "ApnsKeyId",
  "ApnsTeamId",
  "ApnsBundleId",
  "ApnsEnvironment",
  "WebPushPublicKey",
  "WebPushSubject",
]);

const allowedCapabilities = new Set(["CAPABILITY_NAMED_IAM", "CAPABILITY_AUTO_EXPAND"]);

export function inspectChangeSet(document, { stackName, stage }) {
  const errors = [];
  const otherStage = stage === "dev" ? "brainarena-prod" : "brainarena-dev";
  if (document.StackName !== stackName) {
    errors.push("Change set stack name does not match the deployment target.");
  }
  if (!String(document.StackId ?? "").includes(`:stack/${stackName}/`)) {
    errors.push("Change set stack id does not match the deployment target.");
  }
  if (document.Status !== "CREATE_COMPLETE") {
    errors.push("Change set is not ready to inspect.");
  }
  if (document.ExecutionStatus !== "AVAILABLE") {
    errors.push("Change set is not available to execute.");
  }
  for (const capability of document.Capabilities ?? []) {
    if (!allowedCapabilities.has(capability)) {
      errors.push(`Capability ${capability} is not used by this deployment.`);
    }
  }
  const parameters = Object.fromEntries(
    (document.Parameters ?? []).map((entry) => [entry.ParameterKey, entry.ParameterValue]),
  );
  if (parameters.Stage !== stage) {
    errors.push("Change set stage does not match the deployment stage.");
  }
  if (parameters.EmailWorkerEnabled !== "false" || parameters.PushWorkerEnabled !== "false") {
    errors.push("Change set enables a worker.");
  }
  for (const [key, value] of Object.entries(parameters)) {
    if (key === "Stage" || key === "EmailWorkerEnabled" || key === "PushWorkerEnabled") {
      continue;
    }
    if (key === "MediaEdgePhase") {
      if (value !== "bucket" && value !== "active") {
        errors.push("Media edge import is an administrator change set, not a GitHub deployment.");
      }
      continue;
    }
    if (key === "MediaOriginAccessControlId") {
      if (value !== "" && !/^E[A-Z0-9]+$/.test(value)) {
        errors.push("Origin access control ID is not valid.");
      }
      if ((parameters.MediaEdgePhase ?? "bucket") === "bucket" && value !== "") {
        errors.push("The bucket-only phase cannot select an origin access control.");
      }
      if (parameters.MediaEdgePhase === "active" && !/^E[A-Z0-9]+$/.test(value)) {
        errors.push("The active media edge requires an origin access control ID.");
      }
      continue;
    }
    if (key === "MediaDistributionDomainName") {
      if (value !== "" && !/^[a-z0-9.-]+\.cloudfront\.net$/.test(value)) {
        errors.push("Media distribution domain is not valid.");
      }
      if ((parameters.MediaEdgePhase ?? "bucket") === "bucket" && value !== "") {
        errors.push("The bucket-only phase cannot publish a distribution domain.");
      }
      if (parameters.MediaEdgePhase === "active" && !/^[a-z0-9.-]+\.cloudfront\.net$/.test(value)) {
        errors.push("The active media edge requires the distribution domain.");
      }
      continue;
    }
    if (noEchoParameters.has(key)) {
      if (value !== "" && value !== "****") {
        errors.push(`${key} is set in the change set.`);
      }
      continue;
    }
    if (emptyParameters.has(key)) {
      if (value !== "") {
        errors.push(`${key} must stay empty.`);
      }
      continue;
    }
    errors.push(`Parameter ${key} is not part of this deployment.`);
  }
  const changes = document.Changes ?? [];
  if (changes.length === 0) {
    errors.push("Change set contains no resources.");
  }
  for (const change of changes) {
    if (change.Type !== "Resource") {
      errors.push("Change set contains a non-resource change.");
      continue;
    }
    const resource = change.ResourceChange ?? {};
    const label = resource.LogicalResourceId ?? "unknown resource";
    if (resource.Action !== "Add" && resource.Action !== "Modify") {
      errors.push(`${label} is a ${resource.Action ?? "unknown"} change.`);
    }
    if (resource.Replacement === "True" || resource.Replacement === "Conditional") {
      errors.push(`${label} would be replaced.`);
    }
    if (!allowedTypes.has(resource.ResourceType)) {
      errors.push(`${label} has unexpected type ${resource.ResourceType ?? "unknown"}.`);
    }
    if (JSON.stringify(resource).includes(otherStage)) {
      errors.push(`${label} names the other stage.`);
    }
  }
  return errors;
}

function selfTest() {
  const safe = {
    StackName: "brainarena-dev",
    StackId: "arn:aws:cloudformation:us-east-1:796174527529:stack/brainarena-dev/example",
    Status: "CREATE_COMPLETE",
    ExecutionStatus: "AVAILABLE",
    Capabilities: ["CAPABILITY_NAMED_IAM"],
    Parameters: [
      { ParameterKey: "Stage", ParameterValue: "dev" },
      { ParameterKey: "EmailWorkerEnabled", ParameterValue: "false" },
      { ParameterKey: "PushWorkerEnabled", ParameterValue: "false" },
      { ParameterKey: "SmtpPassword", ParameterValue: "****" },
      { ParameterKey: "SmtpHost", ParameterValue: "" },
    ],
    Changes: [
      {
        Type: "Resource",
        ResourceChange: {
          Action: "Modify",
          LogicalResourceId: "ApiFunction",
          ResourceType: "AWS::Lambda::Function",
          Replacement: "False",
          PhysicalResourceId: "brainarena-dev-api",
        },
      },
    ],
  };
  if (inspectChangeSet(safe, { stackName: "brainarena-dev", stage: "dev" }).length !== 0) {
    throw new Error("A DEV function update was rejected.");
  }
  const replaced = structuredClone(safe);
  replaced.Changes[0].ResourceChange.Replacement = "True";
  if (inspectChangeSet(replaced, { stackName: "brainarena-dev", stage: "dev" }).length === 0) {
    throw new Error("A replacement was accepted.");
  }
  const removed = structuredClone(safe);
  removed.Changes[0].ResourceChange.Action = "Remove";
  removed.Changes[0].ResourceChange.Replacement = "False";
  if (inspectChangeSet(removed, { stackName: "brainarena-dev", stage: "dev" }).length === 0) {
    throw new Error("A deletion was accepted.");
  }
  const otherStage = structuredClone(safe);
  otherStage.Changes[0].ResourceChange.PhysicalResourceId = "brainarena-prod-api";
  if (inspectChangeSet(otherStage, { stackName: "brainarena-dev", stage: "dev" }).length === 0) {
    throw new Error("A PROD resource was accepted in a DEV change set.");
  }
  const media = structuredClone(safe);
  media.Changes[0].ResourceChange.Action = "Add";
  media.Changes[0].ResourceChange.LogicalResourceId = "MediaBucket";
  media.Changes[0].ResourceChange.ResourceType = "AWS::S3::Bucket";
  media.Changes[0].ResourceChange.Replacement = "False";
  media.Changes[0].ResourceChange.PhysicalResourceId = "brainarena-dev-media";
  if (inspectChangeSet(media, { stackName: "brainarena-dev", stage: "dev" }).length !== 0) {
    throw new Error("The private media bucket was rejected.");
  }
  const instance = structuredClone(safe);
  instance.Changes[0].ResourceChange.ResourceType = "AWS::EC2::Instance";
  instance.Changes[0].ResourceChange.PhysicalResourceId = "brainarena-dev-extra";
  if (inspectChangeSet(instance, { stackName: "brainarena-dev", stage: "dev" }).length === 0) {
    throw new Error("An unexpected service type was accepted.");
  }
  const enabled = structuredClone(safe);
  enabled.Parameters[1].ParameterValue = "true";
  if (inspectChangeSet(enabled, { stackName: "brainarena-dev", stage: "dev" }).length === 0) {
    throw new Error("An enabled worker was accepted.");
  }
  const imported = structuredClone(safe);
  imported.Parameters.push({ ParameterKey: "MediaEdgePhase", ParameterValue: "import" });
  if (inspectChangeSet(imported, { stackName: "brainarena-dev", stage: "dev" }).length === 0) {
    throw new Error("A GitHub deploy of the import phase was accepted.");
  }
  const originAccess = structuredClone(safe);
  originAccess.Changes[0].ResourceChange.Action = "Add";
  originAccess.Changes[0].ResourceChange.LogicalResourceId = "MediaOriginAccess";
  originAccess.Changes[0].ResourceChange.ResourceType = "AWS::CloudFront::OriginAccessControl";
  originAccess.Changes[0].ResourceChange.Replacement = "False";
  if (inspectChangeSet(originAccess, { stackName: "brainarena-dev", stage: "dev" }).length === 0) {
    throw new Error("An origin access control change was accepted.");
  }
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else if (process.argv[1]?.endsWith("inspect-cloudformation-changeset.mjs")) {
  const document = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const errors = inspectChangeSet(document, {
    stackName: process.argv[3],
    stage: process.argv[4],
  });
  if (errors.length > 0) {
    process.stderr.write("Change set rejected.\n");
    for (const error of errors) {
      process.stderr.write(`${error}\n`);
    }
    process.exit(1);
  }
  const counts = new Map();
  for (const change of document.Changes) {
    const action = change.ResourceChange.Action;
    counts.set(action, (counts.get(action) ?? 0) + 1);
  }
  const summary = [...counts.entries()].map(([action, count]) => `${count} ${action}`).join(", ");
  process.stdout.write(`Change set accepted: ${summary}. Stack ${document.StackName}.\n`);
}
