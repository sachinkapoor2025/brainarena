import { emailTemplateIds, type EmailTemplateId } from "@brainarena/shared-types";

export interface RenderedEmail {
  readonly subject: string;
  readonly text: string;
}

export function isApprovedEmailTemplate(templateId: string): templateId is EmailTemplateId {
  return emailTemplateIds.some((id) => id === templateId);
}

export function renderEmailTemplate(
  templateId: string,
  templateData: Readonly<Record<string, string>>,
): RenderedEmail | "invalid_template" | "invalid_job" {
  if (!isApprovedEmailTemplate(templateId)) {
    return "invalid_template";
  }
  if (templateId === "welcome") {
    return renderWelcome(templateData);
  }
  return "invalid_template";
}

function isDisplayName(value: string): boolean {
  if (value.length < 2 || value.length > 32) {
    return false;
  }
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) {
      return false;
    }
  }
  return true;
}

function renderWelcome(
  templateData: Readonly<Record<string, string>>,
): RenderedEmail | "invalid_job" {
  const keys = Object.keys(templateData);
  const displayName = templateData["displayName"];
  if (keys.length !== 1 || keys[0] !== "displayName" || displayName === undefined) {
    return "invalid_job";
  }
  if (!isDisplayName(displayName)) {
    return "invalid_job";
  }
  return {
    subject: "Welcome to BrainArena",
    text: `Hello ${displayName},\n\nYour BrainArena profile is ready.\n`,
  };
}
