import type { VisualAsset, VisualSourceType } from "@brainarena/shared-types";
import type { ServiceResult } from "../result.js";

export interface PreparedUpload {
  readonly assetId: string;
  readonly uploadKey: string;
  readonly uploadUrl: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly expiresInSeconds: number;
}

export interface PublishedVariants {
  readonly phoneKey: string;
  readonly desktopKey: string;
  readonly phoneUrl: string;
  readonly desktopUrl: string;
  releaseCreated(): Promise<void>;
}

export interface MediaStore {
  prepareUpload(input: {
    readonly contentId: string;
    readonly contentType: VisualSourceType;
    readonly sizeBytes: number;
  }): Promise<ServiceResult<PreparedUpload>>;
  readUpload(input: {
    readonly contentId: string;
    readonly assetId: string;
  }): Promise<ServiceResult<{ readonly bytes: Buffer; readonly contentType: string }>>;
  publishVariants(input: {
    readonly contentId: string;
    readonly version: number;
    readonly asset: VisualAsset;
    readonly source: Buffer;
  }): Promise<ServiceResult<PublishedVariants>>;
}
