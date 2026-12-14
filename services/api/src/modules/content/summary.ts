import type { ContentSummary, ContentVersion } from "@brainarena/shared-types";
import { PersistenceRejectedError } from "../persistence-error.js";
import type { ContentListFilter, PageRequest, PageResult } from "../repositories.js";

export function contentSummary(version: ContentVersion): ContentSummary {
  return {
    id: version.id,
    version: version.version,
    zone: version.zone,
    title: version.title,
    status: version.status,
    reviewDecision: version.review?.decision ?? null,
    authorId: version.authorId,
    updatedAt: version.updatedAt,
  };
}

export function pageContent(
  items: readonly ContentSummary[],
  filter: ContentListFilter,
  page: PageRequest | undefined,
): PageResult<ContentSummary> {
  const limit = page?.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new PersistenceRejectedError("The page limit must be from 1 to 100.");
  }
  const title = filter.title?.trim().toLocaleLowerCase();
  const filtered = items
    .filter((item) => filter.status === undefined || item.status === filter.status)
    .filter((item) => filter.zone === undefined || item.zone === filter.zone)
    .filter(
      (item) =>
        title === undefined || title.length === 0 || item.title.toLocaleLowerCase().includes(title),
    )
    .slice()
    .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  const cursor = page?.cursor ?? null;
  let start = 0;
  if (cursor !== null && cursor.length > 0) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(cursor)) {
      throw new PersistenceRejectedError("The page cursor is not valid.");
    }
    const index = filtered.findIndex((item) => item.id === cursor);
    start = index === -1 ? filtered.findIndex((item) => item.id > cursor) : index + 1;
    if (start < 0) {
      start = filtered.length;
    }
  }
  const slice = filtered.slice(start, start + limit);
  const last = slice[slice.length - 1];
  const nextCursor =
    slice.length === limit && last !== undefined && start + limit < filtered.length
      ? last.id
      : null;
  return { items: slice, nextCursor };
}
