"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { adminApiFetch } from "../../src/admin-browser";
import { PageHeader } from "./page-header";
import { StatusPanel } from "./status-panel";

interface DefinitionCatalogue {
  items: [];
  nextCursor: null;
  available: false;
  reason: string;
}

interface Award {
  definitionId: string;
  playerId: string;
  awardedAt: string;
  source: "server";
}

interface AwardHistory {
  playerId: string;
  items: Award[];
  nextCursor: string | null;
}

interface MasteryZone {
  slug: string;
  name: string;
  thresholds: null;
}

interface MasteryManagement {
  zones: MasteryZone[];
  jobs: [];
  available: false;
  reason: string;
}

interface Failure {
  code: string;
  message: string;
}

export function AchievementManagementScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const query = params.get("q") ?? "";
  const player = params.get("player") ?? "";
  const selected = params.get("award");
  const [catalogue, setCatalogue] = useState<DefinitionCatalogue | null>(null);
  const [history, setHistory] = useState<AwardHistory | null>(null);
  const [mastery, setMastery] = useState<MasteryManagement | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [awardFailure, setAwardFailure] = useState<Failure | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    setAwardFailure(null);
    const search = new URLSearchParams();
    if (query.trim() !== "") {
      search.set("q", query.trim());
    }
    const suffix = search.size === 0 ? "" : `?${search.toString()}`;
    const [catalogueResult, masteryResult] = await Promise.all([
      achievements<DefinitionCatalogue>(`/definitions${suffix}`),
      achievements<MasteryManagement>("/mastery"),
    ]);
    const failed = [catalogueResult, masteryResult].find((result) => !result.ok);
    if (failed !== undefined && !failed.ok) {
      setCatalogue(null);
      setMastery(null);
      setHistory(null);
      setFailure(failed.error);
      setLoading(false);
      return;
    }
    if (!catalogueResult.ok || !masteryResult.ok) {
      return;
    }
    setCatalogue(catalogueResult.data);
    setMastery(masteryResult.data);
    if (player.trim() === "") {
      setHistory(null);
      setLoading(false);
      return;
    }
    const awards = await achievements<AwardHistory>(
      `/awards?playerId=${encodeURIComponent(player.trim())}`,
    );
    if (!awards.ok) {
      setHistory(null);
      setAwardFailure(awards.error);
      setLoading(false);
      return;
    }
    setHistory(awards.data);
    setLoading(false);
  }, [player, query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function replace(next: Record<string, string>) {
    const search = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value === "") {
        search.delete(key);
      } else {
        search.set(key, value);
      }
    }
    const suffix = search.size === 0 ? "" : `?${search.toString()}`;
    router.push(`/achievements${suffix}`);
  }

  const opened =
    history === null || selected === null
      ? null
      : (history.items.find((item) => item.definitionId === selected) ?? null);

  return (
    <article className="module studio">
      <PageHeader
        crumb="Content / Achievements"
        title="Achievements"
        summary="Definitions, player awards, and mastery use stored records. Development fixtures do not authorize this page. Trophy art from the player shelf is not a stored definition."
      />
      <div className="module-body">
        {failure !== null && catalogue === null ? (
          <section className="studio-panel" aria-labelledby="catalogue-title">
            <h2 id="catalogue-title">Catalogue</h2>
            <StatusPanel
              state="unavailable"
              title="Achievements unavailable"
              message={failure.message}
            />
          </section>
        ) : null}
        {loading ? (
          <StatusPanel
            state="loading"
            title="Loading achievements"
            message="Reading the achievement service."
          />
        ) : null}
        {catalogue !== null ? (
          <section aria-labelledby="catalogue-title">
            <h2 id="catalogue-title">Catalogue</h2>
            <p>{catalogue.reason}</p>
            <form
              key={query}
              className="studio-filters"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                replace({ q: String(data.get("q") ?? ""), award: "" });
              }}
            >
              <label>
                Title
                <input name="q" defaultValue={query} />
              </label>
              <button type="submit">Search</button>
            </form>
            {catalogue.items.length === 0 ? (
              <p className="notice">No achievement definition is stored.</p>
            ) : null}
          </section>
        ) : null}
        <section aria-labelledby="awards-title">
          <h2 id="awards-title">Player awards</h2>
          <p>
            Lookup is read-only. A server-issued award cannot be granted, edited, or deleted here.
          </p>
          <form
            key={player}
            className="studio-filters"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              replace({ player: String(data.get("playerId") ?? "").trim(), award: "" });
            }}
          >
            <label>
              Player id
              <input name="playerId" defaultValue={player} required />
            </label>
            <button type="submit">Look up</button>
          </form>
          {awardFailure !== null ? (
            <p className="denied" role="alert">
              {awardFailure.message}
            </p>
          ) : null}
          {history !== null && history.items.length === 0 ? (
            <StatusPanel
              state="empty"
              title="No award is stored"
              message="The award history exists for that player and returned no records."
            />
          ) : null}
          {history !== null && history.items.length > 0 ? (
            <>
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Definition</th>
                    <th>Awarded</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {history.items.map((item) => (
                    <tr key={item.definitionId}>
                      <td>
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => replace({ award: item.definitionId })}
                        >
                          {item.definitionId}
                        </button>
                      </td>
                      <td>{item.awardedAt}</td>
                      <td>{item.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="studio-cards">
                {history.items.map((item) => (
                  <article key={item.definitionId}>
                    <h2>{item.definitionId}</h2>
                    <p>
                      {item.awardedAt} · {item.source}
                    </p>
                    <button type="button" onClick={() => replace({ award: item.definitionId })}>
                      Open
                    </button>
                  </article>
                ))}
              </div>
            </>
          ) : null}
          {selected !== null && history !== null && opened === null ? (
            <p className="notice">That award is not in the stored page.</p>
          ) : null}
          {opened !== null ? (
            <section className="studio-detail" aria-labelledby="award-detail-title">
              <h2 id="award-detail-title">{opened.definitionId}</h2>
              <p>
                Player {opened.playerId} · {opened.awardedAt} · {opened.source}
              </p>
              <p>No definition version is stored. The award was issued by the server.</p>
            </section>
          ) : null}
        </section>
        {mastery !== null ? (
          <section aria-labelledby="mastery-title">
            <h2 id="mastery-title">Mastery recalculation</h2>
            <p>Thresholds are unset. Puzzle and What If numbers are not invented.</p>
            <p>
              Ranked-award counts are stored on the player. This page does not calculate a mastery
              level or a percentage.
            </p>
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Zone</th>
                  <th>Slug</th>
                  <th>Thresholds</th>
                </tr>
              </thead>
              <tbody>
                {mastery.zones.map((zone) => (
                  <tr key={zone.slug}>
                    <td>{zone.name}</td>
                    <td>{zone.slug}</td>
                    <td>Unset</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="studio-cards">
              {mastery.zones.map((zone) => (
                <article key={zone.slug}>
                  <h2>{zone.name}</h2>
                  <p>{zone.slug} · thresholds unset</p>
                </article>
              ))}
            </div>
            {mastery.jobs.length === 0 ? (
              <p className="notice">No recalculation job is stored.</p>
            ) : null}
            <p>{mastery.reason}</p>
          </section>
        ) : null}
      </div>
    </article>
  );
}

async function achievements<T>(
  path: string,
): Promise<{ ok: true; data: T } | { ok: false; error: Failure }> {
  try {
    const response = await adminApiFetch(`/api/achievements${path}`, {
      headers: { "content-type": "application/json" },
    });
    const body = (await response.json()) as { ok: boolean; data?: T; error?: Failure };
    if (!body.ok || body.data === undefined) {
      return {
        ok: false,
        error: body.error ?? {
          code: "validation_error",
          message: "The achievement service is unavailable.",
        },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The achievement service is unavailable." },
    };
  }
}
