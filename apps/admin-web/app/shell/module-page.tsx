import type { ReactNode } from "react";
import { PageHeader } from "./page-header";
import { StatusPanel } from "./status-panel";

export function ModulePage({
  title,
  crumb,
  summary,
  children,
}: {
  title: string;
  crumb: string;
  summary: string;
  children?: ReactNode;
}) {
  return (
    <article className="module">
      <PageHeader crumb={crumb} title={title} summary={summary} />
      <div className="module-body">
        <StatusPanel state="unconfigured" title={`${title} is not configured`} message={summary} />
        {children}
      </div>
    </article>
  );
}

export function ModuleSections({
  sections,
}: {
  sections: readonly { readonly id: string; readonly title: string; readonly note: string }[];
}) {
  return (
    <div className="sections">
      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`${section.id}-title`}>
          <h2 id={`${section.id}-title`}>{section.title}</h2>
          <p>{section.note}</p>
        </section>
      ))}
    </div>
  );
}
