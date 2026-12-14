import type {
  AuditRecord,
  ContentSummary,
  IdempotencyRecord,
  PublishedChallenge,
} from "@brainarena/shared-types";
import { contentSummary, pageContent } from "../modules/content/summary.js";
import {
  PersistenceConflictError,
  PersistenceRejectedError,
} from "../modules/persistence-error.js";
import type {
  ContentCreateCommit,
  ContentListFilter,
  ContentNextCommit,
  ContentPublishCommit,
  ContentRecord,
  ContentRepository,
  ContentUpdateCommit,
  PageRequest,
} from "../modules/repositories.js";

export function createMemoryContentRepository(input: {
  readonly challenges: Map<string, PublishedChallenge>;
  readonly answers: Map<string, string>;
  readonly idempotency: Map<string, IdempotencyRecord>;
  readonly audit: AuditRecord[];
  readonly publishedVersions: Map<string, Map<number, ContentRecord>>;
}): ContentRepository {
  const versions = new Map<string, Map<number, ContentRecord>>();

  function bucket(id: string): Map<number, ContentRecord> {
    const existing = versions.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const created = new Map<number, ContentRecord>();
    versions.set(id, created);
    return created;
  }

  function summaries(): ContentSummary[] {
    return [...versions.keys()]
      .map((id) => latest(id))
      .filter((record): record is ContentRecord => record !== null)
      .map((record) => contentSummary(record.version))
      .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  }

  function latest(id: string): ContentRecord | null {
    const stored = versions.get(id);
    if (stored === undefined || stored.size === 0) {
      return null;
    }
    const number = Math.max(...stored.keys());
    return stored.get(number) ?? null;
  }

  function assertIdempotency(record: IdempotencyRecord): boolean {
    const existing = input.idempotency.get(record.key);
    if (existing === undefined) {
      return true;
    }
    if (
      existing.operation !== record.operation ||
      existing.requestHash !== record.requestHash ||
      existing.responseRef !== record.responseRef
    ) {
      throw new PersistenceConflictError("idempotency_conflict");
    }
    return false;
  }

  function remember(record: IdempotencyRecord, written: AuditRecord): void {
    if (!assertIdempotency(record)) {
      return;
    }
    input.idempotency.set(record.key, record);
    input.audit.push(written);
  }

  return {
    async find(id, version) {
      return (
        versions.get(id)?.get(version) ?? input.publishedVersions.get(id)?.get(version) ?? null
      );
    },
    async findLatest(id) {
      return latest(id);
    },
    async listVersions(id) {
      const stored = versions.get(id);
      if (stored === undefined) {
        return [];
      }
      return [...stored.values()].sort(
        (left, right) => left.version.version - right.version.version,
      );
    },
    async list(filter: ContentListFilter, page?: PageRequest) {
      return pageContent(summaries(), filter, page);
    },
    async listPage(page?: PageRequest) {
      const limit = page?.limit ?? 50;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new PersistenceRejectedError("The page limit must be from 1 to 100.");
      }
      const items = summaries();
      const cursor = page?.cursor ?? null;
      let start = 0;
      if (cursor !== null && cursor.length > 0) {
        const index = items.findIndex((item) => item.id === cursor);
        if (index < 0) {
          throw new PersistenceRejectedError("The page cursor is not valid.");
        }
        start = index + 1;
      }
      const slice = items.slice(start, start + limit);
      const last = slice[slice.length - 1];
      return {
        items: slice,
        nextCursor: last !== undefined && start + limit < items.length ? last.id : null,
      };
    },
    async commitCreate(commit: ContentCreateCommit) {
      if (
        versions.has(commit.record.version.id) ||
        commit.record.version.version !== 1 ||
        commit.record.revision !== 1
      ) {
        throw new PersistenceConflictError("conditional_failed");
      }
      assertIdempotency(commit.idempotency);
      bucket(commit.record.version.id).set(1, commit.record);
      remember(commit.idempotency, commit.audit);
    },
    async commitUpdate(commit: ContentUpdateCommit) {
      const stored = versions.get(commit.record.version.id)?.get(commit.record.version.version);
      const current = latest(commit.record.version.id);
      if (
        stored === undefined ||
        current === null ||
        current.version.version !== stored.version.version ||
        stored.version.status === "published" ||
        stored.version.status !== commit.previousStatus ||
        stored.revision !== commit.record.revision - 1
      ) {
        throw new PersistenceConflictError(
          stored !== undefined && stored.revision !== commit.record.revision - 1
            ? "revision_conflict"
            : "conditional_failed",
        );
      }
      bucket(commit.record.version.id).set(commit.record.version.version, commit.record);
      input.audit.push(commit.audit);
    },
    async commitNext(commit: ContentNextCommit) {
      const current = latest(commit.record.version.id);
      if (
        current === null ||
        current.version.status !== "published" ||
        current.revision !== commit.previousRevision ||
        commit.record.version.version !== current.version.version + 1 ||
        commit.record.revision !== 1 ||
        versions.get(commit.record.version.id)?.has(commit.record.version.version) === true
      ) {
        throw new PersistenceConflictError("conditional_failed");
      }
      assertIdempotency(commit.idempotency);
      bucket(commit.record.version.id).set(commit.record.version.version, commit.record);
      remember(commit.idempotency, commit.audit);
    },
    async commitPublish(commit: ContentPublishCommit) {
      const stored = versions.get(commit.record.version.id)?.get(commit.record.version.version);
      const current = latest(commit.record.version.id);
      if (
        stored === undefined ||
        current === null ||
        current.version.version !== stored.version.version ||
        stored.version.status !== "approved" ||
        stored.revision !== commit.record.revision - 1 ||
        commit.challenge.id !== commit.record.version.id ||
        commit.answerId !== commit.record.version.answerId
      ) {
        throw new PersistenceConflictError("conditional_failed");
      }
      const published = input.challenges.get(commit.challenge.id);
      if (published !== undefined && published.version > commit.challenge.version) {
        throw new PersistenceConflictError("conditional_failed");
      }
      assertIdempotency(commit.idempotency);
      input.challenges.set(commit.challenge.id, commit.challenge);
      input.answers.set(commit.challenge.id, commit.answerId);
      bucket(commit.record.version.id).set(commit.record.version.version, commit.record);
      remember(commit.idempotency, commit.audit);
    },
  };
}
