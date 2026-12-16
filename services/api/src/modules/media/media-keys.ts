const identifier = /^[A-Za-z0-9_-]{1,80}$/;

export function createAssetId(random: Buffer): string {
  return `asset${random.toString("hex")}`;
}

export function uploadObjectKey(contentId: string, assetId: string): string | null {
  if (!identifier.test(contentId) || !identifier.test(assetId)) {
    return null;
  }
  return `uploads/${contentId}/${assetId}/source`;
}

export function publishedObjectKey(
  contentId: string,
  version: number,
  assetId: string,
  variant: "phone" | "desktop",
): string | null {
  if (
    !identifier.test(contentId) ||
    !identifier.test(assetId) ||
    !Number.isInteger(version) ||
    version < 1
  ) {
    return null;
  }
  return `published/${contentId}/v${String(version)}/${assetId}/${variant}.webp`;
}

export function publicObjectUrl(cdnUrl: string, key: string): string {
  return `${cdnUrl.replace(/\/$/, "")}/${key}`;
}

export function keyReveals(key: string, label: string): boolean {
  const normalized = label.trim().toLocaleLowerCase();
  return normalized.length > 0 && key.toLocaleLowerCase().includes(normalized);
}
