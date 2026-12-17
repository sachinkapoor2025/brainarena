import { randomBytes } from "node:crypto";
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

interface StoredObject {
  readonly bytes: Buffer;
  readonly contentType: string;
}

export class MemoryMediaStore implements MediaStore {
  readonly objects = new Map<string, StoredObject>();
  private readonly cdnUrl: string;

  constructor(cdnUrl = "https://media.test") {
    this.cdnUrl = cdnUrl;
  }

  put(key: string, bytes: Buffer, contentType: string): void {
    this.objects.set(key, { bytes, contentType });
  }

  async prepareUpload(input: {
    readonly contentId: string;
    readonly contentType: VisualSourceType;
    readonly sizeBytes: number;
  }): Promise<ServiceResult<PreparedUpload>> {
    if (input.sizeBytes < 1 || input.sizeBytes > VISUAL_MAX_BYTES) {
      return serviceError("validation_error", "The image file size is not allowed.");
    }
    const assetId = createAssetId(randomBytes(16));
    const uploadKey = uploadObjectKey(input.contentId, assetId);
    if (uploadKey === null || !uploadKey.startsWith("uploads/")) {
      return serviceError("validation_error", "The upload path is not valid.");
    }
    return {
      ok: true,
      data: {
        assetId,
        uploadKey,
        uploadUrl: `memory://${uploadKey}`,
        headers: { "content-type": input.contentType },
        expiresInSeconds: 120,
      },
    };
  }

  async readUpload(input: {
    readonly contentId: string;
    readonly assetId: string;
  }): Promise<ServiceResult<{ readonly bytes: Buffer; readonly contentType: string }>> {
    const key = uploadObjectKey(input.contentId, input.assetId);
    if (key === null) {
      return serviceError("validation_error", "The upload path is not valid.");
    }
    const stored = this.objects.get(key);
    if (stored === undefined) {
      return serviceError("not_found", "The uploaded image was not found.");
    }
    return { ok: true, data: stored };
  }

  async publishVariants(input: {
    readonly contentId: string;
    readonly version: number;
    readonly asset: { readonly id: string; readonly uploadKey: string; readonly alt: string };
    readonly source: Buffer;
  }): Promise<ServiceResult<PublishedVariants>> {
    const expected = uploadObjectKey(input.contentId, input.asset.id);
    if (
      expected === null ||
      input.asset.uploadKey !== expected ||
      !expected.startsWith("uploads/")
    ) {
      return serviceError("validation_error", "The uploaded image does not belong to this draft.");
    }
    if (keyReveals(expected, input.asset.alt)) {
      return serviceError(
        "validation_error",
        "The image address cannot describe the scene answer.",
      );
    }
    const phoneKey = publishedObjectKey(input.contentId, input.version, input.asset.id, "phone");
    const desktopKey = publishedObjectKey(
      input.contentId,
      input.version,
      input.asset.id,
      "desktop",
    );
    if (phoneKey === null || desktopKey === null) {
      return serviceError("validation_error", "The published image path is not valid.");
    }
    const phone = this.objects.get(phoneKey);
    const desktop = this.objects.get(desktopKey);
    const created: string[] = [];
    if (phone === undefined) {
      this.objects.set(phoneKey, { bytes: Buffer.from(input.source), contentType: "image/webp" });
      created.push(phoneKey);
    }
    if (desktop === undefined) {
      this.objects.set(desktopKey, {
        bytes: Buffer.from(input.source),
        contentType: "image/webp",
      });
      created.push(desktopKey);
    }
    return {
      ok: true,
      data: {
        ...this.urls(phoneKey, desktopKey),
        releaseCreated: async () => {
          for (const key of created) {
            this.objects.delete(key);
          }
          created.length = 0;
        },
      },
    };
  }

  private urls(phoneKey: string, desktopKey: string): Omit<PublishedVariants, "releaseCreated"> {
    return {
      phoneKey,
      desktopKey,
      phoneUrl: publicObjectUrl(this.cdnUrl, phoneKey),
      desktopUrl: publicObjectUrl(this.cdnUrl, desktopKey),
    };
  }
}
