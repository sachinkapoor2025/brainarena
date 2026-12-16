import { randomBytes } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { VisualSourceType } from "@brainarena/shared-types";
import { VISUAL_MAX_BYTES } from "@brainarena/shared-types";
import { serviceError, type ServiceResult } from "../result.js";
import {
  createAssetId,
  keyReveals,
  publicObjectUrl,
  publishedObjectKey,
  uploadObjectKey,
} from "./media-keys.js";
import type { MediaStore, PreparedUpload, PublishedVariants } from "./media-store.js";
import { renderPublishedVariants } from "./render-webp.js";

const uploadSeconds = 120;

export function createS3MediaStore(input: {
  readonly bucket: string;
  readonly cdnUrl: string;
  readonly region: string;
  readonly client?: S3Client;
}): MediaStore {
  const client =
    input.client ??
    new S3Client({
      region: input.region,
    });
  return {
    async prepareUpload(request): Promise<ServiceResult<PreparedUpload>> {
      if (request.sizeBytes < 1 || request.sizeBytes > VISUAL_MAX_BYTES) {
        return serviceError("validation_error", "The image file size is not allowed.");
      }
      const assetId = createAssetId(randomBytes(16));
      const uploadKey = uploadObjectKey(request.contentId, assetId);
      if (uploadKey === null || !uploadKey.startsWith("uploads/")) {
        return serviceError("validation_error", "The upload path is not valid.");
      }
      const command = new PutObjectCommand({
        Bucket: input.bucket,
        Key: uploadKey,
        ContentType: request.contentType,
        ContentLength: request.sizeBytes,
      });
      const uploadUrl = await getSignedUrl(client, command, { expiresIn: uploadSeconds });
      return {
        ok: true,
        data: {
          assetId,
          uploadKey,
          uploadUrl,
          headers: { "content-type": request.contentType },
          expiresInSeconds: uploadSeconds,
        },
      };
    },
    async readUpload(request) {
      const key = uploadObjectKey(request.contentId, request.assetId);
      if (key === null || !key.startsWith("uploads/")) {
        return serviceError("validation_error", "The upload path is not valid.");
      }
      try {
        const loaded = await client.send(new GetObjectCommand({ Bucket: input.bucket, Key: key }));
        const bytes = await bodyBytes(loaded.Body);
        if (bytes === null || bytes.length > VISUAL_MAX_BYTES) {
          return serviceError("validation_error", "The image file size is not allowed.");
        }
        return {
          ok: true,
          data: { bytes, contentType: loaded.ContentType ?? "" },
        };
      } catch {
        return serviceError("not_found", "The uploaded image was not found.");
      }
    },
    async publishVariants(request): Promise<ServiceResult<PublishedVariants>> {
      const expected = uploadObjectKey(request.contentId, request.asset.id);
      if (
        expected === null ||
        request.asset.uploadKey !== expected ||
        !expected.startsWith("uploads/")
      ) {
        return serviceError(
          "validation_error",
          "The uploaded image does not belong to this draft.",
        );
      }
      const phoneKey = publishedObjectKey(
        request.contentId,
        request.version,
        request.asset.id,
        "phone",
      );
      const desktopKey = publishedObjectKey(
        request.contentId,
        request.version,
        request.asset.id,
        "desktop",
      );
      if (
        phoneKey === null ||
        desktopKey === null ||
        keyReveals(phoneKey, request.asset.alt) ||
        keyReveals(desktopKey, request.asset.alt)
      ) {
        return serviceError("validation_error", "The published image path is not valid.");
      }
      let rendered: Awaited<ReturnType<typeof renderPublishedVariants>>;
      try {
        rendered = await renderPublishedVariants(request.source);
      } catch {
        return serviceError("validation_error", "The scene image could not be published.");
      }
      const phone = await writeImmutable(client, input.bucket, phoneKey, rendered.phone.bytes);
      const desktop = await writeImmutable(
        client,
        input.bucket,
        desktopKey,
        rendered.desktop.bytes,
      );
      if (!phone || !desktop) {
        return serviceError("conflict", "A published image for this version already exists.");
      }
      return {
        ok: true,
        data: {
          phoneKey,
          desktopKey,
          phoneUrl: publicObjectUrl(input.cdnUrl, phoneKey),
          desktopUrl: publicObjectUrl(input.cdnUrl, desktopKey),
        },
      };
    },
  };
}

async function writeImmutable(
  client: S3Client,
  bucket: string,
  key: string,
  bytes: Buffer,
): Promise<boolean> {
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: bytes,
        ContentType: "image/webp",
        CacheControl: "public, max-age=31536000, immutable",
        IfNoneMatch: "*",
      }),
    );
    return true;
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return name === "PreconditionFailed" || name === "ConditionalRequestConflict";
  }
}

async function bodyBytes(body: unknown): Promise<Buffer | null> {
  if (body === undefined || body === null) {
    return null;
  }
  if (Buffer.isBuffer(body)) {
    return body;
  }
  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }
  if (typeof body === "object" && body !== null && "transformToByteArray" in body) {
    const transform = body.transformToByteArray;
    if (typeof transform === "function") {
      const bytes: unknown = await transform.call(body);
      return bytes instanceof Uint8Array ? Buffer.from(bytes) : null;
    }
  }
  return null;
}

export type { VisualSourceType };
