# DEV media CloudFront import

The GitHub deployer does not create or delete the DEV origin access control, CloudFront function, or CloudFront distribution. An administrator creates those three resources. CloudFormation imports the function and the distribution. The origin access control stays outside the stack.

`infrastructure/parameters/dev.json` and `infrastructure/parameters/prod.json` both start in the bucket-only phase. The template defaults are the same, so a production deployment that does not supply these parameters also stays bucket-only. This repository change does not deploy either stack.

## Physical IDs

| Resource | Value | Where it is recorded |
| --- | --- | --- |
| DEV media bucket | `brainarena-dev-media-796174527529` | Template name `brainarena-${Stage}-media-${AWS::AccountId}` |
| DEV origin access control | Pending. No control has been created. | `MediaOriginAccessControlId` in `infrastructure/parameters/dev.json`. The committed value is empty. |
| DEV function name | `brainarena-dev-media-path` | Template name `brainarena-${Stage}-media-path` |
| DEV function ARN | `arn:aws:cloudfront::796174527529:function/brainarena-dev-media-path` | Import identifier `FunctionARN`, and the deployer policy |
| DEV distribution ID | Pending. No distribution has been created. | Replace `PENDING_DEV_DISTRIBUTION_ID` in `infrastructure/iam/brainarena-dev-media-deployer.json` after the administrator create returns the ID. Do not attach the policy while that token is still present. |
| DEV distribution domain | Pending. | `MediaDistributionDomainName` in `infrastructure/parameters/dev.json`, without `https://`. The committed value is empty. |

Production uses the same parameter keys with `MediaEdgePhase` `bucket` and both values empty. Do not copy the DEV origin access control ID or distribution domain into `infrastructure/parameters/prod.json`.

## Phases

`MediaEdgePhase` selects what the template includes.

| Phase | Bucket | Function and distribution | Bucket policy | Who runs it |
| --- | --- | --- | --- | --- |
| `bucket` | Created by CloudFormation | Omitted | Omitted | GitHub `deploy-dev` |
| `import` | Already in the stack | Present so they can be imported | Omitted | Administrator import change set |
| `active` | Updated in place | Updated in place | Created | GitHub `deploy-dev`, only after import |

`scripts/sam-parameter-overrides.mjs` accepts `bucket` and `active` for GitHub deployment. It rejects `import`, so `sam deploy` cannot be the import step. `scripts/inspect-cloudformation-changeset.mjs` also rejects an `import` change set and rejects `AWS::CloudFront::OriginAccessControl`.

The API receives `BRAINARENA_MEDIA_CDN_URL` as `https://` plus `MediaDistributionDomainName`. While that parameter is empty, the variable is empty and the API does not open the media store. The public URL shape is unchanged once the domain is set: `https://{distribution-domain}/published/...`.

## 1. DEV bucket-only deployment

Committed parameters:

- `MediaEdgePhase` = `bucket`
- `MediaOriginAccessControlId` = empty
- `MediaDistributionDomainName` = empty

A push to `dev` runs the existing workflow. The change set adds `MediaBucket` and does not add `MediaPathFunction`, `MediaDistribution`, or `MediaBucketPolicy`. The deployer needs the two S3 statements in the media policy and does not need a CloudFront permission for this step. The distribution statements still contain `PENDING_DEV_DISTRIBUTION_ID`, so they do not match any distribution that exists today.

## 2. Administrator creation

Use an administrator principal in account `796174527529`, not `brainarena-github-deployer`. Create the resources only after the DEV bucket exists. Do not give these create permissions to the GitHub user.

Origin access control:

- Name `brainarena-dev-media`
- Origin type `s3`
- Signing behavior `always`
- Signing protocol `sigv4`

Record the returned ID. That is the only value that belongs in `MediaOriginAccessControlId`.

Function:

- Name `brainarena-dev-media-path`
- Runtime `cloudfront-js-2.0`
- Comment `Published image paths only`
- Publish it to `LIVE`
- Tags `Project=BrainArena` and `Environment=dev`
- Code:

```javascript
function handler(event) {
  var uri = event.request.uri;
  if (uri.indexOf("/published/") !== 0) {
    return { statusCode: 403, statusDescription: "Forbidden" };
  }
  return event.request;
}
```

Distribution:

- Tags `Project=BrainArena` and `Environment=dev` on the create call
- Enabled, HTTP/2, IPv6, price class `PriceClass_100`
- Origin id `media`
- Origin domain `brainarena-dev-media-796174527529.s3.us-east-1.amazonaws.com`
- Origin access control ID from the control created above
- S3 origin access identity empty
- Default behavior target `media`, viewer policy `redirect-to-https`
- Allowed methods `GET`, `HEAD`, `OPTIONS`; cached methods `GET`, `HEAD`; compression on
- Cache policy `658327ea-f89d-4fab-a63d-7e88639e58f6`
- Response headers policy `60669652-455b-4ae9-85a4-c4c02393f86c`
- Viewer-request function association using the published function ARN

Record the distribution ID and the `cloudfront.net` domain name.

If distribution creation fails after CloudFront has already returned an ID, delete that specific ID with the administrator principal. The deployer policy cannot delete it.

## 3. CloudFormation import

Build the SAM template. Create an import change set for stack `brainarena-dev` with change-set type `IMPORT`. This is not `sam deploy`. The template must describe the whole stack. Pass the stack's current parameters, and set:

- `MediaEdgePhase=import`
- `MediaOriginAccessControlId` to the recorded ID

Leave `MediaDistributionDomainName` empty for this change set so the bucket policy is not part of the import. An import change set cannot create the bucket policy or any other new resource.

Resource identifiers:

```json
[
  {
    "ResourceType": "AWS::CloudFront::Function",
    "LogicalResourceId": "MediaPathFunction",
    "ResourceIdentifier": {
      "FunctionARN": "arn:aws:cloudfront::796174527529:function/brainarena-dev-media-path"
    }
  },
  {
    "ResourceType": "AWS::CloudFront::Distribution",
    "LogicalResourceId": "MediaDistribution",
    "ResourceIdentifier": {
      "Id": "REPLACE_WITH_THE_RECORDED_DISTRIBUTION_ID"
    }
  }
]
```

Both resources use `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain`. Import does not compare the live configuration with the template. The administrator-created properties above are the template properties, so the later active deploy does not have to change them.

`MediaPathFunction` and `MediaDistribution` keep those names, tags, and settings. `Environment` is `!Ref Stage`, which is `dev` for this stack. Do not rename the function. The name is create-only, and the deployer has no `cloudfront:CreateFunction`.

## 4. Normal GitHub DEV deployment

After the import is complete:

1. Replace every `PENDING_DEV_DISTRIBUTION_ID` in `infrastructure/iam/brainarena-dev-media-deployer.json` with the recorded distribution ID.
2. An administrator attaches that policy to `brainarena-github-deployer`. This repository does not attach it.
3. Set `infrastructure/parameters/dev.json` to `MediaEdgePhase` `active`, the recorded origin access control ID, and the recorded distribution domain.
4. A later push to `dev` runs the normal workflow. That deploy creates the bucket policy and sets the API CDN URL. It updates the imported function and distribution in place.

Do not set `active` before the import. `sam deploy` would try to create the function and distribution, and the deployer policy does not allow those creates.

## Deployer policy

`infrastructure/iam/brainarena-dev-media-deployer.json` is the policy document. It is not attached.

`cloudfront:TagResource` allows `aws:RequestTag` and `aws:ResourceTag`. Both DEV tags must already be on the resource, and the request must set the same two tags. `cloudfront:UntagResource` allows `aws:ResourceTag` and `aws:TagKeys` only. The service authorization reference does not give `UntagResource` an `aws:RequestTag` key, so the untag statements do not require one.

The policy has no origin access control actions, no CloudFront create or delete actions, and no `distribution/*` or `function/*` resource. S3 is limited to `arn:aws:s3:::brainarena-dev-media-796174527529`. Object `GetObject`, `PutObject`, and `DeleteObject` are not included.

The distribution update handler also declares `CreateConnectionGroup`, `GetVpcOrigin`, and `UpdateDistributionWithStagingConfig`. This distribution uses none of those features, so the policy does not grant them. If an update fails and names one of those actions, stop rather than adding `CreateConnectionGroup` on `*`.

## Rollback

`MediaBucket` uses `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain`. A failed deploy keeps `brainarena-dev-media-796174527529` and does not call `s3:DeleteBucket`. A bucket policy created during that deploy is still removed: `MediaBucketPolicy` keeps the default delete behavior, and the deployer policy allows `s3:DeleteBucketPolicy` on that bucket only. A failed update after import rolls back through `UpdateFunction` and `UpdateDistribution` on the tagged DEV resources. `Retain` also means stack deletion does not delete the bucket, the function, or the distribution. The deployer cannot delete any of those resources, and cannot delete any other distribution or origin access control.
