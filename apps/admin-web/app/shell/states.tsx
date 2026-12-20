"use client";

import { useId } from "react";

export function AccessDenied({ reason }: { reason: string }) {
  const titleId = useId();
  return (
    <section className="denied" role="alert" aria-labelledby={titleId}>
      <span className="status-kicker">Access restricted</span>
      <h2 id={titleId}>Access denied</h2>
      <p>{reason}</p>
    </section>
  );
}
