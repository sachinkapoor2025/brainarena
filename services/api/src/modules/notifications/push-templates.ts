import type { PushCategory } from "@brainarena/shared-types";

const templates = {
  security_alert: { category: "security", title: "Security notice" },
  engagement_notice: { category: "engagement", title: "BrainArena" },
  daily_case: { category: "daily_case", title: "New daily case" },
  promotional_notice: { category: "promotional", title: "BrainArena" },
} as const;

export function renderPushTemplate(
  category: PushCategory,
  templateId: string,
  templateData: Readonly<Record<string, string>>,
): { readonly title: string; readonly body: string } | "invalid_template" | "invalid_job" {
  const template = templates[templateId as keyof typeof templates];
  if (template === undefined) {
    return "invalid_template";
  }
  if (template.category !== category) {
    return "invalid_job";
  }
  const summary = templateData.summary;
  if (summary === undefined || summary.trim().length === 0 || summary.length > 180) {
    return "invalid_job";
  }
  return { title: template.title, body: summary };
}
