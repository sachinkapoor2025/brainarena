import type { PublishedChallenge, ZoneSlug } from "@brainarena/shared-types";
import { contentListSchema } from "@brainarena/shared-validation";
import { PersistenceRejectedError } from "../persistence-error.js";
import type {
  ChallengeCatalogueRepository,
  ContentRepository,
  PageRequest,
} from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface PlayerCataloguePage {
  readonly items: readonly PublishedChallenge[];
  readonly nextCursor: string | null;
  readonly continuation: "end" | "more";
}

const rejectedFields = [
  "status",
  "answerId",
  "authorId",
  "playerId",
  "guestId",
  "role",
  "subject",
  "points",
  "score",
  "finalScore",
  "rank",
  "seasonId",
  "assignmentId",
  "difficulty",
  "version",
] as const;

export function createPlayerCatalogueService(deps: {
  readonly content: ContentRepository;
  readonly catalogue: ChallengeCatalogueRepository;
}) {
  return {
    list(
      query: Readonly<Record<string, string | undefined>>,
      page: PageRequest,
    ): Promise<ServiceResult<PlayerCataloguePage>> {
      return listPublished(deps, query, page);
    },
  };
}

export type PlayerCatalogueService = ReturnType<typeof createPlayerCatalogueService>;

async function listPublished(
  deps: {
    readonly content: ContentRepository;
    readonly catalogue: ChallengeCatalogueRepository;
  },
  query: Readonly<Record<string, string | undefined>>,
  page: PageRequest,
): Promise<ServiceResult<PlayerCataloguePage>> {
  for (const key of Object.keys(query)) {
    if (rejectedFields.includes(key as (typeof rejectedFields)[number])) {
      if (
        key === "answerId" ||
        key === "points" ||
        key === "score" ||
        key === "finalScore" ||
        key === "rank"
      ) {
        return serviceError(
          "client_score_rejected",
          "The server keeps the answer key and the score.",
        );
      }
      if (
        key === "playerId" ||
        key === "guestId" ||
        key === "role" ||
        key === "subject" ||
        key === "authorId"
      ) {
        return serviceError("client_identity_rejected", "The server assigns identity.");
      }
      return serviceError("validation_error", "The request is not valid.");
    }
    if (key !== "zone" && key !== "q") {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  const parsed = contentListSchema.safeParse({
    ...(query.zone === undefined ? {} : { zone: query.zone }),
    ...(query.q === undefined ? {} : { q: query.q }),
  });
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const zone = parsed.data.zone;
  const title = parsed.data.q;
  let inner: string | null = null;
  if (page.cursor !== null && page.cursor !== undefined && page.cursor.length > 0) {
    const opened = openCursor(page.cursor, zone, title);
    if (opened === null) {
      return serviceError("validation_error", "The request is not valid.");
    }
    inner = opened;
  }
  try {
    const listed = await deps.content.listPage({ limit: page.limit, cursor: inner });
    const items: PublishedChallenge[] = [];
    for (const summary of listed.items) {
      const live = await deps.catalogue.findPublished(summary.id);
      if (live === null || live.publication !== "published") {
        continue;
      }
      if (zone !== undefined && live.zone !== zone) {
        continue;
      }
      const needle = title?.trim().toLocaleLowerCase();
      if (
        needle !== undefined &&
        needle.length > 0 &&
        !live.title.toLocaleLowerCase().includes(needle)
      ) {
        continue;
      }
      items.push(live);
    }
    return {
      ok: true,
      data: {
        items,
        nextCursor: listed.nextCursor === null ? null : sealCursor(zone, title, listed.nextCursor),
        continuation: listed.nextCursor === null ? "end" : "more",
      },
    };
  } catch (error) {
    if (error instanceof PersistenceRejectedError) {
      return serviceError("validation_error", "The request is not valid.");
    }
    throw error;
  }
}

function sealCursor(zone: ZoneSlug | undefined, title: string | undefined, inner: string): string {
  return Buffer.from([zone ?? "", title ?? "", inner].join("\n"), "utf8").toString("base64url");
}

function openCursor(
  cursor: string,
  zone: ZoneSlug | undefined,
  title: string | undefined,
): string | null {
  if (cursor.length > 1024) {
    return null;
  }
  let text: string;
  try {
    text = Buffer.from(cursor, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const first = text.indexOf("\n");
  const second = text.indexOf("\n", first + 1);
  if (first < 0 || second < 0) {
    return null;
  }
  const storedZone = text.slice(0, first);
  const storedTitle = text.slice(first + 1, second);
  const inner = text.slice(second + 1);
  if (storedZone !== (zone ?? "") || storedTitle !== (title ?? "") || inner.length === 0) {
    return null;
  }
  return inner;
}
