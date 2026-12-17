import assert from "node:assert/strict";
import test from "node:test";
import { DeleteObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { createS3MediaStore } from "./s3-media-store.js";

const contentId = "content-1";
const assetId = "asset0123456789abcdef0123456789abcd";
const uploadKey = `uploads/${contentId}/${assetId}/source`;
const phoneKey = `published/${contentId}/v1/${assetId}/phone.webp`;
const desktopKey = `published/${contentId}/v1/${assetId}/desktop.webp`;

test("a failed desktop write deletes only the phone object created by that attempt", async () => {
  const s3 = fakeS3({ fail: new Set([desktopKey]) });
  const published = await publish(s3.client);
  assert.equal(published.ok, false);
  if (!published.ok) {
    assert.equal(published.message, "Could not save desktop image.");
  }
  assert.deepEqual(
    s3.deleted.map((item) => item.key),
    [phoneKey],
  );
  assert.equal(s3.objects.has(phoneKey), false);
  assert.equal(
    s3.puts.every((item) => item.ifNoneMatch === "*"),
    true,
  );
});

test("a failed phone write deletes only the desktop object created by that attempt", async () => {
  const s3 = fakeS3({ fail: new Set([phoneKey]) });
  const published = await publish(s3.client);
  assert.equal(published.ok, false);
  if (!published.ok) {
    assert.equal(published.message, "Could not save phone image.");
  }
  assert.deepEqual(
    s3.deleted.map((item) => item.key),
    [desktopKey],
  );
  assert.equal(s3.objects.has(desktopKey), false);
});

test("an existing published object is kept when the other variant fails", async () => {
  const s3 = fakeS3({ fail: new Set([desktopKey]), existing: new Set([phoneKey]) });
  const published = await publish(s3.client);
  assert.equal(published.ok, false);
  if (!published.ok) {
    assert.equal(published.message, "Could not save desktop image.");
  }
  assert.deepEqual(s3.deleted, []);
  assert.equal(s3.objects.has(phoneKey), true);
});

test("a cleanup error does not replace the original write failure", async () => {
  const s3 = fakeS3({ fail: new Set([desktopKey]), deleteError: true });
  const published = await publish(s3.client);
  assert.equal(published.ok, false);
  if (!published.ok) {
    assert.equal(published.message, "Could not save desktop image.");
  }
});

test("a retry creates the variants again after the failed attempt is cleaned up", async () => {
  const s3 = fakeS3({ fail: new Set([desktopKey]) });
  const failed = await publish(s3.client);
  assert.equal(failed.ok, false);
  s3.fail.clear();
  const published = await publish(s3.client);
  assert.equal(published.ok, true);
  if (!published.ok) {
    return;
  }
  assert.equal(s3.objects.has(phoneKey), true);
  assert.equal(s3.objects.has(desktopKey), true);
  assert.equal(
    s3.puts.every((item) => item.ifNoneMatch === "*"),
    true,
  );
});

test("release leaves objects that already existed before the attempt", async () => {
  const s3 = fakeS3({ existing: new Set([phoneKey, desktopKey]) });
  const published = await publish(s3.client);
  assert.equal(published.ok, true);
  if (!published.ok) {
    return;
  }
  await published.data.releaseCreated();
  assert.equal(s3.objects.has(phoneKey), true);
  assert.equal(s3.objects.has(desktopKey), true);
  assert.deepEqual(s3.deleted, []);
});

async function publish(client: S3Client) {
  const source = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 20, g: 30, b: 40 } },
  })
    .png()
    .toBuffer();
  const store = createS3MediaStore({
    bucket: "brainarena-dev-media-796174527529",
    cdnUrl: "https://media.example",
    region: "us-east-1",
    client,
  });
  return store.publishVariants({
    contentId,
    version: 1,
    asset: {
      id: assetId,
      alt: "An old explorer's study holds several objects on a wooden desk.",
      sourceContentType: "image/png",
      width: 16,
      height: 16,
      uploadKey,
    },
    source,
  });
}

function fakeS3(input: { fail?: Set<string>; existing?: Set<string>; deleteError?: boolean }) {
  const fail = input.fail ?? new Set<string>();
  const objects = new Set(input.existing ?? []);
  const etags = new Map<string, string>();
  const puts: { key: string; ifNoneMatch: string | undefined }[] = [];
  const deleted: { key: string; ifMatch: string | undefined }[] = [];
  const client = {
    async send(command: PutObjectCommand | DeleteObjectCommand) {
      if (command instanceof PutObjectCommand) {
        const key = command.input.Key ?? "";
        puts.push({ key, ifNoneMatch: command.input.IfNoneMatch });
        if (fail.has(key)) {
          throw namedError(
            key.endsWith("phone.webp")
              ? "Could not save phone image."
              : "Could not save desktop image.",
            "InternalError",
          );
        }
        if (objects.has(key)) {
          throw namedError("The object already exists.", "PreconditionFailed");
        }
        const etag = `"etag-${key}"`;
        objects.add(key);
        etags.set(key, etag);
        return { ETag: etag };
      }
      if (command instanceof DeleteObjectCommand) {
        const key = command.input.Key ?? "";
        deleted.push({ key, ifMatch: command.input.IfMatch });
        if (input.deleteError === true) {
          throw namedError("cleanup failed", "InternalError");
        }
        objects.delete(key);
        return {};
      }
      throw new Error("Unexpected S3 command.");
    },
  } as unknown as S3Client;
  return {
    client,
    fail,
    objects,
    puts,
    deleted,
    etag: (key: string) => etags.get(key),
  };
}

function namedError(message: string, name: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}
