"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { adminApiFetch } from "../../src/admin-browser";
import { PageHeader } from "./page-header";
import { StatusPanel } from "./status-panel";

const zones = ["mystery", "funny", "idea-lab", "puzzle", "what-if"] as const;
const statuses = ["draft", "submitted", "approved", "published"] as const;

type Zone = (typeof zones)[number];
type Status = (typeof statuses)[number];
type Role = "super_admin" | "content_manager" | "reviewer" | "operations_manager";

interface Summary {
  id: string;
  version: number;
  zone: Zone;
  title: string;
  status: Status;
  reviewDecision: "approved" | "rejected" | null;
  authorId: string;
  updatedAt: string;
}

interface Review {
  decision: "approved" | "rejected";
  reviewerId: string;
  reason: string;
  at: string;
}

interface ChoiceOption {
  id: string;
  label: string;
  region?: { x: number; y: number; width: number; height: number };
}

interface VisualAssetFields {
  id: string;
  alt: string;
  sourceContentType: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
  uploadKey: string;
}

interface DraftStage {
  id: string;
  prompt: string;
  options: ChoiceOption[];
  answerId?: string;
  hint?: string;
}

interface Version {
  id: string;
  version: number;
  zone: Zone;
  title: string;
  answerId?: string;
  mechanic?: "choice" | "sequence" | "staged" | "visual";
  category?: "scene-investigation" | "odd-one-out" | "hidden-object" | "visual-pattern";
  asset?: VisualAssetFields;
  prompt?: string;
  instructions?: string;
  options?: ChoiceOption[];
  items?: ChoiceOption[];
  order?: string[];
  stages?: DraftStage[];
  explanation?: string;
  hints?: string[];
  status: Status;
  authorId: string;
  submittedAt: string | null;
  review: Review | null;
  publishedAt: string | null;
}

interface DraftFields {
  zone: Zone;
  title: string;
  answerId?: string;
  mechanic?: "choice" | "sequence" | "staged" | "visual";
  category?: "scene-investigation" | "odd-one-out" | "hidden-object" | "visual-pattern";
  asset?: VisualAssetFields;
  prompt?: string;
  instructions?: string;
  options?: ChoiceOption[];
  items?: ChoiceOption[];
  order?: string[];
  stages?: DraftStage[];
  explanation?: string;
  hints?: string[];
}

interface ContentRecord {
  version: Version;
  revision: number;
}

interface Catalogue {
  items: Summary[];
  nextCursor: string | null;
  viewer: { subject: string; role: Role };
}

interface Failure {
  code: string;
  message: string;
}

export function ContentStudioScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("item");
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [record, setRecord] = useState<ContentRecord | null>(null);
  const [history, setHistory] = useState<ContentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [zone, setZone] = useState("");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    const search = new URLSearchParams();
    if (status !== "") {
      search.set("status", status);
    }
    if (zone !== "") {
      search.set("zone", zone);
    }
    if (query.trim() !== "") {
      search.set("q", query.trim());
    }
    const suffix = search.size === 0 ? "" : `?${search.toString()}`;
    const listed = await studio<Catalogue>(suffix);
    if (!listed.ok) {
      setCatalogue(null);
      setRecord(null);
      setFailure(listed.error);
      setLoading(false);
      return;
    }
    setCatalogue(listed.data);
    if (selected === null) {
      setRecord(null);
      setHistory([]);
      setLoading(false);
      return;
    }
    const [detail, versions] = await Promise.all([
      studio<ContentRecord>(`/${selected}`),
      studio<ContentRecord[]>(`/${selected}/versions`),
    ]);
    if (!detail.ok) {
      setRecord(null);
      setFailure(detail.error);
      setLoading(false);
      return;
    }
    setRecord(detail.data);
    setHistory(versions.ok ? versions.data : []);
    setLoading(false);
  }, [query, selected, status, zone]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const viewer = catalogue?.viewer ?? null;
  const canDraft = viewer?.role === "content_manager" || viewer?.role === "super_admin";
  const canReview = viewer?.role === "reviewer" || viewer?.role === "super_admin";
  const canPublish = viewer?.role === "super_admin";

  async function refresh(message: string) {
    setNotice(message);
    await load();
  }

  return (
    <article className="module studio">
      <PageHeader
        crumb="Content Studio / Draft, review, approved, published"
        title="Content studio"
        summary="Drafts, review, and publishing use the stored content lifecycle. Development fixtures do not authorize this page."
      />
      <div className="module-body">
        {notice !== null ? (
          <StatusPanel state="success" title="Content updated" message={notice} />
        ) : null}
        <div className="studio-layout">
          <section className="studio-panel" aria-labelledby="catalogue-title">
            <h2 id="catalogue-title">Catalogue</h2>
            <form
              className="studio-filters"
              onSubmit={(event) => {
                event.preventDefault();
                void load();
              }}
            >
              <fieldset disabled={catalogue === null}>
                <label>
                  Status
                  <select value={status} onChange={(event) => setStatus(event.target.value)}>
                    <option value="">Any</option>
                    {statuses.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Zone
                  <select value={zone} onChange={(event) => setZone(event.target.value)}>
                    <option value="">Any</option>
                    {zones.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Title
                  <input value={query} onChange={(event) => setQuery(event.target.value)} />
                </label>
                <button type="submit">Search</button>
              </fieldset>
            </form>
            {failure !== null ? (
              <StatusPanel
                state="unavailable"
                title="Content unavailable"
                message={failure.message}
              />
            ) : null}
            {loading ? (
              <StatusPanel
                state="loading"
                title="Loading content"
                message="Reading the content service."
              />
            ) : null}
            {catalogue !== null && !loading && catalogue.items.length === 0 ? (
              <StatusPanel
                state="empty"
                title="No content is stored"
                message="The catalogue exists and returned no records."
              />
            ) : null}
            {catalogue !== null ? (
              <CatalogueList
                items={catalogue.items}
                onOpen={(id) => router.push(`/content?item=${id}`)}
              />
            ) : null}
          </section>
          <aside className="studio-panel" aria-labelledby="versions-title">
            <h2 id="versions-title">Versions</h2>
            <p className="summary">
              {catalogue === null
                ? "Version history is unavailable until the content service responds."
                : "Open a catalogue item to read its versions. No sample version is shown."}
            </p>
          </aside>
        </div>
        {canDraft && selected === null ? (
          <DraftForm
            title="Create a draft"
            submitLabel="Save draft"
            onSubmit={async (fields) => {
              const result = await studio<ContentRecord>("/", {
                method: "POST",
                body: JSON.stringify({ ...fields, idempotencyKey: idempotencyKey() }),
              });
              if (!result.ok) {
                setFailure(result.error);
                return;
              }
              router.push(`/content?item=${result.data.version.id}`);
              setNotice("Draft saved.");
            }}
          />
        ) : null}
        {record !== null && viewer !== null ? (
          <ContentDetail
            record={record}
            history={history}
            canDraft={
              canDraft &&
              (viewer.role === "super_admin" || viewer.subject === record.version.authorId)
            }
            canReview={canReview && viewer.subject !== record.version.authorId}
            canPublish={canPublish}
            onDone={(message) => void refresh(message)}
            onFailure={setFailure}
          />
        ) : null}
      </div>
    </article>
  );
}

function statusLabel(item: { status: Status; reviewDecision: Summary["reviewDecision"] }): string {
  return item.reviewDecision === "rejected" ? "Rejected" : item.status;
}

function historyLabel(item: ContentRecord): string {
  const version = item.version;
  if (version.review?.decision === "rejected") {
    const reason = version.review.reason === "" ? "" : `: ${version.review.reason}`;
    return `Version ${String(version.version)}: ${version.title} · rejected${reason}`;
  }
  const review =
    version.review === null
      ? ""
      : ` · ${version.review.decision}${version.review.reason === "" ? "" : `: ${version.review.reason}`}`;
  return `Version ${String(version.version)}: ${version.title} · ${version.status}${review}`;
}

function CatalogueList({
  items,
  onOpen,
}: {
  items: readonly Summary[];
  onOpen: (id: string) => void;
}) {
  if (items.length === 0) {
    return null;
  }
  return (
    <>
      <table className="studio-table">
        <thead>
          <tr>
            <th>Title</th>
            <th>Zone</th>
            <th>Version</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>
                <button type="button" className="text-link" onClick={() => onOpen(item.id)}>
                  {item.title}
                </button>
              </td>
              <td>{item.zone}</td>
              <td>{item.version}</td>
              <td>{statusLabel(item)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="studio-cards">
        {items.map((item) => (
          <article key={item.id}>
            <h2>{item.title}</h2>
            <p>
              {item.zone} · version {item.version} · {statusLabel(item)}
            </p>
            <button type="button" onClick={() => onOpen(item.id)}>
              Open
            </button>
          </article>
        ))}
      </div>
    </>
  );
}

function ContentDetail({
  record,
  history,
  canDraft,
  canReview,
  canPublish,
  onDone,
  onFailure,
}: {
  record: ContentRecord;
  history: readonly ContentRecord[];
  canDraft: boolean;
  canReview: boolean;
  canPublish: boolean;
  onDone: (message: string) => void;
  onFailure: (failure: Failure) => void;
}) {
  const version = record.version;
  return (
    <section className="studio-detail" aria-labelledby="content-detail-title">
      <h2 id="content-detail-title">{version.title}</h2>
      <p>
        Version {version.version} ·{" "}
        {version.review?.decision === "rejected" ? "Rejected" : version.status} · {version.zone}
      </p>
      <section className="notice" aria-labelledby="content-preview-title">
        <h2 id="content-preview-title">Preview</h2>
        <p>
          {version.title} in {version.zone}. This is the stored version. It is not a published
          challenge until a super admin publishes an approved version.
        </p>
        <p>The answer key stays on the server and is not part of the public challenge.</p>
        {version.prompt !== undefined ? <p>Question: {version.prompt}</p> : null}
        {version.instructions !== undefined ? <p>{version.instructions}</p> : null}
        {version.options?.map((option) => (
          <p key={option.id}>
            {option.label} ({option.id})
          </p>
        ))}
        {version.items?.map((item) => (
          <p key={item.id}>
            {item.label} ({item.id})
          </p>
        ))}
        {version.mechanic === "sequence" ? (
          version.order === undefined ? (
            <p>This role cannot read the stored order.</p>
          ) : (
            <p>Private order: {version.order.join(", ")}</p>
          )
        ) : version.mechanic === "visual" ? (
          <>
            <p>Category: {version.category}</p>
            <p>Alt text: {version.asset?.alt ?? "No scene image is stored yet."}</p>
            {version.answerId === undefined ? (
              <p>This role cannot read the stored answer.</p>
            ) : (
              <p>Private answer: {version.answerId}</p>
            )}
          </>
        ) : version.mechanic === "staged" ? (
          version.stages?.map((stage) => (
            <p key={stage.id}>
              {stage.prompt}{" "}
              {stage.answerId === undefined || stage.answerId.length === 0
                ? "This role cannot read the stored answer."
                : `Private answer: ${stage.answerId}`}
            </p>
          ))
        ) : version.answerId === undefined ? (
          <p>This role cannot read the stored answer id.</p>
        ) : (
          <p>Stored answer id: {version.answerId}</p>
        )}
      </section>
      {version.review !== null ? (
        <section className={version.review.decision === "rejected" ? "denied" : "notice"}>
          <h2>Review</h2>
          <p>
            {version.review.decision === "rejected" ? "Rejected" : "Approved"} by{" "}
            {version.review.reviewerId}.
          </p>
          {version.review.reason !== "" ? <p>{version.review.reason}</p> : null}
          {version.review.decision === "rejected" ? (
            <p>
              This version stays submitted. Returning a rejected version to draft is not defined.
            </p>
          ) : null}
        </section>
      ) : null}
      {version.status === "draft" && canDraft && version.mechanic === "visual" ? (
        <SceneUpload
          contentId={version.id}
          revision={record.revision}
          onDone={onDone}
          onFailure={onFailure}
        />
      ) : null}
      {version.status === "draft" && canDraft ? (
        <DraftForm
          key={record.revision}
          title="Edit draft"
          submitLabel="Save draft"
          initial={draftInitial(version)}
          onSubmit={async (fields) => {
            const result = await studio<ContentRecord>(`/${version.id}`, {
              method: "PATCH",
              body: JSON.stringify({ ...fields, revision: record.revision }),
            });
            if (!result.ok) {
              onFailure(result.error);
              return;
            }
            onDone("Draft saved.");
          }}
        />
      ) : null}
      {version.status === "draft" && canDraft ? (
        <button
          type="button"
          onClick={() =>
            void run(
              `/${version.id}/submit`,
              { revision: record.revision },
              "Submitted for review.",
              onDone,
              onFailure,
            )
          }
        >
          Submit for review
        </button>
      ) : null}
      {version.status === "submitted" && version.review === null && canReview ? (
        <ReviewForm
          onApprove={(reason) =>
            void run(
              `/${version.id}/approve`,
              { revision: record.revision, ...(reason === "" ? {} : { reason }) },
              "Content approved.",
              onDone,
              onFailure,
            )
          }
          onReject={(reason) =>
            void run(
              `/${version.id}/reject`,
              { revision: record.revision, reason },
              "Rejection recorded.",
              onDone,
              onFailure,
            )
          }
        />
      ) : null}
      {version.status === "approved" && canPublish ? (
        <button
          type="button"
          onClick={() =>
            void run(
              `/${version.id}/publish`,
              { revision: record.revision, idempotencyKey: idempotencyKey() },
              "Content published.",
              onDone,
              onFailure,
            )
          }
        >
          Publish
        </button>
      ) : null}
      {version.status === "published" && canDraft ? (
        <DraftForm
          key={`next-${String(record.revision)}`}
          title="Open the next version"
          submitLabel="Open draft"
          initial={draftInitial(version)}
          onSubmit={async (fields) => {
            const result = await studio<ContentRecord>(`/${version.id}/versions`, {
              method: "POST",
              body: JSON.stringify({
                ...fields,
                revision: record.revision,
                idempotencyKey: idempotencyKey(),
              }),
            });
            if (!result.ok) {
              onFailure(result.error);
              return;
            }
            onDone("A new draft version was opened. The published version was not changed.");
          }}
        />
      ) : null}
      <section aria-labelledby="content-history-title">
        <h2 id="content-history-title">Version history</h2>
        {history.length === 0 ? <p>No versions are stored.</p> : null}
        <ol className="studio-history">
          {history.map((item) => (
            <li key={item.version.version}>{historyLabel(item)}</li>
          ))}
        </ol>
      </section>
    </section>
  );
}

function draftInitial(version: Version): DraftFields {
  return {
    zone: version.zone,
    title: version.title,
    answerId: version.answerId ?? "",
    ...(version.mechanic === "choice"
      ? {
          mechanic: "choice" as const,
          prompt: version.prompt,
          options: version.options,
          explanation: version.explanation,
          hints: version.hints,
        }
      : {}),
    ...(version.mechanic === "sequence"
      ? {
          mechanic: "sequence" as const,
          prompt: version.prompt,
          instructions: version.instructions,
          items: version.items,
          order: version.order,
          explanation: version.explanation,
          hints: version.hints,
        }
      : {}),
    ...(version.mechanic === "staged"
      ? {
          mechanic: "staged" as const,
          prompt: version.prompt,
          stages: version.stages,
          explanation: version.explanation,
        }
      : {}),
    ...(version.mechanic === "visual"
      ? {
          mechanic: "visual" as const,
          category: version.category,
          prompt: version.prompt,
          options: version.options,
          asset: version.asset,
          explanation: version.explanation,
          hints: version.hints,
        }
      : {}),
  };
}

function DraftForm({
  title,
  submitLabel,
  initial,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  initial?: DraftFields;
  onSubmit: (fields: DraftFields) => Promise<void>;
}) {
  const [zone, setZone] = useState<Zone>(initial?.zone ?? "mystery");
  const [mechanic, setMechanic] = useState<"token" | "choice" | "sequence" | "staged" | "visual">(
    initial?.mechanic === "choice" ||
      initial?.mechanic === "sequence" ||
      initial?.mechanic === "staged" ||
      initial?.mechanic === "visual"
      ? initial.mechanic
      : "token",
  );
  const [category, setCategory] = useState<
    "scene-investigation" | "odd-one-out" | "hidden-object" | "visual-pattern"
  >(initial?.category ?? "odd-one-out");
  const [draftTitle, setDraftTitle] = useState(initial?.title ?? "");
  const [answerId, setAnswerId] = useState(initial?.answerId ?? "");
  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [explanation, setExplanation] = useState(initial?.explanation ?? "");
  const [hintOne, setHintOne] = useState(initial?.hints?.[0] ?? "");
  const [hintTwo, setHintTwo] = useState(initial?.hints?.[1] ?? "");
  const [options, setOptions] = useState<ChoiceOption[]>(
    initial?.options !== undefined && initial.options.length >= 2
      ? initial.options.map((option) => ({ ...option }))
      : [
          { id: "", label: "" },
          { id: "", label: "" },
        ],
  );
  const [items, setItems] = useState<ChoiceOption[]>(
    initial?.items !== undefined && initial.items.length >= 2
      ? initial.items.map((item) => ({ ...item }))
      : [
          { id: "", label: "" },
          { id: "", label: "" },
        ],
  );
  const [order, setOrder] = useState<string[]>(initial?.order ?? []);
  const [stages, setStages] = useState<DraftStage[]>(
    initial?.stages !== undefined && initial.stages.length >= 3
      ? initial.stages.map((stage) => ({
          ...stage,
          hint: stage.hint ?? "",
          options: stage.options.map((option) => ({ ...option })),
        }))
      : [blankStage(), blankStage(), blankStage()],
  );
  function updateVisualRegion(index: number, key: "x" | "y" | "width" | "height", raw: string) {
    setOptions(
      options.map((option, optionIndex) => {
        if (optionIndex !== index) {
          return option;
        }
        const current = option.region ?? { x: 0, y: 0, width: 0, height: 0 };
        const next = raw.trim().length === 0 ? undefined : Number(raw);
        const region = { ...current, [key]: next ?? 0 };
        const empty = raw.trim().length === 0 && option.region === undefined;
        return empty ? option : { ...option, region };
      }),
    );
  }
  return (
    <form
      className="studio-form"
      onSubmit={(event) => {
        event.preventDefault();
        const hints = [hintOne.trim(), hintTwo.trim()].filter((hint) => hint.length > 0);
        if (mechanic === "token") {
          void onSubmit({ zone, title: draftTitle, answerId });
          return;
        }
        if (mechanic === "visual") {
          void onSubmit({
            mechanic: "visual",
            zone,
            title: draftTitle,
            category,
            answerId,
            prompt,
            options: options.map((option) => ({
              id: option.id,
              label: option.label,
              ...(option.region !== undefined && option.region.width > 0 && option.region.height > 0
                ? { region: option.region }
                : {}),
            })),
            ...(initial?.asset === undefined ? {} : { asset: initial.asset }),
            explanation,
            ...(hints.length > 0 ? { hints } : {}),
          });
          return;
        }
        if (mechanic === "staged") {
          void onSubmit({
            mechanic: "staged",
            zone,
            title: draftTitle,
            prompt,
            stages: stages.map((stage) => ({
              id: stage.id,
              prompt: stage.prompt,
              options: stage.options,
              answerId: stage.answerId,
              ...(stage.hint !== undefined && stage.hint.trim().length > 0
                ? { hint: stage.hint.trim() }
                : {}),
            })),
            explanation,
          });
          return;
        }
        if (mechanic === "sequence") {
          void onSubmit({
            mechanic: "sequence",
            zone,
            title: draftTitle,
            prompt,
            ...(instructions.trim().length > 0 ? { instructions: instructions.trim() } : {}),
            items,
            order: sequenceOrder(items, order),
            explanation,
            ...(hints.length > 0 ? { hints } : {}),
          });
          return;
        }
        void onSubmit({
          mechanic: "choice",
          zone,
          title: draftTitle,
          answerId,
          prompt,
          options,
          explanation,
          ...(hints.length > 0 ? { hints } : {}),
        });
      }}
    >
      <h2>{title}</h2>
      <label>
        Mechanic
        <select
          value={mechanic}
          onChange={(event) => {
            const value = event.target.value;
            setMechanic(
              value === "choice" || value === "sequence" || value === "staged" || value === "visual"
                ? value
                : "token",
            );
          }}
        >
          <option value="token">Answer id</option>
          <option value="choice">Multiple choice</option>
          <option value="sequence">Sequence ordering</option>
          <option value="staged">Staged challenge</option>
          <option value="visual">Visual puzzle</option>
        </select>
      </label>
      <label>
        Zone
        <select value={zone} onChange={(event) => setZone(event.target.value as Zone)}>
          {zones.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label>
        Title
        <input
          value={draftTitle}
          onChange={(event) => setDraftTitle(event.target.value)}
          required
        />
      </label>
      {mechanic === "visual" ? (
        <>
          <label>
            Category
            <select
              value={category}
              onChange={(event) =>
                setCategory(
                  event.target.value as
                    "scene-investigation" | "odd-one-out" | "hidden-object" | "visual-pattern",
                )
              }
            >
              <option value="scene-investigation">Scene investigation</option>
              <option value="odd-one-out">Odd one out</option>
              <option value="hidden-object">Hidden object</option>
              <option value="visual-pattern">Visual pattern</option>
            </select>
          </label>
          <label>
            Prompt
            <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} required />
          </label>
          <p>
            {initial?.asset === undefined
              ? "Save the draft, then upload the scene image. The upload stays private until publication."
              : `Scene stored. Alt text: ${initial.asset.alt}`}
          </p>
          {options.map((option, index) => (
            <fieldset key={index}>
              <legend>Option {index + 1}</legend>
              <label>
                Option id
                <input
                  value={option.id}
                  onChange={(event) =>
                    setOptions(
                      options.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, id: event.target.value } : item,
                      ),
                    )
                  }
                  required
                />
              </label>
              <label>
                Label
                <input
                  value={option.label}
                  onChange={(event) =>
                    setOptions(
                      options.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, label: event.target.value } : item,
                      ),
                    )
                  }
                  required
                />
              </label>
              <label>
                <input
                  type="radio"
                  name="visual-answer"
                  checked={answerId === option.id && option.id.length > 0}
                  onChange={() => setAnswerId(option.id)}
                />
                Correct answer
              </label>
              <label>
                Region x
                <input
                  value={option.region?.x ?? ""}
                  onChange={(event) => updateVisualRegion(index, "x", event.target.value)}
                />
              </label>
              <label>
                Region y
                <input
                  value={option.region?.y ?? ""}
                  onChange={(event) => updateVisualRegion(index, "y", event.target.value)}
                />
              </label>
              <label>
                Region width
                <input
                  value={option.region?.width ?? ""}
                  onChange={(event) => updateVisualRegion(index, "width", event.target.value)}
                />
              </label>
              <label>
                Region height
                <input
                  value={option.region?.height ?? ""}
                  onChange={(event) => updateVisualRegion(index, "height", event.target.value)}
                />
              </label>
              {options.length > 2 ? (
                <button
                  type="button"
                  onClick={() => {
                    const next = options.filter((_, optionIndex) => optionIndex !== index);
                    setOptions(next);
                    if (answerId === option.id) {
                      setAnswerId("");
                    }
                  }}
                >
                  Remove option
                </button>
              ) : null}
            </fieldset>
          ))}
          {options.length < 8 ? (
            <button type="button" onClick={() => setOptions([...options, { id: "", label: "" }])}>
              Add option
            </button>
          ) : null}
          <label>
            Hint 1
            <input value={hintOne} onChange={(event) => setHintOne(event.target.value)} />
          </label>
          <label>
            Hint 2
            <input value={hintTwo} onChange={(event) => setHintTwo(event.target.value)} />
          </label>
          <label>
            Explanation
            <textarea
              value={explanation}
              onChange={(event) => setExplanation(event.target.value)}
              required
            />
          </label>
        </>
      ) : mechanic === "staged" ? (
        <>
          <label>
            Overall prompt
            <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} required />
          </label>
          {stages.map((stage, stageIndex) => (
            <fieldset key={stageIndex}>
              <legend>Stage {stageIndex + 1}</legend>
              <label>
                Stage id
                <input
                  value={stage.id}
                  onChange={(event) =>
                    updateStage(stageIndex, { ...stage, id: event.target.value })
                  }
                  required
                />
              </label>
              <label>
                Stage prompt
                <textarea
                  value={stage.prompt}
                  onChange={(event) =>
                    updateStage(stageIndex, { ...stage, prompt: event.target.value })
                  }
                  required
                />
              </label>
              {stage.options.map((option, optionIndex) => (
                <fieldset key={optionIndex}>
                  <legend>Option {optionIndex + 1}</legend>
                  <label>
                    Option id
                    <input
                      value={option.id}
                      onChange={(event) =>
                        updateStageOption(stageIndex, optionIndex, {
                          ...option,
                          id: event.target.value,
                        })
                      }
                      required
                    />
                  </label>
                  <label>
                    Label
                    <input
                      value={option.label}
                      onChange={(event) =>
                        updateStageOption(stageIndex, optionIndex, {
                          ...option,
                          label: event.target.value,
                        })
                      }
                      required
                    />
                  </label>
                  <label>
                    <input
                      type="radio"
                      name={`${title}-stage-${String(stageIndex)}-correct`}
                      checked={stage.answerId === option.id && option.id.length > 0}
                      onChange={() => updateStage(stageIndex, { ...stage, answerId: option.id })}
                    />
                    Correct option
                  </label>
                  <button
                    type="button"
                    disabled={optionIndex === 0}
                    onClick={() => moveStageOption(stageIndex, optionIndex, optionIndex - 1)}
                  >
                    Earlier
                  </button>
                  <button
                    type="button"
                    disabled={optionIndex === stage.options.length - 1}
                    onClick={() => moveStageOption(stageIndex, optionIndex, optionIndex + 1)}
                  >
                    Later
                  </button>
                  {stage.options.length > 2 ? (
                    <button
                      type="button"
                      onClick={() => removeStageOption(stageIndex, optionIndex)}
                    >
                      Remove option
                    </button>
                  ) : null}
                </fieldset>
              ))}
              {stage.options.length < 6 ? (
                <button type="button" onClick={() => addStageOption(stageIndex)}>
                  Add option
                </button>
              ) : null}
              <label>
                Stage hint
                <input
                  value={stage.hint ?? ""}
                  onChange={(event) =>
                    updateStage(stageIndex, { ...stage, hint: event.target.value })
                  }
                />
              </label>
              <button
                type="button"
                disabled={stageIndex === 0}
                onClick={() => moveStage(stageIndex, stageIndex - 1)}
              >
                Earlier stage
              </button>
              <button
                type="button"
                disabled={stageIndex === stages.length - 1}
                onClick={() => moveStage(stageIndex, stageIndex + 1)}
              >
                Later stage
              </button>
              {stages.length > 3 ? (
                <button type="button" onClick={() => removeStage(stageIndex)}>
                  Remove stage
                </button>
              ) : null}
            </fieldset>
          ))}
          {stages.length < 8 ? (
            <button type="button" onClick={() => setStages([...stages, blankStage()])}>
              Add stage
            </button>
          ) : null}
          <label>
            Explanation
            <textarea
              value={explanation}
              onChange={(event) => setExplanation(event.target.value)}
              required
            />
          </label>
        </>
      ) : mechanic === "sequence" ? (
        <>
          <label>
            Prompt
            <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} required />
          </label>
          <label>
            Instructions
            <textarea
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
            />
          </label>
          {items.map((item, index) => (
            <fieldset key={index}>
              <legend>Item {index + 1}</legend>
              <label>
                Item id
                <input
                  value={item.id}
                  onChange={(event) => updateItem(index, { ...item, id: event.target.value })}
                  required
                />
              </label>
              <label>
                Label
                <input
                  value={item.label}
                  onChange={(event) => updateItem(index, { ...item, label: event.target.value })}
                  required
                />
              </label>
              {items.length > 2 ? (
                <button type="button" onClick={() => removeItem(index)}>
                  Remove item
                </button>
              ) : null}
            </fieldset>
          ))}
          {items.length < 8 ? (
            <button type="button" onClick={() => setItems([...items, { id: "", label: "" }])}>
              Add item
            </button>
          ) : null}
          <fieldset>
            <legend>Correct order</legend>
            {sequenceOrder(items, order).map((itemId, index, arranged) => (
              <p key={`${itemId}-${String(index)}`}>
                {String(index + 1)}. {items.find((item) => item.id === itemId)?.label || itemId}
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => movePrivateOrder(arranged, index, index - 1)}
                >
                  Earlier
                </button>
                <button
                  type="button"
                  disabled={index === arranged.length - 1}
                  onClick={() => movePrivateOrder(arranged, index, index + 1)}
                >
                  Later
                </button>
              </p>
            ))}
          </fieldset>
          <label>
            Explanation
            <textarea
              value={explanation}
              onChange={(event) => setExplanation(event.target.value)}
              required
            />
          </label>
          <label>
            Hint 1
            <input value={hintOne} onChange={(event) => setHintOne(event.target.value)} />
          </label>
          <label>
            Hint 2
            <input value={hintTwo} onChange={(event) => setHintTwo(event.target.value)} />
          </label>
        </>
      ) : mechanic === "choice" ? (
        <>
          <label>
            Question
            <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} required />
          </label>
          {options.map((option, index) => (
            <fieldset key={index}>
              <legend>Option {index + 1}</legend>
              <label>
                Option id
                <input
                  value={option.id}
                  onChange={(event) => updateOption(index, { ...option, id: event.target.value })}
                  required
                />
              </label>
              <label>
                Label
                <input
                  value={option.label}
                  onChange={(event) =>
                    updateOption(index, { ...option, label: event.target.value })
                  }
                  required
                />
              </label>
              <label>
                <input
                  type="radio"
                  name={`${title}-correct`}
                  checked={answerId === option.id && option.id.length > 0}
                  onChange={() => setAnswerId(option.id)}
                />
                Correct answer
              </label>
              {options.length > 2 ? (
                <button type="button" onClick={() => removeOption(index)}>
                  Remove option
                </button>
              ) : null}
            </fieldset>
          ))}
          {options.length < 8 ? (
            <button type="button" onClick={() => setOptions([...options, { id: "", label: "" }])}>
              Add option
            </button>
          ) : null}
          <label>
            Explanation
            <textarea
              value={explanation}
              onChange={(event) => setExplanation(event.target.value)}
              required
            />
          </label>
          <label>
            Hint 1
            <input value={hintOne} onChange={(event) => setHintOne(event.target.value)} />
          </label>
          <label>
            Hint 2
            <input value={hintTwo} onChange={(event) => setHintTwo(event.target.value)} />
          </label>
        </>
      ) : (
        <label>
          Answer id
          <input value={answerId} onChange={(event) => setAnswerId(event.target.value)} required />
        </label>
      )}
      <button type="submit">{submitLabel}</button>
    </form>
  );

  function updateOption(index: number, next: ChoiceOption): void {
    const current = options[index];
    if (current !== undefined && current.id === answerId) {
      setAnswerId(next.id);
    }
    setOptions(options.map((option, optionIndex) => (optionIndex === index ? next : option)));
  }

  function removeOption(index: number): void {
    const removed = options[index];
    if (removed !== undefined && removed.id === answerId) {
      setAnswerId("");
    }
    setOptions(options.filter((_, optionIndex) => optionIndex !== index));
  }

  function updateItem(index: number, next: ChoiceOption): void {
    const current = items[index];
    setItems(items.map((item, itemIndex) => (itemIndex === index ? next : item)));
    if (current !== undefined && current.id !== next.id) {
      setOrder(
        sequenceOrder(items, order).map((itemId) => (itemId === current.id ? next.id : itemId)),
      );
    }
  }

  function removeItem(index: number): void {
    const removed = items[index];
    setItems(items.filter((_, itemIndex) => itemIndex !== index));
    if (removed !== undefined) {
      setOrder(order.filter((itemId) => itemId !== removed.id));
    }
  }

  function updateStage(index: number, next: DraftStage): void {
    setStages(stages.map((stage, stageIndex) => (stageIndex === index ? next : stage)));
  }

  function updateStageOption(stageIndex: number, optionIndex: number, next: ChoiceOption): void {
    const stage = stages[stageIndex];
    if (stage === undefined) {
      return;
    }
    updateStage(stageIndex, {
      ...stage,
      options: stage.options.map((option, index) => (index === optionIndex ? next : option)),
    });
  }

  function addStageOption(stageIndex: number): void {
    const stage = stages[stageIndex];
    if (stage === undefined || stage.options.length >= 6) {
      return;
    }
    updateStage(stageIndex, { ...stage, options: [...stage.options, { id: "", label: "" }] });
  }

  function removeStageOption(stageIndex: number, optionIndex: number): void {
    const stage = stages[stageIndex];
    if (stage === undefined || stage.options.length <= 2) {
      return;
    }
    const removed = stage.options[optionIndex];
    updateStage(stageIndex, {
      ...stage,
      options: stage.options.filter((_, index) => index !== optionIndex),
      ...(removed !== undefined && stage.answerId === removed.id ? { answerId: "" } : {}),
    });
  }

  function moveStageOption(stageIndex: number, from: number, to: number): void {
    const stage = stages[stageIndex];
    if (stage === undefined || to < 0 || to >= stage.options.length) {
      return;
    }
    const options = [...stage.options];
    const [option] = options.splice(from, 1);
    if (option === undefined) {
      return;
    }
    options.splice(to, 0, option);
    updateStage(stageIndex, { ...stage, options });
  }

  function moveStage(from: number, to: number): void {
    if (to < 0 || to >= stages.length) {
      return;
    }
    const next = [...stages];
    const [stage] = next.splice(from, 1);
    if (stage === undefined) {
      return;
    }
    next.splice(to, 0, stage);
    setStages(next);
  }

  function removeStage(index: number): void {
    if (stages.length <= 3) {
      return;
    }
    setStages(stages.filter((_, stageIndex) => stageIndex !== index));
  }

  function movePrivateOrder(arranged: readonly string[], from: number, to: number): void {
    const next = [...arranged];
    const [itemId] = next.splice(from, 1);
    if (itemId === undefined) {
      return;
    }
    next.splice(to, 0, itemId);
    setOrder(next);
  }
}

function blankStage(): DraftStage {
  return {
    id: "",
    prompt: "",
    options: [
      { id: "", label: "" },
      { id: "", label: "" },
    ],
    answerId: "",
    hint: "",
  };
}

function sequenceOrder(items: readonly ChoiceOption[], order: readonly string[]): string[] {
  const ids = items.map((item) => item.id).filter((itemId) => itemId.length > 0);
  const unique = order.filter(
    (itemId, index) => ids.includes(itemId) && order.indexOf(itemId) === index,
  );
  for (const itemId of ids) {
    if (!unique.includes(itemId)) {
      unique.push(itemId);
    }
  }
  return unique;
}

function ReviewForm({
  onApprove,
  onReject,
}: {
  onApprove: (reason: string) => void;
  onReject: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <form
      className="studio-form"
      onSubmit={(event) => {
        event.preventDefault();
        onApprove(reason.trim());
      }}
    >
      <h2>Review</h2>
      <label>
        Reason
        <textarea value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <button type="submit">Approve</button>
      <button type="button" onClick={() => onReject(reason.trim())}>
        Reject
      </button>
    </form>
  );
}

async function run(
  path: string,
  body: unknown,
  message: string,
  onDone: (message: string) => void,
  onFailure: (failure: Failure) => void,
) {
  const result = await studio<ContentRecord>(path, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!result.ok) {
    onFailure(result.error);
    return;
  }
  onDone(message);
}

function SceneUpload({
  contentId,
  revision,
  onDone,
  onFailure,
}: {
  contentId: string;
  revision: number;
  onDone: (message: string) => void;
  onFailure: (failure: Failure) => void;
}) {
  const [alt, setAlt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="studio-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (file === null) {
          onFailure({ code: "validation_error", message: "Choose a JPEG, PNG, or WebP scene." });
          return;
        }
        const contentType = file.type;
        if (
          contentType !== "image/jpeg" &&
          contentType !== "image/png" &&
          contentType !== "image/webp"
        ) {
          onFailure({ code: "validation_error", message: "Choose a JPEG, PNG, or WebP scene." });
          return;
        }
        setBusy(true);
        void (async () => {
          const prepared = await studio<{
            assetId: string;
            uploadUrl: string;
            headers: Record<string, string>;
          }>(`/${contentId}/assets`, {
            method: "POST",
            body: JSON.stringify({ contentType, sizeBytes: file.size }),
          });
          if (!prepared.ok) {
            setBusy(false);
            onFailure(prepared.error);
            return;
          }
          const uploaded = await fetch(prepared.data.uploadUrl, {
            method: "PUT",
            headers: prepared.data.headers,
            body: file,
          });
          if (!uploaded.ok) {
            setBusy(false);
            onFailure({ code: "validation_error", message: "The scene upload was rejected." });
            return;
          }
          const completed = await studio<ContentRecord>(`/${contentId}/assets`, {
            method: "POST",
            body: JSON.stringify({ assetId: prepared.data.assetId, alt, revision }),
          });
          setBusy(false);
          if (!completed.ok) {
            onFailure(completed.error);
            return;
          }
          onDone("Scene image stored. It stays private until publication.");
        })();
      }}
    >
      <h2>Scene image</h2>
      <p>The file stays in a private upload until a super admin publishes this version.</p>
      <label>
        Alt text
        <textarea value={alt} onChange={(event) => setAlt(event.target.value)} required />
      </label>
      <label>
        Image file
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          required
        />
      </label>
      <button type="submit" disabled={busy}>
        Upload scene
      </button>
    </form>
  );
}

async function studio<T>(
  path: string,
  init?: RequestInit,
): Promise<{ ok: true; data: T } | { ok: false; error: Failure }> {
  try {
    const response = await adminApiFetch(`/api/content${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...init?.headers },
    });
    const body = (await response.json()) as { ok: boolean; data?: T; error?: Failure };
    if (!body.ok || body.data === undefined) {
      return {
        ok: false,
        error: body.error ?? {
          code: "validation_error",
          message: "The content service is unavailable.",
        },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The content service is unavailable." },
    };
  }
}

function idempotencyKey(): string {
  return crypto.randomUUID().replaceAll("-", "");
}
